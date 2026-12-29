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

                    List {
                        NoteSections(library: library, sections: sections, dateFormat: settings.dateFormat)
                    }
                    .listStyle(.sidebar)
                    .scrollContentBackground(.hidden)
                    .onDeleteCommand {
                        if let id = library.selection { library.delete(id) }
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
