// Draws the app icon: a speech bubble telling a tall tale.
import AppKit

let out = URL(fileURLWithPath: CommandLine.arguments[1])
try! FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)

func draw(_ px: Int) -> Data {
    let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                               hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    let s = CGFloat(px) / 1024
    NSAffineTransform(transform: AffineTransform(scale: s)).concat()

    let square = NSBezierPath(roundedRect: NSRect(x: 100, y: 100, width: 824, height: 824), xRadius: 185, yRadius: 185)
    NSGradient(starting: NSColor(red: 0.94, green: 0.51, blue: 0.25, alpha: 1),
               ending: NSColor(red: 0.68, green: 0.26, blue: 0.07, alpha: 1))!.draw(in: square, angle: -90)

    NSColor.white.setFill()
    NSBezierPath(roundedRect: NSRect(x: 215, y: 370, width: 594, height: 390), xRadius: 120, yRadius: 120).fill()
    let tail = NSBezierPath()
    tail.move(to: NSPoint(x: 320, y: 400))
    tail.line(to: NSPoint(x: 280, y: 245))
    tail.line(to: NSPoint(x: 480, y: 385))
    tail.close()
    tail.fill()

    // A long, wobbly story.
    NSColor(red: 0.77, green: 0.34, blue: 0.10, alpha: 1).setStroke()
    for (y, width) in [(650, 400), (565, 400), (480, 260)] {
        let line = NSBezierPath()
        line.lineWidth = 38
        line.lineCapStyle = .round
        line.move(to: NSPoint(x: 310, y: y))
        var x = 310
        var up = true
        while x < 310 + width {
            line.curve(to: NSPoint(x: x + 65, y: y), controlPoint1: NSPoint(x: x + 20, y: y + (up ? 38 : -38)),
                       controlPoint2: NSPoint(x: x + 45, y: y + (up ? 38 : -38)))
            x += 65
            up.toggle()
        }
        line.stroke()
    }
    NSGraphicsContext.current = nil
    return rep.representation(using: .png, properties: [:])!
}

for size in [16, 32, 128, 256, 512] {
    try! draw(size).write(to: out.appendingPathComponent("icon_\(size)x\(size).png"))
    try! draw(size * 2).write(to: out.appendingPathComponent("icon_\(size)x\(size)@2x.png"))
}
