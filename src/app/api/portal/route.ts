import { requireAuth } from "@/server/auth";
import { portalAction, portalData } from "@/server/portal";
import { errorResponse, localeFrom, readJson } from "@/server/errors";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    return Response.json(await portalData(await requireAuth(req)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req);
    return Response.json(await portalAction(ctx, await readJson(req)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
