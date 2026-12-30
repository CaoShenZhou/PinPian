import SwiftUI
import AVFoundation
import UniformTypeIdentifiers

@MainActor
final class Workspace: ObservableObject {
    @Published var clips: [Clip] = []
    @Published var selected: UUID?
    @Published var busy = ""
    @Published var detail = ""
    @Published var progress: Double? = nil
    @Published var stopping = false
    @Published var notice: Notice?
    @Published var completed: URL?
    private var job: Task<Void, Never>?
    struct Notice: Identifiable {
        var id = UUID()
        var title: String
        var text: String
    }
    var index: Int? { clips.firstIndex(where: { $0.id == selected }) }
    var invalid: Int { clips.filter { $0.problem != nil }.count }
    var total: Double { clips.reduce(0) { $0 + $1.length } }
    var active: Bool { !busy.isEmpty }

    func choose(folder: Bool) {
        guard !active else { return }
        let panel = NSOpenPanel()
        panel.canChooseDirectories = folder
        panel.canChooseFiles = !folder
        panel.allowsMultipleSelection = true
        if !folder { panel.allowedContentTypes = [.movie, .video] }
        panel.prompt = "添加"
        if panel.runModal() == .OK { load(panel.urls) }
    }
    func load(_ roots: [URL]) {
        guard !active, !roots.isEmpty else { return }
        busy = "正在查找视频"
        let existing = Set(clips.map(\.url))
        job = Task {
            defer { finish() }
            do {
                let finder = Task.detached(priority: .userInitiated) { try Media.files(in: roots, excluding: existing) }
                let scan = try await withTaskCancellationHandler(operation: { try await finder.value }, onCancel: { finder.cancel() })
                var imported = [Clip]()
                var errors = scan.skipped
                for (i, url) in scan.files.enumerated() {
                    try Task.checkCancellation()
                    busy = "正在读取视频  \(i + 1) / \(scan.files.count)"
                    detail = url.lastPathComponent
                    progress = Double(i) / Double(scan.files.count)
                    do { imported.append(try await Clip.read(url)) }
                    catch { errors.append(url.lastPathComponent + "（" + error.localizedDescription + "）") }
                }
                try Task.checkCancellation()
                clips.append(contentsOf: imported)
                if selected == nil { selected = clips.first?.id }
                if !errors.isEmpty {
                    let more = errors.count > 5 ? "\n另有 \(errors.count - 5) 项" : ""
                    notice = Notice(title: "已添加 \(imported.count) 个视频，跳过 \(errors.count) 项",
                                    text: errors.prefix(5).joined(separator: "\n") + more + "\n\n请检查文件权限，或使用系统支持的 MP4、MOV、M4V 视频。")
                } else if imported.isEmpty {
                    let repeated = scan.duplicates > 0
                    notice = Notice(title: repeated ? "这些视频已在列表中" : "没有找到视频",
                                    text: repeated ? "已自动跳过 \(scan.duplicates) 个重复文件。" : "已搜索子文件夹。请换一个含有 MP4、MOV 或 M4V 视频的文件夹。")
                }
            } catch { if !Task.isCancelled { notice = Notice(title: "读取失败", text: error.localizedDescription) } }
        }
    }

    func changeOrder(_ id: UUID, by step: Int) {
        guard let i = clips.firstIndex(where: { $0.id == id }), clips.indices.contains(i + step) else { return }
        clips.swapAt(i, i + step)
    }
    func remove(_ id: UUID) {
        guard let i = clips.firstIndex(where: { $0.id == id }) else { return }
        clips.remove(at: i)
        if selected == id { selected = clips.isEmpty ? nil : clips[min(i, clips.count - 1)].id }
    }
    func binding(_ id: UUID, _ key: WritableKeyPath<Clip, String>) -> Binding<String> {
        Binding(get: { self.clips.first(where: { $0.id == id })?[keyPath: key] ?? "" },
                set: { value in
            if let i = self.clips.firstIndex(where: { $0.id == id }) { self.clips[i][keyPath: key] = value }
        })
    }
    func applyAll(_ source: Clip) {
        guard source.problem == nil else { return }
        var shorter = 0, skipped = 0
        var result = clips
        for i in result.indices where result[i].id != source.id {
            if result[i].duration - source.lower < 0.001 { skipped += 1; continue }
            result[i].start = source.start
            if result[i].duration < source.upper { shorter += 1 }
            result[i].end = secondsText(min(result[i].duration, source.upper))
        }
        clips = result
        if shorter + skipped > 0 {
            notice = Notice(title: "已应用到 \(clips.count - skipped) 个视频", text: "\(shorter) 个视频较短，已截到片尾。\n\(skipped) 个视频未达到开始时间，保留原设置。")
        }
    }

    func save() {
        guard !active, !clips.isEmpty, invalid == 0 else { return }
        let panel = NSSavePanel()
        panel.allowedContentTypes = [.mpeg4Movie]
        panel.canCreateDirectories = true
        panel.nameFieldStringValue = "合并视频.mp4"
        panel.prompt = "导出"
        guard panel.runModal() == .OK, let url = panel.url else { return }
        busy = "正在合并视频"
        detail = url.lastPathComponent
        let snapshot = clips
        job = Task { [self] in
            defer { finish() }
            do {
                try await Media.export(snapshot, to: url) { [weak self] value in
                    self?.progress = Double(value)
                }
                completed = url
            } catch {
                if !Task.isCancelled { notice = Notice(title: "导出失败", text: error.localizedDescription) }
            }
        }
    }
    func cancel() { stopping = true; job?.cancel() }
    private func finish() {
        busy = ""; detail = ""; progress = nil; stopping = false; job = nil
    }
}

@MainActor
final class Playback: ObservableObject {
    let player = AVPlayer()
    @Published var position = 0.0
    @Published var playing = false
    private var token: Any?
    private var seekID = 0
    private var seeking = false
    private var limit = 0.0
    init() {
        player.actionAtItemEnd = .pause
        token = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 30), queue: .main) { [weak self] time in
            Task { @MainActor in
                guard let self, self.playing, !self.seeking, time.seconds.isFinite else { return }
                if time.seconds >= self.limit - 0.0005 {
                    self.seek(self.limit, showPreviousFrame: true)
                } else if self.player.currentItem?.status == .failed {
                    self.pause()
                } else {
                    self.position = time.seconds
                }
            }
        }
    }
    deinit { if let token { player.removeTimeObserver(token) } }
    func open(_ clip: Clip) {
        pause()
        player.replaceCurrentItem(with: AVPlayerItem(url: clip.url))
        seek(clip.problem == nil ? clip.lower : 0)
    }
    func pause() { player.pause(); playing = false }
    func seek(_ value: Double, showPreviousFrame: Bool = false) {
        pause()
        seekID += 1
        let id = seekID
        position = value
        seeking = true
        player.currentItem?.forwardPlaybackEndTime = .invalid
        let frameTime = showPreviousFrame ? max(0, value - 0.0005) : value
        player.seek(to: mediaTime(frameTime), toleranceBefore: .zero, toleranceAfter: .zero) { [weak self] _ in
            Task { @MainActor in
                if self?.seekID == id { self?.seeking = false }
            }
        }
    }
    func toggle(_ clip: Clip) {
        if playing { pause(); return }
        guard clip.problem == nil else { return }
        if position < clip.lower || position >= clip.upper - 0.02 { seek(clip.lower) }
        limit = clip.upper
        player.currentItem?.forwardPlaybackEndTime = mediaTime(clip.upper)
        playing = true
        player.play()
    }
}
