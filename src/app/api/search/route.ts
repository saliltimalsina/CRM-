import { NextResponse } from "next/server";
import { globalSearch } from "@/lib/services/reports";
import { currentUser } from "@/lib/session";

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ customers: [], products: [], sales: [] }, { status: 401 });
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return NextResponse.json(globalSearch(user.shopId, q.slice(0, 100)));
}
