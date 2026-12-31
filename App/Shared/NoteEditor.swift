import NotaModel
import SwiftUI
#if os(iOS)
import UIKit
#endif

/// 編集画面。表示している間、Library の編集のセッションを 1 つ開く
struct NoteEditor: View {
    let library: Library
    let id: NoteID
    var quickCommandRequest: Int = 0
    @Environment(AppSettings.self) private var settings
    @State private var session: EditSession?

    var body: some View {
        // why: セッションを開く前の画面にも表示の開始と終了の契機が要るので、画面の領域を占める Color.clear に付ける
        Color.clear
            .overlay {
                if let session {
                    let currentNote = library.notes.first(where: { $0.id == session.note })
                    VStack(spacing: 0) {
                        if let failure = session.failure {
                            Text(failure)
                                .font(.footnote)
                                .foregroundStyle(.red) // ui-lint-allow:[raw-color] 保存エラーを示す警告色
                                .frame(maxWidth: .infinity)
                                .padding(8)
                        }
                        if let currentNote, currentNote.conflict != nil {
                            ConflictBanner(library: library, note: currentNote, session: session)
                        }
                        ParentBackButton(library: library, child: session.note)
                        let date = currentNote?.modifiedAt ?? session.modifiedAt
                        NoteText(library: library, session: session, timestamp: date?.formatted(
                            .dateTime.year().month(.wide).day().hour().minute().locale(Locale(identifier: "ja_JP"))) ?? "",
                            status: currentNote?.agentStatus, sessionLink: currentNote?.sessionLink,
                            settings: settings,
                            quickCommandRequest: quickCommandRequest)
                        .overlay(alignment: .bottomTrailing) {
                            if settings.showActionRing, session.revision != nil {
                                ActionRingControl(
                                    library: library,
                                    noteID: session.note,
                                    currentFlag: currentNote?.agentFlag ?? session.agentFlag,
                                    isPinned: currentNote?.isPinned ?? false
                                )
                                #if os(iOS)
                                .padding(.bottom, 36)
                                .padding(.trailing, 28)
                                #else
                                .padding(.bottom, 26)
                                .padding(.trailing, 26)
                                #endif
                            }
                        }
                        if let currentNote, currentNote.agentStatus != nil || currentNote.agentLog?.isEmpty == false {
                            AgentActivityPanel(status: currentNote.agentStatus, sessionLink: currentNote.sessionLink,
                                               agentLog: currentNote.agentLog)
                                .id(session.note)
                        }
                    }
                }
            }
            #if os(macOS)
            .background(Color(nsColor: .textBackgroundColor))
            #else
            .background(.background)
            #endif
            .toolbar {
                if let session {
                    AutomationLabelMenu(library: library, id: session.note, flag: session.agentFlag, iconOnly: true)
                        .disabled(session.revision == nil)
                    AgentStatusMenu(library: library, id: session.note,
                                    status: library.notes.first(where: { $0.id == session.note })?.agentStatus, iconOnly: true)
                        .disabled(session.revision == nil)
                }
            }
            .onAppear {
                if session == nil { session = library.openSession(for: id) }
            }
            .onDisappear {
                if let session { library.close(session) }
                session = nil
            }
    }
}

/// 子メモの編集画面の上部に出す「親へ戻る」ボタン。親を持たないメモには何も出さない。
/// 親が削除済み・不在のときは押せない表示にする
private struct ParentBackButton: View {
    let library: Library
    let child: NoteID
    @State private var parent: ParentLink?

    var body: some View {
        Group {
            if let parent {
                Button {
                    if let id = parent.target { library.selection = id }
                } label: {
                    Text(parent.buttonLabel)
                        .font(.footnote)
                        .lineLimit(1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.plain)
                .foregroundStyle(parent.target == nil ? .tertiary : .secondary)
                .disabled(parent.target == nil)
                .padding(.horizontal, 14)
                .padding(.vertical, 6)
            }
        }
        // why: 親の削除・タイトル変更・同期での到着は一覧の再取得で現れるので、その度に読み直す
        .task(id: Reload(count: library.linkTargets.count, parentTitle: parentTitle)) { await refresh() }
    }

    private struct Reload: Equatable {
        let count: Int
        let parentTitle: String?
    }

    private var parentTitle: String? {
        library.notes.first(where: { $0.id == child })?.parentID.flatMap { library.linkTargets[$0]?.title }
    }

    private func refresh() async {
        guard let note = await library.note(child), let parentID = note.parentID else { parent = nil; return }
        parent = ParentLink.resolve(parentID, note: await library.note(parentID))
    }
}

/// Logicool Actions Ring 風の右上フローティング丸型アクションリング。
/// 単タップで先頭ラベルを即トグル、左〜下方向へのドラッグ＆リリースで各ラベル・ピン留めを 1 ジェスチャーで切り替える。
private struct ActionRingControl: View {
    @Environment(AppSettings.self) private var settings
    let library: Library
    let noteID: NoteID
    let currentFlag: String?
    let isPinned: Bool

