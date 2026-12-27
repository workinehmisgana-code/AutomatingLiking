"use strict";
// The server half of the genre registry: the stored list of added genres.
//
// One app_kv row ('custom_genres') holding the list as JSON — a handful of
// genres, read whole, written whole, so a table would add nothing but a schema.
// lib/genreRegistry.ts writes the list into the shared tables; this module
// decides when.
//
// A second row ('builtin_genre_products') holds the products added to a
// BUILT-IN genre — a new humanizer, say. They are applied through the same
// registry, as entries marked addsToBuiltin (see extraProductsAsGenres), so
// they reach every bundle and the browser exactly as an added genre does.
Object.defineProperty(exports, "__esModule", { value: true });
exports.builtinRelatedIsCustom = builtinRelatedIsCustom;
exports.ensureGenreRegistry = ensureGenreRegistry;
exports.listCustomGenres = listCustomGenres;
exports.listExtraProducts = listExtraProducts;
exports.saveExtraProduct = saveExtraProduct;
exports.deleteExtraProduct = deleteExtraProduct;
exports.saveCustomGenre = saveCustomGenre;
exports.saveGenreRelated = saveGenreRelated;
exports.resetBuiltinRelated = resetBuiltinRelated;
exports.deleteCustomGenre = deleteCustomGenre;
const db_1 = require("./db");
const config_1 = require("./config");
const prompts_1 = require("./prompts");
const genreRegistry_1 = require("./genreRegistry");
const KEY = 'custom_genres';
const EXTRA_KEY = 'builtin_genre_products';
/**
 * A BUILT-IN genre's "what counts as related", when the admin has changed it
 * (Links to verify → ✏️ What counts as related). { [genre]: {subject, keywords} }.
 * The code's own definition stays in lib/prompts.ts as the default, and
 * "Reset to default" removes the entry.
 */
const BUILTIN_RELATED_KEY = 'builtin_genre_related';
/** The built-in genres' related rules as written in code, before any edit. */
const BUILTIN_RELATED_DEFAULT = Object.fromEntries(config_1.BUILTIN_GENRES.map((g) => [g, { ...prompts_1.GENRE_COPY[g].related, keywords: [...prompts_1.GENRE_COPY[g].related.keywords] }]));
async function readBuiltinRelated() {
    const raw = await (0, db_1.getAppState)(BUILTIN_RELATED_KEY).catch(() => null);
    if (!raw)
        return {};
    try {
        const o = JSON.parse(raw);
        return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
    }
    catch {
        return {};
    }
}
/** Put each built-in genre's rule in force: the admin's edit, else the code's. */
function applyBuiltinRelated(over) {
    for (const g of config_1.BUILTIN_GENRES) {
        const o = over[g];
        const related = o && typeof o.subject === 'string' && o.subject.trim() && Array.isArray(o.keywords) && o.keywords.length
            ? { subject: o.subject, keywords: o.keywords.map(String) }
            : BUILTIN_RELATED_DEFAULT[g];
        prompts_1.GENRE_COPY[g] = { ...prompts_1.GENRE_COPY[g], related };
    }
}
let builtinRelated = {};
/** Has the admin changed this built-in genre's related rule? */
function builtinRelatedIsCustom(g) {
    return Boolean(builtinRelated[g]);
}
/** How stale the applied list may get before a request reloads it. */
const MAX_AGE_MS = 60000;
let loadedAt = 0;
let inflight = null;
async function readJsonList(key) {
    const raw = await (0, db_1.getAppState)(key).catch(() => null);
    if (!raw)
        return [];
    try {
        const list = JSON.parse(raw);
        return Array.isArray(list) ? list : [];
    }
    catch {
        return [];
    }
}
/** The added genres alone, as stored. */
const readStored = () => readJsonList(KEY);
/** The products added to built-in genres, as stored. */
const readExtras = () => readJsonList(EXTRA_KEY);
/** Everything the registry applies: added genres, then added products. */
async function readAll() {
    const [genres, extras] = await Promise.all([readStored(), readExtras()]);
    return [...genres, ...(0, genreRegistry_1.extraProductsAsGenres)(extras)];
}
/**
 * Make sure the added genres are applied and no older than a minute.
 *
 * Called at server start (instrumentation.ts) and by the requests that most
 * need to be current — the admin layout, the root layout, the genre switch.
 * Other serverless instances pick a change up within MAX_AGE_MS of their next
 * such request. Never throws: a database blip leaves the last list in force.
 */
async function ensureGenreRegistry(force = false) {
    if (!force && Date.now() - loadedAt < MAX_AGE_MS)
        return currentList;
    if (!inflight) {
        inflight = Promise.all([readAll(), readBuiltinRelated()])
            .then(([list, over]) => {
            (0, genreRegistry_1.applyGenreRegistry)(list);
            builtinRelated = over;
            applyBuiltinRelated(over);
            currentList = list;
            loadedAt = Date.now();
            return list;
        })
            .catch(() => currentList)
            .finally(() => {
            inflight = null;
        });
    }
    return inflight;
}
let currentList = [];
/** The added genres, freshly read (not the products added to built-in ones). */
async function listCustomGenres() {
    return (await ensureGenreRegistry(true)).filter((g) => !g.addsToBuiltin);
}
/** The products added to built-in genres, freshly read. */
async function listExtraProducts() {
    await ensureGenreRegistry(true);
    return readExtras();
}
/**
 * Add a product to a built-in genre (Admin → Genres → Humanizer → Add product).
 * Returns the problems when it is incomplete (nothing is saved then), or the
 * stored list.
 */
