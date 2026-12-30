import AppKit
import AVFoundation
import UniformTypeIdentifiers

func secondsText(_ value: Double) -> String {
    var text = String(format: "%.3f", value)
    while text.last == "0" { text.removeLast() }
    if text.last == "." { text.removeLast() }
    return text
}

func clockText(_ value: Double, precise: Bool = false) -> String {
    let units = Int((max(0, value) * (precise ? 100 : 1)).rounded())
    let s = precise ? units / 100 : units
    let h = s >= 3600 ? String(format: "%d:", s / 3600) : ""
    return h + String(format: "%02d:%02d", s / 60 % 60, s % 60) + (precise ? String(format: ".%02d", units % 100) : "")
}

func mediaTime(_ value: Double) -> CMTime { CMTime(seconds: value, preferredTimescale: 60000) }

struct MediaError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}

struct Clip: Identifiable {
    let id = UUID()
    let url: URL
    let duration: Double
    let thumbnail: NSImage?
    let size: CGSize
    let fps: Float
    var start = "0"
    var end: String

    var name: String { url.lastPathComponent }
    static func parse(_ string: String) -> Double? {
        let text = string.trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "。", with: ".").replacingOccurrences(of: ",", with: ".")
        guard text.utf8.allSatisfy({ $0 == 46 || (48...57).contains($0) }),
              let number = Double(text), number.isFinite else { return nil }
        return number
    }
    var lower: Double { Self.parse(start) ?? 0 }
    var upper: Double {
        guard let value = Self.parse(end) else { return duration }
        return value == (duration * 1000).rounded() / 1000 ? duration : value
    }
    var problem: String? {
        guard Self.parse(start) != nil, Self.parse(end) != nil else { return "请填写非负秒数，可用小数。" }
        if lower >= duration || upper > duration { return "时间超出视频长度（\(secondsText(duration)) 秒）。" }
        if upper - lower < 0.001 { return "结束时间须晚于开始时间，至少相差 0.001 秒。" }
        return nil
    }
    var length: Double { problem == nil ? upper - lower : 0 }
    mutating func reset() { start = "0"; end = secondsText(duration) }

    static func read(_ url: URL) async throws -> Clip {
        let asset = AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
        guard try await asset.load(.isPlayable), try await asset.load(.isExportable),
              let track = try await asset.loadTracks(withMediaType: .video).first else {
            throw MediaError("不支持此视频格式或编码")
        }
        let (natural, transform, rate, range) = try await track.load(.naturalSize, .preferredTransform, .nominalFrameRate, .timeRange)
        let duration = min(try await asset.load(.duration).seconds, range.end.seconds)
        let rect = CGRect(origin: .zero, size: natural).applying(transform)
        guard duration.isFinite, duration >= 0.001, rect.width > 0, rect.height > 0 else { throw MediaError("视频时长或尺寸无效") }
        let generator = AVAssetImageGenerator(asset: asset)
        generator.appliesPreferredTrackTransform = true
        generator.maximumSize = CGSize(width: 220, height: 150)
        let frame = try? await generator.image(at: mediaTime(min(duration / 3, 1)))
        return Clip(url: url, duration: duration,
                    thumbnail: frame.map { NSImage(cgImage: $0.image, size: .zero) },
                    size: rect.size, fps: rate, end: secondsText(duration))
    }
}

