# signalk-advanced-maintenance-tracker — Implementation Specification

Status: draft v1
Supersedes the high-level [initial-spec.md](initial-spec.md) with concrete implementation detail.

---

## 1. Overview

A SignalK server plugin that tracks recurring boat maintenance tasks (oil changes,
winch service, watermaker maintenance, etc.). Each task has runtime- and/or
time-based intervals, a completion log, and freeform tag categories. The plugin
serves a Preact single-page webapp for managing tasks and viewing overdue/upcoming
maintenance. The webapp is **buildless** (native ES modules, no bundler required)
and targets a browser floor of **Chromium 69** so it runs on Navico/B&G MFDs, while
progressively enhancing on modern browsers (§7.9).

### Goals

- Create, edit, delete, and complete maintenance tasks through a modern webapp.
- Track "remaining" runtime and time per task, and surface overdue/upcoming work.
- Keep a per-task log and a master log of all completed maintenance.
- Read engine/equipment runtime from SignalK internally; publish overdue/upcoming
  status back to SignalK as notifications.
- Use the SignalK server's own authentication and access control. The webapp
  offers login/logout and gates its editing UI behind the logged-in state; the
  server (not the plugin) enforces who may call which endpoint (§7.7, §9).

### Non-goals (v1)

- The frontend does **not** talk to SignalK directly for _domain or runtime data_ —
  all task, log, and tag data (and every runtime value the UI shows) flows over the
  plugin's own REST API. There are two read-only, **non-domain** exceptions that
  call SignalK's native REST directly: auth (login/logout via
  `/signalk/v1/auth/*` and session status via `/skServer/loginStatus`, §7.7) and
  discovering candidate runtime-path _names_ for
  the task editor (`/signalk/v1/api/vessels/self`, §8.4).
- The plugin builds **no** authorization of its own — SignalK enforces API access
  (§9).
- No multi-vessel support; operates on `vessels.self`.
- No offline support. The webapp is **installable** (manifest only — standalone
  window and icon, §7.10) but has no service worker: it needs the server
  reachable to do anything.

---

## 2. Architecture & data flow

```
┌───────────────────────────────────────────────────────────────┐
│ Browser (Preact SPA, buildless ES modules, served from /public) │
│   signals data layer ──REST (poll)──►                           │
└───────────────┬─────────────────────────────────────────────────┘
                │  HTTP  /plugins/signalk-advanced-maintenance-tracker/api/*
                ▼
┌───────────────────────────────────────────────────────────────┐
│ Plugin backend (Node, in SignalK server process)               │
│   ├─ Express router (REST API)                                  │
│   ├─ Domain/service layer (due-date & status calc)             │
│   ├─ SQLite (node:sqlite) in plugin data dir                    │
│   ├─ Runtime subscriber  ◄── SignalK deltas (read)             │
│   └─ Notification publisher ──► SignalK notifications (write)   │
└───────────────────────────────────────────────────────────────┘
                ▲                              │
                │ read runtime paths           │ notifications.maintenance.{slug}
                └──────────  SignalK server  ──┘
```

**Key boundary:** SignalK is an _internal backend concern_ for all domain and
runtime _data_. The backend reads runtime values in and writes notifications out,
and everything the frontend needs (including current runtime and computed status)
is exposed through the plugin REST API. "Live updating" in the UI means the data
layer polling the REST endpoints (§7.6). The frontend touches SignalK's native REST directly in
only two read-only, non-domain cases: authentication (`/signalk/v1/auth/*`, §7.7)
and discovering candidate runtime-path _names_ for the task editor
(`/signalk/v1/api/vessels/self`, §8.4) — never as a source of runtime values.

---

## 3. Technology stack

### Backend

- **Language:** TypeScript, compiled to `dist/` via `tsc`.
- **Runtime:** Node (whatever the host SignalK server runs).
- **Database:** SQLite via Node's built-in **`node:sqlite`** (`DatabaseSync` —
  synchronous, fast, and zero native compilation / zero external dependency, which
  is ideal on a Raspberry Pi). DB file lives in the plugin data directory.
  **Requires Node ≥ 22.5** (where `node:sqlite` first shipped); target Node 24+.
  The module is still marked _experimental_ by Node, so the plugin declares an
  `engines.node` floor (§12.1) and opening the DB tolerates the
  `ExperimentalWarning`. See §5.8 for the API notes that differ from
  `better-sqlite3`.
