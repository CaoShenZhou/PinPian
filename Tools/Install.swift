import AppKit

func color(_ hex: Int) -> NSColor {
    NSColor(srgbRed:CGFloat(hex >> 16)/255, green:CGFloat(hex >> 8 & 255)/255, blue:CGFloat(hex & 255)/255, alpha:1)
}
for scale in 1...2 {
    let image = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:660*scale,pixelsHigh:460*scale,
        bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep:image)
    let ctx = NSGraphicsContext.current!.cgContext
    ctx.scaleBy(x:CGFloat(scale),y:CGFloat(scale))
    let plum = color(0x38375A), deep = color(0x162D2C), green = color(0x087B63)
    let all = NSRect(x:0,y:0,width:660,height:460)
    NSGradient(starting:color(0xEEECFD),ending:color(0xDAFFF2))!.draw(in:all,angle:42)
    func label(_ text:String, _ x:CGFloat, _ top:CGFloat, _ size:CGFloat, _ weight:NSFont.Weight, _ ink:NSColor, center:Bool = false) {
        let style:[NSAttributedString.Key:Any] = [.font:NSFont.systemFont(ofSize:size,weight:weight), .foregroundColor:ink]
        let dim = (text as NSString).size(withAttributes:style)
        (text as NSString).draw(at:NSPoint(x:center ? x-dim.width/2 : x,y:460-top-dim.height), withAttributes:style)
    }
    label("拼片   /   视频合并",330,28,14,.semibold,green,center:true)
    label("将「拼片」拖到右侧的「应用程序」",330,58,23,.bold,deep,center:true)
    let arrow = NSBezierPath()
    arrow.move(to:NSPoint(x:282,y:286)); arrow.line(to:NSPoint(x:378,y:286))
    arrow.move(to:NSPoint(x:358,y:306)); arrow.line(to:NSPoint(x:378,y:286)); arrow.line(to:NSPoint(x:358,y:266))
    arrow.lineWidth = 6; arrow.lineCapStyle = .round; arrow.lineJoinStyle = .round
    green.setStroke(); arrow.stroke()
    NSColor.white.withAlphaComponent(0.55).setFill()
    NSBezierPath(roundedRect:NSRect(x:40,y:24,width:580,height:154), xRadius:20,yRadius:20).fill()
    label("安装后从「应用程序」打开",68,308,17,.semibold,plum)
    label("若首次打开时系统提示无法验证开发者，",68,345,14,.regular,plum)
    label("请查看右侧的安装说明。",68,367,14,.regular,plum)
    label("macOS 13+    ·    Apple 芯片与 Intel",68,400,12,.medium,green)
    NSGraphicsContext.restoreGraphicsState()
    let suffix = scale == 1 ? "" : "@2x"
    try image.representation(using:.png, properties:[:])!.write(to:URL(fileURLWithPath:".build/Release/Install\(suffix).png"))
}
