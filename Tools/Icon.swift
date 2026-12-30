import AppKit

for size in [16,32,128,256,512] {
    for scale in 1...2 {
        let n = size * scale
        let image = NSBitmapImageRep(bitmapDataPlanes: nil,pixelsWide:n,pixelsHigh:n,bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)
        let context = NSGraphicsContext.current!.cgContext
        context.scaleBy(x: CGFloat(n)/1024, y: CGFloat(n)/1024)
        func color(_ r: CGFloat,_ g: CGFloat,_ b: CGFloat) -> NSColor { NSColor(srgbRed:r/255,green:g/255,blue:b/255,alpha:1) }
        func box(_ x:CGFloat,_ y:CGFloat,_ w:CGFloat,_ h:CGFloat,_ r:CGFloat) -> NSBezierPath {
            NSBezierPath(roundedRect:NSRect(x:x,y:y,width:w,height:h),xRadius:r,yRadius:r)
        }
        let dark = color(19,43,45)
        let tile = box(88,88,848,848,190)
        context.saveGState()
        context.setShadow(offset:.init(width:0,height:-9),blur:16,color:NSColor.black.withAlphaComponent(0.35).cgColor)
        dark.setFill(); tile.fill()
        context.restoreGState()
        NSGradient(starting:color(22,26,30),ending:color(56,62,68))!.draw(in:tile,angle:90)
        context.translateBy(x:512,y:512)
        context.saveGState()
        context.rotate(by: 0.22)
        NSGradient(starting:color(136,110,206),ending:color(208,191,255))!.draw(in:box(-312,-165,570,415,64),angle:90)
        context.restoreGState()
        context.rotate(by:-0.105)
        context.translateBy(x:40,y:-45)
        NSGradient(starting:color(72,201,167),ending:color(151,247,213))!.draw(in:box(-290,-206,580,412,58),angle:90)
        dark.setFill()
        box(-260,-150,520,300,31).fill()
        for i in -3...3 { for y in [-178,178] { box(CGFloat(i * 72 - 18),CGFloat(y-10),36,20,6).fill() } }
        let play = NSBezierPath()
        play.move(to: .init(x:-48,y:83)); play.line(to:.init(x:92,y:0)); play.line(to:.init(x:-48,y:-83)); play.close()
        play.lineJoinStyle = .round; play.lineWidth = 25; color(123,234,200).set(); play.fill(); play.stroke()
        NSGraphicsContext.restoreGraphicsState()
        let suffix = scale == 2 ? "@2x" : ""
        try image.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:".build/App.iconset/icon_\(size)x\(size)\(suffix).png"))
    }
}
