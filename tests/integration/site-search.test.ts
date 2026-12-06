import "./hooks";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { searchSiteContent } from "@/lib/db/repositories/site-search";
import { withFixture } from "../helpers/fixture";

function ids(rows: Array<{ id: number }>) {
  return rows.map((row) => Number(row.id));
}

describe("site search", () => {
  it("ranks a title prefix above a title match above a description match", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer();
      const prefix = await fx.createJob(employer.id, {
        title: `${fx.tag} lead`,
        status: "active",
      });
      const contains = await fx.createJob(employer.id, {
        title: `Night ${fx.tag} shift`,
        status: "active",
      });
      const description = await fx.createJob(employer.id, {
        title: "Kitchen porter",
        description: `${fx.tag} experience`,
        status: "active",
      });
      await fx.createJob(employer.id, {
        title: "Chef",
        description: "Pastry",
        status: "active",
      });

      const hits = await searchSiteContent(fx.tag);
      assert.ok(hits);
      assert.deepEqual(ids(hits.jobs), [
        Number(prefix.id),
        Number(contains.id),
        Number(description.id),
      ]);
    });
  });

  it("skips draft jobs and hidden workers", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer();
      await fx.createJob(employer.id, {
        title: `${fx.tag} draft`,
        status: "draft",
      });
      const live = await fx.createJob(employer.id, {
        title: `${fx.tag} live`,
        status: "active",
      });
      const visibleUser = await fx.createUser();
      await fx.createWorker(visibleUser.id, {
        headline: `${fx.tag} visible`,
        visibility: "public",
      });
      const hiddenUser = await fx.createUser();
      await fx.createWorker(hiddenUser.id, {
        headline: `${fx.tag} hidden`,
        visibility: "hidden",
      });

      const hits = await searchSiteContent(fx.tag);
      assert.ok(hits);
      assert.deepEqual(ids(hits.jobs), [Number(live.id)]);
      assert.deepEqual(
        hits.profiles.map((profile) => profile.title),
        [`${fx.tag} visible`]
      );
    });
  });

  it("treats percent and underscore as literal characters", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer();
      const percent = await fx.createJob(employer.id, {
        title: `${fx.tag} 100% done`,
        status: "active",
      });
      await fx.createJob(employer.id, {
        title: `${fx.tag} 100X done`,
        status: "active",
      });
      const underscore = await fx.createJob(employer.id, {
        title: `${fx.tag} a_b role`,
        status: "active",
      });
      await fx.createJob(employer.id, {
        title: `${fx.tag} axb role`,
        status: "active",
      });

      const percentHits = await searchSiteContent(`${fx.tag} 100%`);
      const underscoreHits = await searchSiteContent(`${fx.tag} a_b`);
      assert.ok(percentHits);
      assert.ok(underscoreHits);
      assert.deepEqual(ids(percentHits.jobs), [Number(percent.id)]);
      assert.deepEqual(ids(underscoreHits.jobs), [Number(underscore.id)]);
    });
  });
});
