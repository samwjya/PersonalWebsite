# Personal Website — Plan

## Goal
A minimal portfolio site (about, experience, projects, resume) whose one distinctive feature is **real, live telemetry** from an analytics pipeline I built. The site doubles as a working demo of a data pipeline for DE / platform / MLOps roles.

**Constraint:** $0/month, no surprise-bill risk.

---

## Architecture

```
Browser (GitHub Pages static site)
   │  sendBeacon(event)            fetch /stats.json (poll 15–30s)
   ▼                                 ▲
Cloudflare Worker  ──────────────────┘
   │  insert / query
   ▼
Cloudflare D1 (SQLite)
   ▲
Cron Trigger (nightly): rollups + retention cleanup
```

| Piece | Choice | Why |
|---|---|---|
| Site hosting | GitHub Pages | Free, deploys on push |
| Ingest + API | Cloudflare Worker | Free 100k req/day; over limit = requests fail, not billed |
| Storage | Cloudflare D1 | Free 5GB, SQL instead of DynamoDB key design |
| Scheduled jobs | Workers Cron Triggers | Free, built in |
| Admin auth | Cloudflare Access | Free ≤50 users, zero auth code |
| Domain (optional, ~$10/yr) | DNS on Cloudflare | Lets the API live at `api.mydomain` (first-party, mostly dodges adblockers) and lets Access protect `/admin` |

---

## Site structure

- **Header:** name + nav (About · Experience · Projects · Stats) + tiny 30-day visitor sparkline + "live" dot
- **About:** one-liner + short paragraph
- **Now:** 3–4 lines on what I'm working on this month
- **Experience:** TipTip (data team, AI product), RA in Prof. Rabbi's lab
- **Projects:** cards with a small architecture diagram each (spine-surgery MLOps, PaperRank, job radar, this site)
- **Resume:** tracked download
- **Footer:** `1,337 visitors · 42 countries · top click this month: X · how this works →`
- **`/stats`** (public): aggregate dashboard + pipeline health
- **`/how-this-works`**: architecture diagram, data flow, privacy approach, cost ($0)
- **`/admin`** (private, behind Access): raw events, referrers, resume downloads

---

## Design direction
**"Live data as texture"** with spec-sheet typography.

- Near-white / near-black, lots of whitespace, one accent color
- Sans for body, monospace for labels, numbers, section markers (`01 — About`)
- Thin rules, small-caps labels, datasheet feel
- The only motion on the page is real data: sparkline ticks, live dot blinks on a real event
- Live caption: "someone in Germany just opened PaperRank"; when idle, show "last visit 3h ago" instead of hiding (avoid looking dead at low traffic)
- Must work on mobile, respect `prefers-reduced-motion`, support dark mode

**Skip:** heavy animations, skill bars, terminal mode, blog (unless I'll actually write).

---

## Event tracking

### Client
```js
const send = (type, data = {}) =>
  navigator.sendBeacon("https://api.mydomain/e",
    JSON.stringify({ type, path: location.pathname, ref: document.referrer, ...data }));

send("pageview");
document.addEventListener("click", e => {
  const el = e.target.closest("a, [data-track]");
  if (el) send("click", { target: el.dataset.track || el.href });
});
```

Event types: `pageview`, `click`, `resume_download`, `outbound` (GitHub, LinkedIn).

### Worker endpoints
| Route | Access | Purpose |
|---|---|---|
| `POST /e` | public | Ingest one event |
| `GET /stats.json` | public | Aggregates for footer, header sparkline, `/stats`, live feed. Cached ~15s via Cache API |
| `GET /admin/events` | Access-protected | Raw events, filters |

### Ingest validation
- Check `Origin` matches my domain; CORS locked to it
- Whitelist `type`, cap field lengths, drop malformed payloads
- Drop obvious bots by user-agent (`bot`, `crawler`, `spider`, headless)
- Simple rate limit per visitor_id (e.g. ≤ 60 events/min)

---

## Data model (D1)

```sql
CREATE TABLE events (
  id          INTEGER PRIMARY KEY,
  ts          INTEGER NOT NULL,        -- unix ms
  type        TEXT NOT NULL,           -- pageview | click | resume_download | outbound
  path        TEXT,
  target      TEXT,
  ref_host    TEXT,                    -- referrer hostname only
  country     TEXT,                    -- from request.cf.country
  visitor_id  TEXT,                    -- daily salted hash, see Privacy
  device      TEXT                     -- mobile | desktop
);
CREATE INDEX idx_events_ts ON events(ts);
CREATE INDEX idx_events_type_ts ON events(type, ts);

CREATE TABLE daily_rollup (
  day        TEXT NOT NULL,            -- YYYY-MM-DD
  metric     TEXT NOT NULL,            -- visitors | pageviews | clicks:<target> | country:<cc>
  value      INTEGER NOT NULL,
  PRIMARY KEY (day, metric)
);
```

- Nightly cron: compute `daily_rollup` for yesterday, delete raw events older than 90 days
- `/stats.json` reads rollups for history, raw events for today + live feed

---

## Privacy
- **No raw IPs stored, no cookies.**
- Geolocation from `request.cf.country`; never handle IP for location
- Unique visitors: `sha256(ip + user_agent + day + daily_salt)`. Salt rotates daily and old salts are discarded, so IDs can't be linked across days or reversed
- Referrer stored as hostname only
- Public live feed shows **country only**, never city (small towns can identify people)
- One-line notice on site: "No cookies. No IPs stored. See how this works."

---

## Milestones

**0. Setup**
- [ ] Repo, GitHub Pages, (optional) domain + Cloudflare DNS
- [x] Decide site tooling: plain HTML/CSS/JS (no build step)

**1. Static site**
- [x] Layout, typography, dark mode, mobile
- [ ] About, Now, Experience, Projects, Resume
- [ ] Architecture diagrams for each project

**2. Ingest pipeline**
- [ ] Worker + D1 via `wrangler`, schema migration
- [ ] `POST /e` with validation, bot filter, hashing
- [ ] Client beacon script; verify events land

**3. Public stats**
- [ ] `GET /stats.json` with caching
- [ ] Footer counter
- [ ] `/stats` page: visitors over time, countries, top pages, top clicks, referrers (aggregated)

**4. Live layer**
- [ ] Header sparkline (30 days)
- [ ] Polling every 15–30s; live dot + "someone in X just opened Y"
- [ ] Idle state: "last visit Nh ago"

**5. Admin**
- [ ] `/admin` page + `/admin/events` behind Cloudflare Access
- [ ] Resume download log, referrer breakdown, raw event table

**6. Ops + writeup**
- [ ] Nightly cron: rollups + 90-day retention
- [ ] Pipeline health on `/stats`: events today, last event time, Worker latency
- [ ] `/how-this-works` page
- [ ] GitHub Actions: deploy site on push, `wrangler deploy` for Worker

**Later (maybe)**
- WebSockets via Durable Objects instead of polling
- Job radar live feed on homepage once that project exists

---

## Open decisions
- Buy a domain? (needed for first-party API + clean Access setup)
- Plain HTML vs Astro
- Exact accent color / fonts. Mock up before building