// photo-fill: paints out the captions on still photos with LaMa (install-lama.sh), on the graphics chip of this Mac.
//
//   photo-fill <LaMa.mlmodelc> <photo> <mask> <out> [<photo> <mask> <out> …]     mask: white = paint here
//
// The photo is worked on at the model's 800×800; only the masked pixels are taken from its answer, everything else stays
// the footage. The Neural Engine is left out on purpose: its service hung for hours on 2026-12-23.
import CoreGraphics
import CoreML
import CoreVideo
import Foundation
import ImageIO
import UniformTypeIdentifiers

struct ToolError: Error, CustomStringConvertible { let description: String; init(_ s: String) { description = s } }

func pixels(_ path: String) throws -> (b: [UInt8], w: Int, h: Int) {
  guard let s = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil), let im = CGImageSourceCreateImageAtIndex(s, 0, nil) else { throw ToolError("cannot read \(path)") }
  var b = [UInt8](repeating: 0, count: im.width * im.height * 4)
  let ok = b.withUnsafeMutableBytes { p -> Bool in
    guard let c = CGContext(data: p.baseAddress, width: im.width, height: im.height, bitsPerComponent: 8, bytesPerRow: im.width * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) else { return false }
    c.draw(im, in: CGRect(x: 0, y: 0, width: im.width, height: im.height))
    return true
  }
  guard ok else { throw ToolError("cannot draw \(path)") }
  return (b, im.width, im.height)
}

func write(_ b: [UInt8], _ w: Int, _ h: Int, _ path: String) throws {
  var b = b
  let im = b.withUnsafeMutableBytes { p in
    CGContext(data: p.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)?.makeImage()
  }
  guard let im, let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, UTType.png.identifier as CFString, 1, nil) else { throw ToolError("cannot write \(path)") }
  CGImageDestinationAddImage(d, im, nil)
  guard CGImageDestinationFinalize(d) else { throw ToolError("cannot write \(path)") }
}

@main struct Fill {
  static func main() throws {
    let a = Array(CommandLine.arguments.dropFirst())
    guard a.count >= 4, (a.count - 1) % 3 == 0 else { throw ToolError("photo-fill <model> <photo> <mask> <out> …") }
    let lama = try Lama(path: a[0], units: .cpuAndGPU)
    let n = Lama.side
    for i in stride(from: 1, to: a.count, by: 3) {
      let p = try pixels(a[i]), m = try pixels(a[i + 1])
      guard p.w == m.w, p.h == m.h else { throw ToolError("the mask is another size") }
      let small = resize(p.b, p.w, p.h, to: n, n, channels: 4)
      let grey = (0..<(m.w * m.h)).map { m.b[$0 * 4] }
      let mask = resize(grey, m.w, m.h, to: n, n, channels: 1).map { $0 > 20 ? UInt8(255) : 0 }
      let done = resize(try lama.paint(bgra: small, mask: mask), n, n, to: p.w, p.h, channels: 4)
      var out = p.b
      for k in 0..<(p.w * p.h) where grey[k] > 0 {
        let t = Int(grey[k])
        for c in 0..<3 { out[k * 4 + c] = UInt8((Int(done[k * 4 + c]) * t + Int(p.b[k * 4 + c]) * (255 - t)) / 255) }
      }
      try write(out, p.w, p.h, a[i + 2])
    }
  }
}
