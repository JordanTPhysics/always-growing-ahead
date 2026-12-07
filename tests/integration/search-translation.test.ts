import "./hooks";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pool } from "@/lib/db/pool";
import {
  createEducationResource,
  deleteEducationResource,
} from "@/lib/db/repositories/education";
import { createMarketplaceListing } from "@/lib/db/repositories/marketplace-listings";
import { searchSiteContent } from "@/lib/db/repositories/site-search";
import { drainSearchIndex } from "@/lib/search/index/drain";
import { listTranslations, purgeSearchIndex } from "@/lib/search/index/store";
import type { SearchEntityType } from "@/lib/search/index/types";
import { searchTokens } from "@/lib/search/text";
import { withFixture } from "../helpers/fixture";

const ARABIC = "عنوان";
const KURDISH = "سەردێڕ";

type TranslatorCall = {
  from: string | null;
  to: string[];
  version: string | null;
  key: string | null;
  texts: string[];
};

describe("search translation", () => {
  it("stores Arabic and Kurdish titles from the Azure Translator drain", async () => {
    await withTranslator(async (calls) => {
      await withFixture(async (fx) => {
        const employer = await fx.createEmployer({ companyName: "North workshop" });
        const job = await fx.createJob(employer.id, {
          title: `${fx.tag} lamp`,
          status: "active",
        });
        const seller = await fx.createUser();
        const listing = await createMarketplaceListing({
          userId: seller.id,
          title: `${fx.tag} scissors`,
          description: "Desk light",
          price: "15",
          location: "Leeds",
          category: "Tools",
          mediaType: "image",
          mediaUrl: "https://example.test/scissors.jpg",
        });
        const author = await fx.createUser();
        const guide = await createEducationResource({
          topic: "trades",
          media_type: "pdf",
          file_url: "https://example.test/guide.pdf",
          file_name: "guide.pdf",
          mime_type: "application/pdf",
          byte_size: 128,
          title_en: `${fx.tag} guide`,
          description_en: null,
          is_published: true,
          created_by: author.id,
        });
        const rows: Array<[SearchEntityType, number]> = [
          ["job", Number(job.id)],
          ["marketplace", Number(listing.id)],
          ["education", Number(guide.id)],
        ];
        let parked = false;

        try {
          await parkOtherQueueItems(rows);
          parked = true;
          const [ready] = await pool.query<Array<{ entity_type: string; entity_id: number }>>(
            `SELECT entity_type, entity_id
             FROM search_index_queue
             WHERE available_at <= UTC_TIMESTAMP()
             ORDER BY entity_type, entity_id`
          );
          assert.deepEqual(
            ready.map((row) => [row.entity_type, Number(row.entity_id)]),
            rows.map(([entityType, entityId]) => [entityType, entityId]).sort()
          );
          const stats = await drainSearchIndex({
            limit: 8,
            characterBudget: 20_000,
            order: "oldest",
          });
          assert.equal(stats.failed, 0);
          assert.equal(stats.processed, rows.length);
          assert.ok(stats.translatedCharacters > 0);
          for (const call of calls) {
            assert.equal(call.version, "3.0");
            assert.equal(call.from, "en");
            assert.deepEqual(call.to, ["ar", "ku"]);
            assert.equal(call.key, "test-translator-key");
          }

          const translated = calls.flatMap((call) => call.texts);
          for (const title of [job.title, listing.title, guide.title_en]) {
            assert.equal(translated.includes(title), true);
          }

          await assertTranslatedTitle("job", Number(job.id), job.title);
          await assertTranslatedTitle("marketplace", Number(listing.id), listing.title);
          await assertTranslatedTitle("education", Number(guide.id), guide.title_en);

          const jobHits = await searchSiteContent(`${ARABIC} ${job.title}`);
          assert.ok(jobHits);
          const jobHit = jobHits.jobs.find((hit) => hit.id === Number(job.id));
          assert.ok(jobHit);
          assert.equal(jobHit.title, job.title);
          assert.equal(searchTokens(jobHit.title).includes(ARABIC), false);

          const listingHits = await searchSiteContent(`${KURDISH} ${listing.title}`);
          assert.ok(listingHits);
          const listingHit = listingHits.marketplace.find(
            (hit) => hit.id === Number(listing.id)
          );
          assert.ok(listingHit);
          assert.equal(listingHit.title, listing.title);
          assert.equal(searchTokens(listingHit.title).includes(KURDISH), false);

          const guideHits = await searchSiteContent(`${ARABIC} ${guide.title_en}`);
          assert.ok(guideHits);
          const guideHit = guideHits.education.find((hit) => hit.id === Number(guide.id));
          assert.ok(guideHit);
          assert.equal(guideHit.titleEn, guide.title_en);
          assert.equal(guideHit.titleAr, null);
          assert.equal(guideHit.titleCkb, null);
          assert.equal(searchTokens(guideHit.titleEn).includes(ARABIC), false);
        } finally {
          if (parked) await restoreParkedQueueItems(rows);
          await purgeSearchIndex("employer", Number(employer.id));
          await removeSearchRows(rows);
        }
      });
    });
  });
});

