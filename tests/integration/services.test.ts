import "./hooks";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { POST } from "@/app/api/auth/register/route";
import { searchJobs } from "@/lib/db/repositories/jobs";
import { searchPublicWorkers } from "@/lib/db/repositories/workers";
import { withFixture } from "../helpers/fixture";

function ids(rows: Array<{ id: number }>) {
  return rows.map((row) => Number(row.id));
}

function register(body: unknown) {
  return POST(
    new Request("http://127.0.0.1/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

describe("register", () => {
  it("creates an account, rejects a duplicate email, and rejects a bad postcode", async () => {
    await withFixture(async (fx) => {
      const body = {
        email: fx.reserveEmail(),
        password: fx.password,
        username: fx.reserveUsername(),
        city: "London",
        district: "Islington",
        postcode: "N1 9GU",
      };

      const created = await register(body);
      assert.equal(created.status, 200);
      const payload = (await created.json()) as {
        verificationRequired?: boolean;
      };
      assert.equal(payload.verificationRequired, true);

      const duplicate = await register(body);
      assert.equal(duplicate.status, 409);

      const invalid = await register({
        ...body,
        email: fx.reserveEmail(),
        username: fx.reserveUsername(),
        postcode: "NOT A POSTCODE",
      });
      assert.equal(invalid.status, 400);
    });
  });
});

describe("job and worker services", () => {
  it("returns an active job and skips a draft", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer();
      const active = await fx.createJob(employer.id, {
        title: `${fx.tag} live`,
        status: "active",
      });
      await fx.createJob(employer.id, {
        title: `${fx.tag} draft`,
        status: "draft",
      });

      const hits = await searchJobs({ field: fx.tag });
      assert.deepEqual(ids(hits), [Number(active.id)]);
    });
  });

  it("matches a public headline and skips a hidden profile", async () => {
    await withFixture(async (fx) => {
      const publicUser = await fx.createUser();
      const visible = await fx.createWorker(publicUser.id, {
        headline: `${fx.tag} visible`,
        visibility: "public",
      });
      const hiddenUser = await fx.createUser();
      await fx.createWorker(hiddenUser.id, {
        headline: `${fx.tag} hidden`,
        visibility: "hidden",
      });

      const hits = await searchPublicWorkers({ field: fx.tag });
      assert.deepEqual(ids(hits), [Number(visible.id)]);
    });
  });
});
