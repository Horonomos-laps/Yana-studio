import AppKit
import Foundation

// Opens Yana Studio (the Electron IDE layer) only when the user asks for it: the chat layer starts alone.
// The two layers talk through a request file that yana-agent's features/app-bridge.js watches; the file
// only names a job from that extension's fixed list, never a command.
//
// Where Yana Studio comes from, first match wins:
//   1. Yana.app/Contents/Applications/Yana Studio.app (the packaged one-app layout)
//   2. /Applications/Yana Studio.app (installed separately)
// Only a Yana Studio that does not ship app-bridge.js loads the yana-agent copy in the Code-OSS checkout
// (Settings: ideCheckout) with --extensionDevelopmentPath: that flag replaces the packaged extension.

@MainActor
final class EditorLauncher: ObservableObject {
	enum Status: Equatable { case idle, opening, failed(String) }
	@Published private(set) var status: Status = .idle

	private static let installed = URL(fileURLWithPath: "/Applications/Yana Studio.app")
	private static var stateDir: URL {
		FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Library/Application Support/YanaApp")
	}

	var appURL: URL? {
		let bundled = Bundle.main.bundleURL.appendingPathComponent("Contents/Applications/Yana Studio.app")
		return [bundled, Self.installed].first { FileManager.default.fileExists(atPath: $0.path) }
	}

	var devExtension: String? { Self.devExtension(app: appURL, checkout: AppSettings.shared.ideCheckout) }
	var hasPackagedBridge: Bool { Self.hasPackagedBridge(app: appURL) }

	// The source folder's yana-agent, only when the Studio being opened has no bridge of its own.
	nonisolated static func devExtension(app: URL?, checkout: String) -> String? {
		guard !checkout.isEmpty, !hasPackagedBridge(app: app) else { return nil }
		let path = URL(fileURLWithPath: checkout).appendingPathComponent("extensions/yana-agent")
		return hasBridge(path) ? path.path : nil
	}

	nonisolated static func hasPackagedBridge(app: URL?) -> Bool {
		guard let app else { return false }
		return hasBridge(app.appendingPathComponent("Contents/Resources/app/extensions/yana-agent"))
	}

	nonisolated private static func hasBridge(_ extensionFolder: URL) -> Bool {
		FileManager.default.fileExists(atPath: extensionFolder.appendingPathComponent("features/app-bridge.js").path)
	}

	// Opens Yana Studio on `folder`. If it is already running, Code-OSS hands the folder to that window.
	func open(folder: String) {
		guard let app = appURL else { status = .failed(L("ide.notFound")); return }
		let config = NSWorkspace.OpenConfiguration()
		// A new process carries the arguments; Code-OSS forwards them to a running instance and exits.
		config.createsNewApplicationInstance = true
		var arguments = [folder]
		if let devExtension { arguments.insert("--extensionDevelopmentPath=\(devExtension)", at: 0) }
		config.arguments = arguments
		status = .opening
		NSWorkspace.shared.openApplication(at: app, configuration: config) { _, error in
			let message = error?.localizedDescription
			DispatchQueue.main.async {
				MainActor.assumeIsolated { self.status = message.map { .failed($0) } ?? .idle }
			}
		}
	}

	// Asks Yana Studio to run a named job in its terminal, opening it on `folder` if needed.
	func request(action: String, folder: String) throws {
		guard appURL != nil else { throw LauncherError.notFound }
		try Self.leaveRequest(action: action)
		open(folder: folder)
	}

	// Leaves the request without opening Yana Studio: it is picked up now if Studio runs, else when it next opens.
	static func leaveRequest(action: String) throws {
		try FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)
		let body = try JSONSerialization.data(withJSONObject: ["action": action])
		try body.write(to: stateDir.appendingPathComponent("ide-request.json"), options: .atomic)
	}

	// Opens Yana Studio on its Models page, where a local server is set up. A failure shows in `status`.
	func openModelSetup(folder: String) {
		do { try request(action: "open-models", folder: folder) } catch { status = .failed(error.localizedDescription) }
	}

	enum LauncherError: LocalizedError {
		case notFound
		var errorDescription: String? { L("ide.notFound") }
	}
}
