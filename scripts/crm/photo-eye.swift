// photo-eye: what is in a picture, judged on this Mac by Apple Vision. Free, offline, nothing leaves the machine.
//
//   photo-eye a.jpg b.jpg …  →  one JSON line: [{"file","faces":[[conf,area]],"people":[[conf,area]],"text":[[x,y,w,h]],"score","labels":{}}]
//
// score is Apple's aesthetics score, -1 to 1. text is where words stand (fractions from the top-left corner), found by
// the detector that needs no Neural Engine: on 2026-12-23 that service hung and every word reader on this Mac went
// blind for hours, while this one took 0.01 s a picture. A picture it cannot judge answers {"file","error"}: refuse it.
import Foundation
import Vision

func look(_ path: String) -> [String: Any] {
  var o: [String: Any] = ["file": path]
  let face = VNDetectFaceRectanglesRequest()
  let body = VNDetectHumanRectanglesRequest()
  body.upperBodyOnly = true
  let kind = VNClassifyImageRequest()
  let looks = VNCalculateImageAestheticsScoresRequest()
  let words = VNDetectTextRectanglesRequest()
  do {
    try VNImageRequestHandler(url: URL(fileURLWithPath: path)).perform([face, body, words, kind, looks])
  } catch {
    o["error"] = error.localizedDescription
    return o
  }
  guard let s = looks.results?.first, let f = face.results, let p = body.results, let w = words.results else {
    o["error"] = "not judged"
    return o
  }
  let area = { (r: VNDetectedObjectObservation) -> [Double] in [Double(r.confidence), Double(r.boundingBox.width * r.boundingBox.height)] }
  o["faces"] = f.map(area)
  o["people"] = p.map(area)
  o["text"] = w.filter { $0.confidence > 0.3 }.map { [Double($0.boundingBox.minX), Double(1 - $0.boundingBox.maxY), Double($0.boundingBox.width), Double($0.boundingBox.height)] }
  o["score"] = Double(s.overallScore)
  o["labels"] = Dictionary((kind.results ?? []).filter { $0.confidence > 0.2 }.prefix(16).map { ($0.identifier, Double($0.confidence)) }, uniquingKeysWith: max)
  return o
}

let files = Array(CommandLine.arguments.dropFirst())
var out = [[String: Any]](repeating: [:], count: files.count)
let lock = NSLock()
DispatchQueue.concurrentPerform(iterations: files.count) { i in
  autoreleasepool {
    let r = look(files[i])
    lock.lock()
    out[i] = r
    lock.unlock()
  }
}
print(String(data: try! JSONSerialization.data(withJSONObject: out), encoding: .utf8)!)
