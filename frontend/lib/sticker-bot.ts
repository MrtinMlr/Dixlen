// Sticker bot (username "sticker"): photo -> 512px sticker on device.
// Transparency in the source is preserved; a white outline is added
// Telegram-style. Honest limit: no AI background removal - an opaque
// photo stays a (rounded) rectangle sticker.
import { STICKER_BOT_USERNAME, isStickerBotUsername } from "./bots";
export { STICKER_BOT_USERNAME, isStickerBotUsername };
export class StickerBotError extends Error {}
export async function convertPhotoToSticker(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) throw new StickerBotError("Send a photo and I will turn it into a sticker.");
  if (file.size > 25 * 1024 * 1024) throw new StickerBotError("That photo is over 25 MB.");
  const bmp = await createImageBitmap(file).catch(() => { throw new StickerBotError("That image could not be read."); });
  const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const pad = 10;
  const src = document.createElement("canvas"); src.width = w; src.height = h;
  src.getContext("2d")!.drawImage(bmp, 0, 0, w, h); bmp.close();
  const out = document.createElement("canvas"); out.width = w + pad * 2; out.height = h + pad * 2;
  const ctx = out.getContext("2d")!;
  // White silhouette outline: draw tinted copies around the shape.
  const sil = document.createElement("canvas"); sil.width = w; sil.height = h;
  const sctx = sil.getContext("2d")!; sctx.drawImage(src, 0, 0);
  sctx.globalCompositeOperation = "source-in"; sctx.fillStyle = "#fff"; sctx.fillRect(0, 0, w, h);
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 12)
    ctx.drawImage(sil, pad + Math.cos(a) * 6, pad + Math.sin(a) * 6);
  ctx.drawImage(src, pad, pad);
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, "image/webp", 0.92))
    ?? await new Promise<Blob | null>((r) => out.toBlob(r, "image/png"));
  if (!blob) throw new StickerBotError("Sticker conversion failed on this device.");
  const ext = blob.type === "image/webp" ? "webp" : "png";
  return new File([blob], `dixlen-sticker-${Date.now()}.${ext}`, { type: blob.type });
}
export const stickerIdForKey = (key: string) => `img:${key}`;
export const stickerKeyFromId = (id: string | null | undefined) =>
  id?.startsWith("img:") ? id.slice(4) : null;
