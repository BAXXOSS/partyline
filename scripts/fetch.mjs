// Pulls UK house / electronic club events from Skiddle and Ticketmaster,
// merges them with data/manual.json, and writes data/events.json.
//
//   SKIDDLE_API_KEY=... TICKETMASTER_API_KEY=... node scripts/fetch.mjs
//
// Either key may be missing: that source is skipped and the rest still run.
import { readFile, writeFile } from "node:fs/promises";

const DAYS_AHEAD = Number(process.env.DAYS_AHEAD || 35);
const OUT = process.env.OUT || "data/events.json";
const root = new URL("../", import.meta.url);
const places = JSON.parse(await readFile(new URL("data/places.json", root), "utf8"));
const manual = JSON.parse(await readFile(new URL("data/manual.json", root), "utf8"));

// ---------- helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const today = new Date(); today.setUTCHours(0, 0, 0, 0);
const until = new Date(today); until.setUTCDate(until.getUTCDate() + DAYS_AHEAD);
const key = s => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function getJSON(url, tries = 3) {
  for (let i = 1; ; i++) {
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (res.ok) return res.json();
    if (i >= tries || ![429, 500, 502, 503, 504].includes(res.status))
      throw new Error(`${res.status} ${res.statusText} for ${url.replace(/(api_?key=)[^&]+/i, "$1***")}`);
    await sleep(1500 * i);
  }
}

// ---------- genres ----------
// Order matters: the first match decides which chips an event gets.
const GENRE_RULES = [
  ["Tech House", /tech[\s-]?house/i],
  ["Deep House", /deep[\s-]?house/i],
  ["Minimal", /minimal|micro[\s-]?house|rominimal/i],
  ["Disco", /disco|nu[\s-]?disco|balearic/i],
  ["UK Garage", /\bukg\b|uk[\s-]?garage|speed[\s-]?garage|bassline|\b2[\s-]?step/i],
  ["Techno", /techno/i],
  ["House", /house|afro[\s-]?house|soulful|jackin|acid house|electro house|progressive house/i],
];
// Events tagged only with these are not house-oriented, so they're dropped.
const OFF_TOPIC = /drum\s*(&|and|n)\s*bass|\bdnb\b|\bjungle\b|dubstep|trance|hard\s*(house|dance|style|core)|gabber|hip[\s-]?hop|\br&b\b|\brnb\b|reggaeton|\bgrime\b|\bdrill\b|\brock\b|\bmetal\b|\bindie\b|\bpop\b(?![\s-]?up)|\bcountry\b|\bjazz\b|tribute|comedy/i;

function genresFrom(...texts) {
  const s = texts.flat().filter(Boolean).join(" | ");
  return GENRE_RULES.filter(([, re]) => re.test(s)).map(([g]) => g);
}

// ---------- places ----------
const ALIAS = {
  "newcastle upon tyne": "Newcastle", "newcastle-upon-tyne": "Newcastle", "newcastle on tyne": "Newcastle",
  "londonderry": "Derry", "kingston upon hull": "Hull", "stoke on trent": "Stoke-on-Trent",
  "southend-on-sea": "Southend", "southend on sea": "Southend", "st. albans": "St Albans",
  "city of london": "London", "westminster": "London", "greater london": "London",
};
const byName = new Map(places.map(p => [p.n.toLowerCase(), p]));
function distKm(a, b, c, d) {
  const R = 6371, r = x => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function nearest(lat, lon) {
  let best = null, bd = Infinity;
  for (const p of places) { const d = distKm(lat, lon, p.lat, p.lon); if (d < bd) { bd = d; best = p; } }
  return { p: best, km: bd };
}
// Skiddle also sells tickets abroad (Tenerife, Ibiza, Dublin…): keep the UK only.
function inUK(lat, lon, country) {
  const c = String(country || "").trim().toLowerCase();
  if (c && !/^(gb|gbr|uk|united kingdom|great britain|england|scotland|wales|northern ireland)$/.test(c)) return false;
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || (!la && !lo)) return true; // no coordinates: trust the town match
  if (la < 49.8 || la > 60.9 || lo < -8.7 || lo > 1.8) return false;
  if (lo < -5.45 && la > 51.3 && la < 54.02) return false; // Republic of Ireland south of NI (Cornwall sits below 51.3)
  const fermanagh = la > 54.1 && la < 54.6 && lo > -8.2;
  if (lo < -7.5 && la < 55.5 && !fermanagh) return false;  // Republic of Ireland west of NI (Donegal, Sligo…)
  return true;
}
// Returns {c: city name shown on the site, r: region}
function placeFor(town, lat, lon) {
  const t = String(town || "").trim();
  const named = byName.get(ALIAS[t.toLowerCase()]?.toLowerCase() || t.toLowerCase());
  if (named) return { c: named.n, r: named.r };
  const la = Number(lat), lo = Number(lon);
  if (Number.isFinite(la) && Number.isFinite(lo) && (la || lo)) {
    const { p, km } = nearest(la, lo);
    // London is big: anything within 25 km of the centre counts as London.
    if (p.n === "London" ? km < 25 : km < 12) return { c: p.n, r: p.r };
    return { c: t || p.n, r: p.r };
  }
  return t ? { c: t, r: "" } : null;
}

