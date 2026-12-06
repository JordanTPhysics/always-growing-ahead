function envFlag(name: string): boolean {
  const value = (process.env[name] ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

/** Netlify and Lambda cannot reach a database on the machine that built them. */
export function isHostedRuntime(): boolean {
  return (
    Boolean(process.env.NETLIFY) ||
    Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)
  );
}

/**
 * Local devtesting against MySQL on this machine.
 * Set `DB_LOCAL=1` in `.env.local`. Hosted runtimes ignore the flag so a
 * laptop setting cannot make production dial 127.0.0.1.
 */
export function isLocalDatabaseEnabled(): boolean {
  return envFlag("DB_LOCAL") && !isHostedRuntime();
}

export function databaseConnectionSettings(): {
  host: string;
  port: number;
  user: string;
  password: string;
} {
  const configuredHost = (process.env.DB_HOST ?? "").trim();
  return {
    host: isLocalDatabaseEnabled() ? "127.0.0.1" : configuredHost,
    port: Number(process.env.DB_PORT ?? 3306),
    user: (process.env.DB_USER ?? "root").trim() || "root",
    password: process.env.DB_PASSWORD ?? "",
  };
}

/** True when a MySQL host exists that this runtime can actually reach. */
export function isRemoteDatabaseConfigured(): boolean {
  if (isLocalDatabaseEnabled()) return true;

  const host = (process.env.DB_HOST ?? "").trim();
  if (!host) return false;

  const isLoopback =
    host === "127.0.0.1" || host === "localhost" || host === "::1";
  if (isLoopback && isHostedRuntime()) return false;
  return true;
}
