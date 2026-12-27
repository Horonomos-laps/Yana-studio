import SwiftUI
import AppKit

struct RootView: View {
	@State private var selected: String
	@ObservedObject private var loc = Loc.shared
	@ObservedObject private var appSettings = AppSettings.shared
	// Keep the Mac awake while Yana works, when the person asked (Settings > General; SleepGuard).
	@AppStorage(SleepGuard.key) private var keepAwake = false
	// One chat for the window, shared by the chat page and its sidebar. Lives here so a language switch
	// (which rebuilds the subtree below) keeps the conversation.
	@StateObject private var engine = ChatEngine()
	// Whether the chat list sidebar is shown; remembered between launches.
	@AppStorage("yana.ui.chatSidebar") private var chatSidebar = true
	// The page the person was on before Settings, so "Back" returns there.
	@State private var lastPage = "Chat"
	@StateObject private var runtime = RuntimeUpdater()
	// Opens Yana Studio (the IDE layer) on demand; it never starts with this app.
	@StateObject private var editor = EditorLauncher()
	// Terminal tabs live here so their shells keep running across page switches.
	@StateObject private var terminals = TerminalStore()
	// Models the user's keys can reach, asked from each provider (shared by the chat bar and Settings).
	@StateObject private var models = ModelCatalog()
	// New versions of this app, from GitHub Releases (app-vX.Y.Z).
	@StateObject private var appUpdater = AppUpdater()
	// The first-run guide (OnboardingTour), also opened from Help and Settings > About.
	@State private var showTour = false
	private let rendering: Bool

	// YANA_PAGE opens a given page at launch (used to check pages in the live window).
	// YANA_PAGE wins; otherwise the start page from Settings ("ask" shows the start chooser).
	init(page: String? = ProcessInfo.processInfo.environment["YANA_PAGE"], rendering: Bool = false) {
		let start = AppSettings.shared.startPage
		let wanted = page ?? (start == "ask" ? "Start" : start)
		// The terminal lives in the chat page's right panel, so "Terminal" opens Chat with that panel.
		openTerminal = LaunchPanel.opensTerminal(startPage: wanted)
		_selected = State(initialValue: openTerminal ? "Chat" : wanted)
		self.rendering = rendering
	}
	private let openTerminal: Bool

	@ViewBuilder
	private var page: some View {
		switch selected {
		case "Chat":
			// The "show chat list" button sits on the chat column itself (ChatHome), so a full-width
			// browser never has it drawn over its own toolbar.
			ChatHome(openSettings: { selected = "Settings" }, openApprovals: { selected = "Tool approvals" })
		case "Settings": SettingsPage(back: { selected = lastPage }) { selected = $0 }
		// YANA_PAGE=Tour shows the guide in the page area, where a snapshot can capture it (a sheet is not captured).
		case "Tour": OnboardingTourView { selected = "Chat" }
		// YANA_PAGE=ProviderSheet shows the add-a-provider sheet in the page area, for a snapshot.
		case "ProviderSheet": CustomProviderSheet(editing: nil) { selected = "Chat" }
		case "Tool approvals": ApprovalsPage().padding(.top, 30)
		case "Overview": HomePage().padding(.top, 30)
		case "Tasks": TasksPage().padding(.top, 30)
		case "Skills": SkillsPage().padding(.top, 30)
		case "Plugins": PluginStorePage().padding(.top, 30)
		case "Health": HealthPage().padding(.top, 30)
		case "Usage": UsagePage().padding(.top, 30)
		default:
			if let feature = features.first(where: { $0.title == selected }) {
				FeaturePage(feature: feature).padding(.top, 30)
			} else {
				HomePage().padding(.top, 30)
			}
		}
	}

	// Files sent from the notch's shelf go to the chat.
	private func takeInbox() {
		let urls = ChatInbox.take()
		guard !urls.isEmpty else { return }
		selected = "Chat"
		engine.attach(urls)
	}

	private func takePageRequest() {
		if let page = PageRequest.take() { selected = page }
	}

	var body: some View {
		window
			.onAppear { takeInbox(); takePageRequest() }
			.onReceive(NotificationCenter.default.publisher(for: ChatInbox.arrived)) { _ in takeInbox() }
			.onReceive(NotificationCenter.default.publisher(for: PageRequest.arrived)) { _ in takePageRequest() }
	}