    @State private var isExpanded = false
    @State private var hoveredIndex: Int?
    @State private var hasDragged = false

    private struct RingSlot: Identifiable {
        let index: Int
        let title: String
        let symbol: String
        let color: Color
        let isActive: Bool
        let angleDegrees: Double
        var id: Int { index }
    }

    private var slots: [RingSlot] {
        // 右下基点から画面内側（左〜上）へ扇形配置
        let angles: [Double] = [180, 210, 240, 270]
        var items: [RingSlot] = []
        for (idx, label) in settings.automationLabels.prefix(3).enumerated() {
            items.append(RingSlot(
                index: idx,
                title: currentFlag == label.id ? "\(label.name) を解除" : label.name,
                symbol: label.symbol,
                color: label.color,
                isActive: currentFlag == label.id,
                angleDegrees: angles[idx]
            ))
        }
        items.append(RingSlot(
            index: 3,
            title: isPinned ? "ピン解除" : "ピン留め",
            symbol: isPinned ? "pin.fill" : "pin",
            color: .notaAmber,
            isActive: isPinned,
            angleDegrees: angles[3]
        ))
        return items
    }

    private var ringRadius: CGFloat { settings.actionRingSensitivity.ringRadius }
    private var activationDistance: CGFloat { settings.actionRingSensitivity.activationDistance }
    private var tapThreshold: CGFloat { settings.actionRingSensitivity.tapThreshold }

