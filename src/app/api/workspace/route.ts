import { requireAuth } from "@/server/auth";
import { workspace } from "@/server/learning";
import { db } from "@/server/db";
import { learnerProfile } from "@/server/learner-profile";
import { errorResponse, localeFrom } from "@/server/errors";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  try {
    const ctx = await requireAuth(request);
    if (process.env.ACCOUNT_LOGIN === "1") {
      const assigned = (
        await db.tenant(ctx.tenantId).query(
          `SELECT 1 FROM course_access c WHERE c.tenant_id=$1 AND c.user_id=$2 AND c.active
             AND (NOT $3::boolean OR NOT EXISTS(SELECT 1 FROM records r WHERE r.tenant_id=c.tenant_id AND r.owner_id=c.user_id AND r.course_id IS NULL AND r.id='student_course_selection:'||c.user_id)
             OR EXISTS(SELECT 1 FROM records r WHERE r.tenant_id=c.tenant_id AND r.owner_id=c.user_id AND r.course_id IS NULL AND r.id='student_course_selection:'||c.user_id AND (r.data->'courses') ? c.course_id)) LIMIT 1`,
          [ctx.tenantId, ctx.userId, ctx.role === "student"],
        )
      ).rows;
      if (!assigned.length)
        return Response.json(
          {
            emptyWorkspace: true,
            user: { id: ctx.userId, role: ctx.role, name: ctx.name },
            learnerProfile:
              ctx.role === "student" ? await learnerProfile(ctx) : null,
          },
          { headers: { "Cache-Control": "no-store" } },
        );
    }
    return Response.json(await workspace(ctx), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error, localeFrom(request));
  }
}