	private var window: some View {
		HStack(spacing: 0) {
			if selected == "Start" {
				// Both cards go to the chat with the right panel closed; its button opens it (LaunchPanel.swift).
				StartChooser {
					selected = "Chat"
				}
			} else {
				// Settings has its own list of sections on the left, so the icon rail steps aside there.
				if LeftSide.railVisible(page: selected) { IconRail(selected: $selected) }
				if selected == "Chat" && chatSidebar { ChatSidebar { chatSidebar = false } }
				page
					.frame(maxWidth: .infinity, maxHeight: .infinity)
			}
		}
		// Under everything: the soft backdrop that Liquid Glass refracts, or flat white when it is off.
		.background(GlassBackdrop())
		// Yana Studio may have changed the shared keys while this app was in the background.
		.onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
			if !rendering { AppSettings.shared.refreshSharedKeys() }
		}
		// Saving a key finishes after its dialog has closed, so a failure is announced wherever the person is.
		.modifier(KeyErrorAlert())
		// A new id on a language change rebuilds the whole tree so every L(...) is read again.
		// `selected` lives on RootView, outside this subtree, so the open page is kept.
		.task {
			guard !rendering else { return }
			// Auto-mode leases left active by an app that quit are revoked: Auto never outlives its window.
			AutoRunStore.shared.revokeLeftovers(folder: engine.workspace)
			AppSettings.shared.refreshSharedKeys()
			if ProcessInfo.processInfo.environment["YANA_UPDATE_DEMO"] == "1" { appUpdater.demo(); return }
			// YANA_TOUR=1 shows the guide again (to check it in the live window).
			if ProcessInfo.processInfo.environment["YANA_TOUR"] == "1" || OnboardingTour.shouldShowAtLaunch {
				showTour = true
				return // no update prompt on top of the first-run guide
			}
			appUpdater.showWhatsNewIfUpdated()
			MemoryStore.shared.backupIfDue()
			guard AppSettings.shared.checkUpdatesOnLaunch else { return }
			await runtime.check()
			await appUpdater.check()
		}
		.sheet(isPresented: $appUpdater.showSheet) { UpdateSheet(updater: appUpdater) }
		.background(EmptyView().sheet(isPresented: $showTour) { OnboardingTourView { showTour = false } })
		.sheet(isPresented: Binding(get: { appUpdater.whatsNew != nil && !appUpdater.showSheet },
		                            set: { if !$0 { appUpdater.whatsNew = nil } })) {
			if let release = appUpdater.whatsNew { WhatsNewSheet(release: release) { appUpdater.whatsNew = nil } }
		}
		.id(loc.lang)
		.background { if !rendering { KeepWindowOnClose() } }
		.background { if !rendering { TrafficLightsAnchor() } }
		.onChange(of: selected) { old, _ in if old != "Settings" { lastPage = old } }
		.environmentObject(engine)
		.environmentObject(editor)
		.environmentObject(terminals)
		.environmentObject(models)
		.environmentObject(runtime)
		.environmentObject(appUpdater)
		// Draw under the hidden title bar too, so the sidebars run to the top edge without a band.
		.ignoresSafeArea()
		.frame(minWidth: rendering ? 1536 : 1040, idealWidth: 1360, maxWidth: rendering ? 1536 : .infinity,
		       minHeight: rendering ? 1024 : 680, idealHeight: 860, maxHeight: rendering ? 1024 : .infinity)
		// The look is the person's choice (light by default); without a fixed scheme the title area would follow macOS.
		.preferredColorScheme(Appearance.resolved(appSettings.appearance).colorScheme)
		.onAppear {
			if openTerminal { terminals.wantsPanel = true }
			// The chat list starts hidden at every launch for a wide chat; the sidebar button shows it.
			// YANA_CHAT_LIST=1 keeps it open (to check it in the live window).
			if !rendering { chatSidebar = ProcessInfo.processInfo.environment["YANA_CHAT_LIST"] == "1" }
			Appearance.apply(appSettings.appearance)
			// Launched from a terminal the app starts without focus; bring it to the front.
			NSApplication.shared.setActivationPolicy(.regular)
			NSApplication.shared.activate(ignoringOtherApps: true)
		}
		// The terminal lives in the chat page's right panel: a request for it from any page (Settings'
		// Install now, the update popover) brings the chat page forward, which opens the panel.
		.onChange(of: terminals.wantsPanel) { _, wanted in
			if wanted && selected != "Chat" && selected != "Start" { selected = "Chat" }
		}
		.onChange(of: engine.running) { _, running in SleepGuard.shared.update(enabled: keepAwake, running: running) }
		// The notch shows Yana's own work, pushed on every change of the chat. Its Allow / Deny buttons answer the
		// same open approval card as the chat's own buttons.
		.onChange(of: engine.lines.count) { _, _ in pushToNotch() }
		.onChange(of: engine.running) { _, _ in pushToNotch() }
		.onAppear {
			YanaActivity.shared.decide = { approved in engine.decide(approved, .once) }
			pushToNotch()
		}
		.onChange(of: keepAwake) { _, on in SleepGuard.shared.update(enabled: on, running: engine.running) }
		// The terminals are AppKit views: they are colored again when the look changes, from Settings or from macOS.
		.onChange(of: appSettings.appearance) { _, _ in
			Appearance.apply(appSettings.appearance)
			terminals.restyle()
		}
		.onReceive(DistributedNotificationCenter.default().publisher(for: Notification.Name("AppleInterfaceThemeChangedNotification"))) { _ in
			Task { try? await Task.sleep(nanoseconds: 200_000_000); terminals.restyle() }
		}
		.onReceive(NotificationCenter.default.publisher(for: .yanaMenu)) { note in
			guard let raw = note.object as? String, let action = MenuAction(rawValue: raw) else { return }
			perform(action)
		}
	}

	// Menu bar actions (AppCommands.swift).
	private func pushToNotch() {
		YanaActivity.shared.update(lines: engine.lines, running: engine.running, model: engine.model,
		                           provider: engine.provider, workspace: engine.workspace)
	}

	private func perform(_ action: MenuAction) {
		switch action {
		case .settings: selected = "Settings"
		case .checkUpdates: Task { await runtime.check(); await appUpdater.check(userAsked: true) }
		case .newChat: engine.reset(); selected = "Chat"
		case .openFolder:
			let panel = NSOpenPanel()
			panel.canChooseDirectories = true
			panel.canChooseFiles = false
			if panel.runModal() == .OK, let url = panel.url { engine.workspace = url.path }
		case .openStudio: editor.open(folder: engine.workspace)
		case .terminal: terminals.wantsPanel = true; selected = "Chat"
		case .toggleChatList: chatSidebar.toggle(); selected = "Chat"
		case .dictate:
			// The chat box does the listening, so the chat page has to be showing first.
			let wait = selected == "Chat" ? 0.0 : 0.35
			selected = "Chat"
			DispatchQueue.main.asyncAfter(deadline: .now() + wait) { NotificationCenter.default.post(name: .yanaDictateNow, object: nil) }
		case .appshot:
			// The picture is of the window behind Yana, so Yana stays where it is; the chat box attaches it.
			let wait = selected == "Chat" ? 0.0 : 0.35
			selected = "Chat"
			DispatchQueue.main.asyncAfter(deadline: .now() + wait) { NotificationCenter.default.post(name: .yanaAppshotNow, object: nil) }
		case .pinChat:
			// Only a chat that is already saved can be pinned; a chat with no messages yet is not.
			let history = ChatHistoryStore.shared
			if let chat = history.chat(engine.currentChatID) { history.setPinned(chat.id, !chat.isPinned) }
		case .uninstall: Uninstaller.run()
		case .tour: showTour = true
		default:
			let index = (Int(action.rawValue.dropFirst(4)) ?? 1) - 1
			if railEntries.indices.contains(index) { selected = railEntries[index].id }
		}
	}
}