    var body: some View {
        let currentLabel = settings.label(for: currentFlag)
        ZStack {
            // 展開時のラジアルアイコン群（右上基点から左〜下へ扇形配置）
            ForEach(slots) { slot in
                let offset = offsetFor(angleDegrees: slot.angleDegrees, radius: isExpanded ? ringRadius : 0)
                let hovered = hoveredIndex == slot.index
                ZStack {
                    Circle()
                        .fill(hovered ? slot.color : (slot.isActive ? slot.color.opacity(0.22) : Color.clear))
                        .background(.ultraThinMaterial, in: Circle())
                        .overlay(
                            Circle().strokeBorder(
                                hovered || slot.isActive ? slot.color : Color.primary.opacity(0.15),
                                lineWidth: hovered ? 2 : 1
                            )
                        )
                        .shadow(color: .black.opacity(hovered ? 0.25 : 0.12), radius: hovered ? 6 : 3, y: 2) // ui-lint-allow:[raw-color] リング部品の下に描画する半透明の影色
                    Image(systemName: slot.symbol)
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundStyle(hovered ? Color.white : slot.color) // ui-lint-allow:[raw-color] ホバー中のラベル色の上に重ねるアイコン色
                }
                #if os(iOS)
                .frame(width: 44, height: 44)
                #else
                .frame(width: 40, height: 40)
                #endif
                .scaleEffect(isExpanded ? (hovered ? 1.24 : 1.0) : 0.2)
                .opacity(isExpanded ? 1 : 0)
                .offset(x: offset.width, y: offset.height)
                .allowsHitTesting(false)
            }

            // ドラッグ中の選択ラベル表示バッジ
            if isExpanded, let hoveredIndex, let activeSlot = slots.first(where: { $0.index == hoveredIndex }) {
                Text(activeSlot.title)
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.white) // ui-lint-allow:[raw-color] ラベル色のバッジに重ねる文字色
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .background(activeSlot.color, in: Capsule())
                    .shadow(color: .black.opacity(0.2), radius: 4, y: 2) // ui-lint-allow:[raw-color] リング部品の下に描画する半透明の影色
                    .offset(x: -56, y: -(ringRadius + 34))
                    .allowsHitTesting(false)
                    .transition(.opacity)
            }

            // 中心の丸型トリガーボタン（○）
            ZStack {
                Circle()
                    .fill(currentLabel != nil ? currentLabel!.color.opacity(0.18) : Color.clear)
                    .background(.ultraThinMaterial, in: Circle())
                    .overlay(
                        Circle().strokeBorder(
                            isExpanded ? Color.notaAmber : (currentLabel?.color.opacity(0.6) ?? Color.primary.opacity(0.18)),
                            lineWidth: isExpanded ? 1.8 : 1
                        )
                    )
                    .shadow(color: .black.opacity(0.14), radius: 4, y: 2) // ui-lint-allow:[raw-color] リング部品の下に描画する半透明の影色
                Image(systemName: currentLabel?.symbol ?? "circle.hexagongrid")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(currentLabel?.color ?? .secondary)
            }
            #if os(iOS)
            .frame(width: 50, height: 50)
            #else
            .frame(width: 44, height: 44)
            #endif
            .scaleEffect(isExpanded ? 0.92 : 1.0)
            .contentShape(Circle())
            .gesture(
                DragGesture(minimumDistance: 0, coordinateSpace: .local)
                    .onChanged { value in
                        if !isExpanded {
                            withAnimation(.spring(response: 0.22, dampingFraction: 0.72)) {
                                isExpanded = true
                            }
                            triggerHaptic(.light)
                        }
                        let dx = value.translation.width
                        let dy = value.translation.height
                        let distance = hypot(dx, dy)
                        if distance >= tapThreshold {
                            hasDragged = true
                        }
                        let nextHover = distance >= activationDistance ? nearestSlotIndex(dx: dx, dy: dy) : nil
                        if nextHover != hoveredIndex {
                            hoveredIndex = nextHover
                            if nextHover != nil {
                                triggerHaptic(.light)
                            }
                        }
                    }
                    .onEnded { value in
                        let dx = value.translation.width
                        let dy = value.translation.height
                        let distance = hypot(dx, dy)
                        let selected: Int?
                        if !hasDragged && distance < tapThreshold {
                            // 単タップ: 先頭ラベル（よく使うラベル）を 1 タップで即トグル
                            selected = 0
                        } else if distance >= activationDistance {
                            selected = nearestSlotIndex(dx: dx, dy: dy)
                        } else {
                            selected = nil
                        }
                        withAnimation(.spring(response: 0.2, dampingFraction: 0.8)) {
                            isExpanded = false
                            hoveredIndex = nil
                            hasDragged = false
                        }
                        if let selected {
                            triggerHaptic(.medium)
                            performAction(for: selected)
                        }
                    }
            )
            .accessibilityLabel(currentLabel?.name ?? "アクションリング")
            .help("1 タップで先頭ラベル切替、左〜上へドラッグで各ラベル・ピン留めを実行")
        }
    }

    private func offsetFor(angleDegrees: Double, radius: CGFloat) -> CGSize {
        let rad = angleDegrees * .pi / 180.0
        return CGSize(width: cos(rad) * radius, height: sin(rad) * radius)
    }

    private func nearestSlotIndex(dx: CGFloat, dy: CGFloat) -> Int? {
        var bestIndex: Int?
        var bestDistance = CGFloat.greatestFiniteMagnitude
        for slot in slots {
            let target = offsetFor(angleDegrees: slot.angleDegrees, radius: ringRadius)
            let d = hypot(dx - target.width, dy - target.height)
            if d < bestDistance {
                bestDistance = d
                bestIndex = slot.index
            }
        }
        return bestIndex
    }

    private func performAction(for index: Int) {
        if index < 3, settings.automationLabels.indices.contains(index) {
            let targetID = settings.automationLabels[index].id
            let nextFlag: String? = (currentFlag == targetID) ? nil : targetID
            library.updateMetadata(for: noteID, agentFlag: .some(nextFlag))
        } else if index == 3 {
            library.updateMetadata(for: noteID, isPinned: !isPinned)
        }
    }

    private enum HapticKind { case light, medium }

    private func triggerHaptic(_ kind: HapticKind) {
        #if os(iOS)
        let generator = UIImpactFeedbackGenerator(style: kind == .light ? .light : .medium)
        generator.impactOccurred()
        #endif
    }
}
