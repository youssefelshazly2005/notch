import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { authorizeCourse, type AuthContext } from "./auth";
import { publishedGraph, tutor, tutorInput, type ModelGateway } from "./ai";
import { learnerProfile, savePersonalContent } from "./learner-profile";
import { AppError } from "./errors";
export async function learningLibrary(ctx: AuthContext) {
  await authorizeCourse(ctx, ctx.courseId, "tutor");
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  const graph = await publishedGraph(ctx);
  const conn = db.tenant(ctx.tenantId);
  const content = (
    await conn.query<{ id: string; data: any }>(
      `SELECT r.id,r.data FROM records r WHERE r.tenant_id=$1 AND r.course_id=$2 AND r.owner_id=$3 AND r.kind='adaptive_content'
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(r.data->'evidenceIds') e WHERE NOT EXISTS(SELECT 1 FROM evidence_chunks c JOIN material_versions v ON v.tenant_id=c.tenant_id AND v.id=c.version_id WHERE c.tenant_id=r.tenant_id AND c.id=e.value AND c.status='approved' AND v.current_version AND v.status='published' AND v.rights->>'displayExcerpt'='true' AND v.rights->>'sendToModel'='true')) ORDER BY r.created_at DESC LIMIT 100`,
      [ctx.tenantId, ctx.courseId, ctx.userId],
    )
  ).rows;
  const mastery = (
    await conn.query<{ data: any }>(
      "SELECT data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND kind='state'",
      [ctx.tenantId, ctx.courseId, ctx.userId],
    )
  ).rows;
  const objectives = (
    await conn.query<{ id: string; data: any }>(
      "SELECT id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind='objective'",
      [ctx.tenantId, ctx.courseId],
    )
  ).rows;
  return {
    completed: (
      await conn.query<{ data: any }>(
        "SELECT data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND kind='progress' AND data->>'completed'='true'",
        [ctx.tenantId, ctx.courseId, ctx.userId],
      )
    ).rows
      .map((r) => r.data.contentId)
      .filter(Boolean),
    concepts: graph.concepts.map((c) => ({
      ...c,
      status:
        mastery.find((s) =>
          objectives.some(
            (o) =>
              o.data.conceptId === c.id &&
              s.data.objectiveId === o.data.objectiveId,
          ),
        )?.data.status ?? "unassessed",
    })),
    content,
  };
}
export async function completeLearningContent(ctx: AuthContext, raw: unknown) {
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  await authorizeCourse(ctx, ctx.courseId, "tutor");
  const a = z.object({ contentId: z.string().uuid() }).parse(raw);
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    await tx.query(
      "SELECT user_id FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
      [ctx.tenantId, ctx.userId],
    );
    const content = (
      await tx.query<{ data: any }>(
        "SELECT data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND id=$4 AND kind='adaptive_content'",
        [ctx.tenantId, ctx.courseId, ctx.userId, a.contentId],
      )
    ).rows[0];
    if (!content) throw new AppError(404, "NOT_FOUND");
    await tx.query(
      "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,'progress',$3,$4,$5::jsonb) ON CONFLICT(tenant_id,scope,id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()",
      [
        ctx.tenantId,
        `content-progress:${a.contentId}`,
        ctx.courseId,
        ctx.userId,
        JSON.stringify({
          contentId: a.contentId,
          conceptId: content.data.conceptId,
          completed: true,
          at: new Date().toISOString(),
          masteryEvidence: false,
        }),
      ],
    );
    return { ok: true };
  });
}
export async function generateLearningContent(
  ctx: AuthContext,
  raw: unknown,
  gateway?: ModelGateway,
) {
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  await authorizeCourse(ctx, ctx.courseId, "tutor");
  const a = z.object({ conceptId: z.string().min(1).max(100) }).parse(raw);
  const graph = await publishedGraph(ctx),
    concept = graph.concepts.find((c) => c.id === a.conceptId);
  if (!concept) throw new AppError(404, "NOT_FOUND");
  const profile = await learnerProfile(ctx);
  const language = profile.preferences.lessonLanguage ?? ctx.locale;
  const question =
    language === "en"
      ? `Explain ${concept.label.en} `
      : `اشرح ${concept.label.ar || concept.label.en} `;
  const result = await tutor(
    ctx,
    tutorInput.parse({ question, language, mode: "explain" }),
    gateway,
  );
  if (result.disposition !== "answered" || !result.citations?.length)
    return result;
  // Store the specific authorized response, linked to its canonical tree concept and
  // exact evidence IDs. A chat is a help signal; it never awards mastery or a grade.
  const id = randomUUID();
  const data = {
    conceptId: concept.id,
    conceptIds: [concept.id],
    answer: result.answer,
    evidenceIds: result.citations.map((c) => c.id),
    citations: result.citations,
    profileVersion: profile.version,
    language,
    preferences: profile.preferences,
    createdAt: new Date().toISOString(),
  };
  await savePersonalContent(ctx, id, "adaptive_content", data, profile.version);
  return { id, ...data, disposition: "answered" };
}
