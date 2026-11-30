import { requireAuth } from "@/server/auth";
import {
  learnerProfile,
  resetLearner,
  saveLearnerProfile,
} from "@/server/learner-profile";
import { errorResponse, localeFrom, readJson } from "@/server/errors";
import { z } from "zod";
export const runtime = "nodejs";
export async function GET(req: Request) {
  try {
    return Response.json(
      await learnerProfile(await requireAuth(req, ["student"])),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req, ["student"]);
    const input = await readJson(req, 8192);
    return Response.json(
      z.object({ action: z.string().optional() }).parse(input).action ===
        "reset"
        ? await resetLearner(ctx, input)
        : await saveLearnerProfile(ctx, input),
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
