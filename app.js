{
const GENRES = ["House", "Tech House", "Deep House", "Minimal", "Techno", "Disco", "UK Garage", "Electronic"];
const REGIONS = ["London", "South East", "South West", "Midlands", "East", "North West", "Yorkshire", "North East", "Scotland", "Wales", "Northern Ireland"];
const TABS = [["tonight", "Tonight"], ["weekend", "This weekend"], ["week", "Next 7 days"], ["soon", "Coming up"]];
const PAGE = 60;
const SK = "https://www.skiddle.com/whats-on/";
const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"], MON = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

const $ = i => document.getElementById(i);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const safeUrl = u => /^https?:\/\//i.test(String(u || "")) ? esc(u) : "#";
const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

let EVENTS = [], PLACES = [], REGION = {}, PLACE = {}, shown = PAGE;
const st = { when: "week", genres: [], region: "All", city: "All", q: "" };
try { Object.assign(st, JSON.parse(localStorage.getItem("radar-filters") || "{}")); } catch (e) {}
const save = () => { try { localStorage.setItem("radar-filters", JSON.stringify(st)); } catch (e) {} };

function windows() {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const add = n => { const d = new Date(t); d.setDate(d.getDate() + n); return d; };
  const dow = t.getDay(), toSun = dow === 0 ? 0 : 7 - dow;
  return { tonight: [t, t], weekend: [add(Math.max(0, toSun - 2)), add(toSun)], week: [t, add(6)], soon: [t, add(60)] };
}
const inWin = (e, w) => { const d = parse(e.d); return d >= w[0] && d <= w[1]; };

function filtered() {
  const w = windows()[st.when], q = st.q.trim().toLowerCase();
  return EVENTS.filter(e => inWin(e, w)
    && (st.region === "All" || e.r === st.region)
    && (st.city === "All" || e.c === st.city)
    && (!st.genres.length || e.g.some(g => st.genres.includes(g)))
    && (!q || [e.t, e.v, e.c, e.r, e.lu, e.g.join(" ")].join(" ").toLowerCase().includes(q)));
}

function links(c) {
  const p = PLACE[c] || {}, q = encodeURIComponent(c);
  return `${p.ra ? `<a href="https://ra.co/events/uk/${esc(p.ra)}" target="_blank" rel="noopener">RA</a>` : ""}
  <a href="${SK}${encodeURIComponent(p.sk || c.replace(/ /g, "-"))}/house-events/" target="_blank" rel="noopener">Skiddle</a>
  <a href="https://www.ticketmaster.co.uk/search?q=house%20${q}" target="_blank" rel="noopener">Ticketmaster</a>
  <a href="https://dice.fm/search?query=${q}" target="_blank" rel="noopener">Dice</a>`;
}

function card(e) {
  const d = parse(e.d);
  const tix = (e.links || [{ src: e.src, url: e.url }]).filter(l => l.url)
    .map(l => `<a href="${safeUrl(l.url)}" target="_blank" rel="noopener">▸ ${esc(l.src || "Tickets")}</a>`).join("");
  return `<article class="ev">
    <div class="date"><span>${DOW[d.getDay()]}</span><b>${String(d.getDate()).padStart(2, "0")}</b><span>${MON[d.getMonth()]}</span></div>
    <div>
      <h3>${esc(e.t)}</h3>
      <div class="meta">${esc(e.v)} <i>·</i> ${esc(e.c)}${e.r ? ` <i>(${esc(e.r)})</i>` : ""}${e.time ? ` <i>·</i> ${esc(e.time)}` : ""}${e.p ? ` <i>·</i> ${esc(e.p)}` : ""}</div>
      ${e.lu ? `<div class="lineup">${esc(e.lu)}</div>` : ""}
      <div class="tags">${e.g.map(g => `<span class="tag">${esc(g)}</span>`).join("")}</div>
      ${e.n ? `<div class="note">! ${esc(e.n)}</div>` : ""}
      <div class="links">${tix}</div>
    </div>
    ${e.img ? `<img class="thumb" src="${safeUrl(e.img)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ""}
  </article>`;
}

function render() {
  $("when").innerHTML = TABS.map(([k, l]) => `<button role="tab" aria-selected="${st.when === k}" data-w="${k}">${l}</button>`).join("");
  $("genres").innerHTML = `<span>Genre</span>` + ["All", ...GENRES].map(g => `<button class="chip" data-g="${g}" aria-pressed="${g === "All" ? !st.genres.length : st.genres.includes(g)}">${g}</button>`).join("");
  $("regions").innerHTML = `<span>Region</span>` + ["All", ...REGIONS].map(r => `<button class="chip" data-r="${r}" aria-pressed="${st.region === r}">${r}</button>`).join("");

  const t0 = windows().tonight[0];
  const counts = {};
  for (const e of EVENTS) if (parse(e.d) >= t0) counts[e.c] = (counts[e.c] || 0) + 1;
  // every UK city, plus any other town the feed found events in
  const names = [...new Set([...PLACES.map(p => p.n), ...EVENTS.map(e => e.c)])]
    .filter(c => st.region === "All" || (REGION[c] || EVENTS.find(e => e.c === c)?.r) === st.region).sort();
  if (st.city !== "All" && !names.includes(st.city)) st.city = "All";
  $("citySel").innerHTML = `<option value="All">All ${st.region === "All" ? "UK" : esc(st.region)} cities (${names.length})</option>` +
    names.map(c => `<option value="${esc(c)}"${st.city === c ? " selected" : ""}>${esc(c)}${counts[c] ? " · " + counts[c] + " events" : ""}</option>`).join("");
  $("moreH").textContent = st.city !== "All" ? st.city.toUpperCase() + " LISTINGS" : (st.region === "All" ? "EVERY UK CITY" : st.region.toUpperCase());
  $("cityLinks").innerHTML = (st.city !== "All" ? [st.city] : names)
    .map(c => `<div class="city"><span class="n">${esc(c)}</span><span class="small">${counts[c] || "–"}</span><div class="l">${links(c)}</div></div>`).join("");

  const list = filtered();
  const label = TABS.find(t => t[0] === st.when)[1].toLowerCase();
  $("count").textContent = `${list.length} event${list.length === 1 ? "" : "s"} · ${label}${st.region !== "All" ? " · " + st.region : ""}${st.city !== "All" ? " · " + st.city : ""}${st.genres.length ? " · " + st.genres.join(", ") : ""}`;
  if (!list.length) {
    const c = st.city !== "All" ? st.city : "";
    $("list").innerHTML = `<div class="empty">Nothing on Partyline for that yet.<br>Try a wider time tab${c ? `, or check the live listings for ${esc(c)}: ${links(c)}` : "."}</div>`;
  } else {
    let last = "", h = "";
    for (const e of list.slice(0, shown)) {
      if (e.d !== last) { const d = parse(e.d); h += `<div class="day">${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}</div>`; last = e.d; }
      h += card(e);
    }
    if (list.length > shown) h += `<button class="more" data-more>Show more (${list.length - shown} left)</button>`;
    $("list").innerHTML = h;
  }
  const w = windows();
  $("sTonight").textContent = EVENTS.filter(e => inWin(e, w.tonight)).length;
  $("sWeekend").textContent = EVENTS.filter(e => inWin(e, w.weekend)).length;
  $("sCities").textContent = new Set(EVENTS.filter(e => inWin(e, w.soon)).map(e => e.c)).size;
  save();
}

function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${Math.max(m, 1)} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} hour${h === 1 ? "" : "s"} ago` : `${Math.round(h / 24)} days ago`;
}

document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-w],[data-g],[data-r],[data-more]"); if (!b) return;
  if (b.dataset.more !== undefined) { shown += PAGE; render(); return; }
  if (b.dataset.w) st.when = b.dataset.w;
  if (b.dataset.r) { st.region = b.dataset.r; st.city = "All"; }
  if (b.dataset.g) { const g = b.dataset.g; st.genres = g === "All" ? [] : st.genres.includes(g) ? st.genres.filter(x => x !== g) : [...st.genres, g]; }
  shown = PAGE; render();
});
$("q").value = st.q;
$("q").addEventListener("input", e => { st.q = e.target.value; shown = PAGE; render(); });
$("citySel").addEventListener("change", e => { st.city = e.target.value; if (st.city !== "All" && REGION[st.city]) st.region = REGION[st.city]; shown = PAGE; render(); });

