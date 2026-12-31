import AppKit
import SwiftUI

struct SidebarActions: FocusedValueKey {
    struct Value {
        var toggle: () -> Void
        var search: () -> Void
        var openQuickCommand: () -> Void
        var library: Library
    }
}

extension FocusedValues {
    var sidebarActions: SidebarActions.Value? {
        get { self[SidebarActions.self] }
        set { self[SidebarActions.self] = newValue }
    }
}

struct LibraryView: View {
    @Bindable var library: Library
    var settings: AppSettings
    @AppStorage("nota.sidebarWidth") private var sidebarWidth: Double = 260
    @State private var showsSidebar = true
    @State private var pinnedExpanded = true
    @State private var dragStartWidth: Double?
    @FocusState private var searching: Bool
    @State private var searchRequest = 0
    @State private var quickCommandRequest = 0

    var body: some View {
        let sections = library.sections
        let noteCount = sections.reduce(0) { $0 + $1.notes.count }
        HStack(spacing: 0) {
            if showsSidebar {
                VStack(spacing: 0) {
                    HStack(spacing: 6) {
                        Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
                        TextField("検索", text: $library.query).textFieldStyle(.plain)
                            .focused($searching)
                            .onChange(of: searchRequest) { searching = true }
                            .onAppear { if searchRequest != 0 { searching = true } }
                    }
                    .padding(6)
                    .background(.quaternary, in: RoundedRectangle(cornerRadius: 6))
                    .padding(.horizontal, 12)
                    .padding(.top, 10)
                    .padding(.bottom, 8)
                    #if NOTA_UI_TESTS
                    .background(LayoutProbe(.searchBar))
                    #endif

                    Divider()

                    ScrollViewReader { proxy in
                        List {
                            NoteSections(
                                library: library,
                                sections: sections,
                                dateFormat: settings.dateFormat,
                                pinnedExpanded: $pinnedExpanded,
                                onSelect: { searching = false }
                            )
                        }
                        .listStyle(.sidebar)
                        .scrollContentBackground(.hidden)
                        .background(
                            SidebarKeyMonitor(
                                isEnabled: {
                                    showsSidebar && !searching && !library.isEditorFocused && !library.isPreviewingImage
                                },
                                onMove: { direction in
                                    moveSelection(direction, scrollProxy: proxy)
                                }
                            )
                        )
                        .onChange(of: library.selection) { _, selectedID in
                            guard let selectedID else { return }
                            proxy.scrollTo(selectedID)
                        }
                        .onDeleteCommand {
                            if let id = library.selection { library.delete(id) }
                        }
                    }
                }
                .background(Color(nsColor: .textBackgroundColor))
                .accountMismatchNotice(library)
                .frame(width: min(max(sidebarWidth, 180), 520))

                // 判定幅 8pt の掴みやすいリサイズハンドル
                SidebarResizeHandle(
                    width: $sidebarWidth,
                    dragStartWidth: $dragStartWidth,
                    minWidth: 180,
                    maxWidth: 520
                )
            }

            Group {
                if let id = library.selection {
                    NoteEditor(library: library, id: id, quickCommandRequest: quickCommandRequest).id(id)
                } else if library.showsTodos {
                    TodoList(library: library)
                } else {
                    Text("メモを選択してください")
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(Color(nsColor: .textBackgroundColor))
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .navigationTitle(library.folderFilter.title)
        .navigationSubtitle("\(noteCount)件のメモ")
        .toolbarBackground(Color(nsColor: .windowBackgroundColor), for: .windowToolbar)
        .toolbarBackground(.visible, for: .windowToolbar)
        .toolbar {
            ToolbarItem(placement: .navigation) {
                Button("サイドバー", systemImage: "sidebar.left") {
                    withAnimation(.easeInOut(duration: 0.16)) { showsSidebar.toggle() }
                }
            }
            ToolbarItem(placement: .navigation) {
                FolderMenu(library: library)
            }
            if library.showsTodos, library.selection != nil {
                ToolbarItem(placement: .navigation) {
                    Button("ToDo に戻る", systemImage: "chevron.left", action: library.showTodos)
                        .help("ToDo に戻る")
                }
            }
        }
        .focusedSceneValue(\.sidebarActions, SidebarActions.Value(toggle: {
            withAnimation(.easeInOut(duration: 0.16)) { showsSidebar.toggle() }
        }, search: {
            showsSidebar = true
            searchRequest += 1
        }, openQuickCommand: {
            quickCommandRequest += 1
        }, library: library))
        .failureAlert(library)
    }

    private func moveSelection(_ direction: SidebarNavigationDirection, scrollProxy: ScrollViewProxy) {
        let collapsed: Set<String> = pinnedExpanded ? [] : ["pinned"]
        guard let nextID = nextSelectedNoteID(
            current: library.selection,
            in: library.sections,
            collapsedSectionIDs: collapsed,
            direction: direction,
            fromTopAnchor: library.showsTodos
        ) else { return }
        library.selection = nextID
        library.isEditorFocused = false
        scrollProxy.scrollTo(nextID)
    }
}

/// サイドバーの List に紐づけ、テキスト入力中でない場合だけ ↑ / ↓ キーをサイドバーのノート移動へ渡す。
/// List に selection バインディングを持たせず独自選択描画を維持しているため、AppKit のローカルモニタで安全に捕捉する。
struct SidebarKeyMonitor: NSViewRepresentable {
    let isEnabled: () -> Bool
    let onMove: (SidebarNavigationDirection) -> Void

    func makeNSView(context: Context) -> MonitorNSView {
        let view = MonitorNSView()
        view.isEnabled = isEnabled
        view.onMove = onMove
        return view
    }

    func updateNSView(_ nsView: MonitorNSView, context: Context) {
        nsView.isEnabled = isEnabled
        nsView.onMove = onMove
    }

    static func dismantleNSView(_ nsView: MonitorNSView, coordinator: ()) {
        nsView.uninstallMonitor()
    }

    final class MonitorNSView: NSView {
        var isEnabled: () -> Bool = { false }
        var onMove: (SidebarNavigationDirection) -> Void = { _ in }
        nonisolated(unsafe) private var monitor: Any?

        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            uninstallMonitor()
            guard window != nil else { return }
            monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
                guard let self else { return event }
                return self.handleKeyDown(event) ? nil : event
            }
        }

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            if newWindow == nil { uninstallMonitor() }
            super.viewWillMove(toWindow: newWindow)
        }

        deinit {
            if let monitor {
                NSEvent.removeMonitor(monitor)
            }
        }

        func uninstallMonitor() {
            if let monitor {
                NSEvent.removeMonitor(monitor)
                self.monitor = nil
            }
        }

        func handleKeyDown(_ event: NSEvent) -> Bool {
            guard event.type == .keyDown,
                  let window,
                  event.window === window,
                  window.attachedSheet == nil,
                  NSApp.modalWindow == nil,
                  isEnabled()
            else { return false }
            if let mode = RunLoop.current.currentMode, mode != .default {
                return false
            }
            let modifiers = event.modifierFlags.intersection([.command, .option, .control, .shift])
            guard modifiers.isEmpty else { return false }
            guard let direction = Self.direction(for: event) else { return false }
            guard canIntercept(firstResponder: window.firstResponder, in: window) else { return false }
            onMove(direction)
            return true
        }

        private static func direction(for event: NSEvent) -> SidebarNavigationDirection? {
            if event.keyCode == 126 || event.specialKey == .upArrow {
                return .up
            }
            if event.keyCode == 125 || event.specialKey == .downArrow {
                return .down
            }
            return nil
        }

        private func canIntercept(firstResponder: NSResponder?, in window: NSWindow) -> Bool {
            guard let firstResponder else { return true }
            if firstResponder === window || firstResponder === window.contentView {
                return true
            }
            if isTextInputResponder(firstResponder) {
                return false
            }
            guard let view = firstResponder as? NSView else { return false }
            var ancestor: NSView? = view
            while let current = ancestor {
                if isTextInputResponder(current) { return false }
                ancestor = current.superview
            }
            let sidebarRect = convert(bounds, to: nil)
            guard !sidebarRect.isEmpty else { return false }
            let responderRect = view.convert(view.bounds, to: nil)
            return responderRect.intersects(sidebarRect)
        }

        private func isTextInputResponder(_ responder: NSResponder) -> Bool {
            responder is NSText || responder is NSTextField || responder is NSSearchField || responder is NSComboBox
        }
    }
}

