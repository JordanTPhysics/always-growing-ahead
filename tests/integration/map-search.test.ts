import "./hooks";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { searchJobs, setJobSkills } from "@/lib/db/repositories/jobs";
import { getSkillByName } from "@/lib/db/repositories/skills";
import {
  searchPublicWorkers,
  setWorkerSkills,
} from "@/lib/db/repositories/workers";
import { milesToMeters } from "@/lib/search/constants";
import { withFixture } from "../helpers/fixture";

const LONDON = { lat: 51.5074, lng: -0.1278 };
const MANCHESTER = { lat: 53.4808, lng: -2.2426 };

function ids(rows: Array<{ id: number }>) {
  return rows.map((row) => Number(row.id));
}

describe("job map search", () => {
  it("keeps a nearby job and drops one outside the radius", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer();
      const near = await fx.createJob(employer.id, {
        title: `${fx.tag} near`,
        status: "active",
        location_lat: LONDON.lat,
        location_lng: LONDON.lng,
      });
      await fx.createJob(employer.id, {
        title: `${fx.tag} far`,
        status: "active",
        location_lat: MANCHESTER.lat,
        location_lng: MANCHESTER.lng,
      });

      const hits = await searchJobs({
        lat: LONDON.lat,
        lng: LONDON.lng,
        radiusMeters: milesToMeters(25),
        field: fx.tag,
      });
      assert.deepEqual(ids(hits), [Number(near.id)]);
    });
  });

  it("filters by role, job type, and salary", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer();
      const fullTime = await fx.createJob(employer.id, {
        title: `${fx.tag} fitter`,
        job_type: "full-time",
        salary_min: 30000,
        salary_max: 40000,
        status: "active",
      });
      const partTime = await fx.createJob(employer.id, {
        title: `${fx.tag} helper`,
        job_type: "part-time",
        salary_min: 10000,
        salary_max: 15000,
        status: "active",
      });

      const byField = await searchJobs({ field: fx.tag });
      const byType = await searchJobs({
        field: fx.tag,
        jobType: "full-time",
      });
      const byMinimum = await searchJobs({
        field: fx.tag,
        salaryMin: 25000,
      });
      const byMaximum = await searchJobs({
        field: fx.tag,
        salaryMax: 20000,
      });
      assert.deepEqual(
        ids(byField).sort((a, b) => a - b),
        [Number(fullTime.id), Number(partTime.id)].sort((a, b) => a - b)
      );
      assert.deepEqual(ids(byType), [Number(fullTime.id)]);
      assert.deepEqual(ids(byMinimum), [Number(fullTime.id)]);
      assert.deepEqual(ids(byMaximum), [Number(partTime.id)]);
    });
  });

  it("filters by skill", async () => {
    await withFixture(async (fx) => {
      const skill = await getSkillByName("Plumbing");
      assert.ok(skill, "Plumbing skill is missing. Run migrations.");
      const employer = await fx.createEmployer();
      const match = await fx.createJob(employer.id, {
        title: `${fx.tag} plumber`,
        status: "active",
      });
      await fx.createJob(employer.id, {
        title: `${fx.tag} clerk`,
        status: "active",
      });
      await setJobSkills(match.id, [{ skill_id: skill.id }]);

      const hits = await searchJobs({
        field: fx.tag,
        skillIds: [skill.id],
      });
      assert.deepEqual(ids(hits), [Number(match.id)]);
    });
  });
});

describe("worker map search", () => {
  it("hides contact details and skips hidden or not-looking profiles", async () => {
    await withFixture(async (fx) => {
      const visibleUser = await fx.createUser();
      const visible = await fx.createWorker(visibleUser.id, {
        headline: `${fx.tag} visible`,
        visibility: "public",
        availability: "immediate",
        contact_email: "secret@example.test",
        contact_phone: "07000000000",
        linkedin_url: "https://www.linkedin.com/in/secret",
      });
      const hiddenUser = await fx.createUser();
      await fx.createWorker(hiddenUser.id, {
        headline: `${fx.tag} hidden`,
        visibility: "hidden",
      });
      const idleUser = await fx.createUser();
      await fx.createWorker(idleUser.id, {
        headline: `${fx.tag} idle`,
        visibility: "public",
        availability: "not_looking",
      });

      const hits = await searchPublicWorkers({ field: fx.tag });
      assert.deepEqual(ids(hits), [Number(visible.id)]);
      assert.equal(hits[0]?.contact_email, null);
      assert.equal(hits[0]?.contact_phone, null);
      assert.equal(hits[0]?.linkedin_url, null);
    });
  });

  it("keeps a nearby worker and drops one outside the radius", async () => {
    await withFixture(async (fx) => {
      const nearUser = await fx.createUser();
      const near = await fx.createWorker(nearUser.id, {
        headline: `${fx.tag} near`,
        visibility: "public",
        location_lat: LONDON.lat,
        location_lng: LONDON.lng,
      });
      const farUser = await fx.createUser();
      await fx.createWorker(farUser.id, {
        headline: `${fx.tag} far`,
        visibility: "public",
        location_lat: MANCHESTER.lat,
        location_lng: MANCHESTER.lng,
      });

      const hits = await searchPublicWorkers({
        lat: LONDON.lat,
        lng: LONDON.lng,
        radiusMeters: milesToMeters(25),
        field: fx.tag,
      });
      assert.deepEqual(ids(hits), [Number(near.id)]);
    });
  });

  it("filters by job type and skill", async () => {
    await withFixture(async (fx) => {
      const skill = await getSkillByName("Plumbing");
      assert.ok(skill, "Plumbing skill is missing. Run migrations.");
      const matchUser = await fx.createUser();
      const match = await fx.createWorker(matchUser.id, {
        headline: `${fx.tag} fitter`,
        visibility: "public",
        desired_job_types: ["full-time"],
      });
      const otherUser = await fx.createUser();
      await fx.createWorker(otherUser.id, {
        headline: `${fx.tag} helper`,
        visibility: "public",
        desired_job_types: ["part-time"],
      });
      await setWorkerSkills(match.id, [{ skill_id: skill.id }]);

      const byType = await searchPublicWorkers({
        field: fx.tag,
        jobType: "full-time",
      });
      const bySkill = await searchPublicWorkers({
        field: fx.tag,
        skillIds: [skill.id],
      });
      assert.deepEqual(ids(byType), [Number(match.id)]);
      assert.deepEqual(ids(bySkill), [Number(match.id)]);
    });
  });
});
