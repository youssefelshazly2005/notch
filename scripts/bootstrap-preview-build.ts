/** Initialize a new connected Preview database before its first deployment. */
export {};
if (process.env.VERCEL_ENV === "preview" && process.env.BOOTSTRAP_PREVIEW === "1") {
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
