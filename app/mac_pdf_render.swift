import Foundation
import AppKit
import PDFKit

let args = CommandLine.arguments
guard args.count >= 3 else {
    fputs("Usage: swift mac_pdf_render.swift <pdfPath> <outDir> [maxPages]\n", stderr)
    exit(1)
}

let pdfPath = args[1]
let outDir = args[2]
let maxPages = args.count >= 4 ? (Int(args[3]) ?? 10) : 10

let pdfURL = URL(fileURLWithPath: pdfPath)
guard let doc = PDFDocument(url: pdfURL) else {
    fputs("Failed to open PDF\n", stderr)
    exit(1)
}

let fm = FileManager.default
try? fm.createDirectory(atPath: outDir, withIntermediateDirectories: true)

let totalPages = doc.pageCount
let limit = min(totalPages, maxPages)
var rendered: [String] = []

for i in 0..<limit {
    guard let page = doc.page(at: i) else { continue }
    let bounds = page.bounds(for: .mediaBox)
    let scale = min(2.5, max(1.5, 1600.0 / max(bounds.width, 1.0)))
    let targetSize = NSSize(width: round(bounds.width * scale), height: round(bounds.height * scale))
    let img = page.thumbnail(of: targetSize, for: .mediaBox)
    guard let tiff = img.tiffRepresentation,
          let rep = NSBitmapImageRep(data: tiff),
          let png = rep.representation(using: .png, properties: [:]) else {
        continue
    }
    let name = String(format: "page_%03d.png", i + 1)
    let dest = URL(fileURLWithPath: outDir).appendingPathComponent(name)
    try? png.write(to: dest)
    rendered.append(name)
}

let payload: [String: Any] = ["pageCount": totalPages, "rendered": rendered]
if let jsonData = try? JSONSerialization.data(withJSONObject: payload),
   let jsonStr = String(data: jsonData, encoding: .utf8) {
    print(jsonStr)
}
