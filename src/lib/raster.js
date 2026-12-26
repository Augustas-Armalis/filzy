import { extOf, formatByValue } from "@/lib/formats";

const SAFE_PIXELS = 16_000_000; // the largest canvas every iPhone can encode

function decodeViaImg(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve(img);
      setTimeout(() => URL.revokeObjectURL(url), 0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Your browser can't read this image."));
    };
    img.src = url;
  });
}

/** Decode any image the browser can read, including SVG, to something drawable. */
export async function decodeImage(file) {
  if (extOf(file) === "svg" || file.type === "image/svg+xml") return decodeViaImg(file);
  try {
    return await createImageBitmap(file);
  } catch {
    return decodeViaImg(file);
  }
}

export const sizeOf = (source) => ({ width: source.naturalWidth || source.width || 512, height: source.naturalHeight || source.height || 512 });

function draw(source, width, height, format) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  // JPEG has no transparency: paint white so it doesn't turn black.
  if (format === "jpg") {
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Encode at a size. Resolves to null where the browser has no encoder for the
    format (Safari and WebP), instead of a mislabelled PNG. */
export async function encodeImage(source, { width, height, format, quality }) {
  const { mime } = formatByValue(format);
  const encode = (scale) => {
    const canvas = draw(source, width * scale, height * scale, format);
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        canvas.width = 0; // hand the memory back right away; phones run out quickly
        resolve(blob);
      }, mime, quality);
    });
  };
  const blob = await encode(1) || await encode(Math.min(1, Math.sqrt(SAFE_PIXELS / (width * height))));
  return blob?.type === mime ? blob : null;
}

let avif = null;
/** AVIF is the one format some browsers can open but not write. */
export function canWriteAvif() {
  avif ??= document.createElement("canvas").toDataURL("image/avif").startsWith("data:image/avif");
  return avif;
}