// ---------- Skiddle ----------
// Docs: https://github.com/Skiddle/web-api/wiki
async function skiddle(apiKey) {
  const out = [];
  const limit = 100;
  for (let offset = 0, total = Infinity; offset < total && offset < 5000; offset += limit) {
    const u = new URL("https://www.skiddle.com/api/v1/events/search/");
    Object.entries({
      api_key: apiKey, eventcode: "CLUB", minDate: ymd(today), maxDate: ymd(until),
      order: "date", description: 1, limit, offset,
    }).forEach(([k, v]) => u.searchParams.set(k, v));
    const j = await getJSON(u.toString());
    if (j.error && j.error !== 0) throw new Error(`Skiddle error: ${j.errormessage || j.error}`);
    total = Number(j.totalcount || 0);
    for (const e of j.results || []) {
      if (e.cancelled === "1" || e.cancelled === 1 || e.cancelled === true) continue;
      const genreNames = (e.genres || []).map(g => g.name);
      const g = genresFrom(genreNames, e.eventname, e.description);
      const offTopic = OFF_TOPIC.test(genreNames.join(" ")) || (!genreNames.length && OFF_TOPIC.test(e.eventname));
      if (!g.length) continue;
      // e.g. a drum & bass night that only mentions "house" in its blurb
      if (offTopic && !genresFrom(genreNames).length) continue;
      const v = e.venue || {};
      if (!inUK(v.latitude, v.longitude, v.country)) continue;
      const pl = placeFor(v.town, v.latitude, v.longitude);
      if (!pl) continue;
      const doors = e.openingtimes?.doorsopen, close = e.openingtimes?.doorsclose;
      const min = e.ticketpricing?.minPrice, max = e.ticketpricing?.maxPrice;
      out.push({
        id: "sk-" + e.id, d: String(e.date || e.startdate || "").slice(0, 10),
        time: doors ? `${doors.slice(0, 5)}${close ? " – " + close.slice(0, 5) : ""}` : undefined,
        t: e.eventname, v: v.name, c: pl.c, r: pl.r, g,
        lu: (e.artists || []).map(a => a.name).filter(Boolean).slice(0, 14).join(" · ") || undefined,
        p: min ? (max && Number(max) > Number(min) ? `£${min} – £${max}` : `from £${min}`) : (e.entryprice ? (/^\d+(\.\d+)?$/.test(String(e.entryprice).trim()) ? `£${String(e.entryprice).trim()}` : String(e.entryprice)) : undefined),
        img: e.imageurl || undefined, url: e.link, src: "Skiddle",
      });
    }
    await sleep(400);
  }
  return out;
}

