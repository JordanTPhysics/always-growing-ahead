import "./hooks";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { pool } from "@/lib/db/pool";
import {
  createEducationResource,
  deleteEducationResource,
} from "@/lib/db/repositories/education";
import { createMarketplaceListing } from "@/lib/db/repositories/marketplace-listings";
import {
  searchSiteContent,
  type SiteEducationHit,
} from "@/lib/db/repositories/site-search";
import type { EducationMediaType } from "@/lib/db/types";
import { EMBEDDING_MODEL } from "@/lib/search/embed-client";
import {
  purgeSearchIndex,
  upsertEmbedding,
  upsertTranslation,
} from "@/lib/search/index/store";
import type { SearchEntityType } from "@/lib/search/index/types";
import { findSemanticMatches, SEMANTIC_MATCH_RANK } from "@/lib/search/semantic";
import { sourceHash } from "@/lib/search/source-hash";
import { searchTokens } from "@/lib/search/text";
import { cosineSimilarity } from "@/lib/search/vectors";
import { withFixture } from "../helpers/fixture";

const semanticVectors = JSON.parse(
  readFileSync(new URL("./fixtures/semantic-vectors.json", import.meta.url), "utf8")
) as {
  model: string;
  queries: { car: number[]; hair: number[] };
  passages: {
    mechanic: number[];
    florist: number[];
    barber: number[];
    accountant: number[];
  };
};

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

  it("returns a barber for hair when the listing never says hair", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer({ companyName: "North workshop" });
      const barber = await fx.createJob(employer.id, {
        title: "Barber",
        description: "Cuts and styles beards",
        status: "active",
      });
      const chair = await fx.createJob(employer.id, {
        title: "Chair maker",
        description: "Builds wooden chairs",
        status: "active",
      });
      const barberUser = await fx.createUser();
      await fx.createWorker(barberUser.id, {
        headline: "Barber",
        bio: "Cuts and styles beards",
        visibility: "public",
      });
      const accountantUser = await fx.createUser();
      await fx.createWorker(accountantUser.id, {
        headline: "Accountant",
        bio: "Prepares tax returns",
        visibility: "public",
      });

      const hits = await searchSiteContent("hair");
      assert.ok(hits);
      const jobIds = ids(hits.jobs);
      assert.equal(jobIds.includes(Number(barber.id)), true);
      assert.equal(jobIds.includes(Number(chair.id)), false);
      const barberJob = hits.jobs.find((job) => job.id === Number(barber.id));
      assert.ok(barberJob);
      assertWordAbsent(jobText(barberJob), "hair");

      const titles = hits.profiles.map((profile) => profile.title);
      assert.equal(titles.includes("Barber"), true);
      assert.equal(titles.includes("Accountant"), false);
      const barberProfile = hits.profiles.find((profile) => profile.title === "Barber");
      assert.ok(barberProfile);
      assertWordAbsent(profileText(barberProfile), "hair");
    });
  });

  it("ranks a barber above an accountant for a hair query", async () => {
    assert.equal(semanticVectors.model, EMBEDDING_MODEL);
    const barberScore = cosineSimilarity(
      semanticVectors.queries.hair,
      semanticVectors.passages.barber
    );
    const accountantScore = cosineSimilarity(
      semanticVectors.queries.hair,
      semanticVectors.passages.accountant
    );
    assert.ok(barberScore > accountantScore);

    await withQueryEmbedder({ hair: semanticVectors.queries.hair }, async () => {
      await withFixture(async (fx) => {
        const employer = await fx.createEmployer({ companyName: "North workshop" });
        const barber = await fx.createJob(employer.id, {
          title: "Barber",
          description: "Cuts and styles beards",
          status: "active",
        });
        const accountant = await fx.createJob(employer.id, {
          title: "Accountant",
          description: "Prepares tax returns",
          status: "active",
        });
        const indexed: Array<[SearchEntityType, number, number[]]> = [
          ["job", Number(barber.id), semanticVectors.passages.barber],
          ["job", Number(accountant.id), semanticVectors.passages.accountant],
        ];
        try {
          for (const [entityType, entityId, vector] of indexed) {
            await indexEmbedding(entityType, entityId, vector);
          }

          const matches = await findSemanticMatches("hair");
          const barberMatch = matches.find(
            (match) => match.entityType === "job" && match.entityId === Number(barber.id)
          );
          const accountantMatch = matches.find(
            (match) => match.entityType === "job" && match.entityId === Number(accountant.id)
          );
          assert.ok(barberMatch);
          assert.ok(accountantMatch);
          assert.ok(barberMatch.score > accountantMatch.score);

          const hits = await searchSiteContent("hair");
          assert.ok(hits);
          const barberJob = hits.jobs.find((job) => job.id === Number(barber.id));
          const accountantJob = hits.jobs.find((job) => job.id === Number(accountant.id));
          assert.ok(barberJob);
          assert.ok(accountantJob);
          assertWordAbsent(jobText(barberJob), "hair");
          assert.ok(ids(hits.jobs).indexOf(barberJob.id) < ids(hits.jobs).indexOf(accountantJob.id));
        } finally {
          for (const [entityType, entityId] of indexed) {
            await removeEmbedding(entityType, entityId);
          }
        }
      });
    });
  });

  it("returns a mechanic for car when the listing never says car", async () => {
    assert.equal(semanticVectors.model, EMBEDDING_MODEL);
    const mechanicScore = cosineSimilarity(
      semanticVectors.queries.car,
      semanticVectors.passages.mechanic
    );
    const floristScore = cosineSimilarity(
      semanticVectors.queries.car,
      semanticVectors.passages.florist
    );
    assert.ok(mechanicScore > floristScore);

    await withQueryEmbedder({ car: semanticVectors.queries.car }, async () => {
      await withFixture(async (fx) => {
        const employer = await fx.createEmployer({ companyName: "North workshop" });
        const mechanic = await fx.createJob(employer.id, {
          title: "Mechanic",
          description: "Repairs engines, brakes, and transmissions",
          status: "active",
        });
        const florist = await fx.createJob(employer.id, {
          title: "Florist",
          description: "Arranges bouquets for weddings",
          status: "active",
        });
        const mechanicUser = await fx.createUser();
        const mechanicWorker = await fx.createWorker(mechanicUser.id, {
          headline: "Mechanic",
          bio: "Repairs engines, brakes, and transmissions",
          visibility: "public",
        });
        const floristUser = await fx.createUser();
        const floristWorker = await fx.createWorker(floristUser.id, {
          headline: "Florist",
          bio: "Arranges bouquets for weddings",
          visibility: "public",
        });
        const indexed: Array<[SearchEntityType, number, number[]]> = [
          ["job", Number(mechanic.id), semanticVectors.passages.mechanic],
          ["job", Number(florist.id), semanticVectors.passages.florist],
          ["worker", Number(mechanicWorker.id), semanticVectors.passages.mechanic],
          ["worker", Number(floristWorker.id), semanticVectors.passages.florist],
        ];
        try {
          for (const [entityType, entityId, vector] of indexed) {
            await indexEmbedding(entityType, entityId, vector);
          }

          const hits = await searchSiteContent("car");
          assert.ok(hits);
          const mechanicJob = hits.jobs.find((job) => job.id === Number(mechanic.id));
          const floristJob = hits.jobs.find((job) => job.id === Number(florist.id));
          assert.ok(mechanicJob);
          assert.ok(floristJob);
          assert.equal(mechanicJob.matchRank, SEMANTIC_MATCH_RANK);
          assert.ok(Math.abs(mechanicJob.matchScore - mechanicScore) < 1e-9);
          assert.ok(mechanicJob.matchScore > floristJob.matchScore);
          assert.ok(ids(hits.jobs).indexOf(mechanicJob.id) < ids(hits.jobs).indexOf(floristJob.id));
          assertWordAbsent(jobText(mechanicJob), "car");

          const mechanicProfile = hits.profiles.find(
            (profile) => profile.role === "worker" && profile.id === Number(mechanicWorker.id)
          );
          const floristProfile = hits.profiles.find(
            (profile) => profile.role === "worker" && profile.id === Number(floristWorker.id)
          );
          assert.ok(mechanicProfile);
          assert.ok(floristProfile);
          assert.equal(mechanicProfile.matchRank, SEMANTIC_MATCH_RANK);
          assert.ok(mechanicProfile.matchScore > floristProfile.matchScore);
          const profileIds = hits.profiles.map((profile) => `${profile.role}:${profile.id}`);
          assert.ok(
            profileIds.indexOf(`worker:${mechanicProfile.id}`) <
              profileIds.indexOf(`worker:${floristProfile.id}`)
          );
          assertWordAbsent(profileText(mechanicProfile), "car");
        } finally {
          for (const [entityType, entityId] of indexed) {
            await removeEmbedding(entityType, entityId);
          }
        }
      });
    });
  });

  it("finds English listings from Arabic and Kurdish queries", async () => {
    await withFixture(async (fx) => {
      const employer = await fx.createEmployer({ companyName: "North workshop" });
      const barberJob = await fx.createJob(employer.id, {
        title: "Barber",
        description: "Cuts and styles beards",
        status: "active",
      });
      const chairJob = await fx.createJob(employer.id, {
        title: "Chair maker",
        description: "Builds wooden chairs",
        status: "active",
      });
      const barberUser = await fx.createUser();
      const barberWorker = await fx.createWorker(barberUser.id, {
        headline: "Barber",
        bio: "Cuts and styles beards",
        visibility: "public",
      });
      const chairUser = await fx.createUser();
      const chairWorker = await fx.createWorker(chairUser.id, {
        headline: "Chair maker",
        bio: "Builds wooden chairs",
        visibility: "public",
      });
      const seller = await fx.createUser();
      const barberListing = await createMarketplaceListing({
        userId: seller.id,
        title: "Barber",
        description: "Scissors and combs",
        price: "15",
        location: "Leeds",
        category: "Tools",
        mediaType: "image",
        mediaUrl: "https://example.test/scissors.jpg",
      });
      const chairListing = await createMarketplaceListing({
        userId: seller.id,
        title: "Chair maker",
        description: "Wooden chairs",
        price: "40",
        location: "Leeds",
        category: "Tools",
        mediaType: "image",
        mediaUrl: "https://example.test/chair.jpg",
      });
      const author = await fx.createUser();
      const barberGuide = await createEducationResource(
        educationInput(author.id, { en: "Barber" })
      );
      const chairGuide = await createEducationResource(
        educationInput(author.id, { en: "Chair maker" })
      );
      const hiddenGuide = await createEducationResource(
        educationInput(author.id, { en: "Barber" }, false)
      );
      const rows: Array<[SearchEntityType, number]> = [
        ["job", Number(barberJob.id)],
        ["job", Number(chairJob.id)],
        ["worker", Number(barberWorker.id)],
        ["worker", Number(chairWorker.id)],
        ["marketplace", Number(barberListing.id)],
        ["marketplace", Number(chairListing.id)],
        ["education", Number(barberGuide.id)],
        ["education", Number(chairGuide.id)],
        ["education", Number(hiddenGuide.id)],
      ];

      try {
        for (const query of ["حلاق", "سەرتاش"]) {
          const hits = await searchSiteContent(query);
          assert.ok(hits);

          assert.equal(ids(hits.jobs).includes(Number(barberJob.id)), true);
          assert.equal(ids(hits.jobs).includes(Number(chairJob.id)), false);
          const jobHit = hits.jobs.find((job) => job.id === Number(barberJob.id));
          assert.ok(jobHit);
          assertQueryAbsent(jobText(jobHit), query);

          const workerHit = hits.profiles.find(
            (profile) => profile.role === "worker" && profile.id === Number(barberWorker.id)
          );
          assert.ok(workerHit);
          assert.equal(
            hits.profiles.some(
              (profile) => profile.role === "worker" && profile.id === Number(chairWorker.id)
            ),
            false
          );
          assertQueryAbsent(profileText(workerHit), query);

          assert.equal(ids(hits.marketplace).includes(Number(barberListing.id)), true);
          assert.equal(ids(hits.marketplace).includes(Number(chairListing.id)), false);
          const listingHit = hits.marketplace.find(
            (listing) => listing.id === Number(barberListing.id)
          );
          assert.ok(listingHit);
          assertQueryAbsent(marketplaceText(listingHit), query);

          assert.equal(ids(hits.education).includes(Number(barberGuide.id)), true);
          assert.equal(ids(hits.education).includes(Number(chairGuide.id)), false);
          assert.equal(ids(hits.education).includes(Number(hiddenGuide.id)), false);
          const guideHit = hits.education.find((guide) => guide.id === Number(barberGuide.id));
          assert.ok(guideHit);
          assertQueryAbsent(educationText(guideHit), query);
        }
      } finally {
        await removeSearchRows(rows);
      }
    });
  });

  it("finds Arabic marketplace text and Kurdish education text from an English query", async () => {
    await withFixture(async (fx) => {
      const seller = await fx.createUser();
      const barberListing = await createMarketplaceListing({
        userId: seller.id,
        title: "حلاق",
        description: "Scissors and combs",
        price: "15",
        location: "Leeds",
        category: "Tools",
        mediaType: "image",
        mediaUrl: "https://example.test/scissors.jpg",
      });
      const chairListing = await createMarketplaceListing({
        userId: seller.id,
        title: "Chair maker",
        description: "Wooden chairs",
        price: "40",
        location: "Leeds",
        category: "Tools",
        mediaType: "image",
        mediaUrl: "https://example.test/chair.jpg",
      });
      const author = await fx.createUser();
      const arabicGuide = await createEducationResource(
        educationInput(author.id, { en: "Shop notes", ar: "حلاق" })
      );
      const kurdishGuide = await createEducationResource(
        educationInput(author.id, { en: "Shop notes", ckb: "سەرتاش" })
      );
      const chairGuide = await createEducationResource(
        educationInput(author.id, { en: "Chair maker", ar: "كرسي", ckb: "کورسی" })
      );
      const hiddenGuide = await createEducationResource(
        educationInput(author.id, { en: "Shop notes", ar: "حلاق", ckb: "سەرتاش" }, false)
      );
      const rows: Array<[SearchEntityType, number]> = [
        ["marketplace", Number(barberListing.id)],
        ["marketplace", Number(chairListing.id)],
        ["education", Number(arabicGuide.id)],
        ["education", Number(kurdishGuide.id)],
        ["education", Number(chairGuide.id)],
        ["education", Number(hiddenGuide.id)],
      ];

      try {
        const hits = await searchSiteContent("hair");
        assert.ok(hits);
        assert.equal(ids(hits.marketplace).includes(Number(barberListing.id)), true);
        assert.equal(ids(hits.marketplace).includes(Number(chairListing.id)), false);
        const listingHit = hits.marketplace.find(
          (listing) => listing.id === Number(barberListing.id)
        );
        assert.ok(listingHit);
        assert.equal(listingHit.title, "حلاق");
        assertQueryAbsent(marketplaceText(listingHit), "hair");

        assert.equal(ids(hits.education).includes(Number(arabicGuide.id)), true);
        assert.equal(ids(hits.education).includes(Number(kurdishGuide.id)), true);
        assert.equal(ids(hits.education).includes(Number(chairGuide.id)), false);
        assert.equal(ids(hits.education).includes(Number(hiddenGuide.id)), false);
        for (const guideId of [Number(arabicGuide.id), Number(kurdishGuide.id)]) {
          const guideHit: SiteEducationHit | undefined = hits.education.find(
            (guide) => guide.id === guideId
          );
          assert.ok(guideHit, `Guide with ID ${guideId} not found`);
          assert.equal(guideHit.titleEn, "Shop notes");
          assertQueryAbsent(educationText(guideHit), "hair");
        }
      } finally {
        await removeSearchRows(rows);
      }
    });
  });

  it("finds marketplace and education listings from Arabic and Kurdish translations", async () => {
    const arabic = "مصباح نحاسي";
    const kurdish = "چرای برونز";
    await withFixture(async (fx) => {
      const seller = await fx.createUser();
      const lampListing = await createMarketplaceListing({
        userId: seller.id,
        title: "Brass lamp",
        description: "Desk light",
        price: "18",
        location: "Leeds",
        category: "Tools",
        mediaType: "image",
        mediaUrl: "https://example.test/lamp.jpg",
      });
      const stoolListing = await createMarketplaceListing({
        userId: seller.id,
        title: "Wooden stool",
        description: "Kitchen seat",
        price: "12",
        location: "Leeds",
        category: "Tools",
        mediaType: "image",
        mediaUrl: "https://example.test/stool.jpg",
      });
      const author = await fx.createUser();
      const lampGuide = await createEducationResource(
        educationInput(author.id, { en: "Workshop notes" })
      );
      const stoolGuide = await createEducationResource(
        educationInput(author.id, { en: "Furniture notes" })
      );
      const rows: Array<[SearchEntityType, number]> = [
        ["marketplace", Number(lampListing.id)],
        ["marketplace", Number(stoolListing.id)],
        ["education", Number(lampGuide.id)],
        ["education", Number(stoolGuide.id)],
      ];

      try {
        await storeTranslation("marketplace", Number(lampListing.id), "ar", "human", arabic);
        await storeTranslation("marketplace", Number(lampListing.id), "ckb", "machine", kurdish);
        await storeTranslation("marketplace", Number(stoolListing.id), "ar", "human", "كرسي خشبي");
        await storeTranslation("marketplace", Number(stoolListing.id), "ckb", "machine", "کورسی دارین");
        await storeTranslation("education", Number(lampGuide.id), "ar", "human", arabic);
        await storeTranslation("education", Number(lampGuide.id), "ckb", "machine", kurdish);
        await storeTranslation("education", Number(stoolGuide.id), "ar", "human", "كرسي خشبي");
        await storeTranslation("education", Number(stoolGuide.id), "ckb", "machine", "کورسی دارین");

        for (const query of [arabic, kurdish]) {
          const hits = await searchSiteContent(query);
          assert.ok(hits);
          assert.equal(ids(hits.marketplace).includes(Number(lampListing.id)), true);
          assert.equal(ids(hits.marketplace).includes(Number(stoolListing.id)), false);
          const listingHit = hits.marketplace.find(
            (listing) => listing.id === Number(lampListing.id)
          );
          assert.ok(listingHit);
          assert.equal(listingHit.title, "Brass lamp");
          assertQueryAbsent(marketplaceText(listingHit), query);

          assert.equal(ids(hits.education).includes(Number(lampGuide.id)), true);
          assert.equal(ids(hits.education).includes(Number(stoolGuide.id)), false);
          const guideHit = hits.education.find((guide) => guide.id === Number(lampGuide.id));
          assert.ok(guideHit);
          assert.equal(guideHit.titleEn, "Workshop notes");
          assert.equal(guideHit.titleAr, null);
          assert.equal(guideHit.titleCkb, null);
          assertQueryAbsent(educationText(guideHit), query);
        }
      } finally {
        await removeSearchRows(rows);
      }
    });
  });
});