- **HTTP:** Express `Router` provided by SignalK's `registerWithRouter(router)`.
- **E-mail:** [`nodemailer`](https://nodemailer.com) over SMTP, for the optional
  due-soon / overdue alerts (§10.3). It is the plugin's only runtime
  dependency (`dependencies` in `package.json`).
- **Migrations:** simple in-code versioned migration runner (see §5.5).

### Frontend

The frontend is a **buildless Preact app**: native ES modules authored to run
directly in the browser with **no bundler and no transpile step of our own**. The
browser floor is **Chromium 69** (Navico/B&G MFDs); everything degrades gracefully
up to modern browsers (§7.9). See §7.9 for the compatibility rules that constrain
every library choice below.

| Concern                     | Library / approach                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Framework                   | **Preact 10** (React-compatible hooks, ~4 KB, conservative ES2015 dist)                                                                                 |
| Templating                  | **htm** (JSX-like tagged template literals — no JSX/compile step)                                                                                       |
| Reactivity / data + polling | **@preact/signals** + a small hand-rolled resource/polling layer (§7.6)                                                                                 |
| Routing                     | **preact-router** (hash mode — see §7.1) or a tiny hand-rolled hash router                                                                              |
| Data table                  | **hand-rolled** (the sort/filter/paginate rules in §7.4 are specific; avoids a heavy dep)                                                               |
| UI / modals / theming       | **hand-rolled components + plain CSS** on a Chromium-69-safe baseline (§7.3, §7.9). No component library.                                               |
| Markdown rendering          | **snarkdown** (~1 KB) with output sanitized before insertion                                                                                            |
| Iconography                 | **Bootstrap Icons** — vendored CSS + woff2 webfont, used via `<i class="bi bi-…">`. All UI icons come from this set.                                    |
| Forms                       | **hand-rolled** controlled inputs + a small validation helper                                                                                           |
| Dates                       | **day.js** (small, ES5-safe; used for calendar-aware month math, §6.2)                                                                                  |
| Type-checking (dev only)    | TypeScript in **`--noEmit` / `checkJs`** mode over JSDoc-annotated `.js` — types are checked, never emitted, so there is no build artifact to transpile |
| Testing (dev only)          | **vitest** + **@testing-library/preact** (jsdom)                                                                                                        |

**Dependency delivery:** the handful of runtime libraries (preact, htm,
@preact/signals, preact-router, snarkdown, day.js) are **vendored as ESM files**
under `public/vendor/` and imported by explicit relative paths. Import maps are
**not** used (they require Chrome 89+); bare-specifier imports are therefore
avoided. Bootstrap Icons is vendored the same way — its stylesheet plus the woff2
font file live under `public/vendor/` and are loaded via a `<link>` in
`index.html`. Pinned vendor copies mean the app has no runtime CDN dependency —
important for an offline vessel network.

---

## 4. Repository layout

```
signalk-advanced-maintenance-tracker/
├── package.json              # plugin manifest (backend deps + build scripts)
├── tsconfig.json             # backend TS config → dist/
├── src/                      # backend TypeScript source
│   ├── index.ts              # plugin entry (module.exports = function(app){...})
│   ├── config.ts             # plugin schema + typed options
│   ├── db/
│   │   ├── database.ts       # node:sqlite DatabaseSync open + migrations
│   │   ├── migrations.ts
│   │   ├── tasks.repo.ts
│   │   ├── logs.repo.ts
│   │   ├── tags.repo.ts
│   │   └── equipment.repo.ts
│   ├── domain/
│   │   ├── status.ts         # due-date / remaining / status calculations
│   │   └── slug.ts           # slug generation + uniqueness
│   ├── signalk/
│   │   ├── runtime.ts        # subscribe to runtime paths, cache values
│   │   └── notifications.ts  # publish notifications.maintenance.{slug}
│   ├── auth.ts               # getRequestUser(req) — reads the SignalK principal (for logged_by)
│   └── api/
│       ├── router.ts         # mounts all routes
│       ├── tasks.routes.ts
│       ├── logs.routes.ts
│       └── tags.routes.ts
├── dist/                     # compiled backend (gitignored, published)
├── public/                   # the webapp, served as-is by SignalK (published)
│   ├── index.html            # loads app/main.js as <script type="module">
│   ├── vendor/               # pinned ESM copies of preact, htm, signals, router, snarkdown, day.js
│   │                         #   + bootstrap-icons.css and its woff2 font
│   ├── app/                  # application ES modules (authored, shipped unchanged)
│   │   ├── main.js           # app root: mounts <App/>, sets up router + theme
│   │   ├── app.js            # shell: header (nav, search, theme toggle, auth control) + routes
│   │   ├── api/              # fetch client + signals-backed resource hooks
│   │   ├── auth/             # useAuth + SignalK /signalk/v1/auth/* client
│   │   ├── pages/            # TaskList, TaskDetail, MasterLog
│   │   ├── components/       # Table, modals, MarkdownView, ThemeToggle, LoginModal, AuthControl
│   │   └── lib/              # slug, format, small helpers
│   └── styles/               # plain CSS (Chromium-69-safe baseline, theme tokens)
├── frontend/                 # dev-only tooling for the webapp (NOT shipped)
│   ├── package.json          # dev deps: typescript, vitest, @testing-library/preact
│   ├── tsconfig.json         # checkJs / noEmit — type-checks public/app/**/*.js
│   └── test/                 # co-located *.test.js also allowed under public/app/
└── docs/
    ├── initial-spec.md
    └── specification.md      # this file
```

Rationale for the split: the backend still compiles `src/` → `dist/` via `tsc`.
The frontend, by contrast, has **no build output** — the files under `public/`
(hand-written ES modules + vendored deps + CSS) are exactly what ships and what the
browser runs. `frontend/` holds only _dev-time_ tooling (type-checking and tests)
that never produces a runtime artifact. End users' reverse-proxy plugin transpiles
the served JS/CSS for old browsers on the fly (§7.9); nothing here depends on a
bundler.

---

## 5. Data model (SQLite)

All timestamps stored as ISO-8601 UTC strings (`TEXT`). Runtime values are hours
as `REAL`.

### 5.1 `tasks`

| column             | type                     | notes                                                                                 |
| ------------------ | ------------------------ | ------------------------------------------------------------------------------------- |
| id                 | INTEGER PK AUTOINCREMENT |                                                                                       |
| slug               | TEXT UNIQUE NOT NULL     | URL + notification identifier; auto-generated on first save, user-editable thereafter |
| name               | TEXT NOT NULL            |                                                                                       |
| description        | TEXT                     | markdown                                                                              |
| runtime_interval   | REAL NULL                | hours between required maintenance                                                    |
| time_interval      | INTEGER NULL             | magnitude of time interval                                                            |
| time_interval_unit | TEXT NULL                | one of `days`,`weeks`,`months`,`years`                                                |
| runtime_path       | TEXT NULL                | SignalK path, e.g. `propulsion.port.runTime`                                          |
| last_maintenance   | TEXT NULL                | ISO timestamp of last completion (denormalized, see §5.6)                             |
| last_runtime       | REAL NULL                | runtime hours at last completion (denormalized)                                       |
| created_at         | TEXT NOT NULL            |                                                                                       |
| updated_at         | TEXT NOT NULL            |                                                                                       |

Constraints/notes:

- Since v1.5 (migration 7) every task carries an `is_recurring` flag (INTEGER
  0/1, default 1). A **recurring task** must have at least one interval
  (runtime or time) — enforced at the service layer. A **todo**
  (`is_recurring = 0`) is a one-off item: no intervals and no `runtime_path`
  (also enforced); its only date dimension is the optional one-time `due_date`,
  and completing it archives it. Omitting `is_recurring` on create infers it
  from whether an interval is present, which keeps pre-v1.5 API calls working.
  Toggling a recurring task to todo clears its schedule fields.
- `time_interval` + `time_interval_unit` are set/cleared together.
- Since v1.8 (migration 10) a task carries `last_notified_status` (TEXT NULL):
  the status (`due_soon` | `overdue`) the task was last **e-mailed** about
  (§10.3), so a restart doesn't re-send. NULL = not currently notified. It is
  delivery bookkeeping, deliberately absent from the task DTO and the API.

### 5.2 `tags`

| column | type                     | notes                                      |
| ------ | ------------------------ | ------------------------------------------ |
| id     | INTEGER PK AUTOINCREMENT |                                            |
| name   | TEXT UNIQUE NOT NULL     | case-insensitive unique (store normalized) |

Tags are freeform, created on demand when assigned to a task, a log entry
(§5.4a), **or an equipment** (§5.9), auto-pruned when nothing references them.

### 5.3 `task_tags`

| column                        | type                                              | notes |
| ----------------------------- | ------------------------------------------------- | ----- |
| task_id                       | INTEGER NOT NULL FK → tasks(id) ON DELETE CASCADE |       |
| tag_id                        | INTEGER NOT NULL FK → tags(id) ON DELETE CASCADE  |       |
| PRIMARY KEY (task_id, tag_id) |                                                   |       |

### 5.4a `log_tags`

Link table (migration 8) letting log entries — task-linked or standalone — carry
tags from the same `tags` vocabulary. Same shape as `task_tags`.

| column                      | type                                                   | notes |
| --------------------------- | ------------------------------------------------------ | ----- |
| log_id                      | INTEGER NOT NULL FK → log_entries(id) ON DELETE CASCADE |       |
| tag_id                      | INTEGER NOT NULL FK → tags(id) ON DELETE CASCADE        |       |
| PRIMARY KEY (log_id, tag_id) |                                                        |       |

### 5.4 `log_entries`

| column           | type                                              | notes                                            |
| ---------------- | ------------------------------------------------- | ------------------------------------------------ |
| id               | INTEGER PK AUTOINCREMENT                          |                                                  |
| task_id          | INTEGER NOT NULL FK → tasks(id) ON DELETE CASCADE |                                                  |
| maintenance_date | TEXT NOT NULL                                     | ISO timestamp of when maintenance was done       |
| runtime_hours    | REAL NULL                                         | runtime at completion (if a runtime path exists) |
| notes            | TEXT                                              | markdown                                         |
| logged_by        | TEXT NULL                                         | SignalK user identifier (see §9)                 |
| equipment_id     | INTEGER NULL FK → equipment(id) ON DELETE SET NULL | boat component this entry concerns (§5.9)        |
| created_at       | TEXT NOT NULL                                     |                                                  |

Indexes: `idx_log_task_date (task_id, maintenance_date DESC)`,
`idx_log_equipment (equipment_id)`. Search uses plain `LIKE` (§6.3); at the
expected scale (well under ~200 tasks) no full-text index is needed.

`tasks` (§5.1) carries the same nullable `equipment_id INTEGER FK → equipment(id)
ON DELETE SET NULL` column (index `idx_tasks_equipment`) — a task or a log entry
references **at most one** equipment, or none. Deleting an equipment SET NULLs
the links so the maintenance history survives.

### 5.5 `runtime_cache`

Persists the last-seen runtime value per path so "current runtime" survives a
plugin restart and is available immediately.

| column    | type          | notes                         |
| --------- | ------------- | ----------------------------- |
| path      | TEXT PK       | SignalK path                  |
| value     | REAL NOT NULL | latest observed runtime hours |
| timestamp | TEXT NOT NULL | when observed                 |

### 5.6 Denormalization invariant

`tasks.last_maintenance` and `tasks.last_runtime` always equal the
`maintenance_date` / `runtime_hours` of the **most recent** `log_entries` row for
that task (by `maintenance_date`). On task creation the user may seed these
directly (starting point before any logged maintenance). Whenever a log entry is
inserted, updated, or deleted, the service layer recomputes these two columns from
the latest remaining log entry (or falls back to the seed values / null). This
keeps list queries fast without a correlated subquery per row.

### 5.7 `meta`

Single-row table (or key/value) holding `schema_version` for migrations. The
migration runner applies ordered migrations from `migrations.ts` and bumps the
version inside a transaction (opened explicitly with `db.exec('BEGIN')` /
`COMMIT` / `ROLLBACK` — see §5.8; `node:sqlite` has no `db.transaction()`
wrapper).

### 5.8 `node:sqlite` API notes

The DB layer targets Node's built-in `node:sqlite`. It is close to
`better-sqlite3` in spirit (synchronous, prepared statements) but differs in a
few ways the repositories must respect:

- **Open:** `import { DatabaseSync } from 'node:sqlite';` then
  `const db = new DatabaseSync(dbPath);`.
- **Statements:** `db.prepare(sql)` → a `StatementSync` with `.get(...params)`,
  `.all(...params)`, `.run(...params)` (returns `{ changes, lastInsertRowid }`),
  and `.iterate(...)`. `db.exec(sql)` runs multi-statement SQL (schema/migrations).
- **Parameters:** positional `?` or named (`:name` / `$name` / `@name`) bound by
  passing a single object, e.g. `stmt.run({ name })`.
- **Transactions:** no `db.transaction(fn)` helper — wrap work manually in
  `db.exec('BEGIN')` … `COMMIT` / `ROLLBACK` (used by the migration runner and by
  the multi-write log-completion path in §5.6).
- **Pragmas:** no `db.pragma()` helper — use `db.exec('PRAGMA journal_mode = WAL')`
  etc.
- **Foreign keys / cascade:** the `ON DELETE CASCADE` rules in §5.3/§5.4 and the
  `ON DELETE SET NULL` rules in §5.9 depend on FK enforcement, which
  `DatabaseSync` enables by default (`enableForeignKeyConstraints: true`).
  Leave it on.

### 5.9 `equipment`

A physical boat component (engine, hull, mast, a specific instrument, safety
gear…) that is maintained on a schedule (recurring task) or repaired ad hoc
(standalone log entry). Added in migration 9.

| column         | type                    | notes                                   |
| -------------- | ----------------------- | --------------------------------------- |
| id             | INTEGER PK AUTOINCREMENT |                                        |
| slug           | TEXT UNIQUE NOT NULL    | URL identifier; auto-generated, editable |
| name           | TEXT NOT NULL           |                                         |
| description    | TEXT NULL               | markdown                                |
| brand          | TEXT NULL               |                                         |
| model          | TEXT NULL               |                                         |
| serial_number  | TEXT NULL               |                                         |
| purchase_date  | TEXT NULL               | ISO date                                |
| purchase_price | REAL NULL               | bare number, no currency handling       |
| warranty_until | TEXT NULL               | ISO date                                |
| created_at     | TEXT NOT NULL           |                                         |
| updated_at     | TEXT NOT NULL           |                                         |

A task (§5.1) and a log entry (§5.4) each carry a nullable `equipment_id` FK
(`ON DELETE SET NULL`). `GET /tags` counts (§8.3) include equipment.

### 5.10 `equipment_tags`

Link table letting equipment carry tags from the same `tags` vocabulary. Same
shape as `task_tags` (§5.3) / `log_tags` (§5.4a): `equipment_id` FK →
`equipment(id)` ON DELETE CASCADE, `tag_id` FK → `tags(id)` ON DELETE CASCADE,
`PRIMARY KEY (equipment_id, tag_id)`.

### 5.11 `todoist_tasks` / `todoist_sections` (Todoist sync, §10.5)

`todoist_tasks` — one row per open Todoist task the plugin created:

| column        | type                 | notes                                                       |
| ------------- | -------------------- | ----------------------------------------------------------- |
| task_id       | INTEGER PRIMARY KEY  | the maintenance task — **no FK**, see below                 |
| todoist_id    | TEXT NOT NULL        | Todoist task id                                             |
| project_id    | TEXT NOT NULL        | project it was created in                                   |
| synced_hash   | TEXT NOT NULL        | fingerprint of the last content/description/priority/due pushed |
| dismissed     | INTEGER NOT NULL (0) | 1 = deleted on Todoist's side; not recreated while still due |
| created_at    | TEXT NOT NULL        |                                                             |

`task_id` deliberately has no foreign key: the row must outlive a deleted task
so the next sync can delete the Todoist task.

`todoist_sections` — the section made for each equipment, per project:
`project_id`, `equipment_id` (FK → `equipment(id)` ON DELETE CASCADE),
`section_id`, `name` (to detect a rename); `PRIMARY KEY (project_id,
equipment_id)`.

The chosen project and the last completion poll live in `meta` (§5.7):
`todoist.project_id`, `todoist.project_name`, `todoist.last_poll`.

---

## 6. Domain logic

### 6.1 Current runtime

`current_runtime(task)` = latest value for `task.runtime_path` from the in-memory
runtime map (backed by `runtime_cache`), or `null` if no path / no value seen.

### 6.2 Computed fields (per task, computed on read — never stored except the

denormalized last_* values)

