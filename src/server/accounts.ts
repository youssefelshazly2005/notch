import { randomUUID } from "node:crypto";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { z } from "zod";
import { db, type Queryable } from "./db";
import { AppError, checkOrigin, readJson } from "./errors";
import { createSession, hashCode, type AuthContext, type Role } from "./auth";

export const emailSchema = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
const passwordSchema = z.string().min(10).max(128);
export const accountsEnabled = () => process.env.ACCOUNT_LOGIN === "1";
// Keep the existing revocable server-side sessions and CSRF checks. Password encoding
// and constant-time verification use Better Auth's maintained scrypt implementation.
export async function consumeLoginLimit(key: string, maximum = 6) {
  const row = (
    await db.query<{ attempts: number }>(
      `INSERT INTO login_limits(bucket,attempts) VALUES($1,1)
    ON CONFLICT(bucket) DO UPDATE SET
    attempts=CASE WHEN login_limits.window_start<now()-interval '15 minutes' THEN 1 ELSE login_limits.attempts+1 END,
    window_start=CASE WHEN login_limits.window_start<now()-interval '15 minutes' THEN now() ELSE login_limits.window_start END RETURNING attempts`,
      [hashCode(key)],
    )
  ).rows[0];
  if (row.attempts > maximum) throw new AppError(429, "RATE_LIMITED");
}
let dummy: Promise<string> | undefined;
export async function verifyAccount(email: string, password: string) {
  const a = (
    await db.query<{
      tenant_id: string;
      user_id: string;
      password_hash: string;
    }>(
      "SELECT tenant_id,user_id,password_hash FROM login_accounts WHERE email=$1",
      [email.toLowerCase()],
    )
  ).rows[0];
  dummy ??= hashPassword(randomUUID());
  const valid = await verifyPassword({
    hash: a?.password_hash ?? (await dummy),
    password,
  });
  if (!a || !valid) throw new AppError(401, "INVALID_CREDENTIALS");
  const active = (
    await db
      .tenant(a.tenant_id)
      .query(
        "SELECT 1 FROM memberships WHERE tenant_id=$1 AND user_id=$2 AND active",
        [a.tenant_id, a.user_id],
      )
  ).rows.length;
  if (!active) throw new AppError(401, "INVALID_CREDENTIALS");
  return a;
}
export async function signIn(request: Request) {
  checkOrigin(request);
  if (!accountsEnabled()) throw new AppError(403, "FORBIDDEN");
  const input = z
    .object({ email: emailSchema, password: z.string().min(1).max(128) })
    .parse(await readJson(request, 4096));
  await consumeLoginLimit(`account:${input.email}`);
  // Vercel overwrites x-vercel-forwarded-for, unlike caller-controlled forwarding headers.
  const ip = process.env.VERCEL
    ? request.headers.get("x-vercel-forwarded-for")
    : "local";
  if (ip) await consumeLoginLimit(`network:${ip}`, 80);
  const account = await verifyAccount(input.email, input.password);
  const token = await createSession(
    account.tenant_id,
    account.user_id,
    "password",
  );
  return { token };
}
export async function auditAccount(
  tx: Queryable,
  ctx: AuthContext,
  action: string,
  entity: string,
) {
  await tx.query(
    "INSERT INTO audit_events(tenant_id,id,actor_id,action,entity_id) VALUES($1,$2,$3,$4,$5)",
    [ctx.tenantId, randomUUID(), ctx.userId, action, entity],
  );
}
export async function accountInfo(ctx: AuthContext) {
  const a = (
    await db.query<{ email: string }>(
      "SELECT email FROM login_accounts WHERE tenant_id=$1 AND user_id=$2",
      [ctx.tenantId, ctx.userId],
    )
  ).rows[0];
  return { email: a?.email ?? null, name: ctx.name, role: ctx.role };
}
export async function updateAccount(ctx: AuthContext, raw: unknown) {
  const a = z
    .object({
      name: z.string().trim().min(2).max(100),
      email: emailSchema,
      currentPassword: z.string().max(128),
      newPassword: passwordSchema.optional(),
    })
    .parse(raw);
  const current = await accountInfo(ctx);
  if (!current.email) throw new AppError(403, "FORBIDDEN");
  await consumeLoginLimit(`account:${current.email}`);
  const verified = await verifyAccount(current.email, a.currentPassword);
  const passwordHash = a.newPassword ? await hashPassword(a.newPassword) : null;
  return db.tenant(ctx.tenantId).transaction(async (tx) => {
    const locked = (
      await tx.query<{ password_hash: string }>(
        "SELECT password_hash FROM login_accounts WHERE tenant_id=$1 AND user_id=$2 FOR UPDATE",
        [ctx.tenantId, ctx.userId],
      )
    ).rows[0];
    if (!locked || locked.password_hash !== verified.password_hash)
      throw new AppError(401, "INVALID_CREDENTIALS");
    const other = (
      await tx.query(
        "SELECT 1 FROM login_accounts WHERE email=$1 AND NOT(tenant_id=$2 AND user_id=$3)",
        [a.email, ctx.tenantId, ctx.userId],
      )
    ).rows;
    if (other.length) throw new AppError(409, "ACCOUNT_CONFLICT");
    await tx.query(
      "UPDATE login_accounts SET email=$3,password_hash=COALESCE($4,password_hash),updated_at=now() WHERE tenant_id=$1 AND user_id=$2",
      [ctx.tenantId, ctx.userId, a.email, passwordHash],
    );
    await tx.query(
      "UPDATE users SET name=$3::jsonb WHERE tenant_id=$1 AND id=$2",
      [ctx.tenantId, ctx.userId, JSON.stringify({ ar: a.name, en: a.name })],
    );
    // Credentials change revokes every session, including this one.
    await tx.query(
      "UPDATE auth_sessions SET revoked_at=now() WHERE tenant_id=$1 AND user_id=$2",
      [ctx.tenantId, ctx.userId],
    );
    await auditAccount(tx, ctx, "account.changed", ctx.userId);
    return { ok: true, signInAgain: true };
  });
}
export const provisionInput = z.object({
  tenantId: z.string().min(1),
  courseIds: z.array(z.string().min(1)).optional(),
  accounts: z
    .array(
      z.object({
        email: emailSchema,
        password: passwordSchema,
        role: z.enum(["student", "instructor", "advisor"]),
        name: z.string().min(2).max(100),
      }),
    )
    .min(1)
    .max(100),
});
/** Trusted operator only. No HTTP provisioning endpoint and no secrets in migration files. */
export async function provisionAccounts(raw: unknown) {
  const { tenantId, accounts, courseIds } = provisionInput.parse(raw);
  for (const a of accounts) {
    const existing = (
      await db.query<{ tenant_id: string }>(
        "SELECT tenant_id FROM login_accounts WHERE email=$1",
        [a.email],
      )
    ).rows[0];
    if (existing) {
      if (existing.tenant_id !== tenantId)
        throw new AppError(409, "ACCOUNT_CONFLICT");
      continue; // Redeploys never replace changed passwords or reset profiles.
    }
    const id = randomUUID(),
      passwordHash = await hashPassword(a.password);
    await db.tenant(tenantId).transaction(async (tx) => {
      await tx.query(
        "INSERT INTO users(tenant_id,id,name) VALUES($1,$2,$3::jsonb)",
        [tenantId, id, JSON.stringify({ ar: a.name, en: a.name })],
      );
      await tx.query(
        "INSERT INTO memberships(tenant_id,user_id,role) VALUES($1,$2,$3)",
        [tenantId, id, a.role],
      );
      await tx.query(
        `INSERT INTO course_access(tenant_id,user_id,course_id,access_role,can_review,can_publish)
        SELECT DISTINCT tenant_id,$2,course_id,$3,$4::boolean,$4::boolean FROM records WHERE tenant_id=$1 AND kind='course' AND course_id IS NOT NULL AND ($5::text[] IS NULL OR course_id=ANY($5))`,
        [
          tenantId,
          id,
          a.role,
          a.role === "instructor",
          a.role === "advisor" ? null : (courseIds ?? null),
        ],
      );
      await tx.query(
        "INSERT INTO login_accounts(email,tenant_id,user_id,password_hash) VALUES($1,$2,$3,$4)",
        [a.email, tenantId, id, passwordHash],
      );
    });
  }
  await db.tenant(tenantId).query(
    `INSERT INTO advisor_assignments(tenant_id,advisor_id,student_id)
    SELECT a.tenant_id,a.user_id,s.user_id FROM login_accounts a JOIN memberships am ON am.tenant_id=a.tenant_id AND am.user_id=a.user_id
    JOIN memberships s ON s.tenant_id=a.tenant_id AND s.role='student' AND s.active JOIN login_accounts sa ON sa.tenant_id=s.tenant_id AND sa.user_id=s.user_id WHERE a.tenant_id=$1 AND am.role='advisor'
    ON CONFLICT DO NOTHING`,
    [tenantId],
  );
}
