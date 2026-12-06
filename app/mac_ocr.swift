import Foundation
import AppKit
import PDFKit
import Vision

let args = CommandLine.arguments
guard args.count >= 2 else {
    fputs("Usage: swift mac_ocr.swift <filePath> [maxPages]\n", stderr)
    exit(1)
}

let filePath = args[1]
let maxPages = args.count >= 3 ? (Int(args[2]) ?? 15) : 15
let fileURL = URL(fileURLWithPath: filePath)

func ocrCGImage(_ cgImage: CGImage) -> [String] {
    var observations: [(y: CGFloat, x: CGFloat, text: String)] = []
    let request = VNRecognizeTextRequest { req, _ in
        guard let results = req.results as? [VNRecognizedTextObservation] else { return }
        for obs in results {
            if let top = obs.topCandidates(1).first {
                // Vision origin is bottom-left; invert Y for top-to-bottom reading order
                let box = obs.boundingBox
                observations.append((y: 1.0 - box.maxY, x: box.minX, text: top.string))
            }
        }
    }
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = false

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    try? handler.perform([request])

    observations.sort { a, b in
        if abs(a.y - b.y) > 0.012 { return a.y < b.y }
        return a.x < b.x
    }

    var rows: [[(y: CGFloat, x: CGFloat, text: String)]] = []
    for item in observations {
        if rows.isEmpty || abs(item.y - rows[rows.count - 1][0].y) > 0.012 {
            rows.append([item])
        } else {
            rows[rows.count - 1].append(item)
        }
    }
    return rows.map { row in
        row.sorted { $0.x < $1.x }.map { $0.text }.joined(separator: " ")
    }
}

func nsImageToCGImage(_ image: NSImage) -> CGImage? {
    var rect = NSRect(origin: .zero, size: image.size)
    return image.cgImage(forProposedRect: &rect, context: nil, hints: nil)
}

if filePath.lowercased().hasSuffix(".pdf") {
    guard let doc = PDFDocument(url: fileURL) else {
        fputs("Failed to open PDF\n", stderr)
        exit(1)
    }
    let totalPages = doc.pageCount
    let limit = min(totalPages, maxPages)
    var pagesOut: [[String: Any]] = []
    for i in 0..<limit {
        guard let page = doc.page(at: i) else { continue }
        let bounds = page.bounds(for: .mediaBox)
        let scale = min(2.5, max(1.5, 1600.0 / max(bounds.width, 1.0)))
        let size = NSSize(width: round(bounds.width * scale), height: round(bounds.height * scale))
        let img = page.thumbnail(of: size, for: .mediaBox)
        if let cg = nsImageToCGImage(img) {
            pagesOut.append(["page": i + 1, "lines": ocrCGImage(cg)])
        }
    }
    let payload: [String: Any] = ["pageCount": totalPages, "pages": pagesOut]
    if let data = try? JSONSerialization.data(withJSONObject: payload),
       let str = String(data: data, encoding: .utf8) {
        print(str)
    }
} else {
    guard let img = NSImage(contentsOf: fileURL),
          let cg = nsImageToCGImage(img) else {
        fputs("Failed to open image\n", stderr)
        exit(1)
    }
    let payload: [String: Any] = ["lines": ocrCGImage(cg)]
    if let data = try? JSONSerialization.data(withJSONObject: payload),
       let str = String(data: data, encoding: .utf8) {
        print(str)
    }
}