Given `now`:

Elapsed-since-last-service (no interval required — these need only a logged
completion, so an interval-less task can still report how long it has been):

- `elapsed_runtime = current_runtime - last_runtime` (if both are known)
- `elapsed_time_ms = now - last_maintenance` (if `last_maintenance` is known)

Runtime dimension (only if `runtime_interval` and `runtime_path` and both
`last_runtime` and `current_runtime` are known):

- `remaining_runtime = runtime_interval - elapsed_runtime`
- `due_runtime_at = last_runtime + runtime_interval` (in runtime hours)
- `runtime_fraction = elapsed_runtime / runtime_interval` (for progress bars)

Recurring time-interval dimension (only if `time_interval` and
`last_maintenance` are known):

- `scheduled_due_date = last_maintenance + (time_interval, time_interval_unit)` —
  computed with calendar-aware date math (day.js `.add`), so "6 months" respects
  month lengths.
- `scheduled_remaining_ms = scheduled_due_date - now`
- `scheduled_fraction = (now - last_maintenance) / (scheduled_due_date - last_maintenance)`

One-time due-date dimension (only if the stored `due_date` deadline is set):

- `due_date_remaining_ms = due_date - now`
- `due_date_fraction = (now - created_at) / (due_date - created_at)` — the
  deadline has no recurrence anchor, so progress runs from task creation.
- `due_date_status` uses the same thresholds as the recurring dimension
  (`timeNotifyLeadDays`).

Merged time dimension — collapses the two above into the single figure the task
list, sort, and notifications consume; the detail page shows the breakdown:

- `remaining_time_ms` = the lower (more urgent) of `scheduled_remaining_ms` and
  `due_date_remaining_ms`.
- `time_fraction` = the fraction of whichever sub-dimension is driving.
- `time_status` = most urgent of `scheduled_status` and `due_date_status`.

### 6.3 Status

Each active dimension yields a sub-status; the task's overall status is the
**most urgent** of its dimensions:

| sub-status | condition                                                                                                                                     |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `overdue`  | `remaining <= 0`                                                                                                                              |
| `due_soon` | not overdue AND within the lead window (runtime: `remaining_runtime <= runtimeNotifyLeadHours`; time: `remaining_time <= timeNotifyLeadDays`) |
| `ok`       | otherwise                                                                                                                                     |
| `pending`  | dimension configured but inputs missing (e.g. runtime path set but no value seen yet, or an interval with no completion ever logged)          |

Two overall statuses exist beyond the sub-statuses:

- `todo` — an open non-recurring item (v1.5). A todo's only possible dimension
  is the one-time due date; `overdue`/`due_soon` pass through, while `ok` (due
  date not close yet) and "no due date at all" both read as `todo` — an open
  todo is actionable rather than healthy.
- `archived` — `is_archived` overrides everything; the computed figures survive
  but the status (what lists filter on, sort by, and notifications publish) is
  `archived`. A completed todo archives itself; unarchiving reopens it.

Overall precedence (`STATUS_RANK`): `overdue` > `due_soon` > `todo` > `ok` >
`pending` > `archived`. A sort key (`status_rank` + soonest `remaining`) is
emitted so the UI's default sort = "past-due first, then upcoming" is a
straightforward server-side ORDER BY on the already-computed list.

### 6.4 Slug generation

`slugify(name)` → lowercase, ASCII-fold, replace non-alphanumerics with `-`,
collapse repeats, trim. Ensure uniqueness by appending `-2`, `-3`, …

The slug is **auto-generated once, on first save** (create), from the name. After
that it is **user-editable**: the create form shows a live slug preview, and the
edit form exposes the slug as an editable field. Renaming the task does _not_
auto-regenerate the slug — only an explicit slug edit changes it.

On any slug change the server:

- normalizes the submitted value through `slugify` and re-checks uniqueness
  (rejecting a collision, or auto-suffixing — see §8.1);
- migrates the notification path: clears `notifications.maintenance.{oldSlug}`
  (publishes a cleared/normal state) and republishes under
  `notifications.maintenance.{newSlug}` on the next recompute.

Because the slug is embedded in webapp URLs, an old deep link (`#/tasks/{oldSlug}`)
stops resolving after a rename; this is acceptable in v1.

---

## 7. Frontend

### 7.1 Serving & routing

The SPA is served by SignalK at `/{pluginId}/` (i.e.
`/signalk-advanced-maintenance-tracker/`) because `package.json` includes the
`signalk-webapp` keyword and a `public/` directory. The files are served exactly
as authored (no build output).

- All asset references in `index.html` and ES-module imports use **relative paths**
  (`./app/main.js`, `../vendor/preact.js`) so they resolve correctly under the
  plugin mount without a configured base. No import maps (§3, §7.9).
- **Hash-based routing** (confirmed choice) so deep links and page refreshes work
  under the plugin mount without any server-side SPA fallback — everything after
  the `#` is client-side only and never hits the server (e.g.
  `/signalk-advanced-maintenance-tracker/#/tasks/oil-change`). `#/` is the dashboard
  (§7.4), `#/tasks` the task list, `#/schedule` the maintenance schedule. SignalK serves the app at
  both `/signalk-advanced-maintenance-tracker/` and `/signalk-advanced-maintenance-tracker/index.html`,
  which is all a hash router requires. Implemented with `preact-router` in hash mode
  (or a small hand-rolled `hashchange` router). History/path-based routing would
  need the static handler to fall back to `index.html` for unknown deep paths; not
  relied on.
- API base URL: `/plugins/signalk-advanced-maintenance-tracker/api` (absolute path; the
  webapp and API share an origin). Because they are same-origin, the SignalK
  session cookie set at login is sent automatically with every API request
  (fetch `credentials: 'same-origin'`); no manual token handling is required for
  the common case (§7.7, §9).

### 7.2 App root & shell

`main.js` mounts the root `App` component (`app.js`) into `#app`. There is no
provider tree in the React-Context sense; cross-cutting state lives in **module-level
signals** imported where needed:

- **auth** — `useAuth()` over an auth signal (§7.7);
- **theme** — a color-scheme signal (§7.3);
- **toasts** — a small signal-backed notification queue rendered by a `<Toaster/>`
  in the shell (replaces Mantine's `Notifications`);
- **modals** — rendered declaratively from component state (no global modal
  provider); a shared `<Modal/>` primitive handles the overlay/focus-trap.

The shell header contains: app title (links to the dashboard), nav links
(Home / Tasks / Schedule / Equipment / Log), a gear icon linking to Settings,
the language switch (§7.11), the theme toggle, and — in the footer — an
**auth control** (`AuthControl`): a "Log in" link when anonymous, or the
username + "Log out" when authenticated.

### 7.3 Theme (light/dark)

Implemented with CSS custom properties: a `data-theme="light|dark"` attribute on
`<html>` selects a set of color tokens defined in `public/styles/`. A theme signal
drives the attribute.

- Persisted explicit choice in `localStorage` is authoritative on load.
- With no stored choice, initialize from the `prefers-color-scheme` media query.
  This is a **progressive enhancement**: on Chromium 69 (which predates
  `prefers-color-scheme`, Chrome 76) the query simply doesn't match and the app
  falls back to the default (light) theme — the toggle still works everywhere. See
  §7.9.
- The header toggle flips the signal and updates `localStorage`; because color is
  driven by CSS variables + the `data-theme` attribute, the switch is instant with
  no component library involved.

### 7.4 Pages

**Dashboard (`/`)** — the landing page; a boat-state recap.

- Three clickable count tiles: **# overdue tasks** (→ `/tasks?status=overdue`),
  **# due-soon tasks** (→ `/tasks?status=due_soon`), **# equipment** (→
  `/equipment`). The overdue / due-soon numbers take the `--danger` / `--warn`
  colour only when non-zero.
- **Next up** — the next tasks to do: up to 10 tasks in `overdue` or
  `due_soon` status (overdue first; due-soon tasks fill whatever room the
  overdue ones leave), each a link to its detail page with its status badge and
  time left. "Nothing due right now." when there are none.
- **Recent log** — the 10 most recent log entries; task-linked entries link to
  the task, standalone entries render as plain text (as in the master log).
- Composes existing list endpoints (`GET /tasks?status=…`, `GET /equipment`,
  `GET /logs` with `pageSize`), no dedicated endpoint; live-updating via the 5 s
  polling.

**Task List (`/tasks`)** — the full task table.

- Hand-rolled `<Table/>` component, columns: status badge, name, tags, remaining
  runtime, remaining time, next due date, action icons. `view` is always shown; the
  write actions (`edit` / `delete` / `complete`) and the "New Task" / "New Todo"
  buttons are rendered only when logged in (§7.7). Logged-out visitors see the
  data and the `view` action.
