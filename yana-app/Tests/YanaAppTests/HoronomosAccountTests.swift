import XCTest
@testable import YanaApp

final class HoronomosAccountTests: XCTestCase {
	private func callback(_ query: String) -> URL { URL(string: "yana://horonomos.auth/callback?\(query)")! }

	// The example of RFC 7636, appendix B.
	func testChallengeMatchesTheStandard() {
		XCTAssertEqual(HoronomosOAuth.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
	}

	func testRandomValuesFitTheServerRules() {
		let value = HoronomosOAuth.random()
		XCTAssertNotNil(value.range(of: "^[A-Za-z0-9_-]{43}$", options: .regularExpression))
		XCTAssertNotEqual(value, HoronomosOAuth.random())
	}

	func testAuthorizeAddress() throws {
		let url = HoronomosOAuth.authorizeURL(state: "s", verifier: "v")
		XCTAssertEqual(url.host, "accounts.horonomos.com")
		XCTAssertEqual(url.path, "/oauth/authorize")
		let items = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
		let value = { (name: String) in items.first { $0.name == name }?.value }
		XCTAssertEqual(value("client_id"), "yana-suite")
		XCTAssertEqual(value("redirect_uri"), "yana://horonomos.auth/callback")
		XCTAssertEqual(value("code_challenge_method"), "S256")
		XCTAssertEqual(value("code_challenge"), HoronomosOAuth.challenge("v"))
		XCTAssertNil(value("code_verifier"))
	}

	func testOnlyTheMatchingCallbackGivesACode() throws {
		XCTAssertEqual(try HoronomosOAuth.code(from: callback("code=abc&state=s"), state: "s"), "abc")
		for query in ["code=abc&state=other", "code=abc", "state=s", "code=&state=s"] {
			XCTAssertThrowsError(try HoronomosOAuth.code(from: callback(query), state: "s")) { XCTAssertEqual($0 as? HoronomosOAuth.Failure, .badCallback) }
		}
		XCTAssertThrowsError(try HoronomosOAuth.code(from: URL(string: "https://evil.example/?code=abc&state=s")!, state: "s"))
		XCTAssertThrowsError(try HoronomosOAuth.code(from: callback("error=invalid_request&state=s"), state: "s")) {
			XCTAssertEqual($0 as? HoronomosOAuth.Failure, .refused("invalid_request"))
		}
	}

	func testTheVerifierTravelsInTheBodyOnly() throws {
		let request = try HoronomosOAuth.request("oauth/token", body: ["code_verifier": "secret"])
		XCTAssertEqual(request.httpMethod, "POST")
		XCTAssertFalse(request.url!.absoluteString.contains("secret"))
		XCTAssertEqual(try JSONDecoder().decode([String: String].self, from: XCTUnwrap(request.httpBody)), ["code_verifier": "secret"])
	}
}
