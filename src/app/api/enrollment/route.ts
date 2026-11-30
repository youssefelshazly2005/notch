import { requireAuth } from "@/server/auth";
import { enrollmentOptions, selectEnrollment } from "@/server/enrollment";
import { errorResponse, localeFrom, readJson } from "@/server/errors";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    return Response.json(
      await enrollmentOptions(await requireAuth(request, ["student"])),
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  } catch (error) {
    return errorResponse(error, localeFrom(request));
  }
}
export async function POST(request: Request) {
  try {
    return Response.json(
      await selectEnrollment(
        await requireAuth(request, ["student"]),
        await readJson(request),
      ),
    );
  } catch (error) {
    return errorResponse(error, localeFrom(request));
  }
}
