import dotenv from "dotenv";
import mysql, { type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import {
  databaseConnectionSettings,
  isLocalDatabaseEnabled,
} from "./config";
import { mysqlErrorCode, requestedDatabaseName } from "./database-name";

dotenv.config({ path: ".env.local" });
dotenv.config();

const EMPLOYER_EXTERNAL_ID = "local-seed-northline";
const WORKER_EMAIL = "seed.worker@localhost";

type IdRow = RowDataPacket & { id: number };

function pointSql(): string {
  return "IF(? IS NULL OR ? IS NULL, NULL, ST_SRID(POINT(?, ?), 4326))";
}

async function skillId(
  conn: mysql.Connection,
  name: string
): Promise<number> {
  const [rows] = await conn.query<IdRow[]>(
    "SELECT id FROM skills WHERE name = ? LIMIT 1",
    [name]
  );
  const id = rows[0]?.id;
  if (!id) {
    throw new Error(
      `Skill "${name}" is missing. Run npm run db:migrate before seeding.`
    );
  }
  return id;
}

async function ensureEmployer(conn: mysql.Connection): Promise<number> {
  const [existing] = await conn.query<IdRow[]>(
    "SELECT id FROM employer_profiles WHERE external_id = ? LIMIT 1",
    [EMPLOYER_EXTERNAL_ID]
  );
  if (existing[0]) return existing[0].id;

  const lat = 51.5274;
  const lng = -0.1025;
  const [result] = await conn.query<ResultSetHeader>(
    `INSERT INTO employer_profiles (
      user_id, company_name, company_description, website_url,
      contact_email, contact_phone, actively_hiring,
      location_lat, location_lng, location_point, postcode, address_text, external_id
    ) VALUES (
      NULL, ?, ?, ?,
      ?, ?, 1,
      ?, ?, ${pointSql()}, ?, ?, ?
    )`,
    [
      "Northline Facilities",
      "Local seed employer for map and job browsing. No login is attached.",
      null,
      "seed.employer@localhost",
      "02079460000",
      lat,
      lng,
      lng,
      lat,
      lng,
      lat,
      "N1 9GU",
      "Northdown Street, London",
      EMPLOYER_EXTERNAL_ID,
    ]
  );
  return result.insertId;
}

async function ensureJob(
  conn: mysql.Connection,
  employerId: number,
  job: {
    title: string;
    description: string;
    jobType: string;
    lat: number;
    lng: number;
    postcode: string;
    address: string;
    salaryMin: number;
    salaryMax: number;
    requirements: string;
    skills: string[];
  }
): Promise<void> {
  const [existing] = await conn.query<IdRow[]>(
    "SELECT id FROM jobs WHERE employer_id = ? AND title = ? LIMIT 1",
    [employerId, job.title]
  );
  let jobId = existing[0]?.id;
  if (!jobId) {
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO jobs (
        employer_id, title, description, job_type,
        location_lat, location_lng, location_point, postcode, address_text,
        salary_min, salary_max, salary_type, requirements, status, published_at
      ) VALUES (
        ?, ?, ?, ?,
        ?, ?, ${pointSql()}, ?, ?,
        ?, ?, 'hourly', ?, 'active', CURRENT_TIMESTAMP
      )`,
      [
        employerId,
        job.title,
        job.description,
        job.jobType,
        job.lat,
        job.lng,
        job.lng,
        job.lat,
        job.lng,
        job.lat,
        job.postcode,
        job.address,
        job.salaryMin,
        job.salaryMax,
        job.requirements,
      ]
    );
    jobId = result.insertId;
  }

  for (const name of job.skills) {
    const id = await skillId(conn, name);
    await conn.query(
      "INSERT IGNORE INTO job_skills (job_id, skill_id, required) VALUES (?, ?, 1)",
      [jobId, id]
    );
  }
}

async function ensureWorker(conn: mysql.Connection): Promise<void> {
  const [existing] = await conn.query<IdRow[]>(
    "SELECT id FROM worker_profiles WHERE contact_email = ? LIMIT 1",
    [WORKER_EMAIL]
  );
  let workerId = existing[0]?.id;
  if (!workerId) {
    const lat = 51.538;
    const lng = -0.103;
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO worker_profiles (
        user_id, headline, bio,
        location_lat, location_lng, location_point, postcode, address_text,
        desired_job_types, desired_salary_min, desired_salary_max,
        availability, visibility, actively_looking, contact_email, contact_phone
      ) VALUES (
        NULL, ?, ?,
        ?, ?, ${pointSql()}, ?, ?,
        CAST(? AS JSON), ?, ?,
        'immediate', 'public', 1, ?, ?
      )`,
      [
        "Warehouse operative",
        "Local seed profile with no login. Available for warehouse shifts in north London.",
        lat,
        lng,
        lng,
        lat,
        lng,
        lat,
        "N7 8PF",
        "Holloway, London",
        JSON.stringify(["full-time", "temporary"]),
        12,
        15,
        WORKER_EMAIL,
        "07700900123",
      ]
    );
    workerId = result.insertId;
  }

  const skills: Array<[string, string]> = [
    ["Warehouse Picking", "intermediate"],
    ["Forklift", "beginner"],
  ];
  for (const [name, proficiency] of skills) {
    const id = await skillId(conn, name);
    await conn.query(
      `INSERT IGNORE INTO worker_skills (worker_id, skill_id, proficiency)
       VALUES (?, ?, ?)`,
      [workerId, id, proficiency]
    );
  }
}

