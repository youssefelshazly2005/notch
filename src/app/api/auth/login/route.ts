import { signIn } from "@/server/accounts";
import { SESSION_COOKIE, setCookie } from "@/server/auth";
import { errorResponse, localeFrom } from "@/server/errors";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    const { token } = await signIn(req);
    return Response.json(
      { ok: true },
      {
        headers: {
          "Set-Cookie": setCookie(SESSION_COOKIE, token, req),
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
