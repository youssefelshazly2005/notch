import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db, type Queryable } from "./db";
import {
  authorizeCourse,
  authorizeCourseInTransaction,
  type AuthContext,
} from "./auth";
import { AppError } from "./errors";
import { publishedGraph } from "./ai";
import { startAssessment, finishAssessment } from "./assessments";
import {
  auditAccount,
  consumeLoginLimit,
  accountInfo,
  verifyAccount,
  provisionAccounts,
} from "./accounts";

const id = z.string().min(1).max(100);
const text = z.string().trim().min(2).max(12000);
const kind = z.enum([
  "assignment",
  "assessment",
  "lab",
  "resource",
  "calendar",
  "announcement",
]);
const status = z.enum([
  "draft",
  "scheduled",
  "published",
  "closed",
  "archived",
]);
const actions = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start-assessment"), id }),
  z.object({ action: z.literal("finish-assessment"), id }),
  z.object({
    action: z.literal("save"),
    id: id.optional(),
    kind,
    title: z.string().trim().min(2).max(180),
    body: text,
    status,
    dueAt: z.string().datetime().optional(),
    publishAt: z.string().datetime().optional(),
    maxMarks: z.number().min(1).max(1000).default(100),
    conceptIds: z.array(id).max(100).default([]),
    itemIds: z.array(id).max(100).default([]),
    evidenceIds: z.array(id).max(100).default([]),
  }),
  z.object({ action: z.literal("duplicate"), id }),
  z.object({ action: z.literal("submit"), id, text, draft: z.boolean() }),
  z.object({
    action: z.literal("grade"),
    id,
    score: z.number().min(0).max(1000),
    feedback: text,
  }),
  z.object({
    action: z.literal("attendance"),
    id,
    studentId: id,
    present: z.boolean(),
  }),
  z.object({ action: z.literal("message"), studentId: id, body: text }),
  z.object({ action: z.literal("follow-up"), studentId: id, body: text }),
  z.object({ action: z.literal("read"), id }),
  z.object({
    action: z.literal("grant"),
    userId: id,
    courseId: id,
    active: z.boolean(),
    canReview: z.boolean(),
    canPublish: z.boolean(),
    currentPassword: z.string().max(128),
  }),
  z.object({
    action: z.literal("create-account"),
    email: z.string().email(),
    name: z.string().min(2).max(100),
    role: z.enum(["student", "instructor", "advisor"]),
    password: z.string().min(10).max(128),
    currentPassword: z.string().max(128),
  }),
]);
type Row = {
  id: string;
  kind: string;
  owner_id: string | null;
  data: Record<string, any>;
  created_at: string;
};
const prefix = (k: string) => `portal_${k}`;
async function audit(
  tx: Queryable,
  ctx: AuthContext,
  action: string,
  entity: string,
) {
  await auditAccount(tx, ctx, `portal.${action}`, entity);
}
async function put(
  tx: Queryable,
  ctx: AuthContext,
  id: string,
  kind: string,
  data: unknown,
  owner: string | null = null,
) {
  await tx.query(
    `INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data) VALUES($1,$2,$3,$4,$5,$6::jsonb)
   ON CONFLICT(tenant_id,scope,id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()`,
    [ctx.tenantId, id, prefix(kind), ctx.courseId, owner, JSON.stringify(data)],
  );
}
export async function portalData(ctx: AuthContext) {
  await authorizeCourse(ctx, ctx.courseId, "read");
  const conn = db.tenant(ctx.tenantId);
  const rows = (
    await conn.query<Row>(
      `SELECT id,kind,owner_id,data,created_at FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind LIKE 'portal_%'
   AND ($4::boolean OR owner_id=$3 OR data->>'by'=$3 OR (owner_id IS NULL AND (data->>'status' IN ('published','closed') OR (data->>'status'='scheduled' AND (data->>'publishAt')::timestamptz<=now())))) ORDER BY created_at DESC`,
      [ctx.tenantId, ctx.courseId, ctx.userId, ctx.role === "instructor"],
    )
  ).rows;
  const people =
    ctx.role !== "student"
      ? (
          await conn.query<{ id: string; name: any; role: string }>(
            `SELECT u.id,u.name,m.role FROM users u JOIN memberships m ON m.tenant_id=u.tenant_id AND m.user_id=u.id
 JOIN course_access a ON a.tenant_id=u.tenant_id AND a.user_id=u.id WHERE u.tenant_id=$1 AND a.course_id=$2 AND a.active AND m.active AND m.role='student' AND (NOT $3::boolean OR EXISTS(SELECT 1 FROM login_accounts l WHERE l.tenant_id=u.tenant_id AND l.user_id=u.id))`,
            [ctx.tenantId, ctx.courseId, process.env.ACCOUNT_LOGIN === "1"],
          )
        ).rows
      : [];
  const accounts =
    ctx.role === "advisor"
      ? (
          await conn.query(
            `SELECT u.id,u.name,m.role,a.email,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('courseId',c.course_id,'active',c.active,'canReview',c.can_review,'canPublish',c.can_publish)) FROM course_access c WHERE c.tenant_id=u.tenant_id AND c.user_id=u.id),'[]') AS courses
 FROM users u JOIN memberships m ON m.tenant_id=u.tenant_id AND m.user_id=u.id JOIN login_accounts a ON a.tenant_id=u.tenant_id AND a.user_id=u.id WHERE u.tenant_id=$1 AND m.active ORDER BY m.role,u.id`,
            [ctx.tenantId],
          )
        ).rows
      : [];
  const resources = (
    await conn.query(
      `SELECT v.id,v.title,v.source_key,v.role FROM material_versions v WHERE v.tenant_id=$1 AND v.course_id=$2 AND v.current_version AND v.status='published' AND v.rights->>'displayExcerpt'='true' AND EXISTS(SELECT 1 FROM evidence_chunks c WHERE c.tenant_id=v.tenant_id AND c.version_id=v.id AND c.status='approved')`,
      [ctx.tenantId, ctx.courseId],
    )
  ).rows;
  return {
    rows: rows.map((r) => ({ ...r, kind: r.kind.replace(/^portal_/, "") })),
    people,
    accounts,
    resources,
    concepts: (await publishedGraph(ctx)).concepts,
  };
}
export async function portalAction(
  ctx: AuthContext,
  raw: unknown,
): Promise<{
  ok: boolean;
  id?: string;
  items?: unknown[];
  completed?: boolean;
}> {
  const a = actions.parse(raw);
  await authorizeCourse(ctx, ctx.courseId, "read");
  if (a.action === "start-assessment") return startAssessment(ctx, a.id);
  if (a.action === "finish-assessment") return finishAssessment(ctx, a.id);
  if (a.action === "create-account" || a.action === "grant") {
    if (ctx.role !== "advisor") throw new AppError(403, "FORBIDDEN");
    const own = await accountInfo(ctx);
    if (!own.email) throw new AppError(403, "FORBIDDEN");
    await consumeLoginLimit(`account:${own.email}`);
    await verifyAccount(own.email, a.currentPassword);
    if (a.action === "create-account") {
      await provisionAccounts({
        tenantId: ctx.tenantId,
        courseIds: [],
        accounts: [
          { email: a.email, password: a.password, name: a.name, role: a.role },
        ],
      });
      await db
        .tenant(ctx.tenantId)
        .transaction((tx) => audit(tx, ctx, a.action, "account"));
      return { ok: true };
    }
    return db.tenant(ctx.tenantId).transaction(async (tx) => {
      const target = (
        await tx.query<{ role: string }>(
          "SELECT role FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND active FOR UPDATE",
          [ctx.tenantId, a.userId],
        )
      ).rows[0];
      const course = (
        await tx.query(
          "SELECT 1 FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind='course'",
          [ctx.tenantId, a.courseId],
        )
      ).rows[0];
      if (!target || !course) throw new AppError(404, "NOT_FOUND");
      if (target.role === "advisor") throw new AppError(400, "INVALID_INPUT"); // University-wide advisor access is not a per-course grant.
      await tx.query(
        `INSERT INTO course_access(tenant_id,user_id,course_id,access_role,active,can_review,can_publish) VALUES($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT(tenant_id,user_id,course_id) DO UPDATE SET active=EXCLUDED.active,can_review=EXCLUDED.can_review,can_publish=EXCLUDED.can_publish`,
        [
          ctx.tenantId,
          a.userId,
          a.courseId,
          target.role,
          a.active,
          target.role === "instructor" && a.canReview,
          target.role === "instructor" && a.canPublish,
        ],
      );
      await audit(tx, ctx, a.action, a.userId);
      return { ok: true };
    });
  }
  const staff = ctx.role === "instructor";
  if (["save", "duplicate", "grade", "attendance"].includes(a.action))
    await authorizeCourse(ctx, ctx.courseId, "write");
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    await tx.query(
      "SELECT user_id FROM memberships WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
      [ctx.tenantId, ctx.userId],
    );
    await authorizeCourseInTransaction(
      ctx,
      ctx.courseId,
      ["save", "duplicate", "grade", "attendance"].includes(a.action)
        ? "write"
        : "read",
      tx,
    );
    const get = async (id: string) => {
      const r = (
        await tx.query<Row>(
          "SELECT id,kind,owner_id,data,created_at FROM records WHERE tenant_id=$1 AND course_id=$2 AND id=$3 AND kind LIKE 'portal_%' FOR UPDATE",
          [ctx.tenantId, ctx.courseId, id],
        )
      ).rows[0];
      if (!r) throw new AppError(404, "NOT_FOUND");
      return r;
    };
    const student = async (id: string) => {
      const r = (
        await tx.query(
          "SELECT 1 FROM course_access a JOIN memberships m ON m.tenant_id=a.tenant_id AND m.user_id=a.user_id WHERE a.tenant_id=$1 AND a.course_id=$2 AND a.user_id=$3 AND a.active AND m.active AND m.role='student'",
          [ctx.tenantId, ctx.courseId, id],
        )
      ).rows[0];
      if (!r) throw new AppError(403, "FORBIDDEN");
    };
    if (a.action === "save") {
      let revision = 1;
      if (a.status === "scheduled" && !a.publishAt)
        throw new AppError(400, "INVALID_INPUT");
      if (a.id) {
        const old = await get(a.id);
        revision = Number(old.data.revision ?? 1) + 1;
        if (old.kind !== prefix(a.kind) || old.owner_id)
          throw new AppError(400, "INVALID_INPUT");
      }
      if (a.kind === "assessment" && a.itemIds.length === 0)
        throw new AppError(400, "INVALID_INPUT");
      if (a.itemIds.length) {
        const items = (
          await tx.query(
            "SELECT id FROM records WHERE tenant_id=$1 AND course_id=$2 AND kind='item' AND id=ANY($3::text[]) AND data->>'approved'='true'",
            [ctx.tenantId, ctx.courseId, a.itemIds],
          )
        ).rows;
        if (items.length !== new Set(a.itemIds).size)
          throw new AppError(400, "INVALID_INPUT");
      }
      if (a.conceptIds.length) {
        const ids = (
          await tx.query<{ id: string }>(
            "SELECT concept_id AS id FROM km_memberships WHERE tenant_id=$1 AND course_id=$2 AND concept_id=ANY($3::text[])",
            [ctx.tenantId, ctx.courseId, a.conceptIds],
          )
        ).rows;
        if (ids.length !== new Set(a.conceptIds).size)
          throw new AppError(400, "INVALID_INPUT");
      }
      if (a.evidenceIds.length) {
        const evidence = (
          await tx.query(
            "SELECT id FROM evidence_chunks WHERE tenant_id=$1 AND course_id=$2 AND status='approved' AND id=ANY($3::text[])",
            [ctx.tenantId, ctx.courseId, a.evidenceIds],
          )
        ).rows;
        if (evidence.length !== new Set(a.evidenceIds).size)
          throw new AppError(400, "INVALID_INPUT");
      }
      const recordId = a.id ?? randomUUID();
      await put(tx, ctx, recordId, a.kind, {
        ...a,
        action: undefined,
        id: undefined,
        author: ctx.userId,
        revision,
      });
      await audit(tx, ctx, a.action, recordId);
      return { ok: true, id: recordId };
    }
    if (a.action === "duplicate") {
      const old = await get(a.id);
      if (old.owner_id) throw new AppError(400, "INVALID_INPUT");
      const id = randomUUID();
      await put(tx, ctx, id, old.kind.replace(/^portal_/, ""), {
        ...old.data,
        title: `${old.data.title} (copy)`,
        status: "draft",
      });
      await audit(tx, ctx, a.action, id);
      return { ok: true, id };
    }
    if (a.action === "submit") {
      if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
      const assignment = await get(a.id);
      const open =
        assignment.data.status === "published" ||
        (assignment.data.status === "scheduled" &&
          new Date(assignment.data.publishAt) <= new Date());
      if (
        assignment.kind !== "portal_assignment" ||
        !open ||
        (assignment.data.dueAt && new Date(assignment.data.dueAt) < new Date())
      )
        throw new AppError(409, "COURSEWORK_CLOSED");
      const submissionId = `submission:${a.id}:${ctx.userId}`;
      const prior = (
        await tx.query<Row>(
          "SELECT data FROM records WHERE tenant_id=$1 AND course_id=$2 AND id=$3 FOR UPDATE",
          [ctx.tenantId, ctx.courseId, submissionId],
        )
      ).rows[0];
      if (prior?.data.status === "submitted" || prior?.data.status === "graded")
        throw new AppError(409, "COURSEWORK_CLOSED");
      await put(
        tx,
        ctx,
        submissionId,
        "submission",
        {
          assignmentId: a.id,
          text: a.text,
          status: a.draft ? "draft" : "submitted",
          submittedAt: a.draft ? null : new Date().toISOString(),
          assignmentRevision: assignment.data.revision ?? 1,
          assignmentSnapshot: {
            title: assignment.data.title,
            body: assignment.data.body,
            maxMarks: assignment.data.maxMarks,
            conceptIds: assignment.data.conceptIds,
            itemIds: assignment.data.itemIds,
          },
        },
        ctx.userId,
      );
      await audit(tx, ctx, a.action, submissionId);
      return { ok: true };
    }
    if (a.action === "grade") {
      const s = await get(a.id);
      if (s.kind !== "portal_submission" || s.data.status === "draft")
        throw new AppError(400, "INVALID_INPUT");
      const assignment = await get(s.data.assignmentId);
      const maxMarks =
        s.data.assignmentSnapshot?.maxMarks ?? assignment.data.maxMarks;
      if (a.score > maxMarks) throw new AppError(400, "INVALID_INPUT");
      await put(
        tx,
        ctx,
        s.id,
        "submission",
        {
          ...s.data,
          status: "graded",
          score: a.score,
          maxMarks,
          feedback: a.feedback,
          gradedBy: ctx.userId,
          gradedAt: new Date().toISOString(),
        },
        s.owner_id,
      );
      await audit(tx, ctx, a.action, s.id);
      return { ok: true };
    }
    if (a.action === "attendance") {
      await student(a.studentId);
      const session = await get(a.id);
      if (!["portal_calendar", "portal_lab"].includes(session.kind))
        throw new AppError(400, "INVALID_INPUT");
      const id = `attendance:${a.id}:${a.studentId}`;
      await put(
        tx,
        ctx,
        id,
        "attendance",
        { sessionId: a.id, present: a.present, by: ctx.userId },
        a.studentId,
      );
      await audit(tx, ctx, a.action, id);
      return { ok: true };
    }
    if (a.action === "message" || a.action === "follow-up") {
      if (ctx.role === "student") throw new AppError(403, "FORBIDDEN");
      await student(a.studentId);
      const id = randomUUID();
      await put(
        tx,
        ctx,
        id,
        a.action === "message" ? "message" : "followup",
        {
          body: a.body,
          by: ctx.userId,
          at: new Date().toISOString(),
          status: "unread",
        },
        a.studentId,
      );
      await audit(tx, ctx, a.action, id);
      return { ok: true };
    }
    if (a.action === "read") {
      const row = await get(a.id);
      if (row.owner_id !== ctx.userId || row.kind !== "portal_message")
        throw new AppError(403, "FORBIDDEN");
      await put(
        tx,
        ctx,
        row.id,
        "message",
        { ...row.data, status: "read" },
        ctx.userId,
      );
      return { ok: true };
    }
    throw new AppError(400, "INVALID_INPUT");
  });
}