function jobText(job: {
  title: string;
  description: string | null;
  requirements: string | null;
  skills: string | null;
  companyName: string | null;
  addressText: string | null;
  postcode: string | null;
}) {
  return [
    job.title,
    job.description,
    job.requirements,
    job.skills,
    job.companyName,
    job.addressText,
    job.postcode,
  ].join(" ");
}

function profileText(profile: {
  title: string | null;
  body: string | null;
  skills: string | null;
  addressText: string | null;
  postcode: string | null;
}) {
  return [profile.title, profile.body, profile.skills, profile.addressText, profile.postcode].join(
    " "
  );
}

function assertWordAbsent(text: string, word: string) {
  assert.equal(searchTokens(text).includes(word), false);
}

function assertQueryAbsent(text: string, query: string) {
  const tokens = new Set(searchTokens(text));
  for (const token of searchTokens(query)) {
    assert.equal(tokens.has(token), false);
  }
}

function marketplaceText(listing: {
  title: string;
  description: string | null;
  price: string;
  location: string;
  category: string;
  seller: string | null;
}) {
  return [
    listing.title,
    listing.description,
    listing.price,
    listing.location,
    listing.category,
    listing.seller,
  ].join(" ");
}

function educationText(guide: {
  topic: string;
  titleEn: string;
  titleAr: string | null;
  titleCkb: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  descriptionCkb: string | null;
}) {
  return [
    guide.topic,
    guide.titleEn,
    guide.titleAr,
    guide.titleCkb,
    guide.descriptionEn,
    guide.descriptionAr,
    guide.descriptionCkb,
  ].join(" ");
}

