# v1.10.0

Todoist sync, and tasks managed straight from an equipment's page.

## Highlights

- **Todoist sync.** Connect Todoist from the new **Settings** page (gear icon
  in the header): paste your API token, then pick the destination project.
  Tasks that become due soon or overdue are added there, one section per
  equipment, with their due date and a higher priority once overdue. They are
  updated as they change, and closed or deleted when the task is done or
  removed here. Ticking a task off in Todoist logs the maintenance in the
  tracker, dated when it was ticked off. Completions are checked every 5
  minutes (configurable in the plugin settings); **Sync now** runs a sync at
  once. Tasks and sections created by hand in Todoist are left alone. The
  token is checked with Todoist when saved and never sent back to the browser.
- **Tasks from the equipment page.** Logged in, an equipment's page now has
  **New Task** / **New Todo** buttons — the form opens with that equipment and
  its tags already filled in — and a pencil on each task row to edit it.

## Smaller changes

- On the task and equipment lists, the equipment and tag filter rows are
  folded to a single line. A **+n** button at the end of the row shows the
  rest; the selected filter always stays visible.

## Known limits

- A task ticked off in Todoist does not decrement linked stowage-mgmt stock
  (that needs your SignalK session), and records the engine hours read when
  the completion is picked up, not when it was ticked.

# v1.9.1

A fuller "Next up" list on the dashboard.

- The dashboard's **Next up** list now shows up to 10 tasks — overdue first,
  then due soon. It previously stopped at 6 (3 of each), however many were
  waiting.

# v1.9.0

The whole maintenance programme on one page, and the webapp in French.

## Highlights

- **Maintenance schedule.** A new **Schedule** page lists every recurring task
  with its engine-hour and calendar intervals, grouped by equipment, with each
  task's status and the date it was last done. Equipment and tasks are always
  in alphabetical order, so the page reads the same on every visit. Past 200
  tasks, a **Load more tasks** button adds the next batch to the list.
- **French interface.** The webapp now speaks French as well as English. It
  follows the browser's language, and an **EN / FR** button in the header
  switches at any time (remembered per device). Statuses, durations and
  intervals are translated too. API error messages and the log export headers
  stay in English.

## Smaller changes and fixes

- The equipment page's task list gains the **Time left** column.
- The dashboard shows more entries: up to 10 recent log entries, and every
  overdue / due-soon task it loads instead of the first 3.

# v1.8.0

E-mail alerts for approaching and passed deadlines.

## Highlights

- **E-mail alerts.** Get an HTML e-mail when a task becomes due soon and again
  when it becomes overdue — the same moments as the SignalK notifications. The
  mail shows the task, its description, its due date (and time left or overdue),
  the engine hours, and a link straight to the task. Set it up in the plugin
  options: SMTP server, sender, recipients, the SignalK server's base URL (for
  the link) and the mail language (English or French). One mail per change,
  never repeated — also not after a restart.

## Smaller changes and fixes

- New dependency: `nodemailer` (the plugin's first runtime dependency).
- Database migration 10 adds `tasks.last_notified_status`.

# v1.7.0

Install the maintenance tracker as an app.

## Highlights

- **Installable web app.** Add the webapp to your phone, tablet or desktop home
  screen and it launches standalone — its own window and icon, no browser
  chrome, plus long-press shortcuts to Tasks, Log and Equipment. It stays
  online-only (no offline mode). Browsers only offer to _install_ (rather than a
  plain bookmark) when the SignalK server has a trusted TLS certificate — see
  the README for issuing one for a LAN address with mkcert.
- **Status-bar colour follows the theme.** In the installed app the status bar
  now tracks the light/dark toggle and the B&G/Navico `?mode=night` parameter.

# v1.6.4

Published under a new name — **Advanced Maintenance Tracker** — with a couple of
follow-up fixes.

## Highlights

- **New name and package.** The plugin is now `signalk-advanced-maintenance-tracker`
  and appears in the SignalK plugin list as "Advanced Maintenance Tracker". It
  continues Zach Hoeken's `signalk-maintenance-tracker`.
- **Editable log entries on the equipment page.** The equipment detail page's
  "Log entries" table gains per-entry edit and delete actions (when logged in),
  and shows each entry's notes — matching the master log and task detail pages.

## Smaller changes and fixes

- Every remaining runtime / time figure on the task list is now computed against
  a single reference time, so the values — and the row order — no longer jitter
  between the 5-second polls (the last piece of the sort-stability work from the
  previous release).
- Creating a task or a standalone log entry through the REST API now inherits
  the linked equipment's tags when the request omits `tags` (the web form
  already pre-filled them); send `tags: []` to opt out.