- Default sort: `status_rank` band (overdue → due_soon → todo → ok → pending →
  archived), then **soonest-due first** within the band (`remaining_time_ms`
  ascending, nulls last), then least runtime headroom. Every sort is a **total
  order**: remaining ties are broken by name, then by the task's immutable id
  (creation order). The tiebreak quantities don't drift as `now` advances
  (every task's `remaining_*` shifts by the same wall-clock amount), so the
  sequence — and the page boundaries — never shift between the frontend's 5 s
  polls. (An earlier build sorted the band by the fraction-based `urgency`,
  which drifts at a per-task rate and made near-equal rows swap on refresh.)
- Controls: freeform search box; tag filter (single-select chips); status filter
  (the same chips, trailing the tags — deliberately uncolored, since they are
  filter controls rather than a task's own badge); column-header sorting (name,
  remaining runtime, remaining time); pagination. Search, tag and status narrow
  the list together (AND). Both chip rows are single-select: clicking a chip
  replaces the current selection, clicking the selected one clears it. A task
  carries exactly one status, and tags are used as categories, so combining two
  of either would usually narrow to nothing. The API still takes CSV for both
  (AND across tags, set membership for status), so hand-written multi-value URLs
  keep working; the UI only ever writes one value.
- The two filters sit on their own labelled rows ("Tags:" / "Status:"), each a
  `role="group"` labelled by its own text, so the single-select-per-row rule is
  legible from the layout. The labels share a min-width so both rows' chips line
  up. The tag row is omitted entirely when no tags exist; the status row always
  renders every status.
- Chips carry no count. Status counts would have to come from the filtered list
  response, so every keystroke and every chip click blanked and re-drew them —
  a flicker in the toolbar that cost more than the number was worth. `GET /tags`
  still returns a `count` per tag; the list UI simply doesn't render it.
- All list state (search, tags, equipment, status, sort, page) is held in the
  URL hash query string so views are shareable/bookmarkable and survive refresh
  (a `useListParams` helper over the hash router).
- An **equipment** column (link) sits between name and tags; an
  **equipment filter** row of single-select chips (`EQUIPMENT:`, same pattern as
  the tag chips, omitted when no equipment exists) sits above the tag row.
- The equipment and tag rows are **folded to a single line** by default
  (`ChipRow`). When their chips need more lines, a **+n** toggle at the end of
  the row (n = chips hidden) unfolds it, and a chevron folds it back. Folded,
  the selected chip is moved to the front of the row so an active filter is
  never hidden. Overflow is measured from the chips' `offsetTop` after render
  and on window resize; under jsdom nothing overflows and no toggle shows.
- On a narrow screen (≤ 640 px) the filter rows collapse behind a **Filters
  (n)** button (n = active filter count); the active filters stay visible below
  it as removable chips with a "Clear all". So by default a long
  equipment/tag list can't push the table off-screen; showing the rows (each
  still folded to one line, see above) is an explicit tap. Above 640 px the rows
  are always shown and the toggle is hidden. jsdom has no `matchMedia`, so under
  test the bar mounts expanded and the row structure is unchanged.
- Live-updating via the data layer's polling (default 5 s, configurable — §7.6).

**Task Detail (`/tasks/:slug`)**

- Shows name, rendered markdown description, tags, the linked equipment (a link
  to its detail page), both intervals, current elapsed/remaining runtime and
  time (with CSS progress bars from `runtime_fraction` / `time_fraction`), next
  due date(s), and current status badge.
- A "Mark complete" button opening the Complete modal.
- A per-task log table (date, tags, runtime, logged_by) with edit/delete
  actions on each entry.

**Schedule (`/schedule`)** — the general maintenance programme, read-only.

- One table of every **recurring**, non-archived task (one-off todos are left
  out), **grouped by equipment**: a heading row per equipment (a link to its
  detail page), then its tasks. Tasks linked to no equipment form a final
  "No equipment" group.
- Columns: task name (link), runtime interval ("every 200 h"), time interval
  ("every 12 months"), status badge, date of last maintenance ("never" when
  the task has no log entry yet). An unset interval shows "—".
- The order is **constant**: equipment alphabetically, then tasks
  alphabetically (case-insensitive, ties broken by id) — never by status, so
  the page reads the same on every visit. No search, sort or paging controls.
