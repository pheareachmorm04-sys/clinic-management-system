// ============================================================================
// SMART CLIENT-SIDE IMAGE COMPRESSION (Zero-Dependency HTML5 Canvas)
// Resizes large phone photos (>800 KB) to crisp JPEG before upload so:
//   - Railway / local disk fits 5x-10x more X-Rays & scans
//   - Auto-Read Lab Images stay well under Groq's 4 MB Vision API limit
//   - PDFs, Excel/CSV, SVGs, and small images (<800 KB) remain untouched
// ============================================================================
(function () {
  const RASTER_MIMES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);

  function loadImageElement(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = (err) => {
        URL.revokeObjectURL(url);
        reject(err);
      };
      img.src = url;
    });
  }

  async function compressImageIfNeeded(file, opts = {}) {
    if (!file || !(file instanceof File)) return file;
    const mime = (file.type || "").toLowerCase();
    if (!RASTER_MIMES.has(mime)) return file;

    const minBytes = opts.minBytes ?? 800 * 1024; // Only compress images > 800 KB
    const maxDim = opts.maxDim ?? 2000;
    const quality = opts.quality ?? 0.88;

    if (file.size <= minBytes) return file;

    try {
      const img = await loadImageElement(file);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;
      if (!srcW || !srcH) return file;

      const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
      const dstW = Math.max(1, Math.round(srcW * scale));
      const dstH = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement("canvas");
      canvas.width = dstW;
      canvas.height = dstH;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, dstW, dstH);
      ctx.drawImage(img, 0, 0, dstW, dstH);

      const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob || blob.size >= file.size) return file;

      const baseName = file.name.replace(/\.[^.]+$/, "");
      return new File([blob], `${baseName}.jpg`, { type: "image/jpeg", lastModified: Date.now() });
    } catch {
      return file;
    }
  }

  window.compressImageIfNeeded = compressImageIfNeeded;
})();