function educationInput(
  authorId: number,
  titles: { en: string; ar?: string; ckb?: string },
  published = true
) {
  return {
    topic: "trades",
    media_type: "pdf" as EducationMediaType,
    file_url: "https://example.test/guide.pdf",
    file_name: "guide.pdf",
    mime_type: "application/pdf",
    byte_size: 128,
    title_en: titles.en,
    title_ar: titles.ar ?? null,
    title_ckb: titles.ckb ?? null,
    description_en: "A short practical guide",
    is_published: published,
    created_by: authorId,
  };
}

async function storeTranslation(
  entityType: SearchEntityType,
  entityId: number,
  locale: "ar" | "ckb",
  origin: "human" | "machine",
  text: string
) {
  await upsertTranslation({
    entityType,
    entityId,
    fieldName: "title",
    locale,
    sourceLocale: "en",
    origin,
    sourceHash: sourceHash(`${entityType}:${entityId}:${locale}:${origin}:${text}`),
    text,
  });
}

async function removeSearchRows(rows: Array<[SearchEntityType, number]>) {
  for (const [entityType, entityId] of rows) {
    if (entityType === "education") await deleteEducationResource(entityId);
    else await purgeSearchIndex(entityType, entityId);
  }
}

async function indexEmbedding(
  entityType: SearchEntityType,
  entityId: number,
  vector: number[]
) {
  await pool.execute(
    `DELETE FROM search_index_queue WHERE entity_type = ? AND entity_id = ?`,
    [entityType, entityId]
  );
  await upsertEmbedding({
    entityType,
    entityId,
    sourceHash: sourceHash(`${entityType}:${entityId}:semantic-test`),
    vectorJson: JSON.stringify(vector),
  });
}

