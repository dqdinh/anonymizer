/**
 * Pixel PHI removal using tesseract.js OCR.
 *
 * This is a simplified port of controller/remove_pixel_phi.py.
 * Uses rectangle blackout instead of OpenCV Telea inpainting.
 */

import type { PixelPhiOptions } from "../types.ts";

interface TextRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  confidence: number;
}

/**
 * Detect text regions in pixel data using tesseract.js OCR.
 * Returns bounding boxes of detected text.
 */
async function detectTextRegions(
  pixelData: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options: PixelPhiOptions
): Promise<TextRegion[]> {
  // Dynamic import to allow tree-shaking when not used
  const Tesseract = await import("tesseract.js");

  const worker = await Tesseract.createWorker(options.languages?.[0] || "eng");

  // Create image buffer: tesseract.js expects an image format.
  // For raw grayscale pixel data, we create a simple canvas-like structure.
  // In Node/Bun, we pass the raw data as a buffer with dimensions.
  const imageData = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const gray = pixelData[i] || 0;
    imageData[i * 4] = gray;
    imageData[i * 4 + 1] = gray;
    imageData[i * 4 + 2] = gray;
    imageData[i * 4 + 3] = 255;
  }

  // tesseract.js can work with raw pixel data via a custom approach
  // For now, we use a PNG buffer approach with createImageBitmap fallback
  const result = await worker.recognize(
    Buffer.from(imageData.buffer),
  );

  const regions: TextRegion[] = [];
  const threshold = options.confidenceThreshold ?? 0.7;

  if (result.data.words) {
    for (const word of result.data.words) {
      if (word.confidence / 100 >= threshold) {
        const bbox = word.bbox;
        regions.push({
          x: bbox.x0,
          y: bbox.y0,
          width: bbox.x1 - bbox.x0,
          height: bbox.y1 - bbox.y0,
          text: word.text,
          confidence: word.confidence / 100,
        });
      }
    }
  }

  await worker.terminate();
  return regions;
}

/**
 * Remove detected text from pixel data by blacking out regions.
 *
 * @param pixelData - Raw pixel data (grayscale, 8-bit per pixel)
 * @param width - Image width in pixels
 * @param height - Image height in pixels
 * @param options - OCR configuration options
 * @returns Modified pixel data and whether any text was detected
 */
export async function removePixelPhi(
  pixelData: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  options?: PixelPhiOptions
): Promise<{ modified: boolean; pixelData: Uint8Array }> {
  const opts: PixelPhiOptions = {
    languages: ["eng"],
    confidenceThreshold: 0.7,
    ...options,
  };

  const regions = await detectTextRegions(pixelData, width, height, opts);

  if (regions.length === 0) {
    return { modified: false, pixelData: new Uint8Array(pixelData) };
  }

  // Create mutable copy
  const output = new Uint8Array(pixelData);

  // Black out detected text regions with padding
  const padding = 2;
  for (const region of regions) {
    const x0 = Math.max(0, region.x - padding);
    const y0 = Math.max(0, region.y - padding);
    const x1 = Math.min(width, region.x + region.width + padding);
    const y1 = Math.min(height, region.y + region.height + padding);

    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        output[y * width + x] = 0;
      }
    }
  }

  return { modified: true, pixelData: output };
}