async function saveExtraProduct(input) {
    const extras = await readExtras();
    const x = {
        id: String(input.id ?? '').trim().toLowerCase(),
        genre: String(input.genre ?? '').trim(),
        site: String(input.site ?? '').trim().replace(/^https?:\/\//, '').replace(/\/+$/, ''),
        words: String(input.words ?? '').trim().toLowerCase().replace(/\s+/g, ' '),
        note: String(input.note ?? '').trim(),
        seeds: (Array.isArray(input.seeds) ? input.seeds : [])
            .map((t) => String(t).trim())
            .filter(Boolean),
    };
    await ensureGenreRegistry(true);
    // Every name in use anywhere: PRODUCTS holds the built-in ones and every
    // added one, this product included if it is being re-saved — so it is left
    // out, which lets a product be edited without tripping over itself.
    const taken = new Set(config_1.PRODUCTS.filter((p) => p !== x.id || !extras.some((e) => e.id === x.id)));
    const problems = (0, genreRegistry_1.validateExtraProduct)(x, taken);
    if (problems.length)
        return { ok: false, problems };
    const next = [...extras.filter((e) => e.id !== x.id), x];
    await (0, db_1.setAppState)(EXTRA_KEY, JSON.stringify(next));
    await ensureGenreRegistry(true);
    return { ok: true, list: next };
}
/** Remove a product added to a built-in genre. The built-in ones cannot be. */
async function deleteExtraProduct(id) {
    const extras = await readExtras();
    const next = extras.filter((e) => e.id !== id);
    await (0, db_1.setAppState)(EXTRA_KEY, JSON.stringify(next));
    await ensureGenreRegistry(true);
    return next;
}
/**
 * Add a genre, or replace one with the same id. Returns the problems when it is
 * incomplete (nothing is saved then), or the stored list.
 */
async function saveCustomGenre(input, isNew) {
    const list = await readStored();
    const genre = {
        id: String(input.id ?? '').trim().toLowerCase(),
        label: String(input.label ?? '').trim(),
        products: (input.products ?? []).map((p) => ({
            id: String(p.id ?? '').trim().toLowerCase(),
            site: String(p.site ?? '').trim(),
        })),
        copy: (0, genreRegistry_1.completeCopy)(input.copy ?? {}),
        seeds: Object.fromEntries(Object.entries(input.seeds ?? {}).map(([k, v]) => [
            k.trim().toLowerCase(),
            (Array.isArray(v) ? v : []).map((s) => String(s).trim()).filter(Boolean),
        ])),
        searchPhrases: String(input.searchPhrases ?? '').trim(),
    };
    // The products added to built-in genres count as taken names too.
    const problems = (0, genreRegistry_1.validateGenre)(genre, [...list, ...(0, genreRegistry_1.extraProductsAsGenres)(await readExtras())], isNew);
    if (!isNew && !list.some((g) => g.id === genre.id))
        problems.push(`There is no genre "${genre.id}" to edit.`);
    if (problems.length)
        return { ok: false, problems };
    const next = [...list.filter((g) => g.id !== genre.id), genre];
    await (0, db_1.setAppState)(KEY, JSON.stringify(next));
    return { ok: true, list: await listCustomGenres() };
}
/**
 * Change only what counts as RELATED for an added genre — the subject the
 * "Mark unrelated" question asks about, and the keywords that make a title
 * related whatever the model says. Edited from the Links to verify page, next
 * to the button it steers; the rest of the genre is left exactly as stored.
 *
 * Keywords are normalised the way titles are matched (lib/titleClassify:
 * lowercase, letters and digits only), so "study tips" is stored as
 * "studytips" — stored with the space it could never match anything.
 */
async function saveGenreRelated(id, subject, keywords) {
    const s = subject.trim().replace(/\s+/g, ' ');
    const k = Array.from(new Set(keywords.map((w) => w.toLowerCase().replace(/[^a-z0-9]/g, '')).filter(Boolean)));
    if (!s)
        return { ok: false, error: 'Say what a related video is about.' };
    if (k.length === 0)
        return { ok: false, error: 'Give at least one related keyword.' };
    const related = { subject: s, keywords: k };
    // A BUILT-IN genre (humanizer, website, slides): stored as an override of
    // the code's definition, which stays as the default.
    if (config_1.BUILTIN_GENRES.includes(id)) {
        const over = await readBuiltinRelated();
        over[id] = related;
        await (0, db_1.setAppState)(BUILTIN_RELATED_KEY, JSON.stringify(over));
        await ensureGenreRegistry(true);
        return { ok: true, related };
    }
    const list = await readStored();
    const g = list.find((x) => x.id === id);
    if (!g)
        return { ok: false, error: `There is no genre "${id}".` };
    g.copy = { ...g.copy, related };
    await (0, db_1.setAppState)(KEY, JSON.stringify(list));
    await ensureGenreRegistry(true);
    return { ok: true, related };
}
/** A built-in genre back to the related rule written in code. */
async function resetBuiltinRelated(id) {
    const over = await readBuiltinRelated();
    delete over[id];
    await (0, db_1.setAppState)(BUILTIN_RELATED_KEY, JSON.stringify(over));
    await ensureGenreRegistry(true);
    return BUILTIN_RELATED_DEFAULT[id] ?? prompts_1.GENRE_COPY[id].related;
}
/**
 * Remove an added genre. Its links keep their genre field, and read as the
 * default genre from then on — see genreOfRow.
 */
async function deleteCustomGenre(id) {
    const list = await readStored();
    await (0, db_1.setAppState)(KEY, JSON.stringify(list.filter((g) => g.id !== id)));
    return listCustomGenres();
}