- Composes `GET /tasks?sort=name&pageSize=200` (the API's page-size ceiling),
  grouping client-side; no dedicated endpoint. When more tasks exist than are
  loaded, a "Showing n of total tasks" note and a **Load more tasks** button
  sit under the table; each click fetches one more page and merges it into the
  displayed list (the tasks are regrouped and re-sorted as a whole). All loaded
  pages are refetched together by the 5 s polling.

**Master Log (`/log`)**

- One row per log entry across all tasks: task name (link), maintenance date,
  equipment (link), tags (chips), runtime hours, notes (truncated, expandable),
  logged_by. The per-task log table (§7.4 Task Detail) uses the same columns
  minus the task and equipment.
- Sortable + searchable + paginated (server-side, same pattern as task list).
  Search also matches on tag name and equipment name (§8.2). The export gains an
  Equipment column.

**Equipment List (`/equipment`)**

- Hand-rolled `<Table/>`: name (link), tags (chips), brand, model, linked-task
  count, linked-log count, and — logged in — edit/delete icons.
- Toolbar: freeform search box; "New Equipment" button (logged in). A
  single-select tag filter row (omitted when no tags exist), folded to one line
  like the task list's (§7.4 Task List) and collapsing behind the same
  **Filters (n)** button as the task list on ≤ 640 px screens.
  Server-side search/sort/paging, URL-hash list state, 5 s polling.

**Equipment Detail (`/equipment/:slug`)**

- Shows name + tags, a details card (description markdown, brand, model, serial
  number, purchase date/price, warranty), a table of the tasks linked to this
  equipment, and a table of the log entries linked to it (with a notes row and,
  logged in, per-entry edit/delete icons — same as the master log).
- Logged in: Edit / Delete buttons for the equipment itself. Deleting warns how
  many tasks / log entries will be unlinked (their history is kept — §5.9).
- Logged in: **New Task** / **New Todo** buttons above the tasks table open the
  task form (§7.5) with this equipment pre-selected and its tags pre-filled;
  each task row gets a pencil icon that opens the same form to edit it.

**Settings (`/settings`)** — reached from the gear icon in the header.

- A **Todoist** card (§10.5). Not connected (no API token saved): logged in,
  a **Todoist API token** password field with a **Connect** button
  (`PUT /todoist/token`; a token Todoist refuses is reported inline and not
  saved); logged out, a hint to log in.
- Connected: what the sync does, then a stat table — destination project
  ("None — nothing is added to Todoist" until one is picked), open Todoist
  tasks, last sync time, poll interval — and the last error, if any.
- Logged in: a **Destination project** `<select>` filled from
  `GET /todoist/projects` (fetched once, not polled — each fetch is a Todoist
  call), saved on change via `PUT /todoist/project`; "— None —" stops adding
  tasks. A **Sync now** button runs `POST /todoist/sync`; **Disconnect**
  (confirmed in a modal) runs `DELETE /todoist/token`. Logged out, the card
  is read-only.
- The status is polled every 5 s like the other pages.

### 7.5 Modals

All modals are built on a shared hand-rolled `<Modal/>` primitive (overlay,
Escape-to-close, focus trap, `role="dialog"`) — no modal library.

- **Task form (create/edit)** — fields: name; slug (on create, shown as a live
  preview derived from name but editable; on edit, an editable field that warns
  the change breaks existing deep links, §6.4); markdown description (textarea
  with a preview toggle), tags (creatable
  multi-select fed by `GET /tags`), an **equipment** native `<select>` (`— None —`
  plus one option per equipment; picking one merges the equipment's tags into
  the Tags field, editable before save), a "Recurring task" toggle (v1.5) gating
  the schedule fields, due date, runtime interval (hours), time interval
  (number + unit select), runtime path (a tree / autocomplete picker built
  client-side from SignalK's `/signalk/v1/api/vessels/self` snapshot — fetched
  once and cached, §8.4 — the user selects a path string; free-text entry is also
  allowed), and — on create only — optional seed `last_maintenance` /
  `last_runtime`. With the toggle off (a todo) the intervals, runtime warning,
  runtime path, and seed fields are hidden; the due date and the time warning
  window (which drives the due date's "due soon" state) remain. "New Task"
  opens the form with the toggle on, "New Todo" with it off; a recurring task
  won't save without at least one interval.
- **Complete / Log entry** — maintenance datetime (default now), runtime hours
  (prefilled from the task's `current_runtime` from the `/tasks` API when a
  runtime path is set, §8.1/§8.4), an equipment `<select>` (inherits the task's
  on "Mark complete", editable), tags, notes (markdown). Submits a log entry
  (§8, `POST /tasks/:slug/logs` or `POST /logs` for a standalone entry).
- **Equipment form (create/edit)** — name; slug (live preview / editable, same
  deep-link warning as the task form); markdown description (preview toggle);
  brand, model, serial number; purchase date, purchase price, warranty-until;
  tags. Calls `POST` / `PUT /equipment`.
- **Delete confirm** — simple confirmation; on confirm calls `DELETE
/tasks/:slug` or `DELETE /equipment/:slug`.

### 7.6 Data layer

No react-query. A small hand-rolled, **signals-backed resource layer** provides the
same essentials (cache-by-key, polling, invalidation) in a fraction of the code and
with no post-Chromium-69 runtime-API dependencies (§7.9).

- A thin `fetch` wrapper (`api/client.js`) prefixes the API base and handles JSON +
  error normalization. It sends `credentials: 'same-origin'` so the SignalK session
  cookie rides along (§7.7). On any `401`/`403` it marks the session logged-out and
  prompts re-login (a toast + `openLoginModal()`, §7.2/§7.7) — covering both an
  expired session on a write and (on servers without per-route access) reads made
  while logged out.
- A `createResource(key, fetcher, { refetchInterval })` helper returns a signal of
  `{ data, error, loading }`, dedupes by `key`, and (when an interval is set) polls
  via a single shared `setInterval` while at least one component is subscribed. Hooks
  wrap it: `useTasks(params)`, `useTask(slug)`, `useLogs(params)`, `useTaskLogs(slug)`,
  `useTags()`.
- Mutations are plain async functions (`createTask`, `updateTask`, `deleteTask`,
  `addLog` (mark complete), `updateLog`, `deleteLog`) that, on success, **invalidate**
  the relevant resource keys (`tasks`, `task/:slug`, `logs`, `tags`) — triggering an
  immediate refetch so the UI reflects changes without waiting for the poll.
- `useSignalKPaths()` loads the `/signalk/v1/api/vessels/self` snapshot **once**
  (no `refetchInterval`, cached for the session), lazily on first task-editor open,
  and serves every autocomplete keystroke from the flattened in-memory list — never
  re-fetched per keystroke (§8.4).

### 7.7 Authentication (frontend)

The webapp logs the user in against the **SignalK server's own** auth endpoints
([SignalK security spec](https://signalk.org/specification/1.8.2/doc/security.html));
it does not manage credentials or authorization itself. The plugin webapp is
served same-origin with the server, so the session cookie SignalK sets at login is
sent automatically with every subsequent request (API calls and loginStatus/logout).

- **`useAuth()`** (`auth/`) exposes a module-level auth signal as
  `{ isLoggedIn, username, login(username, password), logout(), openLoginModal() }`.
  On app start it establishes the initial state by calling
  `GET /skServer/loginStatus`, which returns a JSON body such as
  `{ "status": "loggedIn", "username": "admin", "userLevel": "admin", ... }` when
  authenticated or `{ "status": "notLoggedIn", ... }` when not — the provider reads
  `status === "loggedIn"` for `isLoggedIn` and `username` for display. It also
  re-validates before the token's `timeToLive` elapses to keep the session fresh.
- **Login** — `POST /signalk/v1/auth/login` with `{ username, password }`. On
  success (200) SignalK sets the session cookie and returns `{ token, timeToLive }`;
  the provider records `timeToLive` for renewal and the entered `username` for
  display, and flips `isLoggedIn`. A 401 shows an inline "invalid credentials"
  error in the modal.
- **Logout** — `PUT /signalk/v1/auth/logout`; clears local state regardless of
  outcome.
- **`LoginModal`** — the shared `<Modal/>` primitive (§7.5) with username + password
  fields and inline error. Opened from the header `AuthControl`, and also auto-opened
  when an API call returns `401` (see §7.6).
- **`AuthControl`** (header) — "Log in" when logged out; the username + a "Log out"
  action when logged in.
- **Gating rule (single source of truth):** every affordance that triggers a
  write endpoint is rendered only when `isLoggedIn` — the "New task" button, the
  task list `edit`/`delete`/`complete` action icons, the edit/complete/delete
  buttons on Task Detail, and the Task form / Complete / Delete modals. Read UI
  (lists, detail, master log, search, filter, sort) is unconditional. UI gating is
  only UX; the server is the actual authority (§9).

> **Token vs cookie:** relying on the same-origin session cookie is the primary
> mechanism, so the client does not need to persist the bearer token. (If a
> deployment is found where the cookie isn't usable, the returned `token` can be
> stored and attached as `Authorization: Bearer <token>` — the spec supports both.)

> **Access-level note:** the plugin declares a per-route level through SignalK's
> `router.access()` (§9): reads are `readonly`, writes `readwrite`, deletes and
> Todoist configuration admin-only. Servers that predate `router.access()` still
> require _admin_ for every route, so there a user must log in (as admin) to load
> _any_ data. The gating above needs no change either way.

### 7.8 Markdown rendering & safety

Task descriptions and log notes are markdown (§5). They are rendered with
**snarkdown** and the resulting HTML is **sanitized before insertion** (strip
`<script>`/`<style>`/event-handler attributes and `javascript:` URLs) so a note can
never inject script. A small `<MarkdownView/>` component owns render + sanitize +
`dangerouslySetInnerHTML` (Preact supports the same prop as React) in one place;
nothing else sets raw HTML.

snarkdown only links explicit `[text](url)`, so a final **autolink** pass over the
sanitized HTML turns bare `http(s)://` and `www.` runs into anchors — a pasted URL
is the common case in a note. The link text is the URL's **hostname** (a pasted
tracking URL is unreadable inline) with the full URL kept as the `title`. It walks
text nodes, skipping anything already inside `<a>`, `<code>` or `<pre>`, and builds
each `href` from a match that must start with a known scheme, so it cannot
reintroduce a `javascript:` URL after sanitizing.

**Authored line breaks** are kept, in two steps around snarkdown, because
markdown throws away both kinds: a lone newline is whitespace, and a run of blank
lines collapses to a single `<br>`. A note is typed into a textarea, so every
line and every blank line the author pressed is meant. Before rendering, each
run of newlines is split by a marker control character, which snarkdown's grammar
ignores and so cannot collapse; after sanitizing, the newlines left in the text
become `<br>` and the markers are dropped. Fenced code is passed through
untouched (blank lines there are code), newlines inside `<code>`/`<pre>` stay as
they are, and an *unmarked* newline against a block element is snarkdown's own
output formatting — dropped, rather than rendered as a stray blank line.

### 7.9 Browser support & compatibility

**Floor: Chromium 69** (Navico/B&G MFDs, Sept 2018). **Ceiling: current evergreen
browsers.** The app is authored once to run on the floor and _progressively enhance_
upward — never the reverse.

**How compatibility is achieved.** End users run the webapp behind a reverse-proxy
plugin that transpiles the served JS/CSS on the fly, so **we do not bundle or
transpile**. But transpilation only rewrites _syntax_ — it does **not** polyfill
runtime APIs and does **not** fix CSS. So the real rules are about APIs and CSS, and
they hold regardless of the proxy:

- **Author to an ES2017 baseline.** Chromium 69 natively supports ES2017 and most of
  ES2018 (`async`/`await`, classes, spread, `Promise.finally`). Avoid newer _syntax_
  (`?.`, `??`, logical-assignment, private `#fields`); if any vendored dep uses it,
  the proxy down-levels it, but our own code stays proxy-independent.
- **No post-69 runtime APIs without a polyfill** (the proxy will not add these):
  `structuredClone`, `Array.prototype.at`, `Object.fromEntries`, `Promise.allSettled`,
  `String.prototype.matchAll`, `globalThis`, `queueMicrotask`. This constraint is a
  primary reason for the hand-rolled data layer (§7.6) over react-query and for
  hand-rolled tables over TanStack Table.
- **No import maps** (Chrome 89): imports use relative paths to vendored ESM (§3).
- **CSS baseline (Chromium 69).** Safe to use: custom properties, flexbox, CSS grid
  **incl. grid `gap`**, `position: sticky`, media queries, and woff2 webfonts
  (Bootstrap Icons — Chrome 36+). **Avoid** (or use only as
  non-essential enhancement): flexbox `gap` (Chrome 84 — use grid `gap` or margins
  for spacing that must exist on the floor), `:has()` (105), `:is()`/`:where()` (88),
  container queries (105), CSS nesting (112), `aspect-ratio` (88), `@layer` (99),
  `light-dark()`.

**Graceful degradation is explicitly fine.** Features that simply _don't apply_ on
old browsers — and leave the app fully usable — may be used freely as enhancement.
Canonical example: `prefers-color-scheme` for initial theme (Chrome 76; on 69 it
just doesn't match and we fall back to the default theme, toggle still works, §7.3).
The rule of thumb: an unsupported feature must degrade to _acceptable_, never to
_broken_.

**Narrow screens (≤ 640 px).** A `max-width: 640px` media block reflows the shell
header onto two rows — title + theme toggle, then the nav full-width (horizontally
scrolling if it can't fit) — instead of letting the single-row grid overflow the
viewport. The task/equipment filter rows collapse behind a _Filters (n)_ button
(§7.4); once opened, each equipment/tag row is still folded to one line until
its own **+n** toggle is tapped. The
`FilterBar` open/closed default is read from `window.matchMedia`
(guarded — absent on Chromium 69 and under jsdom, where it falls back to open).

**Verification.** Because there is no build to catch this, compatibility is a review
checklist item, and the polish phase (§14.10) includes a smoke test on a Chromium-69
engine (e.g. via a matching Puppeteer/BrowserStack target) covering load, list,
detail, and the complete-task flow.

### 7.10 Installable app (manifest)

The webapp installs to a phone/tablet/desktop home screen and launches
standalone — its own window, own icon, no browser chrome. This is **purely
declarative**: `public/manifest.webmanifest` + a few `<meta>` tags in
`index.html`. There is **no service worker** — no offline mode, no runtime
caching, no update prompt (an earlier iteration added one; it bought little for
a always-online boat tool and is not worth the failure modes below).

**Manifest** — `display: standalone`, 192 & 512 PNG icons (`any` + `maskable`,
from `frontend/scripts/icons.mjs`), `lang`/`dir`/`categories`, and `shortcuts`
(Tasks / Log / Equipment) using hash URLs. `id`, `start_url` and `scope` stay
**relative** (`./`) so it works unchanged under the plugin mount
`/signalk-advanced-maintenance-tracker/`.

**Status-bar colour** — `applyTheme()` (and the first-paint script in
`index.html`) point a single `<meta name="theme-color">` at the active theme's
`--bg`, so the standalone status bar tracks the light/dark toggle and
`?mode=night`.

**Requires a _trusted_ TLS certificate**, not just HTTPS. A browser will not
offer to install a page served with a certificate error, and the "proceed
anyway" bypass does **not** lift that — so SignalK's default self-signed
certificate is not enough. Desktop Chrome is more lenient (it may still show the
install affordance), which can make a bad cert look like it "half works" while
Android refuses. On a LAN with no domain, issue a certificate for the server's
IP with a locally-trusted CA (mkcert) and install that CA on every device;
otherwise put SignalK behind a reverse proxy with a real certificate. Modern
Chrome (desktop and Android) needs no service worker for installability once the
certificate is trusted.

### 7.11 Interface language (i18n)

The webapp speaks **English** (the source language) and **French**. Backend
texts are out of scope: API error messages stay in English, and the e-mail
alerts have their own `email.language` option (§10.4).

- `lib/i18n.js` holds a `lang` signal (`'en' | 'fr'`) and `tr(key, params)`.
  The **English text is the key** — `tr('Log in')` — looked up in the active
  language's dictionary (`public/app/i18n/fr.js`) and falling back to the key
  itself, so a missing entry degrades to English. `{name}` placeholders are
  filled from `params`: `tr('Tasks ({n})', { n: 3 })`. No library, no build
  step, nothing beyond the Chromium 69 floor (§7.9).
- Every user-visible string in `public/app` goes through `tr()` with a
  **literal** first argument (status, unit and stock labels are spelled out in
  `switch` statements rather than looked up in tables), so
  `frontend/test/i18n.test.js` can scan the sources and fail on a key missing
  from `fr.js`, on a stale entry, or on a translation that drops a placeholder.
  Phrases whose wording depends on the value get one key per case
  (`'{n} day'` / `'{n} days'`, `'every {n} weeks'` / `'every {n} months'`).
- `tr()` reads the signal, so components re-render on a language change.
  `format.js` helpers (durations, "overdue", intervals, status labels) go
  through it too. Dates stay ISO `YYYY-MM-DD` in both languages.
- **Initial language**: a persisted choice in `localStorage` (`smt-lang`) is
  authoritative; otherwise the first of the browser's `navigator.languages`
  the app speaks; otherwise English.
- **Switch**: a header button next to the theme toggle shows the current
  language code (`EN` / `FR`) and flips it; its tooltip is written in the
  language it switches to. The choice is stored per device and mirrored on
  `<html lang>`.
- Not translated: user data (task names, tags, notes), the app title, product
  names, and the log export (CSV / Markdown / JSON headers stay English so the
  files keep one stable format).

---

## 8. REST API

Base path (mounted by `registerWithRouter`):
`/plugins/signalk-advanced-maintenance-tracker/api`

All responses are JSON. Errors use `{ "error": { "code": string, "message":
string } }` with appropriate HTTP status codes. List endpoints return
`{ "data": [...], "total": n, "page": p, "pageSize": s }`.

**Access control:** enforced by SignalK, not the plugin. Requests carry the
server's session (cookie or bearer token); SignalK decides who may reach these
routes and returns `401`/`403` itself. The plugin declares a level per route via
`router.access()` (§9): `GET` routes are `readonly`, creating/editing tasks, logs
and equipment (including completing a task) is `readwrite`, and deletes plus the
Todoist token/project configuration are admin-only. On servers without
`router.access()`, all routes stay admin-only. The handlers assume authorization
has already passed and never re-check it (§9).

### 8.1 Tasks

| Method | Path           | Description                                                                                                                                                                                                                                                                                     |
| ------ | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/tasks`       | List tasks (paginated). Query: `search`, `tags` (csv), `equipment` (slug), `status` (csv of overdue/due_soon/todo/ok/pending/archived), `sort` (name\|remaining_runtime\|remaining_time\|status), `order` (asc\|desc), `page`, `pageSize`. Each item includes stored + computed fields (§6.2/6.3) plus `equipment_id`/`equipment_name`/`equipment_slug`. Default sort = status band then soonest-due (§7.4). |
| POST   | `/tasks`       | Create. Body below (accepts `equipment_id`). Server generates slug.                                                                                                                                                                                                                              |
| GET    | `/tasks/:slug` | Task detail incl. computed fields, tags, equipment, and recent log entries (or a link + `GET /tasks/:slug/logs`).                                                                                                                                                                               |
| PUT    | `/tasks/:slug` | Update editable fields (name, description, intervals, runtime_path, tags, `equipment_id`, consumables, seed last_* on tasks with no logs). May also change `slug` (normalized + uniqueness-checked; triggers notification-path migration, §6.4).                                                  |
| DELETE | `/tasks/:slug` | Delete task + its log entries (cascade). Clears its notification.                                                                                                                                                                                                                               |

Task request body (create/update). `slug` is optional: omit it on create to
auto-generate from `name`; include it (on create or update) to set/change it
explicitly. `runtime_interval` / `time_interval` are both optional (§5.1).

```json
{
  "name": "Engine oil change",
  "slug": "engine-oil-change",
  "description": "Change oil and filter. **Use 15W-40.**",
  "runtime_interval": 200,
  "time_interval": 12,
  "time_interval_unit": "months",
  "runtime_path": "propulsion.port.runTime",
  "tags": ["Engines", "Port Engine"],
  "equipment_id": 3,
  "last_maintenance": "2026-01-15T10:00:00Z",
  "last_runtime": 1240.5,
  "consumables": [
    { "item_id": "abc123", "item_name": "Oil filter", "qty_per_service": 1 }
  ]
}
```

On **create**, an omitted `tags` inherits the linked equipment's tags (§5.9),
the same way `POST /tasks/:slug/logs` inherits the task's tags (§8.2); an
explicit list — `[]` included — is taken as given (no merge). On **update**,
an omitted `tags` leaves the task's tags unchanged.

`consumables` links this task to signalk-stowage-mgmt items it consumes on
completion (see `docs/inventory-interaction.md`) — omit the field to leave
existing links untouched, or send `[]` to clear them. `item_id`/`item_name`
are stowage-mgmt's own id and a cached display name (stowage-mgmt has no
shared database with this plugin); `qty_per_service` must be a positive
number.

Task response object (list item / detail):

```json
{
  "id": 1,
  "slug": "engine-oil-change",
  "name": "Engine oil change",
  "description": "…",
  "tags": ["Engines", "Port Engine"],
  "equipment_id": 3,
  "equipment_name": "Port engine",
  "equipment_slug": "port-engine",
  "consumables": [
    { "item_id": "abc123", "item_name": "Oil filter", "qty_per_service": 1 }
  ],
  "is_recurring": true,
  "runtime_interval": 200,
  "time_interval": 12,
  "time_interval_unit": "months",
  "runtime_path": "propulsion.port.runTime",
  "due_date": "2026-09-30T00:00:00Z",
  "last_maintenance": "2026-01-15T10:00:00Z",
  "last_runtime": 1240.5,
  "current_runtime": 1360.0,
  "elapsed_runtime": 119.5,
  "remaining_runtime": 80.5,
  "due_runtime_at": 1440.5,
  "runtime_fraction": 0.5975,
  "runtime_status": "ok",
  "elapsed_time_ms": 15552000000,
  "scheduled_due_date": "2027-01-15T10:00:00Z",
  "scheduled_remaining_ms": 16675200000,
  "scheduled_fraction": 0.48,
  "scheduled_status": "ok",
  "due_date_remaining_ms": 6739200000,
  "due_date_fraction": 0.55,
  "due_date_status": "ok",
  "remaining_time_ms": 6739200000,
  "time_fraction": 0.55,
  "time_status": "ok",
  "status": "ok",
  "status_rank": 3,
  "created_at": "…",
  "updated_at": "…"
}
```

### 8.2 Log entries

| Method | Path                | Description                                                                                                                                                                                                                                                                                                                                                                                |
| ------ | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET    | `/logs`             | Master log, paginated. Query: `search`, `equipment` (slug), `sort` (maintenance_date\|task\|runtime_hours), `order`, `page`, `pageSize`. Each item includes `task_slug`/`task_name` and `equipment_id`/`equipment_slug`/`equipment_name`.                                                                                                                                                    |
| GET    | `/tasks/:slug/logs` | Log entries for one task.                                                                                                                                                                                                                                                                                                                                                                  |
| POST   | `/tasks/:slug/logs` | **Mark complete** — create a log entry. Recomputes task denormalized fields (§5.6), clears any one-time `due_date` (the deadline was for this completion), archives the task if it is a non-recurring todo (§6.3), and refreshes the task's notification. `logged_by` is filled server-side from the request principal (§9), not the body. If the task has linked consumables (§8.1) and stowage-mgmt integration is configured, also decrements their stock — best-effort; see below and `docs/inventory-interaction.md`. |
| PUT    | `/logs/:id`         | Edit a log entry. Recomputes task fields if it was/becomes the latest.                                                                                                                                                                                                                                                                                                                     |
| DELETE | `/logs/:id`         | Delete a log entry. Recomputes task fields.                                                                                                                                                                                                                                                                                                                                                |

Log create body (mark complete):

```json
{
  "maintenance_date": "2026-07-08T14:30:00Z",
  "runtime_hours": 1360.0,
  "notes": "Replaced filter, topped up coolant.",
  "tags": ["Engines", "Winter"],
  "equipment_id": 3,
  "consume_stock": true
}
```

`tags` is optional and wholesale-replaces the entry's tag set on create/edit
(§5.4a, same semantics as a task's `tags`). It is accepted on
`POST /tasks/:slug/logs`, `POST /logs` and `PUT /logs/:id`; every log response
(single entry, per-task list, master log) includes a `tags: string[]` field.
Master-log `search` also matches on tag name and equipment name.

On `POST /tasks/:slug/logs`, an **omitted** `tags` and an **omitted**
`equipment_id` both inherit the task's current values; an explicit value —
`[]` / `null` included — is taken as given. The "Mark complete" modal pre-fills
both as an editable starting point. On `POST /logs` (standalone entry), an
omitted `tags` instead inherits the tags of the entry's `equipment_id` when one
is given. `equipment_id` links the entry to a boat component (§5.9); an unknown
id is rejected.

`consume_stock` defaults to `true` when the task has linked consumables; set
`false` to log the work without touching stowage-mgmt stock. The log entry
is created regardless of whether stock consumption succeeds — it is never
rolled back for a stowage-mgmt failure. If any linked item's stock update
fails for a reason worth surfacing (as opposed to stowage-mgmt simply being
unreachable/not installed, which is treated as normal), the response
includes a `consumable_warnings: string[]` field alongside the usual log
fields.

### 8.3 Tags

| Method | Path    | Description                                                  |
| ------ | ------- | ------------------------------------------------------------ |
| GET    | `/tags` | All tags with usage counts, for filter chips + autocomplete. |

Tags are created/removed implicitly through task, log entry **and equipment**
create/update. `count` is the number of tasks plus log entries plus equipment
referencing the tag. (A `DELETE /tags/:id` may be added later for manual
cleanup; v1 auto-prunes orphans.)

### 8.7 Equipment

| Method | Path               | Description                                                                                                            |
| ------ | ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| GET    | `/equipment`       | List (paginated). Query: `search`, `tags` (csv), `sort` (name\|created_at), `order`, `page`, `pageSize`. Each item includes `tags`, `task_count`, `log_count`. |
| POST   | `/equipment`       | Create. Body: `name` (required), `slug?`, `description?`, `brand?`, `model?`, `serial_number?`, `purchase_date?`, `purchase_price?` (≥ 0), `warranty_until?`, `tags?`. |
| GET    | `/equipment/:slug` | Detail.                                                                                                               |
| PUT    | `/equipment/:slug` | Update the same fields; may change `slug`.                                                                            |
| DELETE | `/equipment/:slug` | Delete. Linked tasks / log entries are unlinked (`equipment_id` → NULL, §5.9), not deleted.                           |

Error codes: `invalid_name`, `invalid_price`, `invalid_date` (400),
`slug_conflict` (409), `not_found` (404).

### 8.8 Todoist sync

| Method | Path                | Description                                                                                         |
| ------ | ------------------- | --------------------------------------------------------------------------------------------------- |
| GET    | `/todoist`          | Status: `{ connected, project: {id,name}\|null, pollIntervalMinutes, lastSyncAt, lastError, openTasks }`. Always 200; `connected: false` until a token is saved. |
| PUT    | `/todoist/token`    | Body `{ token: string }`. Checked with Todoist (by listing projects) before it is saved; a saved project the token's account doesn't have is dropped. Returns the status and starts syncing. |
| DELETE | `/todoist/token`    | Forgets the token and stops syncing; Todoist tasks already created stay there. Returns the status. |
| GET    | `/todoist/projects` | `{ data: [{id, name}] }` — the token owner's non-archived Todoist projects.                          |
| PUT    | `/todoist/project`  | Body `{ project_id: string \| null }`. Validated against the project list; null stops adding tasks. Returns the status and triggers a sync. |
| POST   | `/todoist/sync`     | Runs a sync now (pull, then push) and returns the status once done.                                  |

Error codes: `todoist_disconnected` (409) when no token is saved,
`invalid_token` (400) when it is blank or Todoist refuses it, `invalid_project` /
`unknown_project` (400), `todoist_error` (502) when Todoist fails or rejects the
saved token. The API token is write-only: no endpoint ever returns it.

### 8.4 SignalK path discovery (no plugin endpoint)

The plugin exposes **no** `/signalk/*` helper routes. The task editor's
runtime-path picker is built entirely on the client from SignalK's own read-only
REST snapshot — `GET /signalk/v1/api/vessels/self` — which the frontend fetches
directly (same origin, alongside the auth endpoints, §7.7) and walks to produce a
tree of candidate runtime paths. This snapshot is used **only to discover path
names** for the picker; it is never the source of truth for maintenance runtime.

The snapshot document can be large, so the frontend fetches it **once per app
session** — lazily, the first time the task editor is opened (so read-only
sessions never pay the cost) — flattens it into a cached in-memory list of
candidate path strings, and serves every keystroke of the autocomplete from that
cached list. It is **never** re-fetched while the user types. In practice this is
the `useSignalKPaths()` resource (§7.6) with no `refetchInterval` and no
per-keystroke request. Paths are effectively static, so refreshing the candidate
list just means reloading the app; the picker does not live-sync when a new path
appears at runtime.

All runtime _values_ the UI shows or prefills — current runtime, elapsed /
remaining, and the Complete modal's runtime prefill — come from the plugin's
`/tasks` API as the already-hours-converted `current_runtime` (§8.1, §10.2). The
backend stays the single owner of runtime data and the sole seconds→hours
conversion boundary; the frontend never reads runtime _values_ from SignalK.

### 8.5 Status/health

| Method | Path      | Description                                                                                       |
| ------ | --------- | ------------------------------------------------------------------------------------------------- |
| GET    | `/health` | Plugin status: db task/log counts, subscribed runtime paths, last recompute tick, plugin version. |

### 8.6 Auth

The plugin exposes **no** auth endpoints. The webapp authenticates directly
against the SignalK server's native endpoints (same origin):

| Method | Path                      | Purpose                                                                                                                                            |
| ------ | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/signalk/v1/auth/login`  | Log in with `{ username, password }`; returns `{ token, timeToLive }` and sets the session cookie.                                                 |
| GET    | `/skServer/loginStatus`   | Check the session; returns JSON `{ "status": "loggedIn" \| "notLoggedIn", "username", "userLevel", ... }`; used for initial state + token refresh. |
| PUT    | `/signalk/v1/auth/logout` | Log out; clears the session.                                                                                                                       |

See §7.7 for the frontend flow and §9 for how these gate the plugin's own routes.

---

## 9. Authentication & access control (backend)

**The plugin builds no authorization of its own.** Access control is entirely the
SignalK server's responsibility:

- SignalK requires _admin_ credentials for every route registered directly on
  the plugin router. Routes registered through `router.access('readonly' |
  'readwrite')` are opened to lower user levels, and SignalK enforces the level
  before a request ever reaches a handler.
- `mountApi` keeps registering routes on the router it is given;
  `withRouteAccess` (`src/api/routeAccess.ts`) wraps the plugin router so each
  route goes to the right level:
  - **`readonly`:** every `GET` route (tasks, logs, equipment, tags, health,
    Todoist status and projects).
  - **`readwrite`:** creating and editing tasks, logs and equipment, completing
    a task (`POST /api/tasks/:slug/logs`), and triggering a Todoist sync.
  - **`admin`:** all deletes, plus the Todoist token and project configuration
    (`PUT/DELETE /api/todoist/token`, `PUT /api/todoist/project`).
- On SignalK servers without `router.access()`, the plain router is used, so
  every route stays admin-only as before.

Consequently the route handlers assume authorization has already passed and never
re-check it — no `requireWrite`, no permission logic in the plugin.

### 9.1 User identity on records

The one thing the backend still _reads_ from the session is the caller's identity,
to stamp `log_entries.logged_by`. `getRequestUser(req)` (`src/auth.ts`) returns the
request principal's identifier (e.g. `req.skPrincipal?.identifier`) or `null`.
`POST /tasks/:slug/logs` fills `logged_by` from it server-side (ignoring any
client-sent value); when absent it falls back to `null` / `"anonymous"`.

> The exact principal field is confirmed against the running server during
> implementation; it is isolated in `auth.ts`, so adjusting it touches one file.
> This is reading identity, not enforcing access.

---

## 10. SignalK integration (backend)

### 10.1 Plugin lifecycle

Standard SignalK plugin shape:

```ts
module.exports = function (app) {
  const plugin = {
    id: 'signalk-advanced-maintenance-tracker',
    name: 'Advanced Maintenance Tracker',
    description: 'Track recurring boat maintenance tasks.',
    schema,                    // §10.4
    start(options) { … },      // open db, run migrations, subscribe, mount timers
    stop() { … },              // unsubscribe, clear timers, close db
    registerWithRouter(router) { mountApi(router, services) },  // §8
  }
  return plugin
}
```

- DB path: `path.join(app.getDataDirPath(), 'maintenance.db')`.
- `app.setPluginStatus(...)` / `app.setPluginError(...)` to surface state in the
  admin UI; `app.debug(...)` for logging.

### 10.2 Runtime subscription (read)

On start (and whenever a task's `runtime_path` changes), subscribe to the union of
all task runtime paths on `vessels.self` via SignalK's subscription manager /
`streambundle`. Each delta updates the in-memory runtime map and upserts
`runtime_cache`. Subscriptions are torn down and rebuilt when the set of paths
changes (task create/update/delete).

**Units:** SignalK runtime paths (e.g. `propulsion.*.runTime`) are in **seconds**.
The subscriber converts to **hours** (`value / 3600`) on read, so everything the
DB, domain logic, and API deal in is hours (`runtime_cache.value`,
`last_runtime`, `runtime_interval`, computed `elapsed/remaining_runtime`). This is
the single conversion boundary; no other layer touches seconds.

### 10.3 Notifications (write)

A periodic recompute tick (default 60 s, configurable) plus event-driven
recompute (on task change, log change, or runtime update) evaluates each task's
status and publishes a delta to `notifications.maintenance.{slug}`:

```ts
app.handleMessage(plugin.id, {
  updates: [
    {
      values: [
        {
          path: `notifications.maintenance.${slug}`,
          value: {
            state, // configured alarm state for the task's status
            method: ['visual'],
            message: 'Engine oil change is overdue by 20 runtime hours',
            timestamp: nowIso,
          },
        },
      ],
    },
  ],
});
```

The alarm state for each task status is configurable (`alarmState*` options),
choosing from SignalK's states `none | normal | alert | warn | alarm | emergency`.
Defaults: `overdue → alarm`, `due_soon → warn`, `ok → none`. A `none` state
publishes a `null` value, which clears the notification. `todo`, `pending`, and
`archived` publish nothing (or clear a prior notification) — an overdue or
due-soon todo notifies through those statuses like any other task.
Notifications are only published when
`enableNotifications` is true and when a task's state changes (to avoid delta
spam); a task with both dimensions publishes one notification reflecting the more
urgent dimension, with the message naming which dimension triggered it.

**E-mail alerts (v1.8).** The same recompute pass also drives optional e-mail
alerts (`email.enabled`, independent of `enableNotifications`). An HTML e-mail
(with a plain-text alternative) is sent when a task's status becomes `due_soon`
or `overdue`; the message shows the task name, its description, the due date
and remaining/overdue time, the runtime hours, and — when `email.baseUrl` is set
— a link to `<baseUrl>/signalk-advanced-maintenance-tracker/#/tasks/<slug>`.
The last status mailed is stored per task (`tasks.last_notified_status`, §5.1),
so there is exactly one mail per change: `due_soon → overdue` sends a second
one, repeated recomputes and plugin restarts send nothing. Returning to any
other status (ok, archived, …) clears the marker, so the next due date mails
again. Sends are asynchronous and sequential; a failed send is logged and
retried on the next recompute, and never affects the SignalK notifications.
Mail content is localized (`email.language`: `en` | `fr`).

> Note on path: SignalK's notification tree is `notifications.*` (plural). The
> initial spec wrote `notification.maintenance.{slug}.*`; this spec uses the
> SignalK-correct `notifications.maintenance.{slug}`. Splitting into
> `…/{slug}/runtime` and `…/{slug}/time` sub-paths is a possible future refinement.

### 10.4 Plugin config schema

Exposed in the SignalK admin UI (`plugin.schema`):

| option                   | type    | default | purpose                                   |
| ------------------------ | ------- | ------- | ----------------------------------------- |
| `enableNotifications`    | boolean | true    | master switch for notification publishing |
| `alarmStateOk`           | string  | `none`  | alarm state for up-to-date tasks          |
| `alarmStateDueSoon`      | string  | `warn`  | alarm state for due-soon tasks            |
| `alarmStateOverdue`      | string  | `alarm` | alarm state for overdue tasks             |
| `runtimeNotifyLeadHours` | number  | 10      | runtime lead window for `due_soon`/warn   |
| `timeNotifyLeadDays`     | number  | 7       | time lead window for `due_soon`/warn      |
| `recomputeIntervalMs`    | number  | 60000   | backend status-recompute tick             |
| `email`                  | object  | off     | e-mail alerts (below)                     |
| `todoist`                | object  |         | Todoist sync tuning (below, §10.5)        |

`email` is a nested object: `enabled` (false), `smtpHost`, `smtpPort` (587),
`smtpSecure` (false — implicit TLS, for port 465), `smtpUser`, `smtpPassword`
(masked in the admin UI), `from`, `to` (comma-separated), `baseUrl` (SignalK
server origin, for the task link) and `language` (`en` | `fr`, default `en`).
Alerts are sent only when `enabled` is true and `smtpHost`, `from` and `to` are
all set.

`todoist` is a nested object: `pollIntervalMinutes` (5, ≥ 1), `language`
(`en` | `fr`, for the text the plugin writes in task descriptions) and `baseUrl`
(SignalK server origin, for the link back to the task; blank omits it). The
sync is turned on in the webapp's Settings page (§7.4), not here: the API token
(the user's personal token — Todoist → Settings → Integrations → Developer) and
the destination project are entered there and stored in `meta`.

(Per-task runtime paths are stored with the tasks, not in plugin config, so the
subscription set is derived from the DB.)

### 10.5 Todoist sync

Two-way, between the plugin's tasks and one Todoist project, through Todoist's
REST API v1 (`https://api.todoist.com/api/v1`, bearer token, plain `fetch` —
`src/todoist/client.ts`). Runs only once an API token is saved from the
Settings page (§7.4) — kept in `meta` (`todoist.api_token`), never sent back to
the webapp; it adds tasks only once a project is picked there too.

**Push (plugin → Todoist).** A task gets a Todoist task when it is
**due soon or overdue** (the statuses that raise a notification, §10.3) — not
before, so the project only holds what needs doing:

- content = the task name; description = the task's description (markdown),
  the engine-hours target ("Engine hours: due at 200 h") for runtime tasks,
  and a link back to the task when `baseUrl` is set, in `todoist.language`;
- `due_date` = the sooner of the recurring due date and the one-time due date
  (none for runtime-only tasks); priority 3 (due soon) or 4 (overdue — "p1");
- placed in a **section named after the task's equipment**, created on first
  use and renamed when the equipment is; equipment-less tasks go at the
  project's top level. A section deleted in Todoist is recreated.

While the task stays due, the Todoist task is updated only when what it shows
changes (`synced_hash`) — e.g. its priority when it turns overdue. When the task
stops being due (completed in the plugin, interval edited, archived) the
Todoist task is **closed**; when the task is deleted it is **deleted**. A
Todoist task deleted by the user in Todoist is not recreated while the task is
still due (`dismissed`).

**Pull (Todoist → plugin).** Every `pollIntervalMinutes`, the plugin reads the
tasks completed in Todoist since its last poll (minus a 10-minute overlap,
never more than 30 days back) and, for each one it created, **logs the
maintenance**: dated at the Todoist completion time, with the current meter
reading as runtime hours (runtime schedules restart from it), the note
"Completed in Todoist." and `logged_by` = `Todoist`. Linked stowage-mgmt stock
is **not** decremented (`consume_stock: false`): that call needs the user's
SignalK session, which a background sync doesn't have. Nothing else is
imported — tasks and sections created in Todoist by hand are ignored.

**Timing and failures.** A sync (pull, then push) runs at start, every
`pollIntervalMinutes`, 3 s after any change in the plugin (debounced), and on
`POST /todoist/sync`. Runs never overlap. Each run reconciles from scratch
(due tasks vs. `todoist_tasks`), so there is no queue: a run that fails at sea
is simply redone by the next one. Todoist being unreachable or refusing the
token stops the run; any other error skips that one task. The last error is
shown in Settings and logged.

Changing the project only affects new Todoist tasks: open ones stay where they
are and are still closed / completed as usual.

---

## 11. Resolved decisions

These were open during drafting and are now settled:

- **Equipment (v1.6):** a first-class entity (§5.9). A task or a log entry links
  to **at most one** equipment (or none). `ON DELETE SET NULL` — deleting an
  equipment keeps the maintenance history, just unlinked. The task-form /
  log-entry equipment picker is a **native `<select>`** (modest cardinality);
  choosing one **pre-fills** the Tags field with the equipment's tags (editable,
  frontend-only — no backend tag inheritance). No back-fill of the existing
  Ready4Sea "equipment tags" into real equipment records (separate exercise).
- **Tasks with neither interval:** originally allowed as "informational-only"
  tasks; superseded in v1.5. A task without an interval is now a one-off
  **todo** (`is_recurring = 0`) that archives itself when completed, and a
  recurring task must keep at least one interval — both enforced at the
  service layer. Migration 7 backfills the flag from interval presence. (§5.1,
  §6.3)
- **Runtime path units:** SignalK runtime paths are in **seconds**. The runtime
  subscriber converts to hours (`/3600`) on read; everything above that boundary
  is hours. (§10.2)
- **Slug editing:** slug is auto-generated on first save (create) and is
  **user-editable** thereafter; renaming the task does not regenerate it. A slug
  change re-checks uniqueness and migrates the notification path. (§6.4, §8.1)
- **Search backend:** plain `LIKE` across name/description/tags/notes, plus a
  substring match against the computed status so a status can be typed as well
  as clicked. The needle is underscored first, so "due soon" (as displayed) and
  "due_soon" (as stored) both hit; two characters is enough to mean what you
  mean. Expected scale is < ~200 records, so no FTS5 needed. (§5.4, §6.3)
- **Deep-link routing:** **hash-based routing** (confirmed). The app is served at
  both `/signalk-advanced-maintenance-tracker/` and `…/index.html`; a hash router needs no
  server-side SPA fallback. (§7.1)
- **Access control:** owned entirely by SignalK — the plugin builds no authz.
  Routes declare their permission level via `router.access()` (`readonly` reads,
  `readwrite` writes, admin-only deletes and Todoist configuration) and stay
  admin-only on servers without it. The webapp does login/logout/loginStatus
  against SignalK's native `/signalk/v1/auth/*` endpoints and gates its editing UI
  on the logged-in state. (§7.7, §8.6, §9)
- **Principal accessor:** a build-time detail only, used solely to stamp
  `logged_by`. The exact `req` field is confirmed against the running server and
  isolated behind `getRequestUser(req)`. (§9.1)

---

## 12. Build, packaging & deployment

### 12.1 package.json (plugin manifest) — key fields

```jsonc
{
  "name": "signalk-advanced-maintenance-tracker",
  "version": "0.1.0",
  "main": "dist/index.js",
  "keywords": ["signalk-node-server-plugin", "signalk-webapp"],
  "scripts": {
    "build": "tsc",
    "watch:backend": "tsc -w",
    "typecheck:frontend": "npm --prefix frontend run typecheck",
    "test": "vitest run && npm --prefix frontend run test",
    "clean": "rimraf dist",
  },
  "files": ["dist/", "public/"],
  "engines": { "node": ">=22.5" },
  "dependencies": {},
  "devDependencies": { "typescript": "…", "@types/node": "…" },
}
```

- **Backend only has a build** (`tsc` → `dist/`). The frontend has **no build**:
  `public/` is hand-written source (ES modules + vendored ESM deps + CSS) that ships
  and runs unchanged, so it is not gitignored, has no `outDir`, and `clean` never
  touches it. `frontend/` supplies only dev-time type-checking + tests.
- No runtime DB dependency: `node:sqlite` is part of Node itself (no
  `better-sqlite3`, no native build step). The only runtime dependency is
  `nodemailer`, for e-mail alerts (§10.3). `engines.node` enforces the ≥22.5 floor
  the module requires; `@types/node` supplies its type definitions.
- Published package ships compiled `dist/` (backend) and the `public/` webapp
  source; `dist/` is gitignored but included via `files`.

### 12.2 Dev workflow

- Backend: `npm run watch:backend`, then restart the plugin from the SignalK admin
  UI (or run SignalK from a checkout with the plugin linked via `npm link`).
- Frontend: because it is buildless, the simplest loop is to develop the plugin
  linked into a running SignalK server and let SignalK serve `public/` directly —
  edit a `.js`/`.css` file and reload the browser (no HMR, no bundler). For iterating
  away from a server, any static file server pointed at `public/` works, fronted by a
  small dev proxy that forwards `/plugins/signalk-advanced-maintenance-tracker/api` and
  `/signalk` to the live SignalK server. `npm --prefix frontend run typecheck`
  (tsc `--noEmit`, `checkJs`) type-checks the JSDoc-annotated modules.

### 12.3 Install (end user)

Via the SignalK Appstore (once published) or `npm install` into the server's
plugin directory. The webapp then appears in the SignalK Webapps menu.

---

## 13. Development methodology: test-driven development

The app is developed **test-driven**: comprehensive tests are written in
parallel with functionality, not deferred to a later phase. For each unit of
work, tests are written first (or alongside), the implementation makes them
pass, and a phase of the plan in §14 is only "done" when its tests pass.

Coverage expectations by layer:

- **Backend unit tests** — domain logic (§6: status/remaining calculations,
  slug generation), the denormalization invariant (§5.6), and repositories
  (against a temp SQLite file or in-memory DB — `node:sqlite` needs no mocking).
- **Backend API tests** — the REST endpoints of §8 exercised through the Express
  router (CRUD, list filtering/sorting/pagination, error shapes, recompute side
  effects), with the SignalK `app` interface stubbed.
- **SignalK integration tests** — runtime subscription/caching and the
  seconds→hours boundary (§10.2), notification publishing and state-change
  de-duplication (§10.3), against a stubbed `app.handleMessage`/streambundle.
- **Frontend tests** — component/hook tests for the data layer, auth gating
  (§7.7), and the key page flows (task list filtering, complete modal), with the
  REST API mocked; plus a check that `manifest.webmanifest` keeps the fields a
  browser needs to offer install (§7.10).

Suggested tooling: **vitest** for both backend and frontend, with
**@testing-library/preact** (jsdom) on the frontend; final framework choice is an
implementation detail. Test files live co-located with the code they test
(`*.test.ts` for the backend, `*.test.js` for the frontend), and `npm test` runs
the backend and frontend suites.

---

## 14. Phased implementation plan

Per §13, every phase below includes writing its tests in parallel with the
functionality; a phase is complete only when its tests pass.

1. **Scaffold** — repo layout, `package.json`, `tsconfig`, plugin entry that
   loads and appears in the admin UI; empty Express router mounted.
2. **DB + domain** — schema, migrations, repositories, slug + status calculators
   with unit tests.
3. **Task/log/tag REST API** — full CRUD + list filtering/sorting/pagination
   (no SignalK integration yet; runtime/current values null).
4. **SignalK read** — runtime subscription + cache; `current_runtime` and runtime
   computed fields populated on the `/tasks` API. No plugin `/signalk/*` routes —
   the editor's runtime-path picker reads SignalK's own snapshot client-side (§8.4).
5. **Notifications** — recompute tick + publishing with lead-window config.
6. **Frontend scaffold** — buildless Preact app in `public/`: `index.html`, vendored
   ESM deps, hash router, signals data layer (§7.6), theme (§7.3), shared `<Modal/>`
   and `<Table/>` primitives, CSS baseline (§7.9).
7. **Task list page** — table, search, tag filter, sort, pagination, polling.
8. **Task detail + modals** — detail page, create/edit/complete/delete modals.
9. **Master log page.**
10. **Polish** — empty/loading/error states, responsive layout, accessibility,
    **Chromium-69 smoke test (§7.9)**, docs/README, appstore metadata.
