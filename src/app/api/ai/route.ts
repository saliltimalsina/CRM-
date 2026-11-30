import { NextResponse } from "next/server";
import { runAi, type AiFile } from "@/lib/ai/pipeline";
import type { HistoryTurn } from "@/lib/ai/types";
import { UserError } from "@/lib/services/core";
import { baseMime, MAX_UPLOAD_BYTES, saveFile } from "@/lib/services/files";
import { currentUser } from "@/lib/session";

export const maxDuration = 120;

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ kind: "error", reply: "Please log in again." }, { status: 401 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ kind: "error", reply: "Upload failed. The file may be too large (max 15 MB)." }, { status: 400 });
  }
  const text = String(form.get("text") ?? "").slice(0, 4000);
  let history: HistoryTurn[] = [];
  try {
    const raw = JSON.parse(String(form.get("history") ?? "[]"));
    if (Array.isArray(raw)) {
      history = raw
        .filter((t) => (t?.role === "user" || t?.role === "assistant") && typeof t.text === "string")
        .slice(-6)
        .map((t) => ({ role: t.role, text: String(t.text).slice(0, 1500) }));
    }
  } catch {}

  const files: AiFile[] = [];
  try {
    for (const entry of form.getAll("files").slice(0, 5)) {
      if (!(entry instanceof File) || entry.size === 0) continue;
      if (entry.size > MAX_UPLOAD_BYTES) throw new UserError(`${entry.name} is larger than 15 MB`);
      const bytes = Buffer.from(await entry.arrayBuffer());
      const mime = baseMime(entry.type || guessMime(entry.name));
      const saved = saveFile(user.shopId, { name: entry.name || "upload", mime, bytes });
      files.push({ id: saved.id, name: entry.name || "upload", mime, bytes });
    }
  } catch (error) {
    const reply = error instanceof UserError ? error.message : "Could not read the file.";
    return NextResponse.json({ kind: "error", reply }, { status: 400 });
  }

  const result = await runAi({ shopId: user.shopId, role: user.role, text, files, history });
  return NextResponse.json(result);
}

function guessMime(name: string) {
  const ext = name.toLowerCase().split(".").pop();
  return (
    { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", heic: "image/heic", m4a: "audio/mp4", mp3: "audio/mpeg", ogg: "audio/ogg", webm: "audio/webm", wav: "audio/wav" }[
      ext ?? ""
    ] ?? "application/octet-stream"
  );
}
