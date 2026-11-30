import { accountInfo, updateAccount } from "@/server/accounts";
import { requireAuth } from "@/server/auth";
import { errorResponse, localeFrom, readJson } from "@/server/errors";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    return Response.json(await accountInfo(await requireAuth(req)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req);
    return Response.json(await updateAccount(ctx, await readJson(req, 4096)), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
