import { requireAuth } from "@/server/auth";
import { tutor, tutorInput } from "@/server/ai";
import { sourceErrorResponse } from "@/server/sources";
import { learnerProfile, savePersonalContent } from "@/server/learner-profile";
import { randomUUID } from "node:crypto";
import { readJson } from "@/server/errors";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  try {
    const ctx = await requireAuth(req);
    const input = tutorInput.parse(await readJson(req, 8192));
    const profile =
      ctx.role === "student" ? await learnerProfile(ctx) : undefined;
    const result = await tutor(ctx, input);
    let memoryId = "memoryId" in result ? result.memoryId : null;
    if (
      !memoryId &&
      !["protected", "rate_limited"].includes(result.disposition)
    ) {
      memoryId = randomUUID();
      await savePersonalContent(
        ctx,
        memoryId,
        "tutor_memory",
        {
          question: input.question,
          answer: result.answer,
          citations: result.citations.map((c) => c.id),
          language: input.language,
          disposition: result.disposition,
          conceptIds: [],
        },
        profile?.version,
      );
    }
    return Response.json(
      { ...result, memoryId },
      {
        headers: { "Cache-Control": "private, no-store" },
      },
    );
  } catch (e) {
    return sourceErrorResponse(e, req.headers.get("accept-language") || "ar");
  }
}
