import AVFoundation
import Foundation

@main struct CheckMP4 {
    static func main() async throws {
        for arg in CommandLine.arguments.dropFirst() {
            let file = URL(fileURLWithPath: arg)
            let asset = AVURLAsset(url:file, options:[AVURLAssetPreferPreciseDurationAndTimingKey:true])
            let duration = try await asset.load(.duration).seconds
            let v = try await asset.loadTracks(withMediaType:.video)[0]
            let a = try await asset.loadTracks(withMediaType:.audio)[0]
            let (size, fps, vr, vf) = try await v.load(.naturalSize,.nominalFrameRate,.estimatedDataRate,.formatDescriptions)
            let (ar, af) = try await a.load(.estimatedDataRate,.formatDescriptions)
            let bytes=try file.resourceValues(forKeys:[.fileSizeKey]).fileSize!
            print(file.lastPathComponent, size, duration, fps, vr, ar, bytes)
            try check(bytes<=100_000_000 && duration>=5 && duration<=600,"length")
            try check(size==CGSize(width:720,height:1280) && fps>=20 && vr>=516000 && ar>=64000,"rates")
            try check(CMFormatDescriptionGetMediaSubType(vf[0])==kCMVideoCodecType_H264,"H264")
            try check(CMFormatDescriptionGetMediaSubType(af[0])==kAudioFormatMPEG4AAC,"AAC")
            let reader=try AVAssetReader(asset:asset)
            reader.timeRange=CMTimeRange(start:.zero,duration:CMTime(seconds:min(duration,6),preferredTimescale:600))
            let video=AVAssetReaderTrackOutput(track:v,outputSettings:[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA])
            let audio=AVAssetReaderTrackOutput(track:a,outputSettings:[AVFormatIDKey:kAudioFormatLinearPCM,AVLinearPCMBitDepthKey:16,AVLinearPCMIsFloatKey:false])
            reader.add(video);reader.add(audio)
            reader.startReading()
            var frames=0, samples=0
            while video.copyNextSampleBuffer() != nil { frames+=1 }
            while let s=audio.copyNextSampleBuffer() { samples+=CMSampleBufferGetNumSamples(s) }
            print("decoded", frames, samples,reader.error?.localizedDescription ?? "ok")
            try check(reader.status == .completed && frames >= 149 && samples > 230000, "decode")
        }
    }
    static func check(_ pass:Bool, _ reason:String)throws {
        if !pass { throw NSError(domain:reason,code:100) }
    }
}
