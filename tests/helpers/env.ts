import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();

const databaseName = (process.env.TEST_DB_NAME ?? "AGA_test").trim() || "AGA_test";

if (!/test/i.test(databaseName) || !/^[A-Za-z0-9_]+$/.test(databaseName)) {
  throw new Error(
    `Refusing to run tests against database "${databaseName}". Use a name that contains "test".`
  );
}

process.env.DB_NAME = databaseName;
process.env.DB_LOCAL = "1";
process.env.SMTP_HOST = "";
process.env.SMTP_USER = "";
process.env.SMTP_PASSWORD = "";

/** Deletes rows left behind when a previous run was killed. */
export async function sweepTestUsers(): Promise<void> {
  const { pool } = await import("@/lib/db/pool");
  try {
    await pool.execute(
      "DELETE FROM users WHERE email LIKE 'itest+%@example.test'"
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not reach ${databaseName}. Apply migrations with DB_NAME=${databaseName} npm run db:migrate. ${message}`
    );
  }
}
