"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.loadVideosJson = loadVideosJson;
exports.invalidatePoolFile = invalidatePoolFile;
exports.genreOfUrl = genreOfUrl;
exports.getPoolGenreIndex = getPoolGenreIndex;
exports.fetchPoolRows = fetchPoolRows;
exports.retiredUrlSet = retiredUrlSet;
const blob_1 = require("@vercel/blob");
const poolCache_1 = require("./poolCache");
const config_1 = require("./config");
const config_2 = require("./config");
// Load the scraped link dataset (videos.json) from Vercel Blob.
async function loadVideosJson() {
    // THE WHOLE POOL, OVER THE NETWORK, PER REQUEST. This downloads videos.json
    // from blob storage with `cache: 'no-store'`, and both the worker feed and
    // every admin links view call it on every request. The file holds the entire
    // link pool, so that is tens of megabytes fetched to answer a question the
    // same fetch answered a second ago.
    //
    // It is replaced by an upload or a merge, minutes to days apart, and both call
    // invalidatePoolFile() — so the only staleness left is the TTL, and the only
    // cost left is one download per instance per five minutes.
    return (0, poolCache_1.cached)('videosJson', poolCache_1.TTL.pool, loadVideosJsonUncached);
}
function invalidatePoolFile() {
    (0, poolCache_1.invalidate)('videosJson');
    // The genre index is derived from the same blob, so it goes stale at exactly
    // the same moment. Forgetting it here would mean a link uploaded into the
    // website pool kept being served humanizer comments until the TTL lapsed.
    (0, poolCache_1.invalidate)('poolGenres');
}
/**
 * Which genre's pool one URL belongs to.
 *
 * LOOKED UP SERVER-SIDE ON PURPOSE. The click routes take the product from the
 * client when it is given one, which is fine — a wrong product costs one
 * mis-attributed click. The genre is different: it decides which product's
 * comment a worker is told to paste, and a cocodly comment under a humanizer
 * video (or the reverse) is a stranger talking about something else. So it is
 * read from the pool rather than taken on trust.
 *
 * Indexed once per pool fetch, against the same TTL: the blob is already
 * downloaded in full on these paths, and a Map over it costs a fraction of that.
 */
async function genreOfUrl(url) {
    if (!url)
        return config_1.DEFAULT_GENRE;
    const index = await getPoolGenreIndex();
    // A URL the pool has never heard of is the default, not an error: a click can
    // arrive for a link that has just been removed, and the honest answer there is
    // the same one every pre-genre link gets.
    return index.get(url) ?? config_1.DEFAULT_GENRE;
}
/**
 * Every pool URL → its genre. Indexed once per pool fetch, against the same
 * TTL. Also what decides which genre's block applies to a pool link: blocks
 * are per genre (blocked_link.genre), and a link is served in exactly one.
 */
function getPoolGenreIndex() {
    return (0, poolCache_1.cached)('poolGenres', poolCache_1.TTL.pool, async () => {
        const rows = await loadVideosJson().catch(() => []);
        const m = new Map();
        for (const r of rows) {
            const u = String(r?.url ?? '');
            if (u)
                m.set(u, (0, config_1.genreOfRow)(r));
        }
        return m;
    }).catch(() => new Map());
}
async function loadVideosJsonUncached() {
    try {
        return await fetchPoolRows();
    }
    catch {
        return [];
    }
}
/**
 * Download and parse videos.json — THE ONE PLACE THAT DOES, so every reader
 * pays the same (smallest) memory for it.
 *
 * res.text() + JSON.parse, NOT res.json(). At 417k rows the file is 140 MB, and
 * res.json() held ~300 MB more at its peak than this (measured 2026-12-01: rss
 * 905 MB vs 611 MB right after the parse). On a 2 GB function that difference
 * is what got /api/upload killed for running out of memory.
 *
 * Throws on a network error; [] when there is no file yet or it is not a list.
 */
async function fetchPoolRows() {
    const { blobs } = await (0, blob_1.list)({ prefix: 'videos.json' });
    if (!blobs.length)
        return [];
    const res = await fetch(blobs[0].url, {
        headers: { Authorization: `Bearer ${process.env.BLOB_READ_WRITE_TOKEN}` },
        cache: 'no-store',
    });
    if (!res.ok)
        return [];
    let text = await res.text();
    const data = JSON.parse(text);
    text = null;
    if (!Array.isArray(data))
        return [];
    for (const r of data)
        (0, config_1.repairRowPlatform)(r);
    return data;
}
// Which link URLs are retired, given the per-URL distinct-user click counts.
// A link is retired once its clicks reach its engagement-based threshold.
//
// `retirePlatforms` is the set of platforms where retirement is actually on — the
// master switch AND that platform's own retirement switch (see
// getEffectivePlatformLimits). Links on any other platform never retire. This is
// independent of the per-platform HOURLY quota switches, which don't affect
// retirement at all.
function retiredUrlSet(videos, clickCounts, retirePlatforms, 
/** The retirement numbers per platform and genre (getEffectivePlatformLimits().retireTable); absent = the defaults. */
table) {
    const out = new Set();
    for (const v of videos) {
        const url = v.url;
        if (!url)
            continue;
        const platform = String(v.platform ?? '');
        if (!(0, config_2.retiresHere)(retirePlatforms, (0, config_1.genreOfRow)(v), platform))
            continue;
        const n = clickCounts[url] ?? 0;
        if (n > 0 && n >= (0, config_2.retireThreshold)(platform, Number(v.like_count ?? 0), (0, config_2.retireParamsFor)(table, (0, config_1.genreOfRow)(v), platform))) {
            out.add(url);
        }
    }
    return out;
}
