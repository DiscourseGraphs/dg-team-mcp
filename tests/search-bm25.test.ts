import assert from "node:assert/strict";
import test from "node:test";
import type { RoamClient } from "@roam-research/roam-tools-local";
import {
  handleSearchNodes,
  rankTitlesBM25,
  SearchNodesSchema,
} from "../src/tools/search-nodes.js";

const doc = (text: string, uid = text, created = 0) => ({
  text,
  uid,
  created,
  author: "Test User",
});

// ── rankTitlesBM25 ────────────────────────────────────────────────────────

test("partial matches are returned — all query words are no longer required", () => {
  const ranked = rankTitlesBM25(
    [doc("Membrane tension regulates assembly")],
    "membrane tension endocytosis",
  );
  assert.equal(ranked.length, 1);
  assert.ok(ranked[0].score > 0);
});

test("titles matching more query words rank higher", () => {
  const ranked = rankTitlesBM25(
    [
      doc("Actin dynamics in cells"),
      doc("Actin assembly at endocytosis sites"),
      doc("Microtubule transport"),
    ],
    "actin endocytosis",
  );
  assert.deepEqual(
    ranked.map((r) => r.text),
    ["Actin assembly at endocytosis sites", "Actin dynamics in cells"],
  );
});

test("titles containing no query word are excluded", () => {
  const ranked = rankTitlesBM25([doc("Microtubule transport")], "actin");
  assert.deepEqual(ranked, []);
});

test("rarer query words count for more than common ones (IDF)", () => {
  const ranked = rankTitlesBM25(
    [
      doc("model of transport"),
      doc("model of endocytosis"),
      doc("model of migration"),
      doc("kinetics of endocytosis"),
    ],
    "model endocytosis",
  );
  const texts = ranked.map((r) => r.text);
  // "endocytosis" (df=2) is rarer than "model" (df=3), so the
  // endocytosis-only title outranks the model-only titles.
  assert.ok(
    texts.indexOf("kinetics of endocytosis") < texts.indexOf("model of transport"),
  );
});

test("shorter titles rank higher when term counts tie (length normalization)", () => {
  const ranked = rankTitlesBM25(
    [doc("Actin assembly dynamics in migrating cells"), doc("Actin")],
    "actin",
  );
  assert.deepEqual(
    ranked.map((r) => r.text),
    ["Actin", "Actin assembly dynamics in migrating cells"],
  );
});

test("query words still match inside longer words, as the old substring filter did", () => {
  const ranked = rankTitlesBM25([doc("Endocytosis review")], "endocyto");
  assert.equal(ranked.length, 1);
});

test("empty query returns no results", () => {
  assert.deepEqual(rankTitlesBM25([doc("Actin")], "   "), []);
});

test("equal scores break by created date, newest first", () => {
  const ranked = rankTitlesBM25(
    [doc("actin ring", "old-uid", 100), doc("actin ring", "new-uid", 200)],
    "actin",
  );
  assert.deepEqual(
    ranked.map((r) => r.uid),
    ["new-uid", "old-uid"],
  );
});

// ── handleSearchNodes (stubbed transport) ─────────────────────────────────

type Row = [string, string, number, string];
const stubClient = (rows: Row[]): RoamClient =>
  ({ call: async () => ({ result: rows }) }) as unknown as RoamClient;

const row = (title: string, uid = title, created = 0): Row => [
  title,
  uid,
  created,
  "Test User",
];

test("handleSearchNodes returns BM25-ranked results with scores", async () => {
  const client = stubClient([
    row("Actin dynamics in cells"),
    row("Actin assembly at endocytosis sites"),
    row("Microtubule transport"),
  ]);
  const response = await handleSearchNodes(client, "actin endocytosis");
  const parsed = JSON.parse(response.content[0].text);
  assert.equal(parsed.count, 2);
  assert.equal(parsed.results[0].text, "Actin assembly at endocytosis sites");
  assert.equal(typeof parsed.results[0].score, "number");
});

