// Client side of the site's analytics pipeline.
// Sends events to the Worker and renders the live bits (sparkline, dot, caption, footer).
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
  const footer = $("footer-stats");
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
    const s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return `${s}s ago`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m ago`;
    const h = Math.round(m / 60);
    if (h < 48) return `${h}h ago`;
    return `${Math.round(h / 24)}d ago`;
  };

  const drawSparkline = (values) => {
    const W = 90, H = 18;
    if (!values.length) {
      spark.innerHTML = `<path class="base" d="M0 ${H - 0.5} H${W}"/>`;
      return;
    }
    const max = Math.max(1, ...values);
    const step = values.length > 1 ? W / (values.length - 1) : 0;
    const pts = values.map((v, i) => [i * step, H - 1 - (v / max) * (H - 2)]);
    const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
    const [lx, ly] = pts[pts.length - 1];
    spark.innerHTML = `<path d="${d}"/><circle cx="${lx}" cy="${ly}" r="1.6"/>`;
    const total = values.reduce((a, b) => a + b, 0);
    spark.setAttribute("aria-label", `${total.toLocaleString()} visitors in the last 30 days`);
  };

  let lastSeenTs = null;

  const render = (s) => {
    drawSparkline((s.daily || []).map((d) => d.visitors));

    const parts = [
      `${(s.visitors_total ?? 0).toLocaleString()} visitors`,
      `${(s.countries_total ?? 0).toLocaleString()} countries`,
    ];
    if (s.top_click_month) parts.push(`top click this month: ${LABELS[s.top_click_month] || s.top_click_month}`);
    footer.textContent = parts.join(" · ");

    const ev = s.last_event;
    if (!ev) {
      setCaption("no visits yet");
      return;
    }
    const age = Date.now() - ev.ts;
    const live = age < LIVE_WINDOW_MS;
    setCaption(live
      ? `someone in ${regionName(ev.country)} just opened ${labelFor(ev)}`
      : `last visit ${ago(age)}`);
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
      setCaption("telemetry offline");
    }
  };

  if (!API_BASE) {
    drawSparkline([]);
    return;
  }

  poll();
  setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
})();
