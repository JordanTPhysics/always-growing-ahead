import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import mysql, { type RowDataPacket } from "mysql2/promise";
import { databaseConnectionSettings } from "./config";
import {
  databaseNameCandidates,
  isDatabaseNameError,
  mysqlErrorCode,
  requestedDatabaseName,
} from "./database-name";

dotenv.config({ path: ".env.local" });
dotenv.config();

type MigrationRow = RowDataPacket & { name: string };

/** Last migration applied by hand before schema_migrations was kept in sync. */
const HAND_APPLIED_THROUGH = "025_push_subscription_tokens.sql";

/**
 * 007–025 were applied outside this runner, so they are missing from
 * schema_migrations and a re-run dies on the first duplicate column.
 * When the end state of that range is already present, record the files
 * and leave execution to anything newer.
 */
async function recordHandAppliedMigrations(
  conn: mysql.Connection,
  files: string[]
) {
  const [marker] = await conn.query<RowDataPacket[]>(
    `SELECT 1 AS ok
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'device_tokens'
       AND INDEX_NAME = 'device_tokens_token_hash'
     LIMIT 1`
  );
  if (marker.length === 0) return;

  const [rows] = await conn.query<MigrationRow[]>(
    "SELECT name FROM schema_migrations"
  );
  const recorded = new Set(rows.map((row) => row.name));
  const missing = files.filter(
    (file) => file <= HAND_APPLIED_THROUGH && !recorded.has(file)
  );
  if (missing.length === 0) return;

  console.log(
    `Recording ${missing.length} migration(s) through ${HAND_APPLIED_THROUGH} as already applied.`
  );
  for (const file of missing) {
    await conn.query("INSERT INTO schema_migrations (name) VALUES (?)", [
      file,
    ]);
    console.log(`record ${file}`);
  }
}

async function main() {
  const settings = databaseConnectionSettings();
  const host = settings.host || "127.0.0.1";
  const port = settings.port;
  const user = settings.user;
  const password = settings.password;
  const requested = requestedDatabaseName();
  const names = databaseNameCandidates(requested);
  const connection = {
    host,
    port,
    user,
    password,
    multipleStatements: true,
  };

  let conn: mysql.Connection | null = null;
  let openedName = requested;
  let lastError: unknown;
  for (const name of names) {
    try {
      conn = await mysql.createConnection({ ...connection, database: name });
      openedName = name;
      if (name !== requested) {
        console.log(
          `DB_NAME=${requested} could not be opened. Using schema ${name}.`
        );
      }
      break;
    } catch (err) {
      if (!isDatabaseNameError(err)) throw err;
      lastError = err;
    }
  }

  if (!conn) {
    const root = await mysql.createConnection(connection);
    try {
      await root.query(
        `CREATE DATABASE IF NOT EXISTS \`${requested}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
    } catch (err) {
      const code = mysqlErrorCode(err);
      if (
        code !== "ER_DBACCESS_DENIED_ERROR" &&
        code !== "ER_SPECIFIC_ACCESS_DENIED_ERROR"
      ) {
        throw err;
      }
      console.log(
        `skip  CREATE DATABASE (no privilege); expecting ${names.join(" or ")} to exist`
      );
      throw lastError;
    } finally {
      await root.end();
    }
    conn = await mysql.createConnection({
      ...connection,
      database: requested,
    });
    openedName = requested;
  }

  console.log(`Migrating schema ${openedName}.`);

  await conn.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const dir = path.join(process.cwd(), "lib", "db", "migrations");
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  await recordHandAppliedMigrations(conn, files);

  for (const file of files) {
    const [rows] = await conn.query<MigrationRow[]>(
      "SELECT name FROM schema_migrations WHERE name = ?",
      [file]
    );
    if (rows.length > 0) {
      console.log(`skip  ${file}`);
      continue;
    }

    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    console.log(`apply ${file}`);
    await conn.query(sql);
    await conn.query("INSERT INTO schema_migrations (name) VALUES (?)", [file]);
  }

  await conn.end();
  console.log("Migrations complete.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