test("handleSearchNodes respects the limit after ranking", async () => {
  const client = stubClient([
    row("actin one"),
    row("actin two"),
    row("actin three"),
  ]);
  const response = await handleSearchNodes(client, "actin", undefined, 2);
  const parsed = JSON.parse(response.content[0].text);
  assert.equal(parsed.count, 2);
});

// ── handleSearchNodes pagination (stubbed transport) ──────────────────────

type Page = {
  count: number;
  total_matches: number;
  offset: number;
  next_offset: number | null;
  results: Array<{ uid: string; text: string; score: number; created: number }>;
};

const search = async (
  client: RoamClient,
  query: string,
  limit?: number,
  offset?: number,
): Promise<Page> => {
  const response = await handleSearchNodes(client, query, undefined, limit, offset);
  assert.notEqual(response.isError, true);
  return JSON.parse(response.content[0].text) as Page;
};

// Same title, so every row scores the same and order falls to the tie-break:
// newest first. uid "n7" is therefore rank 1 and "n1" is last.
const tiedRows = (n: number): Row[] =>
  Array.from({ length: n }, (_, i) => row("actin ring", `n${i + 1}`, i + 1));

// A stub that fails the test if the handler reaches the graph at all.
const untouchableClient = (): RoamClient =>
  ({
    call: async () => {
      throw new Error("the graph should not be queried");
    },
  }) as unknown as RoamClient;

test("search_nodes defaults to limit 50 and offset 0, reporting total_matches", async () => {
  const page = await search(stubClient(tiedRows(60)), "actin");
  assert.equal(page.count, 50);
  assert.equal(page.results.length, 50);
  assert.equal(page.total_matches, 60);
  assert.equal(page.offset, 0);
  assert.equal(page.next_offset, 50);
});

test("search_nodes reports no next_offset when everything fits in one page", async () => {
  const page = await search(stubClient(tiedRows(3)), "actin");
  assert.equal(page.count, 3);
  assert.equal(page.total_matches, 3);
  assert.equal(page.next_offset, null);
});

test("following next_offset visits every match once, in ranked order", async () => {
  const client = stubClient(tiedRows(7));
  const everything = await search(client, "actin");

  const seen: string[] = [];
  const offsets: number[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    assert.ok(offsets.length < 10, "next_offset did not terminate");
    offsets.push(offset);
    const page: Page = await search(client, "actin", 3, offset);
    assert.equal(page.offset, offset);
    assert.equal(page.total_matches, 7);
    if (page.next_offset !== null) assert.ok(page.next_offset > offset);
    seen.push(...page.results.map((r) => r.uid));
    offset = page.next_offset;
  }

  assert.deepEqual(offsets, [0, 3, 6]);
  assert.deepEqual(seen, ["n7", "n6", "n5", "n4", "n3", "n2", "n1"]);
  assert.deepEqual(
    seen,
    everything.results.map((r) => r.uid),
  );
});

test("a page is a window onto the full BM25 ranking, with scores rounded as before", async () => {
  const titles = [
    "Actin",
    "Actin assembly at endocytosis sites",
    "Actin dynamics in cells",
    "Endocytosis review of actin and membrane tension in yeast cells",
    "Microtubule transport",
    "Membrane tension",
  ];
  const client = stubClient(titles.map((title) => row(title)));
  const expected = rankTitlesBM25(
    titles.map((title) => doc(title)),
    "actin endocytosis",
  );
  assert.equal(expected.length, 4);

  const page = await search(client, "actin endocytosis", 2, 1);
  assert.equal(page.total_matches, 4);
  assert.equal(page.next_offset, 3);
  assert.deepEqual(
    page.results.map((r) => [r.uid, r.score]),
    expected.slice(1, 3).map((r) => [r.uid, Math.round(r.score * 1000) / 1000]),
  );
});

test("the last page ends exactly at the total with no next_offset", async () => {
  const client = stubClient(tiedRows(6));
  const full = await search(client, "actin", 3, 3);
  assert.equal(full.count, 3);
  assert.deepEqual(
    full.results.map((r) => r.uid),
    ["n3", "n2", "n1"],
  );
  assert.equal(full.next_offset, null);

  const partial = await search(stubClient(tiedRows(7)), "actin", 3, 6);
  assert.equal(partial.count, 1);
  assert.deepEqual(
    partial.results.map((r) => r.uid),
    ["n1"],
  );
  assert.equal(partial.next_offset, null);
});

