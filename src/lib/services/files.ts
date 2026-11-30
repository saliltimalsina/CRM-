import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dataDir, one, run } from "../db";
import { assert } from "./core";

export const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

export const ALLOWED_MIME = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/heic",
  "application/pdf",
  "audio/webm",
  "audio/ogg",
  "audio/mpeg",
  "audio/mp4",
  "audio/wav",
  "audio/x-m4a",
] as const;

export type StoredFile = { id: number; shop_id: number; name: string; mime: string; size: number; disk_name: string; created_at: string };

function uploadDir() {
  const dir = path.join(dataDir(), "uploads");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function baseMime(mime: string) {
  return mime.split(";")[0].trim().toLowerCase();
}

export function saveFile(shopId: number, input: { name: string; mime: string; bytes: Buffer }) {
  const mime = baseMime(input.mime);
  assert(ALLOWED_MIME.includes(mime as (typeof ALLOWED_MIME)[number]), `This file type (${mime || "unknown"}) isn't supported. Use a photo, screenshot, PDF or voice note.`);
  assert(input.bytes.length <= MAX_UPLOAD_BYTES, "File is too large (max 15 MB)");
  const diskName = `${shopId}-${crypto.randomBytes(12).toString("hex")}`;
  fs.writeFileSync(path.join(uploadDir(), diskName), input.bytes);
  const result = run(
    "INSERT INTO files (shop_id, name, mime, size, disk_name) VALUES (?, ?, ?, ?, ?)",
    shopId,
    input.name.slice(0, 200) || "upload",
    mime,
    input.bytes.length,
    diskName,
  );
  return { id: result.id, mime, name: input.name };
}

// A stored file id must belong to the same shop; ids come from the browser.
export function assertOwnFile(shopId: number, fileId: number | null | undefined) {
  if (fileId === null || fileId === undefined) return;
  assert(Number.isInteger(fileId) && !!getFile(shopId, fileId), "Attached file not found");
}

export function getFile(shopId: number, id: number) {
  return one<StoredFile>("SELECT * FROM files WHERE id = ? AND shop_id = ?", id, shopId);
}

export function readFileBytes(file: StoredFile) {
  return fs.readFileSync(path.join(uploadDir(), file.disk_name));
}
