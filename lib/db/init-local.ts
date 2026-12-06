import dotenv from "dotenv";
import mysql from "mysql2/promise";
import {
  databaseConnectionSettings,
  isLocalDatabaseEnabled,
} from "./config";
import { mysqlErrorCode, requestedDatabaseName } from "./database-name";

dotenv.config({ path: ".env.local" });
dotenv.config();

function sqlLiteral(value: string): string {
  return `'${value.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`;
}

function account(user: string, host: string): string {
  return `${sqlLiteral(user)}@${sqlLiteral(host)}`;
}

async function connectAsRoot(
  port: number,
  user: string,
  password: string
): Promise<mysql.Connection> {
  let lastError: unknown;
  for (const host of ["127.0.0.1", "localhost"]) {
    try {
      return await mysql.createConnection({
        host,
        port,
        user,
        password,
      });
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

async function main() {
  if (!isLocalDatabaseEnabled()) {
    throw new Error(
      "Refusing to initialize. Set DB_LOCAL=1 in .env.local. This script only prepares MySQL on this machine."
    );
  }

  const rootPassword = (process.env.MYSQL_ROOT_PASSWORD ?? "").trim();
  if (!rootPassword) {
    throw new Error(
      "Set MYSQL_ROOT_PASSWORD in .env.local to the root password from the MySQL installer, then re-run npm run db:init-local."
    );
  }

  const app = databaseConnectionSettings();
  const database = requestedDatabaseName();
  const appUser = app.user;
  if (!/^[A-Za-z0-9_]+$/.test(appUser)) {
    throw new Error(
      "DB_USER must contain only letters, numbers, and underscores"
    );
  }
  if (!app.password) {
    throw new Error("Set DB_PASSWORD in .env.local for the local app user.");
  }

  const rootUser = (process.env.MYSQL_ROOT_USER ?? "root").trim() || "root";
  const conn = await connectAsRoot(app.port, rootUser, rootPassword);

  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
    );

    for (const host of ["127.0.0.1", "localhost"]) {
      const login = account(appUser, host);
      const password = sqlLiteral(app.password);
      try {
        await conn.query(
          `CREATE USER IF NOT EXISTS ${login} IDENTIFIED BY ${password}`
        );
        await conn.query(`ALTER USER ${login} IDENTIFIED BY ${password}`);
        await conn.query(
          `GRANT ALL PRIVILEGES ON \`${database}\`.* TO ${login}`
        );
      } catch (err) {
        const code = mysqlErrorCode(err) ?? "unknown error";
        throw new Error(
          `Could not prepare ${appUser}@${host} (${code}).`
        );
      }
    }

    await conn.query("FLUSH PRIVILEGES");
  } finally {
    await conn.end();
  }

  console.log(
    `Local database ready: ${appUser}@127.0.0.1 → ${database}. Run npm run db:migrate, then npm run db:seed-local.`
  );
}

main().catch((err: unknown) => {
  const code = mysqlErrorCode(err);
  if (code === "ER_ACCESS_DENIED_ERROR" || code === "ECONNREFUSED") {
    console.error(
      code === "ECONNREFUSED"
        ? "MySQL is not accepting connections on 127.0.0.1. Start the MySQL service, then re-run npm run db:init-local."
        : "MySQL rejected MYSQL_ROOT_USER / MYSQL_ROOT_PASSWORD."
    );
    process.exit(1);
  }
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
