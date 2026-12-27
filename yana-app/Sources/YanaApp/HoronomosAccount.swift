import AppKit
import AuthenticationServices
import CryptoKit
import SwiftUI

// One Horonomos account for Yana and Yana Studio. The window opens only for someone signed in (SignInGate); once
// signed in it needs no network, because who is signed in is remembered on this Mac.
// The sign-in page opens in the person's browser (OAuth with PKCE S256); no password passes through this app.
// The refresh token stays in the Keychain. Yana Studio never receives a token from here: it gets a one-word
// request and asks the browser, which is already signed in, for a session of its own.

struct HoronomosUser: Codable, Equatable {
	let id: String
	let email: String
	let name: String
}

enum HoronomosOAuth {
	static let base = URL(string: "https://accounts.horonomos.com")!
	static let clientID = "yana-suite"
	static let scheme = "yana"
	static let redirect = "yana://horonomos.auth/callback"

	enum Failure: Error, Equatable { case badCallback, refused(String), badResponse }

	static func random() -> String {
		base64URL(Data(SymmetricKey(size: .bits256).withUnsafeBytes { Array($0) }))
	}

	static func challenge(_ verifier: String) -> String {
		base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
	}

	private static func base64URL(_ data: Data) -> String {
		data.base64EncodedString().replacingOccurrences(of: "+", with: "-")
			.replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
	}

	static func authorizeURL(state: String, verifier: String) -> URL {
		base.appending(path: "oauth/authorize").appending(queryItems: [
			URLQueryItem(name: "response_type", value: "code"),
			URLQueryItem(name: "client_id", value: clientID),
			URLQueryItem(name: "redirect_uri", value: redirect),
			URLQueryItem(name: "state", value: state),
			URLQueryItem(name: "code_challenge", value: challenge(verifier)),
			URLQueryItem(name: "code_challenge_method", value: "S256"),
		])
	}

	// The code in the address the browser came back to, only when it answers this very sign-in.
	static func code(from callback: URL, state: String) throws -> String {
		let parts = URLComponents(url: callback, resolvingAgainstBaseURL: false)
		let value = { (name: String) in parts?.queryItems?.first { $0.name == name }?.value }
		guard parts?.scheme == scheme, value("state") == state else { throw Failure.badCallback }
		if let error = value("error") { throw Failure.refused(error) }
		guard let code = value("code"), !code.isEmpty else { throw Failure.badCallback }
		return code
	}

	struct Tokens: Decodable {
		let access_token: String
		let refresh_token: String
	}

	private struct Info: Decodable {
		let sub: String
		let email: String
		let name: String?
	}

	static func request(_ path: String, body: [String: String]? = nil, token: String? = nil) throws -> URLRequest {
		var request = URLRequest(url: base.appending(path: path), timeoutInterval: 15)
		request.setValue("application/json", forHTTPHeaderField: "Accept")
		if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
		if let body {
			request.httpMethod = "POST"
			request.setValue("application/json", forHTTPHeaderField: "Content-Type")
			request.httpBody = try JSONEncoder().encode(body)
		}
		return request
	}

	private static func fetch<T: Decodable>(_ type: T.Type, _ request: URLRequest) async throws -> T {
		let (data, response) = try await URLSession.shared.data(for: request)
		guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw Failure.badResponse }
		return try JSONDecoder().decode(type, from: data)
	}

	static func exchange(code: String, verifier: String) async throws -> (Tokens, HoronomosUser) {
		let tokens = try await fetch(Tokens.self, request("oauth/token", body: [
			"grant_type": "authorization_code", "client_id": clientID, "code": code,
			"code_verifier": verifier, "redirect_uri": redirect,
		]))
		let info = try await fetch(Info.self, request("oauth/userinfo", token: tokens.access_token))
		return (tokens, HoronomosUser(id: info.sub, email: info.email, name: info.name ?? ""))
	}

	static func revoke(_ token: String) async {
		guard let request = try? request("oauth/revoke", body: ["token": token]) else { return }
		_ = try? await URLSession.shared.data(for: request) // offline: signed out on this Mac all the same
	}
}

@MainActor
final class HoronomosAccount: NSObject, ObservableObject, ASWebAuthenticationPresentationContextProviding {
	static let shared = HoronomosAccount()
	static let keychainItem = "horonomos-refresh"
	private static let userKey = "horonomos.user"

	// Who is signed in is not a secret, so it is read from preferences: opening the app never asks for the Keychain.
	@Published private(set) var user: HoronomosUser?
	@Published private(set) var busy = false
	@Published private(set) var failed = false
	private var session: ASWebAuthenticationSession?