async function ensureNews(conn: mysql.Connection): Promise<void> {
  const bodyEn =
    "Sample listing: warehouse and site roles around central London are open to browse.";
  const [existing] = await conn.query<IdRow[]>(
    "SELECT id FROM news_excerpts WHERE body_en = ? LIMIT 1",
    [bodyEn]
  );
  if (existing[0]) return;
  await conn.query(
    `INSERT INTO news_excerpts (body_en, body_ar, body_ckb, sort_order, is_published)
     VALUES (?, ?, ?, 0, 1)`,
    [
      bodyEn,
      "بيانات تجريبية: وظائف مستودع وموقع حول وسط لندن متاحة للتصفح.",
      "نموونە: کارەکانی کۆگا و شوێنی کار لە دەوروبەری ناوەندی لەندەن بۆ بینین ئامادەن.",
    ]
  );
}

async function ensureEducation(conn: mysql.Connection): Promise<void> {
  const title = "Food hygiene notes (seed)";
  const [existing] = await conn.query<IdRow[]>(
    "SELECT id FROM education_resources WHERE title_en = ? LIMIT 1",
    [title]
  );
  if (existing[0]) return;
  await conn.query(
    `INSERT INTO education_resources (
      topic, media_type, file_url, file_name, mime_type, byte_size,
      title_en, description_en, sort_order, is_published
    ) VALUES (?, 'pdf', ?, ?, 'application/pdf', 1024, ?, ?, 0, 1)`,
    [
      "Food hygiene",
      "/uploads/education/seed/food-hygiene-notes.pdf",
      "food-hygiene-notes.pdf",
      title,
      "Placeholder course card so the education list is not empty. The file itself is not uploaded.",
    ]
  );
}

async function main() {
  if (!isLocalDatabaseEnabled()) {
    throw new Error(
      "Refusing to seed. Set DB_LOCAL=1 in .env.local. This script only writes to MySQL on this machine."
    );
  }

  const settings = databaseConnectionSettings();
  const database = requestedDatabaseName();
  const conn = await mysql.createConnection({
    host: settings.host,
    port: settings.port,
    user: settings.user,
    password: settings.password,
    database,
  });

  try {
    const employerId = await ensureEmployer(conn);
    await ensureJob(conn, employerId, {
      title: "Warehouse operative",
      description:
        "Picking and packing shifts at a north London depot. Seed data for local search.",
      jobType: "full-time",
      lat: 51.5274,
      lng: -0.1025,
      postcode: "N1 9GU",
      address: "Northdown Street, London",
      salaryMin: 13,
      salaryMax: 15,
      requirements: "Previous warehouse experience is useful. Forklift is a plus.",
      skills: ["Warehouse Picking", "Forklift"],
    });
    await ensureJob(conn, employerId, {
      title: "Site labourer",
      description:
        "Short site placement south of the river. Seed data for local search.",
      jobType: "temporary",
      lat: 51.503,
      lng: -0.089,
      postcode: "SE1 7PB",
      address: "Southwark, London",
      salaryMin: 14,
      salaryMax: 16,
      requirements: "CSCS card required on site.",
      skills: ["CSCS Card"],
    });
    await ensureWorker(conn);
    await ensureNews(conn);
    await ensureEducation(conn);
  } finally {
    await conn.end();
  }

  console.log(
    "Local seed applied: 1 employer, 2 jobs, 1 worker, 1 news excerpt, 1 education card. No user accounts were created."
  );
}

main().catch((err: unknown) => {
  const code = mysqlErrorCode(err);
  if (code === "ER_BAD_DB_ERROR" || code === "ER_NO_SUCH_TABLE") {
    console.error(
      "The local schema is not ready. Run npm run db:init-local and npm run db:migrate first."
    );
    process.exit(1);
  }
  if (code === "ECONNREFUSED" || code === "ER_ACCESS_DENIED_ERROR") {
    console.error(
      "Could not connect with DB_USER / DB_PASSWORD. Initialize the local login first with npm run db:init-local."
    );
    process.exit(1);
  }
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