// ---------- Ticketmaster ----------
// Docs: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/
async function ticketmaster(apiKey) {
  const out = [];
  const size = 200;
  // Deep paging is capped at 1000 results, so ask a week at a time.
  for (let start = new Date(today); start < until; start.setUTCDate(start.getUTCDate() + 7)) {
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 7);
    for (let page = 0, pages = 1; page < pages && (page + 1) * size <= 1000; page++) {
      const u = new URL("https://app.ticketmaster.com/discovery/v2/events.json");
      Object.entries({
        apikey: apiKey, countryCode: "GB", classificationName: "Dance/Electronic",
        startDateTime: start.toISOString().slice(0, 19) + "Z",
        endDateTime: (end > until ? until : end).toISOString().slice(0, 19) + "Z",
        sort: "date,asc", size, page, locale: "*",
      }).forEach(([k, v]) => u.searchParams.set(k, v));
      const j = await getJSON(u.toString());
      pages = j.page?.totalPages || 0;
      for (const e of j._embedded?.events || []) {
        if (e.dates?.status?.code === "cancelled") continue;
        const cls = (e.classifications || []).flatMap(c => [c.genre?.name, c.subGenre?.name]).filter(n => n && n !== "Undefined");
        const acts = (e._embedded?.attractions || []).map(a => a.name);
        let g = genresFrom(cls, e.name, e.info, e.pleaseNote);
        const offTopic = OFF_TOPIC.test(cls.join(" ") + " " + e.name);
        if (!g.length && offTopic) continue;
        if (!g.length) g = ["Electronic"];
        const v = e._embedded?.venues?.[0] || {};
        const pl = placeFor(v.city?.name, v.location?.latitude, v.location?.longitude);
        if (!pl) continue;
        const pr = (e.priceRanges || [])[0];
        const img = (e.images || []).filter(i => i.ratio === "16_9").sort((a, b) => a.width - b.width)[0]?.url;
        out.push({
          id: "tm-" + e.id, d: e.dates?.start?.localDate,
          time: e.dates?.start?.localTime ? e.dates.start.localTime.slice(0, 5) + " – late" : undefined,
          t: e.name, v: v.name, c: pl.c, r: pl.r, g,
          lu: acts.slice(0, 14).join(" · ") || undefined,
          p: pr?.min ? `from £${Number(pr.min).toFixed(2).replace(/\.00$/, "")}` : undefined,
          img, url: e.url, src: "Ticketmaster",
        });
      }
      await sleep(250); // Ticketmaster allows 5 requests a second
    }
  }
  return out;
}

// ---------- merge ----------
function dedupe(events) {
  // Same night at the same venue from two sources → keep one card, keep both links.
  const seen = new Map();
  for (const e of events) {
    const k = e.d + "|" + key(e.v).slice(0, 10) + "|" + key(e.t).slice(0, 10);
    const prev = seen.get(k);
    if (!prev) { seen.set(k, { ...e, links: [{ src: e.src, url: e.url }] }); continue; }
    if (e.url && !prev.links.some(l => l.url === e.url || l.src === e.src)) prev.links.push({ src: e.src, url: e.url });
    for (const f of ["lu", "time", "p", "img"]) if (!prev[f] && e[f]) prev[f] = e[f];
    prev.g = [...new Set([...prev.g, ...e.g])].filter((x, _, a) => x !== "Electronic" || a.length === 1);
  }
  return [...seen.values()];
}

const sources = {};
const all = [];
for (const [name, envKey, fn] of [["Skiddle", "SKIDDLE_API_KEY", skiddle], ["Ticketmaster", "TICKETMASTER_API_KEY", ticketmaster]]) {
  const k = process.env[envKey];
  if (!k) { sources[name] = { ok: false, count: 0, note: `${envKey} not set` }; console.warn(`! ${name}: ${envKey} not set, skipped`); continue; }
  try {
    const got = await fn(k);
    all.push(...got);
    sources[name] = { ok: true, count: got.length };
    console.log(`✓ ${name}: ${got.length} events`);
  } catch (err) {
    sources[name] = { ok: false, count: 0, note: String(err.message || err) };
    console.error(`✗ ${name}: ${err.message || err}`);
  }
}
const regionOf = Object.fromEntries(places.map(p => [p.n, p.r]));
const man = manual.map(e => ({ ...e, r: e.r || regionOf[e.c] || "", src: e.src || "Manual" }));
sources.Manual = { ok: true, count: man.length };

const merged = dedupe([...all, ...man]) // API results first so they win over manual copies
  .filter(e => e.d && e.d >= ymd(today) && e.d <= ymd(until) && e.t)
  .sort((a, b) => a.d.localeCompare(b.d) || (a.c || "").localeCompare(b.c || "") || a.t.localeCompare(b.t));

for (const e of merged) for (const f of Object.keys(e)) if (e[f] === undefined || e[f] === "") delete e[f];
await writeFile(new URL(OUT, root), JSON.stringify({ updated: new Date().toISOString(), sources, events: merged }));
console.log(`→ ${merged.length} events written to ${OUT}`);