async function assertTranslatedTitle(
  entityType: SearchEntityType,
  entityId: number,
  title: string
) {
  const stored = await listTranslations(entityType, entityId);
  const english = stored.find((row) => row.fieldName === "title" && row.locale === "en");
  const arabic = stored.find((row) => row.fieldName === "title" && row.locale === "ar");
  const kurdish = stored.find((row) => row.fieldName === "title" && row.locale === "ckb");
  assert.equal(english?.origin, "human");
  assert.equal(english?.text, title);
  assert.equal(arabic?.origin, "machine");
  assert.equal(arabic?.sourceLocale, "en");
  assert.equal(arabic?.text, `${ARABIC} ${title}`);
  assert.equal(kurdish?.origin, "machine");
  assert.equal(kurdish?.sourceLocale, "en");
  assert.equal(kurdish?.text, `${KURDISH} ${title}`);
}

async function parkOtherQueueItems(keep: Array<[SearchEntityType, number]>) {
  await pool.execute(
    `UPDATE search_index_queue
     SET available_at = DATE_ADD(UTC_TIMESTAMP(), INTERVAL 1 DAY)`
  );
  const clauses = keep.map(() => "(entity_type = ? AND entity_id = ?)").join(" OR ");
  await pool.execute(
    `UPDATE search_index_queue
     SET available_at = UTC_TIMESTAMP()
     WHERE ${clauses}`,
    keep.flatMap(([entityType, entityId]) => [entityType, entityId])
  );
}

async function restoreParkedQueueItems(keep: Array<[SearchEntityType, number]>) {
  const clauses = keep.map(() => "(entity_type = ? AND entity_id = ?)").join(" OR ");
  await pool.execute(
    `UPDATE search_index_queue
     SET available_at = DATE_SUB(available_at, INTERVAL 1 DAY)
     WHERE NOT (${clauses})`,
    keep.flatMap(([entityType, entityId]) => [entityType, entityId])
  );
}

async function removeSearchRows(rows: Array<[SearchEntityType, number]>) {
  for (const [entityType, entityId] of rows) {
    if (entityType === "education") await deleteEducationResource(entityId);
    else await purgeSearchIndex(entityType, entityId);
  }
}

async function withTranslator(run: (calls: TranslatorCall[]) => Promise<void>) {
  pauseInlineDrain();
  const calls: TranslatorCall[] = [];
  const original = globalThis.fetch;
  const previousKey = process.env.AZURE_TRANSLATOR_KEY;
  const previousEmbed = process.env.EMBEDDING_URL;
  process.env.AZURE_TRANSLATOR_KEY = "test-translator-key";
  delete process.env.EMBEDDING_URL;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = requestUrl(input);
    if (url.hostname !== "api.cognitive.microsofttranslator.com") {
      return original(input, init);
    }
    const body = JSON.parse(String(init?.body ?? "[]")) as Array<{ text?: string }>;
    const texts = body.map((item) => item.text ?? "");
    const headers = init?.headers;
    const headerRecord =
      headers && !Array.isArray(headers) && !(headers instanceof Headers)
        ? (headers as Record<string, string>)
        : {};
    calls.push({
      from: url.searchParams.get("from"),
      to: url.searchParams.getAll("to"),
      version: url.searchParams.get("api-version"),
      key: headerRecord["Ocp-Apim-Subscription-Key"] ?? null,
      texts,
    });
    return new Response(
      JSON.stringify(
        texts.map((text) => ({
          translations: [
            { to: "ar", text: `${ARABIC} ${text}` },
            { to: "ku", text: `${KURDISH} ${text}` },
          ],
        }))
      ),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  }) as typeof fetch;

  try {
    await run(calls);
  } finally {
    globalThis.fetch = original;
    if (previousKey === undefined) delete process.env.AZURE_TRANSLATOR_KEY;
    else process.env.AZURE_TRANSLATOR_KEY = previousKey;
    if (previousEmbed === undefined) delete process.env.EMBEDDING_URL;
    else process.env.EMBEDDING_URL = previousEmbed;
  }
}

function pauseInlineDrain() {
  const state = globalThis as typeof globalThis & {
    __agaSearchDrain?: { timer: ReturnType<typeof setTimeout> | null; lastRun: number };
  };
  if (state.__agaSearchDrain?.timer) clearTimeout(state.__agaSearchDrain.timer);
  state.__agaSearchDrain = { timer: null, lastRun: Date.now() };
}

function requestUrl(input: Parameters<typeof fetch>[0]): URL {
  if (typeof input === "string") return new URL(input);
  if (input instanceof URL) return input;
  return new URL(input.url);
}
