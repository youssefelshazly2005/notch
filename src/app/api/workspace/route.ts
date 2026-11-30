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
        await db
          .tenant(ctx.tenantId)
          .query(
            "SELECT 1 FROM course_access WHERE tenant_id=$1 AND user_id=$2 AND active LIMIT 1",
            [ctx.tenantId, ctx.userId],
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