- Mobile layout: the header now wraps to two rows instead of overflowing the
  screen, and the task / equipment filter chips collapse behind a _Filters_
  button (the active filters stay shown as removable chips).

## Migration notes

- The plugin id changed with the rename, and SignalK keys each plugin's stored
  configuration and data directory by id — so an existing
  `signalk-maintenance-tracker` install is **not** upgraded in place: the new
  plugin starts with empty configuration and an empty maintenance database. Use
  **Download Log** on the old plugin first if you want to keep a copy of your
  history.

# v1.6.0

Equipment tracking, a home dashboard, plus tags on log entries.

## Highlights

- **Home dashboard.** The app now opens on a recap page: clickable count tiles
  for overdue tasks, due-soon tasks, and equipment (each linking to the
  matching list), the next few tasks to do (overdue and due-soon), and the
  latest log entries. The full task list moved to `/tasks`.
- **Equipment.** A new top-level entity for the boat's components — engines,
  hull, mast, instruments, safety gear. Each has a name, description, and
  optional brand / model / serial number / purchase date / purchase price /
  warranty date, and can carry tags. A new **Equipment** page lists, creates,
  edits and deletes them; each equipment has its own detail page showing the
  tasks and log entries linked to it. A task or a log entry can be associated
  with one equipment (or none): pick it from a dropdown in the task form and
  the "Mark complete" / log-entry modal — choosing one pre-fills the Tags
  field with the equipment's tags. The task list gains an Equipment column and
  an equipment filter; the master log gains an Equipment column, matches
  equipment names in search, and includes an Equipment column in its export.
  Deleting an equipment unlinks its tasks and log entries — their history is
  kept.
- **Tags on log entries.** Log entries — whether tied to a task or standalone —
  can now carry tags from the same vocabulary as tasks. A task's completion
  inherits the task's tags by default (editable before saving). Tags show as a
  column in the master log and per-task log, and in the log export; master-log
  search matches tag names.

## Smaller changes and fixes

- The task list order no longer fluctuates between the 5-second polls, and the
  default order is more predictable: within each status band, tasks now sort by
  soonest-due first (the "Time left" column reads in order), then by runtime
  headroom, then name, then creation order. Previously the band was ordered by
  an internal "urgency" fraction that drifts as the clock advances, so
  near-equal rows swapped on every refresh.

## Migration notes

- Migration 9 adds the `equipment` and `equipment_tags` tables and an
  `equipment_id` column on `tasks` and `log_entries`. Migration 8 (from an
  earlier build in this line) adds `log_tags`. Both are purely additive — no
  existing data is changed or back-filled.

# v1.5.1

Phone-sized polish for the task list and modals.

- The status column no longer crowds out task names on narrow displays: badges
  stack below 640px, and the name column keeps a minimum width instead of the
  status column claiming a fixed 220px.
- Notes keep their font size when an iPhone rotates to landscape — iOS text
  autosizing was inflating them.
- Task rows drop their edit and delete buttons; both live on the task detail
  page, so tapping a row goes there instead of hitting a stray button.
- The mark-complete modal loses some redundant explanatory text.

# v1.5.0

The tracker learns the difference between maintenance you repeat and jobs you
do once: one-off **todo** items now live alongside recurring tasks.

## Highlights

