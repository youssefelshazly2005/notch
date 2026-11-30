import { randomUUID } from "node:crypto";
import { db, type Queryable } from "./db";
import { authorizeCourseInTransaction, type AuthContext } from "./auth";
import { AppError } from "./errors";
import { publicItem } from "./learning";
type Row = {
  id: string;
  kind: string;
  owner_id: string | null;
  data: Record<string, any>;
};
async function assessment(tx: Queryable, ctx: AuthContext, id: string) {
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  await tx.query(
    "SELECT user_id FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
    [ctx.tenantId, ctx.userId],
  );
  await authorizeCourseInTransaction(ctx, ctx.courseId, "practice", tx);
  const a = (
    await tx.query<Row>(
      "SELECT id,kind,owner_id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND id=$3 AND kind='portal_assessment' FOR UPDATE",
      [ctx.tenantId, ctx.courseId, id],
    )
  ).rows[0];
  if (!a) throw new AppError(404, "NOT_FOUND");
  if (
    !(
      a.data.status === "published" ||
      (a.data.status === "scheduled" &&
        new Date(a.data.publishAt) <= new Date())
    ) ||
    (a.data.dueAt && new Date(a.data.dueAt) < new Date())
  )
    throw new AppError(409, "COURSEWORK_CLOSED");
  return a;
}
export async function startAssessment(ctx: AuthContext, id: string) {
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    const a = await assessment(tx, ctx, id),
      runId = `assessment:${id}:${ctx.userId}`;
    const submitted = (
      await tx.query(
        "SELECT 1 FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND kind='portal_submission' AND data->>'assignmentId'=$4 AND data->>'status'<>'draft'",
        [ctx.tenantId, ctx.courseId, ctx.userId, id],
      )
    ).rows;
    if (submitted.length) throw new AppError(409, "COURSEWORK_CLOSED");
    const prior = (
      await tx.query<Row>(
        "SELECT id,kind,owner_id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND id=$4 AND kind='portal_assessment_run'",
        [ctx.tenantId, ctx.courseId, ctx.userId, runId],
      )
    ).rows[0];
    const itemIds = prior?.data.itemIds ?? a.data.itemIds ?? [];
    const rows = (
      await tx.query<Row>(
        "SELECT id,kind,owner_id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind='item' AND id=ANY($3::text[]) AND data->>'approved'='true' AND COALESCE(data->>'protected','false')='false'",
        [ctx.tenantId, ctx.courseId, itemIds],
      )
    ).rows;
    if (!rows.length || rows.length !== itemIds.length)
      throw new AppError(400, "INVALID_INPUT");
    const deliveries: Record<string, string> = prior?.data.deliveries ?? {};
    if (!prior) {
      for (const item of rows) {
        const deliveryId = `delivery:${randomUUID()}`;
        deliveries[item.id] = deliveryId;
        await tx.query(
          "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,'delivery',$3,$4,$5::jsonb)",
          [
            ctx.tenantId,
            deliveryId,
            ctx.courseId,
            ctx.userId,
            JSON.stringify({
              itemId: item.id,
              version: item.data.version,
              familyId: item.data.familyId,
              objectiveId: item.data.objectiveId,
              assisted: false,
              at: new Date().toISOString(),
              assessmentId: id,
            }),
          ],
        );
      }
      await tx.query(
        "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,'portal_assessment_run',$3,$4,$5::jsonb)",
        [
          ctx.tenantId,
          runId,
          ctx.courseId,
          ctx.userId,
          JSON.stringify({
            assessmentId: id,
            itemIds,
            deliveries,
            snapshot: a.data,
            startedAt: new Date().toISOString(),
          }),
        ],
      );
    }
    const attempts = (
      await tx.query<Row>(
        "SELECT id,kind,owner_id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND kind='attempt' AND data->>'deliveryId'=ANY($4::text[])",
        [ctx.tenantId, ctx.courseId, ctx.userId, Object.values(deliveries)],
      )
    ).rows;
    return {
      ok: true,
      id: runId,
      items: rows.map((r) => ({
        deliveryId: deliveries[r.id],
        item: publicItem({
          id: r.id,
          kind: r.kind,
          ownerId: r.owner_id,
          data: r.data,
        }),
        attempt:
          attempts.find((a) => a.data.deliveryId === deliveries[r.id])?.data
            .result ?? null,
      })),
    };
  });
}
export async function finishAssessment(ctx: AuthContext, id: string) {
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    const a = await assessment(tx, ctx, id);
    const run = (
      await tx.query<Row>(
        "SELECT id,kind,owner_id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND id=$4 AND kind='portal_assessment_run'",
        [
          ctx.tenantId,
          ctx.courseId,
          ctx.userId,
          `assessment:${id}:${ctx.userId}`,
        ],
      )
    ).rows[0];
    if (!run) throw new AppError(400, "INVALID_INPUT");
    const deliveryIds = Object.values(run.data.deliveries);
    const attempts = (
      await tx.query<Row>(
        "SELECT id,kind,owner_id,data FROM records WHERE tenant_id=$1 AND course_id=$2 AND owner_id=$3 AND kind='attempt' AND data->>'deliveryId'=ANY($4::text[])",
        [ctx.tenantId, ctx.courseId, ctx.userId, deliveryIds],
      )
    ).rows;
    if (attempts.length !== deliveryIds.length)
      throw new AppError(400, "INVALID_INPUT");
    const pending = attempts.some(
      (a) => a.data.moderation === "pending" || a.data.correct === null,
    );
    const correct = attempts.filter((a) => a.data.correct === true).length;
    const snapshot = run.data.snapshot ?? a.data;
    const result = {
      assignmentId: id,
      assignmentSnapshot: snapshot,
      text:
        ctx.locale === "ar"
          ? `تم تسجيل ${attempts.length} إجابة. ${pending ? "في انتظار مراجعة المدرّس." : `${correct} إجابة صحيحة.`}`
          : `${attempts.length} responses recorded. ${pending ? "Instructor review required." : `${correct} correct.`}`,
      status: pending ? "submitted" : "graded",
      submittedAt: new Date().toISOString(),
      attemptIds: attempts.map((a) => a.id),
      maxMarks: snapshot.maxMarks,
      ...(!pending
        ? {
            score:
              Math.round(
                (correct / attempts.length) * snapshot.maxMarks * 100,
              ) / 100,
            feedback:
              ctx.locale === "ar"
                ? "تم التصحيح وفق الإجابات المعتمدة. إتقان المفهوم بيتحسب بشكل منفصل من أدلة التدريب المستقلة."
                : "Scored from the approved answer keys. Concept mastery is calculated separately from independent question families.",
          }
        : {}),
    };
    await tx.query(
      "INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,'portal_submission',$3,$4,$5::jsonb) ON CONFLICT(tenant_id,scope,id) DO NOTHING",
      [
        ctx.tenantId,
        `submission:${id}:${ctx.userId}`,
        ctx.courseId,
        ctx.userId,
        JSON.stringify(result),
      ],
    );
    return { ok: true, completed: true };
  });
}
