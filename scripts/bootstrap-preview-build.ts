/** Initialize a new connected Preview database before its first deployment. */
export {};
// An explicit release switch applies additive migrations to the existing database.
// Never falls back to the integration's unpooled URL: Production has a stable data branch.
if (process.env.RUN_ACCOUNT_MIGRATIONS === "1") {
  const { migrateDatabase } = await import("../src/server/migrate");
  const { db } = await import("../src/server/db");
  try {
    const applied = await migrateDatabase();
    if (process.env.INITIAL_ACCOUNT_SETUP) {
      const { z } = await import("zod");
      const { hashCode } = await import("../src/server/auth");
      const { provisionAccounts } = await import("../src/server/accounts");
      const setup = z
        .object({
          workspaceCode: z.string().min(16),
          accounts: z
            .array(
              z.object({
                email: z.string().email(),
                password: z.string().min(10).max(128),
                name: z.string().min(2),
                role: z.enum(["student", "instructor", "advisor"]),
              }),
            )
            .length(3),
        })
        .parse(JSON.parse(process.env.INITIAL_ACCOUNT_SETUP));
      const row = (
        await db.query<{ tenant_id: string }>(
          "SELECT tenant_id FROM demo_workspaces WHERE code_hash=$1",
          [hashCode(setup.workspaceCode)],
        )
      ).rows[0];
      if (!row)
        throw new Error(
          "Account release requires the existing knowledge workspace",
        );
      await provisionAccounts({
        tenantId: row.tenant_id,
        accounts: setup.accounts,
      });
    }
    console.log(
      `Account schema ready; ${applied.length} additive migrations applied. Existing course data preserved.`,
    );
  } catch {
    // Never print a provision payload or a database error containing credentials.
    throw new Error(
      "Account release setup failed. Check the private release configuration.",
    );
  } finally {
    await db.close();
  }
}
if (
  process.env.VERCEL_ENV === "preview" &&
  process.env.BOOTSTRAP_PREVIEW === "1" &&
  process.env.RUN_ACCOUNT_MIGRATIONS !== "1"
) {
  const connection =
    process.env.DATABASE_URL_UNPOOLED || process.env.POSTGRES_URL_NON_POOLING;
  if (!connection) throw new Error("Preview migration connection is missing");
  process.env.DATABASE_URL = connection;
  const { migrateDatabase } = await import("../src/server/migrate");
  const { db } = await import("../src/server/db");
  try {
    const applied = await migrateDatabase();
    console.log(`Preview database ready; applied ${applied.length} migrations`);
  } finally {
    await db.close();
  }
}