test("an offset at or past the end returns an empty page, not an error", async () => {
  const client = stubClient(tiedRows(6));
  for (const offset of [6, 7, 1000]) {
    const page = await search(client, "actin", 3, offset);
    assert.deepEqual(page, {
      count: 0,
      total_matches: 6,
      offset,
      next_offset: null,
      results: [],
    });
  }
});

test("limit 0 returns the counts with no results and no next_offset", async () => {
  const client = stubClient(tiedRows(6));
  for (const offset of [0, 2]) {
    const page = await search(client, "actin", 0, offset);
    assert.deepEqual(page, {
      count: 0,
      total_matches: 6,
      offset,
      next_offset: null,
      results: [],
    });
  }
});

test("a query that matches nothing reports zero total_matches", async () => {
  const page = await search(stubClient(tiedRows(3)), "microtubule");
  assert.deepEqual(page, {
    count: 0,
    total_matches: 0,
    offset: 0,
    next_offset: null,
    results: [],
  });
});

test("empty and punctuation-only queries return an empty page without querying the graph", async () => {
  for (const query of ["", "   ", "?!", "— … ()[]", "\n\t"]) {
    assert.deepEqual(await search(untouchableClient(), query), {
      count: 0,
      total_matches: 0,
      offset: 0,
      next_offset: null,
      results: [],
    });
  }
  const page = await search(untouchableClient(), "???", 10, 5);
  assert.equal(page.offset, 5);
  assert.equal(page.next_offset, null);
});

test("each page is ranked from the graph as it is at call time", async () => {
  const rows = tiedRows(4);
  const client = stubClient(rows);
  const first = await search(client, "actin", 2, 0);
  assert.deepEqual(
    first.results.map((r) => r.uid),
    ["n4", "n3"],
  );

  // A newer node arrives between calls and takes rank 1, pushing every
  // existing match down one place: the next page starts by repeating "n3".
  rows.push(row("actin ring", "n5", 5));
  const second = await search(client, "actin", 2, first.next_offset ?? undefined);
  assert.equal(second.total_matches, 5);
  assert.deepEqual(
    second.results.map((r) => r.uid),
    ["n3", "n2"],
  );
});

// ── limit / offset validation ─────────────────────────────────────────────

test("handleSearchNodes rejects negative, fractional and non-finite limit or offset", async () => {
  const bad = [-1, 1.5, -0.5, Number.NaN, Number.POSITIVE_INFINITY];
  for (const value of bad) {
    for (const name of ["limit", "offset"] as const) {
      const response = await handleSearchNodes(
        untouchableClient(),
        "actin",
        undefined,
        name === "limit" ? value : 50,
        name === "offset" ? value : 0,
      );
      assert.equal(response.isError, true, `${name}=${value}`);
      assert.match(response.content[0].text, new RegExp(`${name} must be a non-negative integer`));
    }
  }
});

test("bad limit or offset is reported even when the query is empty", async () => {
  const response = await handleSearchNodes(untouchableClient(), "", undefined, 50, -1);
  assert.equal(response.isError, true);
});

test("SearchNodesSchema defaults limit to 50 and offset to 0", () => {
  const parsed = SearchNodesSchema.parse({ query: "actin" });
  assert.equal(parsed.limit, 50);
  assert.equal(parsed.offset, 0);
  assert.deepEqual(
    SearchNodesSchema.parse({ query: "actin", limit: 0, offset: 0 }),
    { query: "actin", limit: 0, offset: 0 },
  );
});

test("SearchNodesSchema rejects negative, fractional and non-numeric limit or offset", () => {
  for (const name of ["limit", "offset"]) {
    for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "3", null]) {
      const result = SearchNodesSchema.safeParse({ query: "actin", [name]: value });
      assert.equal(result.success, false, `${name}=${String(value)}`);
    }
  }
});