async function removeEmbedding(entityType: SearchEntityType, entityId: number) {
  await pool.execute(
    `DELETE FROM content_embeddings WHERE entity_type = ? AND entity_id = ?`,
    [entityType, entityId]
  );
  await pool.execute(
    `DELETE FROM search_index_queue WHERE entity_type = ? AND entity_id = ?`,
    [entityType, entityId]
  );
}

async function withQueryEmbedder(
  vectorsByText: Record<string, number[]>,
  run: () => Promise<void>
) {
  const dimension = Object.values(vectorsByText)[0]?.length ?? 0;
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as {
      texts?: unknown;
    };
    const texts = Array.isArray(payload.texts)
      ? payload.texts.filter((text): text is string => typeof text === "string")
      : [];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        model: EMBEDDING_MODEL,
        vectors: texts.map(
          (text) => vectorsByText[text] ?? Array.from({ length: dimension }, () => 0)
        ),
      })
    );
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw new Error("embed stub failed to bind");
  }

  const previous = process.env.EMBEDDING_URL;
  process.env.EMBEDDING_URL = `http://127.0.0.1:${address.port}`;
  try {
    await run();
  } finally {
    if (previous === undefined) delete process.env.EMBEDDING_URL;
    else process.env.EMBEDDING_URL = previous;
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}