private struct SidebarResizeHandle: View {
    @Binding var width: Double
    @Binding var dragStartWidth: Double?
    let minWidth: Double
    let maxWidth: Double
    @State private var hovering = false

    var body: some View {
        ZStack {
            Color(nsColor: .textBackgroundColor)
            Rectangle()
                .fill(hovering || dragStartWidth != nil ? Color.notaAmber.opacity(0.75) : Color.primary.opacity(0.14))
                .frame(width: hovering || dragStartWidth != nil ? 2 : 1)
            ResizeDragNSView(
                isHovering: $hovering,
                onDragStart: { dragStartWidth = width },
                onDragDelta: { deltaX in
                    let base = dragStartWidth ?? width
                    width = min(max(base + deltaX, minWidth), maxWidth)
                },
                onDragEnd: { dragStartWidth = nil }
            )
        }
        // 左右の AppKit NSView（List / NSTextView）と重ならない独立幅にしてイベント横取りを防ぐ
        .frame(width: 8)
    }
}

/// AppKit の NSTrackingArea・cursorRect・mouseDragged で確実にホバー検知とドラッグリサイズを行う。
/// SwiftUI の負パディングや onHover + NSCursor.push/pop は兄弟 NSView にイベントを奪われやすいため使わない。
struct ResizeDragNSView: NSViewRepresentable {
    @Binding var isHovering: Bool
    let onDragStart: () -> Void
    let onDragDelta: (Double) -> Void
    let onDragEnd: () -> Void

