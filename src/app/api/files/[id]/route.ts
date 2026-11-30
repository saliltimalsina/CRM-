import { getFile, readFileBytes } from "@/lib/services/files";
import { currentUser } from "@/lib/session";

export async function GET(_request: Request, context: RouteContext<"/api/files/[id]">) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await context.params;
  const file = getFile(user.shopId, Number(id));
  if (!file) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(readFileBytes(file)), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `inline; filename="${encodeURIComponent(file.name)}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
