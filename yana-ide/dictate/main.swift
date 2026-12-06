// Yana Dictate: thu âm và nhận dạng ngay trên máy, ghi từng dòng JSON ra file cho IDE đọc.
// Dựa theo yana-app/Sources/YanaApp/Dictation.swift. Dùng: --locale vi-VN --out <file> --stop <file>
import AVFoundation
import CoreAudio
import Foundation
import Speech

let maxSeconds = 120.0
let settleSeconds = 1.5

func value(_ flag: String) -> String? {
    let args = CommandLine.arguments
    guard let index = args.firstIndex(of: flag), index + 1 < args.count else { return nil }
    return args[index + 1]
}

// Liệt kê micro (không cần quyền thu âm).
if CommandLine.arguments.contains("--list-devices"), let listPath = value("--out") {
    let found = AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified).devices
    let list = found.map { ["id": $0.uniqueID, "name": $0.localizedName] }
    try? JSONSerialization.data(withJSONObject: list).write(to: URL(fileURLWithPath: listPath))
    exit(0)
}

func use(device uid: String, on input: AVAudioInputNode) -> Bool {
    var address = AudioObjectPropertyAddress(mSelector: kAudioHardwarePropertyTranslateUIDToDevice,
        mScope: kAudioObjectPropertyScopeGlobal, mElement: kAudioObjectPropertyElementMain)
    var name = uid as CFString
    var device = AudioDeviceID(0)
    var size = UInt32(MemoryLayout<AudioDeviceID>.size)
    let found = withUnsafeMutablePointer(to: &name) { pointer in
        AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &address,
            UInt32(MemoryLayout<CFString>.size), pointer, &size, &device)
    }
    guard found == noErr, device != 0, let unit = input.audioUnit else { return false }
    return AudioUnitSetProperty(unit, kAudioOutputUnitProperty_CurrentDevice, kAudioUnitScope_Global, 0,
        &device, UInt32(MemoryLayout<AudioDeviceID>.size)) == noErr
}

guard let outPath = value("--out"), let stopPath = value("--stop") else { exit(2) }
let locale = Locale(identifier: value("--locale") ?? "en-US")
FileManager.default.createFile(atPath: outPath, contents: nil, attributes: [.posixPermissions: 0o600])
guard let output = FileHandle(forWritingAtPath: outPath) else { exit(2) }

func emit(_ fields: [String: String]) {
    guard let data = try? JSONSerialization.data(withJSONObject: fields) else { return }
    output.write(data + Data("\n".utf8))
}

func fail(_ reason: String) -> Never {
    emit(["type": "error", "reason": reason])
    exit(1)
}

SFSpeechRecognizer.requestAuthorization { status in
    guard status == .authorized else { fail("speech-denied") }
    AVCaptureDevice.requestAccess(for: .audio) { granted in
        guard granted else { fail("mic-denied") }
        DispatchQueue.main.async { listen() }
    }
}

var buffers = 0
var peak: Float = 0

func stats() -> [String: String] {
    ["type": "done", "buffers": String(buffers), "peak": String(peak)]
}

func listen() {
    guard let recognizer = SFSpeechRecognizer(locale: locale), recognizer.isAvailable else { fail("unavailable") }
    // Ngôn ngữ có mô hình trên máy thì âm thanh không rời máy. Chưa có (thường là tiếng Hàn) thì dùng nhận dạng
    // trực tuyến của Apple, và báo "online" để khung chat nói rõ. --on-device-only giữ cách cũ: không gửi đi.
    let onDevice = recognizer.supportsOnDeviceRecognition
    if !onDevice && CommandLine.arguments.contains("--on-device-only") { fail("no-on-device-model") }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.shouldReportPartialResults = true
    request.requiresOnDeviceRecognition = onDevice
    emit(["type": "mode", "mode": onDevice ? "on-device" : "online"])

    let engine = AVAudioEngine()
    let input = engine.inputNode
    if let uid = value("--device"), !use(device: uid, on: input) { fail("microphone-not-available") }
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { fail("no-microphone") }
    input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in
        buffers += 1
        if let samples = buffer.floatChannelData?[0] {
            for index in 0..<Int(buffer.frameLength) { peak = max(peak, abs(samples[index])) }
        }
        request.append(buffer)
    }
    engine.prepare()
    do { try engine.start() } catch { fail(error.localizedDescription) }
    emit(["type": "listening"])

    emit(["type": "input", "rate": String(format.sampleRate), "channels": String(format.channelCount)])
    let task = recognizer.recognitionTask(with: request) { result, error in
        if let result { emit(["type": "text", "text": result.bestTranscription.formattedString]) }
        if let error { emit(["type": "recognizer-error", "reason": error.localizedDescription]) }
        if (result?.isFinal ?? false) || error != nil { emit(stats()); exit(0) }
    }

    let started = Date()
    Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { timer in
        guard FileManager.default.fileExists(atPath: stopPath) || Date().timeIntervalSince(started) > maxSeconds else { return }
        timer.invalidate()
        engine.stop()
        input.removeTap(onBus: 0)
        request.endAudio()
        DispatchQueue.main.asyncAfter(deadline: .now() + settleSeconds) { _ = task; emit(stats()); exit(0) }
    }
}

RunLoop.main.run()
