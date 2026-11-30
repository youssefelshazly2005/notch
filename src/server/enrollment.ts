import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "./db";
import { type AuthContext } from "./auth";
import { AppError } from "./errors";

const selection = z.object({
  courseIds: z.array(z.string().min(1).max(40)).min(1).max(30),
});
const markerId = (userId: string) => `student_course_selection:${userId}`;
// These published courses exercise reverse-order and cross-major graph behavior.
// Keep their data for instructors, but do not offer them as real student subjects.
const INTERNAL_TEST_COURSES = new Set(["AI-REV", "ML-REV", "MATH-X"]);

/** Course names are public to members of this university; materials remain access-controlled. */
export async function enrollmentOptions(ctx: AuthContext) {
  if (ctx.role !== "student") throw new AppError(403, "FORBIDDEN");
  const conn = db.tenant(ctx.tenantId);
  const [courses, marker] = await Promise.all([
    conn.query<{
      id: string;
      course_id: string;
      data: {
        code?: string;
        title?: { ar: string; en: string };
        majorId?: string;
        studentVisible?: boolean;
      };
      active: boolean | null;
    }>(
      `SELECT r.id,r.course_id,r.data,a.active FROM records r
       LEFT JOIN course_access a ON a.tenant_id=r.tenant_id AND a.course_id=r.course_id AND a.user_id=$2
       WHERE r.tenant_id=$1 AND r.kind='course' AND r.course_id IS NOT NULL
       AND COALESCE(r.data->>'studentVisible','true')='true'
       AND (a.active IS NULL OR a.active=true)
       ORDER BY r.created_at,r.id`,
      [ctx.tenantId, ctx.userId],
    ),
    conn.query<{ data: { courses?: string[] } }>(
      "SELECT data FROM records WHERE tenant_id=$1 AND course_id IS NULL AND owner_id=$2 AND id=$3 AND kind='student_course_selection'",
      [ctx.tenantId, ctx.userId, markerId(ctx.userId)],
    ),
  ]);
  return {
    courses: courses.rows
      .filter((r) => !INTERNAL_TEST_COURSES.has(r.course_id))
      .map((r) => ({
        id: r.course_id,
        code: r.data.code ?? r.course_id,
        title: r.data.title ?? { ar: r.course_id, en: r.course_id },
      })),
    selectedCourseIds: marker.rows[0]?.data.courses ?? [],
    completed: Boolean(marker.rows[0]),
  };
}

/** Select study courses without deleting earlier progress or overriding advisor revocations. */
export async function selectEnrollment(ctx: AuthContext, raw: unknown) {
  if (ctx.role !== "student" || process.env.ACCOUNT_LOGIN !== "1")
    throw new AppError(403, "FORBIDDEN");
  const { courseIds } = selection.parse(raw);
  const chosen = [...new Set(courseIds)];
  if (chosen.length !== courseIds.length)
    throw new AppError(400, "INVALID_INPUT");
  if (chosen.some((id) => INTERNAL_TEST_COURSES.has(id)))
    throw new AppError(403, "COURSE_FORBIDDEN");
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    const membership = await tx.query(
      "SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND role='student' AND active FOR UPDATE",
      [ctx.tenantId, ctx.userId],
    );
    if (!membership.rows.length) throw new AppError(403, "FORBIDDEN");
    const allowed = await tx.query<{
      course_id: string;
      active: boolean | null;
    }>(
      `SELECT r.course_id,a.active FROM records r
       LEFT JOIN course_access a ON a.tenant_id=r.tenant_id AND a.course_id=r.course_id AND a.user_id=$2
       WHERE r.tenant_id=$1 AND r.kind='course' AND r.course_id=ANY($3::text[])
       AND COALESCE(r.data->>'studentVisible','true')='true'`,
      [ctx.tenantId, ctx.userId, chosen],
    );
    if (
      allowed.rows.length !== chosen.length ||
      allowed.rows.some((r) => r.active === false)
    )
      throw new AppError(403, "COURSE_FORBIDDEN");
    await tx.query(
      `INSERT INTO course_access(tenant_id,user_id,course_id,access_role)
       SELECT $1,$2,unnest($3::text[]),'student'
       ON CONFLICT(tenant_id,user_id,course_id) DO NOTHING`,
      [ctx.tenantId, ctx.userId, chosen],
    );
    await tx.query(
      `INSERT INTO records(tenant_id,id,kind,course_id,owner_id,data)
       VALUES($1,$2,'student_course_selection',NULL,$3,$4::jsonb)
       ON CONFLICT(tenant_id,scope,id) DO UPDATE SET data=EXCLUDED.data,updated_at=now()`,
      [
        ctx.tenantId,
        markerId(ctx.userId),
        ctx.userId,
        JSON.stringify({
          courses: chosen,
          selectedAt: new Date().toISOString(),
        }),
      ],
    );
    await tx.query(
      "INSERT INTO audit_events(tenant_id,id,actor_id,action,entity_id) VALUES($1,$2,$3,'student.courses_selected',$3)",
      [ctx.tenantId, randomUUID(), ctx.userId],
    );
    return { ok: true, courseIds: chosen };
  });
}
