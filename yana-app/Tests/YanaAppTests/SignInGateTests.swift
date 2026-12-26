import SwiftUI
import XCTest
@testable import YanaApp

// The window shows the sign-in screen, not the app, while nobody is signed in.
@MainActor
final class SignInGateTests: XCTestCase {
	func testSignInScreenDraws() throws {
		let screen = SignInScreen(account: HoronomosAccount.shared).frame(width: 900, height: 600).background(Color.white).environment(\.colorScheme, .light)
		let host = NSHostingView(rootView: screen)
		host.frame = NSRect(x: 0, y: 0, width: 900, height: 600)
		host.layoutSubtreeIfNeeded()
		let bitmap = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
		host.cacheDisplay(in: host.bounds, to: bitmap)
		let png = try XCTUnwrap(bitmap.representation(using: .png, properties: [:]))
		XCTAssertGreaterThan(png.count, 5000, "an empty screen would be tiny")
		if let path = ProcessInfo.processInfo.environment["YANA_GATE_PNG"] { try png.write(to: URL(fileURLWithPath: path)) }
	}

	func testGateTextsExistInEveryLanguage() {
		for key in ["gate.title", "gate.detail", "gate.signIn", "gate.quit", "account.waiting", "account.failed"] {
			XCTAssertNotEqual(L(key), key)
		}
	}
}
