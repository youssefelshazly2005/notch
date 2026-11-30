import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, type Queryable } from "./db";
import { authorizeCourseInTransaction, type AuthContext } from "./auth";
import { AppError } from "./errors";

export const preferencesSchema = z.object({
  goal: z.enum(["understand", "exam", "apply", "explore"]),
  presentation: z.enum([
    "short",
    "detailed",
    "steps",
    "example",
    "analogy",
    "real-world",
  ]),
  pace: z.enum(["short-sessions", "deep-focus", "flexible"]),
  help: z.enum(["hints", "guided", "example"]),
  lessonLanguage: z.enum(["ar", "en", "mixed"]),
  uiLanguage: z.enum(["ar", "en"]),
});
export type LearnerPreferences = z.infer<typeof preferencesSchema>;
export async function savePersonalContent(
  ctx: AuthContext,
  id: string,
  kind: "tutor_memory" | "adaptive_content",
  data: unknown,
  version?: number,
) {
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    await tx.query(
      "SELECT user_id FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
      [ctx.tenantId, ctx.userId],
    );
    if (
      version !== undefined &&
      (await learnerProfile(ctx, tx)).version !== version
    )
      throw new AppError(409, "LEARNING_RESET");
    await authorizeCourseInTransaction(ctx, ctx.courseId, "tutor", tx);
    await tx.query(
      "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,$3,$4,$5,$6::jsonb)",
      [ctx.tenantId, id, kind, ctx.courseId, ctx.userId, JSON.stringify(data)],
    );
  });
}
export async function learnerProfile(
  ctx: AuthContext,
  sql: Queryable = db.tenant(ctx.tenantId),
) {
  const p = (
    await sql.query<{
      preferences: Partial<LearnerPreferences>;
      version: number;
      onboarded_at: string | null;
    }>(
      "SELECT preferences,version,onboarded_at FROM learner_profiles WHERE tenant_id=$1 AND user_id=$2",
      [ctx.tenantId, ctx.userId],
    )
  ).rows[0];
  const selected = (
    await sql.query<{ data: { courses?: string[] } }>(
      "SELECT data FROM records WHERE tenant_id=$1 AND course_id IS NULL AND owner_id=$2 AND id=$3 AND kind='student_course_selection'",
      [ctx.tenantId, ctx.userId, `student_course_selection:${ctx.userId}`],
    )
  ).rows[0];
  return {
    preferences: p?.preferences ?? {},
    version: p?.version ?? 1,
    onboarded: !!p?.onboarded_at,
    coursesSelected: Boolean(selected),
    selectedCourseIds: selected?.data.courses ?? [],
  };
}
export async function saveLearnerProfile(ctx: AuthContext, raw: unknown) {
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  const p = preferencesSchema.parse(raw);
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    await tx.query(
      "SELECT user_id FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
      [ctx.tenantId, ctx.userId],
    );
    await tx.query(
      `INSERT INTO learner_profiles(tenant_id,user_id,preferences,onboarded_at) VALUES($1,$2,$3::jsonb,now())
      ON CONFLICT(tenant_id,user_id) DO UPDATE SET preferences=EXCLUDED.preferences,onboarded_at=now(),updated_at=now()`,
      [ctx.tenantId, ctx.userId, JSON.stringify(p)],
    );
    // Existing practice and content renderers consume preferences at course scope.
    await tx.query(
      `INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data)
      SELECT tenant_id,'preferences:'||$2,'preferences',course_id,$2,$3::jsonb FROM course_access WHERE tenant_id=$1 AND user_id=$2 AND active
      ON CONFLICT(tenant_id,scope,id) DO UPDATE SET data=records.data||EXCLUDED.data,updated_at=now()`,
      [ctx.tenantId, ctx.userId, JSON.stringify(p)],
    );
    return { ok: true };
  });
}
// Explicit allowlist: never delete uploads, course definitions, knowledge, grades,
// submissions, attendance, account credentials, or another person's learning records.
export const resetKinds = [
  "portal_assessment_run",
  "attempt",
  "delivery",
  "state",
  "recommendation",
  "event",
  "review",
  "diagnosis",
  "help_request",
  "tutor_memory",
  "memory_audit",
  "mock_result",
  "posttest_result",
  "nudge",
  "progress",
  "preferences",
  "survey",
  "content_gap",
  "override",
  "flag_clear",
  "adaptive_content",
];
export async function resetLearner(ctx: AuthContext, raw: unknown) {
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  z.object({ confirm: z.literal("RESET") }).parse(raw);
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    await tx.query(
      "SELECT user_id FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
      [ctx.tenantId, ctx.userId],
    );
    const exams = (
      await tx.query(
        "SELECT 1 FROM exam_sessions WHERE tenant_id=$1 AND user_id=$2 AND status='active' AND protected",
        [ctx.tenantId, ctx.userId],
      )
    ).rows;
    if (exams.length) throw new AppError(403, "EXAM_PROTECTED");
    await tx.query(
      `INSERT INTO learner_profiles(tenant_id,user_id,version,reset_at) VALUES($1,$2,2,now())
      ON CONFLICT(tenant_id,user_id) DO UPDATE SET preferences='{}',onboarded_at=NULL,version=learner_profiles.version+1,reset_at=now(),updated_at=now()`,
      [ctx.tenantId, ctx.userId],
    );
    const deleted = (
      await tx.query(
        "DELETE FROM records WHERE tenant_id=$1 AND owner_id=$2 AND kind=ANY($3::text[]) RETURNING id",
        [ctx.tenantId, ctx.userId, resetKinds],
      )
    ).rows.length;
    await tx.query(
      "INSERT INTO audit_events(tenant_id,id,actor_id,action,entity_id,data) VALUES($1,$2,$3,'learner.reset',$3,$4::jsonb)",
      [
        ctx.tenantId,
        randomUUID(),
        ctx.userId,
        JSON.stringify({
          deleted,
          preserves: "courses,files,graph,official coursework",
        }),
      ],
    );
    return { ok: true, deleted };
  });
}
