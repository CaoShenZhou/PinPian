import AVFoundation
import AppKit

func check(_ value: Bool, _ message: String) throws {
    if !value { throw MediaError("测试失败 " + message) }
}
func sample(_ url: URL, rotated: Bool, audio: Bool) async throws {
    let writer = try AVAssetWriter(outputURL: url, fileType: .mov)
    let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: 480, AVVideoHeightKey: 270
    ])
    if rotated { input.transform = CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: 270, ty: 0) }
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: 480, kCVPixelBufferHeightKey as String: 270
    ])
    writer.add(input)
    guard writer.startWriting() else { throw writer.error! }
    writer.startSession(atSourceTime: .zero)
    for frame in 0..<120 {
        while !input.isReadyForMoreMediaData { try await Task.sleep(nanoseconds: 1_000_000) }
        var buf: CVPixelBuffer?
        CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buf)
        let pixel = buf!
        CVPixelBufferLockBaseAddress(pixel, [])
        let bytes = CVPixelBufferGetBaseAddress(pixel)!.assumingMemoryBound(to: UInt32.self)
        let color: UInt32 = [0xffed1010, 0xff10ed10, 0xff1010ed, 0xffeecc00][frame / 30]
        bytes.initialize(repeating: color, count: CVPixelBufferGetBytesPerRow(pixel) / 4 * 270)
        CVPixelBufferUnlockBaseAddress(pixel, [])
        if !adaptor.append(pixel, withPresentationTime: CMTime(value: Int64(frame), timescale: 30)) { throw writer.error! }
    }
    input.markAsFinished()
    await writer.finishWriting()
    if let error = writer.error { throw error }
    guard audio else { return }
    let audioFile = url.deletingPathExtension().appendingPathExtension("m4a")
    let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1)!
    let tone = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 176400)!
    tone.frameLength = tone.frameCapacity
    for index in 0..<Int(tone.frameLength) {
        tone.floatChannelData![0][index] = Float(sin(Double(index) * 2 * .pi * 440 / 44100)) * 0.1
    }
    do {
        let audioWriter = try AVAudioFile(forWriting: audioFile, settings: [AVFormatIDKey: kAudioFormatMPEG4AAC,
                          AVSampleRateKey: 44100, AVNumberOfChannelsKey: 1])
        try audioWriter.write(from: tone)
    }
    let mix = AVMutableComposition()
    let v = AVURLAsset(url: url), a = AVURLAsset(url: audioFile)
    let range = CMTimeRange(start: .zero, duration: mediaTime(4))
    try await mix.insertTimeRange(range, of: v, at: .zero)
    let track = mix.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid)!
    try track.insertTimeRange(range, of: try await a.loadTracks(withMediaType: .audio)[0], at: .zero)
    let out = url.appendingPathExtension("mov")
    let exporter = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetPassthrough)!
    try await exporter.export(to: out, as: .mov)
    try FileManager.default.removeItem(at: url)
    try FileManager.default.moveItem(at: out, to: url)
    try FileManager.default.removeItem(at: audioFile)
}

@main struct Tests {
    static func main() async throws {
        let fm = FileManager.default
        let root = URL(fileURLWithPath: fm.currentDirectoryPath).appendingPathComponent(".build/Smoke-\(UUID().uuidString)")
        let sub = root.appendingPathComponent("子目录")
        try fm.createDirectory(at: sub, withIntermediateDirectories: true)
        try await sample(root.appendingPathComponent("视频 1.mov"), rotated: false, audio: true)
        try await sample(sub.appendingPathComponent("视频 2.mov"), rotated: true, audio: false)
        try await sample(root.appendingPathComponent("视频 10.mov"), rotated: false, audio: true)
        print(root.path)
        let scan = try Media.files(in: [root, sub], excluding: [])
        try check(scan.files.count == 3 && scan.files[1].lastPathComponent == "视频 2.mov" && scan.duplicates == 1, "扫描")
        var clips: [Clip] = []
        for url in scan.files { clips.append(try await Clip.read(url)) }
        try check(clips[1].size.height == 480 && clips.allSatisfy { $0.thumbnail != nil }, "旋转或缩略图")
        clips[0].start = "1.25"; clips[0].end = "2"
        clips[1].start = "2"; clips[1].end = "3.25"
        clips[2].start = "0.25"; clips[2].end = "1"
        var bad = clips[0]; bad.end = "1"
        try check(bad.problem != nil, "倒序")
        bad.end = "4.01"; try check(bad.problem != nil, "越界")
        try check(secondsText(10) == "10" && secondsText(0) == "0" && secondsText(15.54) == "15.54", "时间格式")
        let result = root.appendingPathComponent("测试合并.mp4")
        try await Media.export(clips, to: result) { _ in }
        let asset = AVURLAsset(url: result)
        let duration = try await asset.load(.duration).seconds
        print("时长", duration)
        try check(abs(duration - 2.75) < 0.05, "时长")
        let gen = AVAssetImageGenerator(asset: asset)
        gen.requestedTimeToleranceAfter = .zero; gen.requestedTimeToleranceBefore = .zero
        for (time, channel) in [(0.25,1), (1.25,2), (1.9,0), (2.25,0)] {
            let frame = try await gen.image(at: mediaTime(time)).image
            let bitmap = NSBitmapImageRep(cgImage: frame)
            let color = bitmap.colorAt(x: 240, y: 135)!.usingColorSpace(.deviceRGB)!
            print(time, color)
            try check([color.redComponent,color.greenComponent,color.blueComponent][channel] > 0.7, "顺序或裁剪")
            if time == 1.25 { try check(bitmap.colorAt(x: 15, y: 135)!.usingColorSpace(.deviceRGB)!.blueComponent < 0.1, "竖屏适配") }
        }
        let reader = try AVAssetReader(asset: asset)
        let output = AVAssetReaderTrackOutput(track: try await asset.loadTracks(withMediaType: .audio)[0],
            outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMIsFloatKey: true, AVLinearPCMBitDepthKey: 32])
        reader.add(output); reader.startReading()
        var heard = [false,false,false]
        while let buf = output.copyNextSampleBuffer() {
            let t = CMSampleBufferGetPresentationTimeStamp(buf).seconds
            guard let data = CMSampleBufferGetDataBuffer(buf) else { continue }
            var values = [Float](repeating: 0, count: CMBlockBufferGetDataLength(data)/4)
            let n = values.count
            CMBlockBufferCopyDataBytes(data, atOffset: 0, dataLength: n*4, destination: &values)
            if values.contains(where: { abs($0) > 0.04 }) {
                if t < 0.6 { heard[0] = true }
                if t > 1 && t < 1.8 { heard[1] = true }
                if t > 2.2 { heard[2] = true }
            }
        }
        print("音轨", heard)
        try check(heard == [true,false,true], "静音与音轨位置")
        try await Media.export([clips[1]], to: root.appendingPathComponent("静音.mp4")) { _ in }
        print("PASS")
    }
}