- **One-off todos.** Every task now carries an `is_recurring` flag. Recurring
  tasks work as before (and must have at least one interval — runtime or
  time); a todo has no schedule at all, just an optional due date. An open
  todo wears a blue **Todo** badge, sorts above `ok` (it's actionable), and
  raises no notification until its due date makes it due-soon or overdue.
  Completing a todo archives it — unarchive to reopen it. A **New Todo**
  button sits next to **New Task**, opening the same form with the new
  "Recurring task" toggle off; toggling an existing task to todo clears its
  schedule fields.
- **`info` is now `pending`.** The old catch-all `info` status split in two:
  schedule-less tasks became todos, and `pending` now means exactly one
  thing — a recurring task that can't compute its status yet (an interval
  with no completion ever logged, or a runtime path with no reading seen).
  Sort order is `overdue → due_soon → todo → ok → pending → archived`.

## Smaller changes and fixes

- Modals grow to 800px wide on displays 900px and up, so long forms like the
  task editor stop feeling cramped; narrow displays keep the 400px layout.
- Form errors now scroll into view when they appear. On a long form the error
  banner could sit above the fold, making a failed save look like a dead
  button. All five modals share the new error component, which also announces
  itself to screen readers.
- Paired form fields (interval, warning window, seed values) stack into a
  single column on displays 640px and narrower instead of squeezing
  side by side.

## Migration notes

- Migration 7 backfills the flag: tasks with a runtime or time interval stay
  recurring, everything else becomes a todo (with any runtime path/warning
  cleared). If one of those was really a recurring "tracker" task, give it an
  interval — or just unarchive it whenever the work comes around again.
- **API:** the `info` status value is gone; `todo` and `pending` are new
  (`?status=info` bookmarks and filters need updating). `is_recurring` is a
  boolean on task bodies; omitted on create, it is inferred from whether an
  interval is present, so pre-v1.5 API calls keep working. Todos reject
  intervals/runtime paths, recurring tasks reject having neither interval
  (`400 invalid_recurring`).

# v1.4.0

Retired gear can now retire its tasks too, and the task list is quicker to
narrow down to the work you actually mean.

## Highlights

