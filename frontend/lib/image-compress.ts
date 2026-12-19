// Client-side image preparation before upload (Martin, 2026-12-12):
// a friend's photo reel failed with a generic error — phone photos
// are routinely 5-15 MB and several thousand pixels wide, which is
// slow and fragile to upload. Every upload path (Create sheet, chat
// media, avatar) now runs the file through prepareUploadFile first:
// images are downscaled to a 1600px longest side and re-encoded as
// JPEG ~0.82, which turns a typical phone photo into a few hundred
// KB that uploads reliably. Rules:
//   - GIFs pass through untouched (animation would be lost).
//   - SVGs pass through (vector, already small).
//   - Small PNGs (<= 1 MB, within the size cap) pass through so
//     transparency survives; larger PNGs become JPEG on white.
//   - Videos and non-images pass through; callers guard their size.
//   - Any decode/encode failure returns the original file, so the
//     server's real error message is what the user sees — never a
//     silent client-side failure.

export const MAX_IMAGE_DIMENSION = 1600;
export const JPEG_QUALITY = 0.82;
const SMALL_PNG_BYTES = 1024 * 1024;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

async function decodeImage(
  file: File,
): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      /* fall through to the <img> decoder (HEIC on some browsers) */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Return a file ready to upload: compressed when it is a large
 * image, the original otherwise. `maxDimension` lets the avatar
 * path ask for a smaller cap.
 */
export async function prepareUploadFile(
  file: File,
  options: { maxDimension?: number; squareCrop?: boolean } = {},
): Promise<File> {
  const type = file.type.toLowerCase();
  if (!type.startsWith("image/")) return file;
  if (!options.squareCrop && (type === "image/gif" || type === "image/svg+xml")) return file;
  if (typeof document === "undefined") return file;
  // Formats browsers cannot reliably display (HEIC/HEIF from iPhone
  // cameras, TIFF, BMP): always re-encode to JPEG below, even when
  // small -- uploading the original produced stories that "failed"
  // or rendered as broken tiles for everyone else.
  const needsReencode =
    type === "image/heic" ||
    type === "image/heif" ||
    type === "image/tiff" ||
    type === "image/bmp" ||
    type === "image/x-ms-bmp";

  const maxDimension = options.maxDimension ?? MAX_IMAGE_DIMENSION;
  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  try {
    decoded = await decodeImage(file);
  } catch {
    if (needsReencode) {
      throw new Error(
        "That photo format (HEIC/TIFF) could not be converted on this device. Export it as JPG or PNG and try again.",
      );
    }
    return file;
  }

  try {
    const { width, height } = decoded;
    if (!width || !height) return file;
    const longest = Math.max(width, height);
    const withinCap = longest <= maxDimension;

    // Keep small PNGs exactly as they are: transparency survives and
    // the file is already a reliable upload size.
    if (
      !options.squareCrop &&
      !needsReencode &&
      type === "image/png" &&
      withinCap &&
      file.size <= SMALL_PNG_BYTES
    ) {
      return file;
    }
    // Already a modest JPEG/WebP within the cap: re-encoding would
    // only lose quality.
    if (!options.squareCrop && !needsReencode && withinCap && file.size <= SMALL_PNG_BYTES)
      return file;

    const scale = withinCap ? 1 : maxDimension / longest;
    const targetWidth = options.squareCrop
      ? Math.min(maxDimension, Math.min(width, height))
      : Math.max(1, Math.round(width * scale));
    const targetHeight = options.squareCrop ? targetWidth : Math.max(1, Math.round(height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // JPEG has no alpha: composite onto white instead of black.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    if (options.squareCrop) {
      const side = Math.min(width, height);
      ctx.drawImage(
        decoded.source,
        Math.round((width - side) / 2),
        Math.round((height - side) / 2),
        side,
        side,
        0,
        0,
        targetWidth,
        targetHeight,
      );
    } else {
      ctx.drawImage(decoded.source, 0, 0, targetWidth, targetHeight);
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY),
    );
    if (!blob) return file;
    // Never make the upload bigger than the original (unless the
    // original format itself is the problem).
    if (!options.squareCrop && !needsReencode && blob.size >= file.size && withinCap) return file;

    const baseName = file.name.replace(/\.[^.]+$/, "") || "photo";
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    decoded.close?.();
  }
}
