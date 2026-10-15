// Client side of the site's analytics pipeline.
// Sends events to the Worker and fills in the homepage footnote (counts, sparkline, live dot).
//
// Expected GET /stats.json shape:
// {
//   "visitors_total": 1337, "countries_total": 42,
//   "top_click_month": "project:paperrank" | null,
//   "daily": [{ "day": "2026-09-15", "visitors": 12 }, ...],   // last 30 days, oldest first
//   "last_event": { "ts": 1760000000000, "type": "click", "country": "DE", "path": "/", "target": "project:paperrank" } | null
// }
(() => {
  // Set to the Worker origin (e.g. "https://api.example.com") once it's deployed.
  const API_BASE = "";
  const POLL_MS = 20_000;
  const LIVE_WINDOW_MS = 5 * 60_000;

  const $ = (id) => document.getElementById(id);
  const dot = $("live-dot");
  const spark = $("sparkline");
  const caption = $("live-caption");
  const statLine = $("stat-line");
  const setCaption = (text) => { if (caption) caption.textContent = text; };

  // ---------- ingest ----------
  const send = (type, data = {}) => {
    if (!API_BASE) return;
    const body = JSON.stringify({ type, path: location.pathname, ref: document.referrer, ...data });
    navigator.sendBeacon(`${API_BASE}/e`, new Blob([body], { type: "text/plain" }));
  };

  send("pageview");

  document.addEventListener("click", (e) => {
    const el = e.target.closest("a, [data-track]");
    if (!el) return;
    const target = el.dataset.track || el.getAttribute("href") || "";
    let type = "click";
    if (target === "resume_download") type = "resume_download";
    else if (target.startsWith("outbound:") || (el.host && el.host !== location.host)) type = "outbound";
    send(type, { target });
  });

  // ---------- rendering ----------
  const LABELS = {
    "project:spine-mlops": "spine-surgery MLOps",
    "project:paperrank": "PaperRank",
    "project:jobradar": "job radar",
    "resume_download": "the resume",
    "outbound:github": "GitHub",
    "outbound:linkedin": "LinkedIn",
  };
  const PAGE_LABELS = { "/": "the homepage", "/how-this-works.html": "how this works" };

  const regionName = (() => {
    try {
      const dn = new Intl.DisplayNames(["en"], { type: "region" });
      return (cc) => (cc && cc !== "XX" ? dn.of(cc) : "somewhere");
    } catch {
      return (cc) => cc || "somewhere";
    }
  })();

  const labelFor = (ev) => {
    if (ev.target) return LABELS[ev.target] || ev.target;
    const path = ev.path?.replace(/^\/[^/]+(?=\/)/, "") || "/"; // tolerate a GitHub Pages project prefix
    return PAGE_LABELS[path] || PAGE_LABELS[ev.path] || ev.path || "the site";
  };

  const ago = (ms) => {
    const units = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]];
    for (const [name, size] of units) {
      const n = Math.floor(ms / size);
      if (n >= 1) return `${n} ${name}${n === 1 ? "" : "s"} ago`;
    }
    return "just now";
  };

  const drawSparkline = (values) => {
    if (!spark) return;
    const W = 60, H = 12;
    if (!values.length) {
      spark.innerHTML = `<path class="base" d="M0 ${H - 0.5} H${W}"/>`;
      return;
    }
    const max = Math.max(1, ...values);
    const step = values.length > 1 ? W / (values.length - 1) : 0;
    const pts = values.map((v, i) => [i * step, H - 1 - (v / max) * (H - 2)]);
    const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
    const [lx, ly] = pts[pts.length - 1];
    spark.innerHTML = `<path d="${d}"/><circle cx="${lx}" cy="${ly}" r="1.4"/>`;
    const total = values.reduce((a, b) => a + b, 0);
    spark.setAttribute("aria-label", `${total.toLocaleString()} visitors in the last 30 days`);
  };

  let lastSeenTs = null;

  const render = (s) => {
    drawSparkline((s.daily || []).map((d) => d.visitors));

    const visitors = (s.visitors_total ?? 0).toLocaleString();
    const countries = (s.countries_total ?? 0).toLocaleString();
    let line = `${visitors} people from ${countries} ${s.countries_total === 1 ? "country" : "countries"} have visited. Last 30 days:`;
    if (s.top_click_month) {
      line = `Most clicked this month: ${LABELS[s.top_click_month] || s.top_click_month}. ` + line;
    }
    statLine.textContent = line;

    const ev = s.last_event;
    if (!ev) {
      setCaption("");
      return;
    }
    const age = Date.now() - ev.ts;
    const live = age < LIVE_WINDOW_MS;
    setCaption(live
      ? `Someone in ${regionName(ev.country)} just opened ${labelFor(ev)}.`
      : `The last visit was ${ago(age)}.`);
    dot.classList.toggle("on", live);

    if (lastSeenTs !== null && ev.ts !== lastSeenTs) {
      dot.classList.remove("blink");
      void dot.offsetWidth; // restart the animation
      dot.classList.add("blink");
    }
    lastSeenTs = ev.ts;
  };

  const poll = async () => {
    try {
      const res = await fetch(`${API_BASE}/stats.json`, { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      render(await res.json());
    } catch {
      statLine.textContent = "The visitor counter is offline right now.";
      if (spark) spark.innerHTML = "";
      setCaption("");
    }
  };

  // Pages without the footnote only send events.
  if (!statLine) return;

  if (!API_BASE) return;

  poll();
  setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
})();