enum Media {
    static func files(in roots: [URL], excluding existing: Set<URL>) throws -> (files: [URL], skipped: [String], duplicates: Int) {
        var result: [URL] = [], skipped: [String] = [], duplicates = 0
        var seen = existing
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .isSymbolicLinkKey]
        let formats = Set("mp4 m4v mov mpg mpeg m2ts mts ts 3gp 3g2 mkv avi wmv webm flv vob ogv rmvb mxf dv".split(separator: " ").map(String.init))
        func collect(_ file: URL) {
            let ext = file.pathExtension.lowercased()
            guard formats.contains(ext) || UTType(filenameExtension: ext)?.conforms(to: .movie) == true else { return }
            guard (try? file.resourceValues(forKeys: keys))?.isRegularFile == true else { return }
            let url = file.standardizedFileURL.resolvingSymlinksInPath()
            if seen.insert(url).inserted { result.append(url) } else { duplicates += 1 }
        }
        for root in roots {
            if try root.resourceValues(forKeys: keys).isDirectory == true {
                guard let listing = FileManager.default.enumerator(at: root, includingPropertiesForKeys: Array(keys),
                    options: [.skipsHiddenFiles, .skipsPackageDescendants], errorHandler: { url, _ in
                        skipped.append(url.lastPathComponent + "（无法访问）"); return true
                    }) else { skipped.append(root.lastPathComponent + "（无法访问）"); continue }
                for case let file as URL in listing {
                    try Task.checkCancellation()
                    collect(file)
                }
            } else { collect(root) }
        }
        result.sort {
            let order = $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent)
            return order == .orderedSame ? $0.path.localizedStandardCompare($1.path) == .orderedAscending : order == .orderedAscending
        }
        return (result, skipped, duplicates)
    }

    static func outputSize(_ clips: [Clip]) -> CGSize {
        guard let first = clips.first else { return .zero }
        let size = first.size
        let scale = min(1, 1920 / max(size.width, size.height))
        func even(_ n: CGFloat) -> CGFloat { max(2, (n * scale / 2).rounded() * 2) }
        return CGSize(width: even(size.width), height: even(size.height))
    }

    static func makeSession(_ clips: [Clip], to file: URL) async throws -> AVAssetExportSession {
        let timeline = AVMutableComposition()
        guard let video = timeline.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid),
              let sound = timeline.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid),
              !clips.isEmpty else { throw MediaError("无法创建视频轨道。") }
        let canvas = outputSize(clips)
        var cursor = CMTime.zero
        var instructions: [AVMutableVideoCompositionInstruction] = []
        var hasAudio = false
        for clip in clips {
            try Task.checkCancellation()
            do {
                if let problem = clip.problem { throw MediaError(problem) }
                let asset = AVURLAsset(url: clip.url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true])
                guard let source = try await asset.loadTracks(withMediaType: .video).first else { throw MediaError("找不到视频轨道，请重新导入。") }
                let (size, rotation, bounds) = try await source.load(.naturalSize, .preferredTransform, .timeRange)
                let selection = CMTimeRange(start: mediaTime(clip.lower), end: mediaTime(clip.upper))
                let region = selection.intersection(bounds)
                guard region.duration.seconds > 0 else { throw MediaError("该时间段没有画面。") }
                try video.insertTimeRange(region, of: source, at: cursor)
                if let audio = try await asset.loadTracks(withMediaType: .audio).first {
                    let audible = region.intersection(try await audio.load(.timeRange))
                    if audible.duration.seconds > 0 {
                        try sound.insertTimeRange(audible, of: audio, at: cursor + (audible.start - region.start))
                        hasAudio = true
                    }
                }
                let rect = CGRect(origin: .zero, size: size).applying(rotation)
                let factor = min(canvas.width / rect.width, canvas.height / rect.height)
                let x = (canvas.width - rect.width * factor) / 2 - rect.minX * factor
                let y = (canvas.height - rect.height * factor) / 2 - rect.minY * factor
                let transform = rotation.concatenating(CGAffineTransform(scaleX: factor, y: factor))
                    .concatenating(CGAffineTransform(translationX: x, y: y))
                let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: video)
                layer.setTransform(transform, at: cursor)
                let instruction = AVMutableVideoCompositionInstruction()
                instruction.timeRange = CMTimeRange(start: cursor, duration: region.duration)
                instruction.layerInstructions = [layer]
                instruction.backgroundColor = NSColor.black.cgColor
                instructions.append(instruction)
                cursor = cursor + region.duration
            } catch { throw MediaError("\(clip.name)\n\(error.localizedDescription)") }
        }
        if !hasAudio { timeline.removeTrack(sound) }
        let render = AVMutableVideoComposition()
        render.instructions = instructions
        render.renderSize = canvas
        let fps = clips.map(\.fps).filter { $0.isFinite && $0 > 0 }.max() ?? 30
        render.frameDuration = CMTime(value: 1, timescale: CMTimeScale(min(60, max(1, fps.rounded()))))
        guard let exporter = AVAssetExportSession(asset: timeline, presetName: AVAssetExportPresetHighestQuality),
              exporter.supportedFileTypes.contains(.mp4) else { throw MediaError("系统无法导出这种视频组合。") }
        exporter.outputURL = file
        exporter.outputFileType = .mp4
        exporter.videoComposition = render
        exporter.shouldOptimizeForNetworkUse = true
        return exporter
    }

    static func export(_ clips: [Clip], to target: URL, progress: @escaping @MainActor (Float) -> Void) async throws {
        let fm = FileManager.default
        let resolved = target.standardizedFileURL.resolvingSymlinksInPath()
        guard !clips.contains(where: { $0.url == resolved }) else { throw MediaError("请另选文件名，以免覆盖原视频。") }
        let temp = target.deletingLastPathComponent().appendingPathComponent(".pinpian-\(UUID().uuidString).mp4")
        defer { try? fm.removeItem(at: temp) }
        let session = try await makeSession(clips, to: temp)
        try Task.checkCancellation()
        let monitor = Task {
            while !Task.isCancelled {
                await progress(session.progress)
                try? await Task.sleep(nanoseconds: 150_000_000)
            }
        }
        defer { monitor.cancel() }
        if #available(macOS 15.0, *) {
            try await session.export(to: temp, as: .mp4)
        } else {
            await withTaskCancellationHandler(operation: {
                await session.export()
            }, onCancel: { session.cancelExport() })
            guard session.status == .completed else { throw session.error ?? MediaError("导出中断。") }
        }
        try Task.checkCancellation()
        if fm.fileExists(atPath: target.path) {
            _ = try fm.replaceItemAt(target, withItemAt: temp)
        } else { try fm.moveItem(at: temp, to: target) }
    }
}