- **Archive a task.** A decommissioned watermaker's service history is worth
  keeping, but its overdue badge isn't. The task detail page gains an
  **Archive**/**Unarchive** button: an archived task keeps its log and its
  computed figures, but reads as the new `archived` status, ranked after
  `info` — it sinks to the end of the default sort, drops out of the other
  status filters into its own chip, and never raises a notification
  (archiving also clears one the task had already raised). On the API,
  `is_archived` is a plain boolean on the task, and `archived` joins the
  status values that responses and published SignalK paths can carry.
- **Filter the task list by status.** The tag chips get a sibling row of
  status chips (Overdue, Due Soon, OK, Info, Archived), and search, tag and
  status narrow the list together. Both chip rows are now single-select —
  a task has exactly one status, and tags are used as categories, so
  combining two of either usually narrowed to nothing; clicking a chip
  replaces the selection and clicking it again clears it. The API still
  accepts CSV for both, so hand-written multi-value URLs keep working, and
  the selection lives in the URL hash like the rest of the list state.
- **Search matches status too.** Typing `due` — or `due soon`, spaces work —
  now finds the tasks wearing that badge, alongside the usual name,
  description, tag and note matches, so a status can be typed as well as
  clicked.
- **Consumables link to their stowage item.** Each consumable name on the
  task detail page is now a link to the item's own page in stowage-mgmt, so
  "how many are left, and where?" no longer means opening Stowage Management
  and searching for the item by hand.

## Smaller changes and fixes

- Task status labels are capitalized wherever they're shown ("Due Soon",
  "OK"), matching the stock badges.
- The tag chips no longer show per-tag counts; live counts meant a redraw of
  the whole chip row on every keystroke, a flicker that cost more than the
  number was worth. (`GET /tags` still returns each tag's count.)
- Info badges are now accent-blue; grey now means archived.

# v1.3.0

Notes and descriptions now render the way you typed them: pasted URLs become
links, and line breaks stay where you put them. And the `unknown` task status
is now `info`.

## Highlights

- **Bare URLs in notes and descriptions become links.** Pasting a manual's URL
  into a note used to leave dead text, since markdown only links explicit
  `[text](url)`. Bare `http(s)://` and `www.` runs are now anchored, with the
  hostname as the link text (a pasted tracking URL is unreadable inline) and the
  full URL on hover. Linking runs over the already-sanitized HTML and skips text
  inside existing links, `code` and `pre`, so it can't reintroduce a
  `javascript:` URL.
- **Line breaks survive.** A note typed over several lines came out as one
  run-on line, because a lone newline means whitespace to markdown but a line
  break to whoever typed it into a textarea. Single newlines are now kept as
  breaks and runs of blank lines are no longer collapsed, while fenced code
  blocks and list spacing are left exactly as markdown intends them.
- **The `unknown` task status is now `info`.** A task with no intervals is a
  plain informational record, not one whose state we failed to work out — but
  the badge read "unknown", which sounds like something is missing. The rename
  goes all the way through: badge, CSS tokens, API filter value, and the status
  the notification manager declines to publish for. Precedence is unchanged:
  `overdue` > `due_soon` > `ok` > `info`.

## Breaking changes

- `GET /tasks?status=unknown` no longer matches anything. Unrecognized filter
  values are dropped rather than rejected, so an old caller gets an unfiltered
  list instead of an error — pass `status=info` instead. Task status values in
  API responses and on published SignalK paths change from `unknown` to `info`
  as well.

## Smaller changes and fixes

- The task detail page no longer shows a "Description" heading (or a "No
  description." placeholder) for a task that only has consumables.

# v1.2.0

A task detail page that puts the numbers you actually compare side by side,
plus figures for tasks that have no schedule at all.

## Highlights

- **Schedule and Runtime are now their own tabular cards.** The old prose
  readout ("Current 1360 h · last done at 1240.5 h · due at 1440.5 h") buried
  the numbers. Each dimension gets its own card with an Interval / Today /
  Last / Elapsed / Next / Remaining table — current reading above the
  last-service one, elapsed as their difference right below — with the
  progress bar under the table and the remaining figure colored by status.
  Rows that don't apply simply fall away, and the runtime card disappears
  entirely for tasks that don't track runtime.
- **Interval-less tasks now show their figures too.** "Last done" and "hours
  since" only ever needed a logged completion, not an interval, so a purely
  informational task now reports how long (and how many engine hours) it has
  been since it was last serviced. The new `elapsed_time_ms` field is on the
  task API alongside `elapsed_runtime`.
- **The task edit form explains its read-only fields.** Last maintenance and
  runtime-at-last-maintenance are shown with a note that they come from the
  task's most recent log entry, and that **Mark complete** (or editing the log)
  is how you change them.

## Smaller changes and fixes

- Runtime subscriptions now throttle with `minPeriod` instead of `period`.
  Pairing `period` with policy `instant` made the SignalK server log a warning
  and ignore the throttle; each path is now limited to one delta per 5s as
  intended.
- Tags moved from the description card into the task's title bar, and the
  description card is dropped entirely when a task has neither a description
  nor consumables.
- Log notes are muted wherever the log is rendered, so they read as annotation
  rather than data.
- Danger and success buttons use the theme's accent text color instead of a
  hardcoded white, which was low-contrast in some MFD themes.

# v1.1.1

A small release with one important fix for your SD card's lifespan.

## Fixes

- **Runtime updates no longer hammer the disk.** Every SignalK runtime delta
  was written straight to the database — up to several commits (and disk syncs)
  per second while the engine was running. Runtime values are now kept in
  memory and flushed in a single transaction at most once per minute, with a
  final flush on shutdown so engine hours still survive restarts.

# v1.1.0

This release teaches Maintenance Tracker to talk to your spares locker, adds
finer control over when tasks come due and warn, and makes the log easy to take
with you.

## Highlights

- **Inventory integration with signalk-stowage-mgmt.** Link the parts a task
  consumes straight to your stowage-mgmt items, see live stock badges
  (`In stock` / `Low stock` / `Out of stock`) beside each task's due-date badge,
  and have the used quantities auto-decremented from inventory when you mark a
  task complete — choosing which location(s) the stock came from when a part
  lives in more than one place. Entirely opt-in: leave the stowage-mgmt API URL
  blank and none of it activates.
- **Per-task warning windows.** Any task can override the plugin-wide "due soon"
  lead windows with its own runtime-hours and calendar-days thresholds, so a
  critical task can warn earlier without changing everything else.
- **One-time due-date deadlines.** Give a task a specific calendar due date for a
  one-off job, independent of any recurring interval.
- **Download the log.** Export the maintenance log as CSV, Markdown, or JSON from
  a format-picker in the webapp.
- **Publish task data to SignalK paths.** Beyond notifications, each task can now
  publish to `maintenance.{slug}.data` and `maintenance.{slug}.status`
  (toggleable), so dashboards can read task details directly from the SignalK
  data model.
- **Configurable alarm state per status.** Choose the SignalK alarm state
  (`none`/`normal`/`alert`/`warn`/`alarm`/`emergency`) raised for up-to-date,
  due-soon, and overdue tasks independently. The old notification "method" option
  is gone.

## Smaller changes and fixes

- Task list and detail UI cleanup: action buttons moved into a toolbar, page
  headers dropped, Tags and Next Due columns removed, Status column widened for
  badges, and larger icons and fonts for readability on chartplotters.
- Tags are now added when you Tab out of the tag input, not only on Enter.
- Device-token principals are redacted and long SignalK token usernames are
  shortened in the log's "By" column.
- The pre-commit hook now checks formatting instead of silently auto-fixing.

# v1.0.0

The first release of Maintenance Tracker! 🎉

This is a SignalK server plugin that keeps track of recurring boat
maintenance — oil changes, winch service, watermaker filters, zinc swaps,
and anything else that comes due either by engine hours, by the calendar, or
both. Install it, add your tasks, and let your boat tell you what needs doing.

## Highlights

- **Runtime and calendar intervals.** Set a task to come due after so many
  runtime hours (read live from a SignalK path like `propulsion.port.runTime`),
  after a stretch of calendar time (days/weeks/months/years), or both — whichever arrives first wins. Tasks with no interval at all work as plain informational records.
- **At-a-glance status.** Every task is `overdue`, `due soon`, `ok`, or
  `unknown`, and the task list sorts the most urgent work to the top so you
  always see what matters first.
- **A real maintenance log.** Mark a task complete and it's recorded with the
  date, who did it, and free-form markdown notes. Browse the history for a
  single task or the master log across your whole boat.
- **Notifications that show up everywhere.** Overdue and due-soon status is
  published to `notifications.maintenance.{slug}` as standard SignalK
  `alarm`/`warn`/`normal` notifications, so your existing dashboards, apps,
  and alarm consumers pick them up with no extra setup.
- **A modern webapp — that runs on old chartplotters.** A searchable,
  filterable task table with tag chips, progress bars, and a light/dark theme,
  served straight from the SignalK Webapps menu with live polling. It's a
  buildless Preact app, so it even runs on browsers as old as Chromium 69
  (Navico/B&G MFDs).
- **Logs in against SignalK itself.** The webapp authenticates through the
  server's own `/signalk/v1/auth/*` endpoints (with an optional "remember me"),
  and the server enforces API access — the plugin adds no separate accounts or
  passwords of its own.

## Under the hood

- **Zero native dependencies.** Storage uses Node's built-in `node:sqlite`, so
  there's nothing to compile — perfect for a Raspberry Pi. Requires
  **Node ≥ 22.5** (SignalK on Node 24 recommended).
- **REST API** mounted at `/plugins/signalk-maintenance-tracker/api` for tasks,
  logs, and tags — access controlled by the SignalK server.
- **Configurable notification timing.** Master on/off switch, notification
  method, and how far ahead ("due soon" lead time) to warn for both runtime
  hours and calendar days — all in the plugin config.

Thanks for trying it out — feedback and issues are very welcome.