// `YanaApp --icon out.png app|studio` draws the 1024 x 1024 app icon (AppIconArt) and exits; package.sh turns it
// into the .icns files for Yana and the bundled Studio.
@MainActor
func renderIcon(to path: String, variant raw: String) {
	guard let variant = AppIconArt.Variant(rawValue: raw) else {
		FileHandle.standardError.write(Data("unknown icon variant \(raw), use app or studio\n".utf8))
		exit(2)
	}
	writePNG(AppIconArt(variant: variant), scale: 1, to: path)
}

// `YanaApp --dmg-background out.png` draws the install-window picture (DmgBackground) at 2x.
@MainActor
func renderDmgBackground(to path: String) {
	writePNG(DmgBackground(), scale: 2, to: path)
}

@MainActor
private func writePNG(_ view: some View, scale: CGFloat, to path: String) {
	let renderer = ImageRenderer(content: view)
	renderer.scale = scale
	guard let image = renderer.cgImage else {
		FileHandle.standardError.write(Data("render failed\n".utf8))
		exit(1)
	}
	let rep = NSBitmapImageRep(cgImage: image)
	guard let png = rep.representation(using: .png, properties: [:]) else { exit(1) }
	do { try png.write(to: URL(fileURLWithPath: path)) } catch {
		FileHandle.standardError.write(Data("cannot write \(path): \(error)\n".utf8))
		exit(1)
	}
	print("wrote \(path)")
}

// `YanaApp --render out.png [page]` draws the window to a 1536 x 1024 image and exits, without opening a window.
@MainActor
func renderPNG(to path: String, page: String) {
	isRenderingForImage = true
	let renderer = ImageRenderer(content: RootView(page: page, rendering: true))
	renderer.scale = 1
	guard let image = renderer.nsImage,
	      let tiff = image.tiffRepresentation,
	      let rep = NSBitmapImageRep(data: tiff),
	      let png = rep.representation(using: .png, properties: [:]) else {
		FileHandle.standardError.write(Data("render failed\n".utf8))
		exit(1)
	}
	do { try png.write(to: URL(fileURLWithPath: path)) } catch {
		FileHandle.standardError.write(Data("cannot write \(path): \(error)\n".utf8))
		exit(1)
	}
	print("wrote \(path)")
}