    func makeNSView(context: Context) -> HandleNSView {
        let view = HandleNSView()
        syncCallbacks(view)
        return view
    }

    func updateNSView(_ nsView: HandleNSView, context: Context) {
        syncCallbacks(nsView)
    }

    private func syncCallbacks(_ view: HandleNSView) {
        view.onHoverChange = { inside in
            DispatchQueue.main.async { isHovering = inside }
        }
        view.onDragStart = onDragStart
        view.onDragDelta = onDragDelta
        view.onDragEnd = onDragEnd
    }

    final class HandleNSView: NSView {
        var onHoverChange: ((Bool) -> Void)?
        var onDragStart: (() -> Void)?
        var onDragDelta: ((Double) -> Void)?
        var onDragEnd: (() -> Void)?
        private var trackingArea: NSTrackingArea?
        private var dragStartScreenX: CGFloat?

        override func updateTrackingAreas() {
            super.updateTrackingAreas()
            if let trackingArea { removeTrackingArea(trackingArea) }
            let area = NSTrackingArea(
                rect: bounds,
                options: [.mouseEnteredAndExited, .activeAlways, .inVisibleRect],
                owner: self,
                userInfo: nil
            )
            addTrackingArea(area)
            trackingArea = area
        }

        override func resetCursorRects() {
            addCursorRect(bounds, cursor: .resizeLeftRight)
        }

        override func mouseEntered(with event: NSEvent) {
            onHoverChange?(true)
        }

        override func mouseExited(with event: NSEvent) {
            if dragStartScreenX == nil {
                onHoverChange?(false)
            }
        }

        override func mouseDown(with event: NSEvent) {
            dragStartScreenX = NSEvent.mouseLocation.x
            onDragStart?()
        }

        override func mouseDragged(with event: NSEvent) {
            guard let startX = dragStartScreenX else { return }
            let delta = Double(NSEvent.mouseLocation.x - startX)
            onDragDelta?(delta)
        }

        override func mouseUp(with event: NSEvent) {
            dragStartScreenX = nil
            onDragEnd?()
            let local = convert(event.locationInWindow, from: nil)
            onHoverChange?(bounds.contains(local))
        }
    }
}
