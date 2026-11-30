import { requireAuth } from "@/server/auth";
import {
  generateLearningContent,
  learningLibrary,
  completeLearningContent,
} from "@/server/learning-content";
import { errorResponse, localeFrom, readJson } from "@/server/errors";
import { z } from "zod";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function GET(req: Request) {
  try {
    return Response.json(
      await learningLibrary(await requireAuth(req, ["student"])),
      { headers: { "Cache-Control": "private,no-store" } },
    );
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req, ["student"]);
    const input = await readJson(req, 1024);
    const action = z
      .object({ action: z.string().optional() })
      .parse(input).action;
    return Response.json(
      action === "complete"
        ? await completeLearningContent(ctx, input)
        : await generateLearningContent(ctx, input),
      {
        headers: { "Cache-Control": "private,no-store" },
      },
    );
  } catch (e) {
    return errorResponse(e, localeFrom(req));
  }
}