// `YANA_SNAPSHOT=out.png` opens the real window, waits for it to settle, saves the window as a PNG and quits.
// Unlike `--render`, this draws the live window, so form controls and the material show up. It needs no
// screen-recording permission because the app only reads its own window.
func scheduleWindowSnapshot() {
	guard let path = ProcessInfo.processInfo.environment["YANA_SNAPSHOT"], !path.isEmpty else { return }
	let wait = Double(ProcessInfo.processInfo.environment["YANA_SNAPSHOT_WAIT"] ?? "") ?? 5
	DispatchQueue.main.asyncAfter(deadline: .now() + wait) {
		guard let view = (WindowKeeper.window ?? NSApp.windows.first(where: { $0.isVisible && $0.contentView != nil }))?.contentView,
		      let rep = view.bitmapImageRepForCachingDisplay(in: view.bounds) else {
			FileHandle.standardError.write(Data("snapshot: no window\n".utf8))
			exit(1)
		}
		view.cacheDisplay(in: view.bounds, to: rep)
		guard let png = rep.representation(using: .png, properties: [:]) else { exit(1) }
		do { try png.write(to: URL(fileURLWithPath: path)) } catch {
			FileHandle.standardError.write(Data("snapshot: cannot write \(path)\n".utf8))
			exit(1)
		}
		// Where the three window buttons ended up, from the window's top-left corner (to check them without a screenshot).
		if let window = WindowKeeper.window ?? NSApp.windows.first(where: { $0.isVisible && $0.contentView != nil }),
		   let content = window.contentView {
			for kind in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
				guard let b = window.standardWindowButton(kind) else { continue }
				let r = b.convert(b.bounds, to: content)
				print(String(format: "button x %.1f..%.1f  y %.1f..%.1f", r.minX, r.maxX, content.bounds.height - r.maxY, content.bounds.height - r.minY))
			}
		}
		print("snapshot \(path)")
		exit(0)
	}
}

// `YANA_DUMP_MENU=out.txt` writes every menu item that has a shortcut as "title | key | modifiers" and quits.
// It shows what the menu bar really bound, including changes made in Settings > Shortcuts.
func scheduleMenuDump() {
	guard let path = ProcessInfo.processInfo.environment["YANA_DUMP_MENU"], !path.isEmpty else { return }
	DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
		var lines: [String] = []
		func walk(_ menu: NSMenu) {
			for item in menu.items {
				if !item.keyEquivalent.isEmpty {
					let m = item.keyEquivalentModifierMask
					let mods = (m.contains(.control) ? "C" : "") + (m.contains(.option) ? "O" : "")
						+ (m.contains(.shift) ? "S" : "") + (m.contains(.command) ? "M" : "")
					lines.append("\(item.title) | \(item.keyEquivalent) | \(mods)")
				}
				if let sub = item.submenu { walk(sub) }
			}
		}
		if let main = NSApp.mainMenu { walk(main) }
		try? lines.joined(separator: "\n").write(toFile: path, atomically: true, encoding: .utf8)
		print("menu \(path)")
		exit(0)
	}
}

@main
struct YanaApp: App {
	@NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

	init() {
		let args = CommandLine.arguments
		if let index = args.firstIndex(of: "--dmg-background"), index + 1 < args.count {
			renderDmgBackground(to: args[index + 1])
			exit(0)
		}
		if let index = args.firstIndex(of: "--icon"), index + 2 < args.count {
			renderIcon(to: args[index + 1], variant: args[index + 2])
			exit(0)
		}
		// --stats out.png reads this Mac and draws the menu bar panel, to check it without clicking the menu bar.
		if let index = args.firstIndex(of: "--stats"), index + 1 < args.count {
			renderStatsPanel(to: args[index + 1])
			exit(0)
		}
		if let index = args.firstIndex(of: "--render"), index + 1 < args.count {
			// Optional third argument picks the page, e.g. `--render out.png "Tool approvals"`.
			renderPNG(to: args[index + 1], page: index + 2 < args.count ? args[index + 2] : "Chat")
			exit(0)
		}
		scheduleWindowSnapshot()
		scheduleMenuDump()
	}

	var body: some Scene {
		WindowGroup("Yana") { SignInGate { RootView() } }
			.windowStyle(.hiddenTitleBar)
			.commands { YanaCommands() }
	}
}
