import { NextResponse } from "next/server";
import { UserError } from "@/lib/services/core";
import { baseMime, saveFile } from "@/lib/services/files";
import { currentUser } from "@/lib/session";

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Please log in again." }, { status: 401 });
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "No file" }, { status: 400 });
    const saved = saveFile(user.shopId, { name: file.name, mime: baseMime(file.type), bytes: Buffer.from(await file.arrayBuffer()) });
    return NextResponse.json({ id: saved.id });
  } catch (error) {
    return NextResponse.json({ error: error instanceof UserError ? error.message : "Upload failed" }, { status: 400 });
  }
}