// clock
const tick = () => {
  const n = new Date();
  // built by hand: browser date formatting can slip invisible direction marks into the text
  const hms = [n.getHours(), n.getMinutes(), n.getSeconds()].map(x => String(x).padStart(2, "0"));
  $("clock").innerHTML = hms.map(p => [...p].map(d => `<span class="dg">${d}</span>`).join("")).join('<span class="cl" aria-hidden="true"></span>');
  $("clock").setAttribute("aria-label", hms.join(":"));
  $("today").textContent = `${DOW[n.getDay()]} ${n.getDate()} ${MON[n.getMonth()]}`;
};
tick(); setInterval(tick, 1000);

// intro cube
const intro = $("intro");
$("enter").addEventListener("click", () => { intro.classList.add("entering"); setTimeout(() => intro.classList.add("gone"), 550); });
addEventListener("keydown", e => { if (!intro.classList.contains("gone") && (e.key === "Enter" || e.key === " ")) $("enter").click(); });

// data
(async () => {
  try {
    const [p, ev] = await Promise.all([
      fetch("data/places.json").then(r => r.json()),
      fetch("data/events.json", { cache: "no-cache" }).then(r => r.json()),
    ]);
    PLACES = p; REGION = Object.fromEntries(p.map(x => [x.n, x.r])); PLACE = Object.fromEntries(p.map(x => [x.n, x]));
    EVENTS = (ev.events || []).filter(e => e.d && Array.isArray(e.g));
    $("updated").textContent = `Last updated ${ago(ev.updated)} (${new Date(ev.updated).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}).`;
    $("srcs").innerHTML = Object.entries(ev.sources || {}).map(([k, s]) =>
      `<div>${s.ok ? "●" : "○"} ${esc(k)}: ${s.ok ? `${s.count} events` : esc(s.note || "unavailable")}</div>`).join("");
  } catch (err) {
    $("updated").textContent = "Couldn't load the events feed. Try refreshing.";
  }
  render();
})();
render();
}
