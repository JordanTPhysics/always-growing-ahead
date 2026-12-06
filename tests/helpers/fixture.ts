import "./env";
import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { pool } from "@/lib/db/pool";
import { createEmployerProfile } from "@/lib/db/repositories/employers";
import { createJob, type JobInput } from "@/lib/db/repositories/jobs";
import { createUser } from "@/lib/db/repositories/users";
import {
  createWorkerProfile,
  type WorkerProfileInput,
} from "@/lib/db/repositories/workers";
import type { EmployerProfile, Job, User, WorkerProfile } from "@/lib/db/types";

const PASSWORD = "Test-password-1";

export type BrowserFixture = {
  email: string;
  password: string;
  tag: string;
  jobTitle: string;
  decoyTitle: string;
};

type UserOptions = {
  email?: string;
  username?: string | null;
  password?: string | null;
  emailVerifiedAt?: Date | null;
  city?: string | null;
  district?: string | null;
  postcode?: string | null;
};

export type Fixture = {
  tag: string;
  password: string;
  reserveEmail(): string;
  reserveUsername(): string;
  createUser(options?: UserOptions): Promise<User>;
  createEmployer(options?: {
    userId?: number;
    companyName?: string;
  }): Promise<EmployerProfile>;
  createJob(employerId: number, input: JobInput): Promise<Job>;
  createWorker(
    userId: number,
    input?: WorkerProfileInput
  ): Promise<WorkerProfile>;
  cleanup(): Promise<void>;
};

let poolClosed = false;

export async function closePool(): Promise<void> {
  const globalForDb = globalThis as { mysqlPool?: unknown };
  if (poolClosed || !globalForDb.mysqlPool) {
    poolClosed = true;
    return;
  }
  poolClosed = true;
  await pool.end();
  globalForDb.mysqlPool = undefined;
  poolClosed = false;
}

export function createFixture(): Fixture {
  const tag = `itest${randomBytes(4).toString("hex")}`;
  const emails: string[] = [];
  let sequence = 0;
  let passwordHash: Promise<string> | null = null;

  function hashedPassword() {
    passwordHash ??= bcrypt.hash(PASSWORD, 4);
    return passwordHash;
  }

  function reserveEmail() {
    sequence += 1;
    const email = `itest+${tag}${sequence}@example.test`;
    emails.push(email);
    return email;
  }

  function reserveUsername() {
    sequence += 1;
    return `it${tag}${sequence}`;
  }

  async function cleanup() {
    if (emails.length === 0) return;
    const placeholders = emails.map(() => "?").join(", ");
    await pool.execute(
      `DELETE FROM users WHERE email IN (${placeholders})`,
      emails
    );
  }

  return {
    tag,
    password: PASSWORD,
    reserveEmail,
    reserveUsername,
    async createUser(options: UserOptions = {}) {
      const email = options.email ?? reserveEmail();
      if (!emails.includes(email)) emails.push(email);
      const password =
        options.password === null
          ? null
          : await hashedPassword();
      return createUser({
        email,
        passwordHash: password,
        username: options.username === undefined ? null : options.username,
        city: options.city ?? "London",
        district: options.district ?? "Islington",
        postcode: options.postcode ?? "N1 9GU",
        emailVerifiedAt: options.emailVerifiedAt ?? null,
      });
    },
    async createEmployer(options = {}) {
      const userId = options.userId ?? (await this.createUser()).id;
      return createEmployerProfile(userId, {
        company_name: options.companyName ?? "Fixture company",
        actively_hiring: true,
      });
    },
    createJob(employerId, input) {
      return createJob(employerId, input);
    },
    createWorker(userId, input = {}) {
      return createWorkerProfile(userId, input);
    },
    cleanup,
  };
}

export async function withFixture(
  run: (fixture: Fixture) => Promise<void>
): Promise<void> {
  const fixture = createFixture();
  try {
    await run(fixture);
  } finally {
    await fixture.cleanup();
  }
}

const DECOY_TITLE = "Banquet steward";

/** Rows for the browser suite. The caller deletes them later. */
export async function seedBrowserFixture(): Promise<BrowserFixture> {
  const fixture = createFixture();
  const user = await fixture.createUser({ emailVerifiedAt: new Date() });
  const employer = await fixture.createEmployer({ userId: user.id });
  const job = await fixture.createJob(employer.id, {
    title: `${fixture.tag} warehouse`,
    description: "Warehouse picking and packing",
    status: "active",
    location_lat: 51.5074,
    location_lng: -0.1278,
  });
  await fixture.createJob(employer.id, {
    title: DECOY_TITLE,
    description: "Front of house service",
    status: "active",
    location_lat: 53.4808,
    location_lng: -2.2426,
  });
  return {
    email: user.email,
    password: fixture.password,
    tag: fixture.tag,
    jobTitle: job.title,
    decoyTitle: DECOY_TITLE,
  };
}