	override init() {
		user = UserDefaults.standard.data(forKey: Self.userKey).flatMap { try? JSONDecoder().decode(HoronomosUser.self, from: $0) }
		super.init()
	}

	func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
		NSApp.keyWindow ?? NSApp.windows.first ?? ASPresentationAnchor()
	}

	func signIn() async {
		guard !busy else { return }
		busy = true
		failed = false
		defer { busy = false; session = nil }
		let state = HoronomosOAuth.random(), verifier = HoronomosOAuth.random()
		do {
			let callback = try await browse(HoronomosOAuth.authorizeURL(state: state, verifier: verifier))
			let code = try HoronomosOAuth.code(from: callback, state: state)
			let (tokens, person) = try await HoronomosOAuth.exchange(code: code, verifier: verifier)
			Keychain.write(tokens.refresh_token, for: Self.keychainItem)
			UserDefaults.standard.set(try JSONEncoder().encode(person), forKey: Self.userKey)
			user = person
			// Studio does the same on its own, now if it is open or the next time it opens.
			try? EditorLauncher.leaveRequest(action: "sign-in")
		} catch let error as ASWebAuthenticationSessionError where error.code == .canceledLogin {
			return
		} catch {
			failed = true
		}
	}

	private func browse(_ url: URL) async throws -> URL {
		try await withCheckedThrowingContinuation { done in
			let session = ASWebAuthenticationSession(url: url, callbackURLScheme: HoronomosOAuth.scheme) { callback, error in
				if let callback { done.resume(returning: callback) } else { done.resume(throwing: error ?? HoronomosOAuth.Failure.badCallback) }
			}
			session.presentationContextProvider = self
			self.session = session
			session.start()
		}
	}

	func signOut() async {
		let token = await KeyReads.read(Self.keychainItem)
		Keychain.delete(Self.keychainItem)
		UserDefaults.standard.removeObject(forKey: Self.userKey)
		user = nil
		if let token { await HoronomosOAuth.revoke(token) }
	}
}

// The window's content, or the sign-in screen while nobody is signed in.
struct SignInGate<Content: View>: View {
	@ObservedObject private var account = HoronomosAccount.shared
	@ObservedObject private var loc = Loc.shared
	@ViewBuilder let content: () -> Content

	var body: some View {
		if account.user != nil {
			content()
		} else {
			SignInScreen(account: account)
		}
	}
}

struct SignInScreen: View {
	@ObservedObject var account: HoronomosAccount

	var body: some View {
		VStack(spacing: 16) {
			Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 96, height: 96).accessibilityHidden(true)
			Text(L("gate.title")).font(.title2.weight(.semibold))
			Text(L("gate.detail")).foregroundStyle(FB.textSecondary).multilineTextAlignment(.center).frame(maxWidth: 420)
			Button(L("gate.signIn")) { Task { await account.signIn() } }
				.buttonStyle(.borderedProminent).controlSize(.large).keyboardShortcut(.defaultAction).disabled(account.busy)
			if account.busy { Text(L("account.waiting")).font(.fbCaption).foregroundStyle(FB.textSecondary) }
			if account.failed { Text(L("account.failed")).font(.fbCaption).foregroundStyle(Accent.red.color) }
			Button(L("gate.quit")) { NSApp.terminate(nil) }.buttonStyle(.link)
		}
		.padding(40)
		.frame(minWidth: 900, maxWidth: .infinity, minHeight: 600, maxHeight: .infinity)
	}
}

struct AccountSettings: View {
	@ObservedObject private var account = HoronomosAccount.shared

	var body: some View {
		Form {
			Section {
				if let user = account.user {
					LabeledContent(user.name.isEmpty ? user.email : user.name) { Text(user.name.isEmpty ? "" : user.email).textSelection(.enabled) }
					Button(L("account.signOut")) { Task { await account.signOut() } }
				} else {
					Text(L("account.none")).foregroundStyle(FB.textSecondary)
					Button(L("account.signIn")) { Task { await account.signIn() } }.disabled(account.busy)
				}
				if account.busy { Text(L("account.waiting")).font(.fbCaption).foregroundStyle(FB.textSecondary) }
				if account.failed { Text(L("account.failed")).font(.fbCaption).foregroundStyle(Accent.red.color) }
			} header: { Text("Horonomos") } footer: { SettingsNote(L("account.note")) }
		}
	}
}
