# Worklist / status

Status of the product scope, what is verified, and what is deliberately left for
later. Last updated for `0.2.0` (side panel release) plus the mirror-link
collector (`0.2.x`).

## Delivered

| Deliverable | Status | Where |
| --- | --- | --- |
| Working extension skeleton (MV3, TypeScript, no bundler) | ✅ | `src/manifest.json`, `scripts/build.mjs` → `dist/` |
| **Side panel as the primary surface** (Browse · Queue · Links · Servers · Settings, deep links, dock) | ✅ | `src/panel/`, `src/ui/panel-*.ts`, [docs/SIDEPANEL.md](SIDEPANEL.md) |
| Toolbar mode switch (side panel vs popup) applied from settings by the worker | ✅ | `src/background/service-worker.ts` (`applyUiMode`), `settings.uiMode` |
| Active-tab detection + "this post" card in the panel | ✅ | `src/ui/panel-context.ts`, `routes/detect`, `posts/get` |
| Listing card: tag search with suggestions, page ranges (`2,4,6-10`, `50-`, `all`), crawl cap, progress, media filter | ✅ | `src/ui/panel-listing.ts`, `src/core/pages.ts` |
| Review-then-download rows: a row *is* a persisted queue item, ticked selection, selective runs | ✅ | `src/ui/panel-queue.ts`, `queue/run { itemIds }`, `queue/remove` |
| Settings in the NHentai-Downloader section style (heading + hint per option, template checkbox editor, live preview) | ✅ | `src/ui/settings-sections.ts`, `src/core/template.ts` |
| Download history ("skip downloaded", `saved` badges) + remembered searches | ✅ | `src/core/history.ts`, `bsm.history`, `bsm.searches` |
| Shared tag blacklist and "always append these tags" applied to every search | ✅ | `src/core/search.ts`, router `browse/search`, adapter `composeTags` |
| Quality (original vs sample rendition) and duplicate behaviour on the dock/settings | ✅ | `settings.filePreference`, `settings.duplicateBehaviour`, queue + router download paths |
| Multi-server / multi-account manager with mobile-style server list | ✅ | `src/ui/server-list.ts`, `src/options/options.ts` (`#servers`) |
| Add/edit screen with per-site fields, validate-client, save | ✅ | `src/ui/server-form.ts`, `src/core/validation.ts` |
| **e621 adapter** (first target) | ✅ | `src/adapters/e621.ts` |
| Danbooru adapter | ✅ | `src/adapters/danbooru.ts` |
| Gelbooru adapter (+ factory for DAPI forks; accepts 0.2 envelope and 0.1.11 bare arrays) | ✅ | `src/adapters/gelbooru.ts` |
| Gelbooru 0.1.11 forks: rule34.xxx (auth required), safebooru.org, xbooru, tbib, hypnohub, realbooru | ✅ | `src/adapters/gelbooru-forks.ts` |
| Moebooru family: yande.re, konachan (`/post.json`, optional `login`+`password_hash`) | ✅ | `src/adapters/moebooru.ts` |
| Philomena family: derpibooru, furbooru, ponybooru (comma query syntax, ratings as tags, filter pinning) | ✅ | `src/adapters/philomena.ts` |
| Hydrus Client API (local http, access key, two-step listing → metadata) | ✅ | `src/adapters/hydrus.ts` |
| Kemono / Coomer / Pawchive creator archives (attachment rows with composite ids, per-node file hosts) | ✅ | `src/adapters/kemono.ts` |
| **Mirror-link collector (Links tab)**: walks a creator's posts, harvests the off-site download links in their bodies, keeps them in a durable list, groups/ticks/queues them, exports and re-imports the list as `.txt` | ✅ | `src/core/links.ts`, `src/core/link-store.ts`, `src/ui/panel-links.ts`, `src/panel/panel.ts`, [docs/SIDEPANEL.md#links-tab-download-tasks](SIDEPANEL.md#links-tab-download-tasks) |
| **Download tasks**: one task per creator (site + service + creator), files joined to it, per-file outcome, completion states (complete/partial/failed/in-progress), run history, *Download missing* (new + retries, never re-download), *Pause*, *Rescan* (incremental) | ✅ | `src/core/tasks.ts`, `src/core/task-store.ts`, `bsm.tasks`, `tasks/*` in `src/core/router.ts` |
| **Task packages**: export writes the `.json` manifest *and* the grouped `.txt`; import reads either half (manifest, our `.txt`, a userscript export, a hand-written list) and merges into the existing task; nothing downloads on import | ✅ | `src/core/tasks.ts` (`formatTaskManifest`, `parseTaskPackage`), `src/core/router.ts` (`tasks/export`, `tasks/import`) |
| Design record for the "torrent-like" behaviour: every option considered, what shipped, what is parked (hashes, pre-known sizes, task scheduling, a 6th tab) | ✅ | [docs/TASKS.md](TASKS.md) |
| `link` queue rows: off-site URLs download without an adapter, a post lookup or a rating, keyed by URL so the same file is never queued twice | ✅ | `src/core/queue.ts` (`enqueueLinks`, `processLinkItem`, `syncLinkRow`) |
| Standalone **Pawchive Link Collector** userscript shipped next to the extension (same rules, no extension needed) | ✅ | `userscripts/pawchive-link-collector.user.js`, `userscripts/README.md` |
| Fixture tests for every added family from live-captured response shapes | ✅ | `tests/adapters/families.test.ts` |
| Documented adapter contract | ✅ | `docs/ADAPTER_CONTRACT.md`, `src/core/adapter.ts`, conformance tests |
| Shared services (servers, settings, validation, client, queue, naming, downloads, User-Agent rules, router) | ✅ | `src/core/*` |
| Browsing, single-post download, batch queue | ✅ | `src/ui/browse.ts`, `src/ui/queue-view.ts`, `src/core/queue.ts` |
| Popup + content-script download button | ✅ | `src/popup/popup.ts`, `src/content/post-button.ts` |
| Diagnostics + credential-free traces | ✅ | `src/ui/diagnostics-view.ts`, `src/core/router.ts` |
| Offline preview harness + mock booru | ✅ | `dev/preview/`, `src/preview/`, `scripts/preview-server.mjs` |
| Tests for adapters and shared logic | ✅ | `tests/` — 568 tests across 29 files, all passing (incl. the e621 2026 format, the failure-word rules, Pawchive file hosts, queue persistence, focus retention and panel logic) |
| Docs | ✅ | `README.md`, `docs/{SIDEPANEL,ARCHITECTURE,ADAPTER_CONTRACT,SECURITY,MANUAL_TESTS,WORKLIST}.md`, `userscripts/README.md` |

### Fixed in the 2026-12 review pass

| Fix | Where |
| --- | --- |
| e621's 2026 post format (`files`, `stats`, flat `tags`, `mode=extended`) is parsed alongside the legacy shape | `src/adapters/e621.ts`, `tests/adapters/e621-format.test.ts` |
| Error words ("banned", "slow down") no longer fail a *successful* response (Danbooru sends `is_banned: false` on every post) | `src/adapters/base.ts` + the five adapters that scan bodies, `tests/adapters/failure-words.test.ts` |
| Gelbooru `pid` is zero-based, so page 1 is the newest page again | `src/adapters/gelbooru.ts`, `tests/adapters/gelbooru.test.ts` |
| Pawchive: per-file `server` host, `preview_only` + `temp_url`, deferred files without a path | `src/adapters/kemono.ts`, `tests/adapters/pawchive-files.test.ts` |
| Content scripts are compiled as classic scripts (no stray `export {};`), enforced by the build and the smoke test | `scripts/build.mjs`, `scripts/content-script.mjs`, `tests/core/content-script.test.ts` |
| Focus and caret survive the re-render (typing a tag, the API key, the Links query, the options filter) | `src/ui/focus.ts`, `src/panel/panel.ts`, `src/options/options.ts`, `tests/core/focus.test.ts` |
| Queue rows are visible after a worker restart; a cancelled row stays cancelled | `src/core/queue.ts`, `src/core/router.ts`, `tests/core/queue-restart.test.ts` |
| Mega/Proton fragments are kept, so the key survives collection | `src/core/links.ts`, `tests/core/links.test.ts` |
| Base URLs are validated at save time; typo repairs; the panel no longer crashes on a stored bad URL | `src/core/servers.ts`, `src/shared/util.ts`, `src/adapters/hydrus.ts`, `tests/core/servers-url.test.ts` |
| Self-hosted instances are route-detected from the saved profile | `src/core/registry.ts`, `tests/core/registry-generic.test.ts` |
| One-off downloads are remembered; task run history no longer doubles; a failed rescan post stays unscanned | `src/core/router.ts`, `src/core/tasks.ts`, `tests/core/router-regressions.test.ts` |
| Secret export/credential wiping are limited to extension pages | `src/core/messages.ts`, `src/background/service-worker.ts`, `tests/core/messages-trust.test.ts` |
| `-gore` in the global suffix stays an exclusion; `{ext}` is not doubled when a name is truncated; history writes are serialised; the blob fallback fails with a message instead of a `TypeError` | `src/core/settings.ts`, `src/core/naming.ts`, `src/core/history.ts`, `src/core/downloads.ts` |
| The preview server only serves `dist/` and `dev/` (no `.git/` or `reference/` over the LAN) | `scripts/preview-server.mjs` |

### Fixed in the phase-A pass (2026-12, after the review)

| Fix | Where |
| --- | --- |
| A row is `done` only when `chrome.downloads.onChanged` says the transfer finished; an interrupted file, a hostile `danger` verdict or a *saved landing page* (HTML served under a `.zip` name) fails the row with the browser's reason - and no longer enters the history the listing skips by | `src/core/downloads.ts`, `src/core/queue.ts`, `tests/core/download-completion.test.ts` |
| A rescan is time-sliced (20 s / 200 posts per message) and the panel keeps asking while `hasMore` says the creator has posts left, so a 200-post creator no longer has to finish inside one service-worker message | `src/core/router.ts`, `src/panel/panel.ts`, `tests/core/phase-a-regressions.test.ts` |
| Tick marks only ever cover rows the media filter shows ("Videos only" no longer queues images it then hides); "Download page" downloads the page it just listed, not every row ticked from earlier listings; a new query resets `~N match(es)`; a failed `tasks/begin` cannot leave a stale task id behind | `src/core/selection.ts`, `src/panel/panel.ts`, `tests/core/selection.test.ts` |
| Settings → "Retries per request" reaches the shared HTTP client (it was hard-coded to 3), and `autoStartQueue` now also governs "Download selected" (off = rows are queued, the dock's Start runs them) | `src/background/service-worker.ts`, `src/shared/http.ts`, `src/panel/panel.ts` |
| The host-permission card describes - and requests - the origin of the *selected* profile instead of the first one | `src/panel/panel.ts`, `src/options/options.ts` |
| Link collection commits once per batch (`links/scanPosts`) instead of rewriting the whole link list per post, and a re-download reuses the bare stored filename instead of nesting the old `mirrors/…` path inside the new name | `src/core/router.ts`, `src/core/naming.ts`, `src/core/queue.ts`, `tests/core/phase-a-regressions.test.ts` |
| Comma-syntax sites (Philomena family, Hydrus) keep commas and multi-word tags in the composed query; a link line like `Pack 1: https://…` is read instead of dropped; `Wolf - Part 2` keeps its dashes | `src/core/search.ts`, `src/core/links.ts`, `tests/core/phase-a-regressions.test.ts` |
| `Retry-After` is capped at five minutes; adapter versions bumped to 0.2.0; the dead `importLinks` helper is gone; CI runs typecheck → tests → build → smoke on every push and PR | `src/shared/http.ts`, `src/adapters/*.ts`, `src/panel/panel.ts`, `.github/workflows/ci.yml` |

### Applied from the phase-B research (see `docs/RESEARCH_2026-12.md`)

| Fix | Where |
| --- | --- |
| e621 single-post requests ask for `mode=extended`, so a fetched post keeps its artist/character/copyright categories (the 2026 API only groups tags when asked; `contributor` and `lore` are new categories and are deliberately not treated as artists) | `src/adapters/e621.ts`, `tests/adapters/research-2026-12.test.ts` |
| Pawchive: `tag:` queries go out as `q=`, and a term shorter than three characters is refused instead of silently returning every recent post (`?tag=` is ignored, `?q=ab` is ignored - both measured on the live API) | `src/adapters/kemono.ts`, `tests/adapters/research-2026-12.test.ts` |
| The User-Agent DNR rule carries `initiatorDomains: [chrome.runtime.id]`, so it no longer rewrites the header of the site's own XHRs or other extensions' requests | `src/core/userAgent.ts`, `tests/adapters/research-2026-12.test.ts` |
| One rate-limit bucket per host instead of per profile, so two profiles for the same site share the site's request budget | `src/core/client.ts`, `tests/adapters/research-2026-12.test.ts` |

Closed-out research questions: e621 `mode=extended` (works, categories kept),
Pawchive search semantics (measured), Gelbooru `pid=0` / Danbooru `page=1` page
numbering (re-confirmed live), PR #5 (recommendation: close as superseded - it
predates the November e621 API change and contains none of the review fixes).

### Applied from the phase-C list (no decision needed)

| Change | Why |
| --- | --- |
| Vitest 5 (+ Vite 8) and `npm audit` clean | the dev tree carried 7 advisories (3 critical, in `tinypool`); the suite is unchanged and green (`568 passed`, 29 files) |

Still open (needs a decision): `LICENSE`, what to do with `reference/`,
`chrome.alarms` for auto-resume rescans, and a real-browser confirmation that the
scoped User-Agent rule still applies.

PR #5 (the older `arena/1778e6b9-…` branch) is merged into `main` and superseded
by this work: its duplicate Pawchive adapter, request-policy module, ordered-update
helper and post-image component were dropped, and its `FURRY34_INVESTIGATION.md`
note was kept. See `docs/RESEARCH_2026-12.md` §5 for the file-by-file verdict.

Known gap with a scoped plan (from the PR #5 harvest, see
`docs/RESEARCH_2026-12.md`): Hydrus still carries its access key in the query
string of file/thumbnail URLs, which puts it in the browser's download history and
in the panel DOM. The fix is a header + a scoped DNR rule + a `posts/thumbnail`
endpoint (which needs a binary path in `HttpClient`), so it goes in its own
change.

### Verification snapshot

```
npm run typecheck   → clean (src + tests, strict TS, noUncheckedIndexedAccess)
npm test            → 568 passed (29 files)
npm run build       → dist/ with manifest, 4 icons, build-info.json
npm run smoke       → 92/92 checks against the built dist/ bundle (including
                      "content script parses as a classic script") (incl. booting
                      the built panel bundle, driving a query and a full
                      mirror-link collection through it, walking all five panel
                      tabs incl. Links, exporting a task package and reading it
                      back, and booting the options bundle)
npm run preview     → harness + side panel/options/popup served on :4173, with a
                      demo creator whose posts carry mirror links
```

| Suite | Tests | Focus |
| --- | --- | --- |
| `tests/adapters/contract.test.ts` | 147 | cross-adapter invariants, automatically covers new adapters (incl. Pawchive) |
| `tests/adapters/families.test.ts` | 35 | Moebooru, Philomena, Hydrus, Gelbooru forks and the Kemono family fixtures |
| `tests/adapters/e621.test.ts` | 26 | auth, requests, parsing, failure classification, routes, UA |
| `tests/adapters/danbooru.test.ts` | 17 | same, plus `/profile.json` account parsing |
| `tests/adapters/gelbooru.test.ts` | 24 | DAPI envelope, query-with-userid auth, fork factory |
| `tests/core/router.test.ts` | 35 | entire message protocol end-to-end against the mock APIs |
| `tests/core/links.test.ts` | 30 | link rules, payload extraction, export/import round-trip, store merge rules, `link` rows, the `links/*` flow |
| `tests/core/tasks.test.ts` | 23 | task identity, statistics/completion, run planning, the package round-trip between two machines, pause/rescan, run history |
| `tests/core/panel-core.test.ts` | 35 | page ranges, query composition, template editor, history notebooks, panel settings keys |
| `tests/core/panel-router.test.ts` | 12 | selective runs, row removal, history/search messages, blacklist + suffix, sample/overwrite preferences |
| `tests/core/http.test.ts` | 26 | rate limiter, retries, abort, redaction, JSON/HTML/empty bodies |
| `tests/core/queue.test.ts` | 13 | dedupe, rating enforcement, failures, pause/retry/clear, persistence |
| `tests/core/servers.test.ts` | 19 | CRUD, default rules, duplicate, masking, export/import |
| `tests/core/validation.test.ts` | 19 | preflight, endpoint/auth/rate-limit/network classification, trace redaction |
| `tests/core/naming.test.ts` | 17 | sanitisation, traversal, reserved names, tokens, length caps |

All tests run offline against `src/preview/mock-booru.ts`; no live site is contacted
by the suite. Live behaviour is covered by `docs/MANUAL_TESTS.md`.

## Behaviour notes worth knowing

- **The panel's row list *is* `bsm.queue`.** A row is a persisted `QueueItem`, so
  closing the panel (or restarting the worker) never loses work; ticking rows only
  decides *which pending items a run may touch* (`queue/run { itemIds }`).
- **Fetching never downloads.** A fetch calls `queue/enqueuePosts` only; the queue
  starts when the dock button (or the content-script button on a post page) asks
  for a run. `settings.autoStartQueue` only controls whether "Download selected"
  also starts the run.
- **Newly listed rows arrive ticked** - but only rows the media filter shows, and a
  row you untick stays unticked across refreshes (selection is reconciled against a
  snapshot of the visible pending ids).
- **A row is `done` only when the browser finished the transfer.** The queue follows
  `chrome.downloads.onChanged`; an interrupted file fails with the browser's reason,
  and a *web page saved under a file extension* (a Mega/Drive landing page) fails as
  `parse-failure` instead of entering the history and hiding the post forever.
- **The tag blacklist is applied in the router**, once, for every surface; the
  *global suffix* is applied by the adapters (which also de-duplicate it against
  your own tags), so neither is ever added twice.
- **`filePreference: 'sample'`** falls back to the original file whenever the site
  reports no sample, so a download never fails because of a quality preference.
- **A mirror link is a second kind of queue row.** It is keyed by its URL
  (`link:<url>`), skips the adapter, the post lookup and the rating filter, and is
  saved through the URL-shaped naming tokens (`mirrors/{host}` by default) - which
  is what makes an imported `.txt` work on a profile that has no server at all.
  Hosting pages that need a login cannot be fetched by a browser download; the row
  keeps the error and the exported `.txt` is the fallback for those.
- **Re-collecting a creator never duplicates work.** The link store merges by URL
  id and keeps an existing `done`/`failed` outcome, so a second scan of the same
  creator only refreshes the post context and reports duplicates.
- **"Download missing" is the only bulk action a task needs.** It queues files
  that are `new` *and* files that `failed` - a retry is the same button - and
  never a file that is `done`. That is the whole re-run strategy: new posts appear
  via *Rescan*, failures come back through the same press, and nothing already on
  disk is fetched twice.
- **A task is traced, not guessed.** Every file keeps its post id, post URL,
  post title, provider and site; the task keeps the posts it scanned and a run
  history (when, how many posts, how many added/queued/saved/failed). "Complete /
  partial / failed" is computed from those records, never inferred from the
  filesystem.
- **Storage writes are serialised.** `MirrorLinkStore` and `TaskStore` chain their
  mutations: two concurrent queue workers settling two files used to race on a
  read-modify-write of the whole list and lose one status change (found by the
  task tests, fixed in `src/core/link-store.ts`).

- **Exactly one default** profile always exists once at least one server is saved
  (first save wins, deleting the default promotes the next row).
- **Rating filter is three-layered**: profile allow-list (stored), shared decision
  layer (`BooruClient.isRatingAllowed` / `ratingFilterFor`), site spelling in the
  adapter. Queueing filters, and single downloads filter when
  *Settings → Enforce rating filter on download* is on.
- **Validating a draft reuses stored secrets** when the key field is left blank, so
  “edit → validate” does not require re-typing a key.
- **The queue is stateful across restarts**: `running` items are reset to `pending`
  when the worker starts; de-duplication applies to pending/running items only.
- **e621 User-Agent**: custom UA → `declarativeNetRequest` header rewrite →
  `_client` query parameter fallback (`sendClientParam` setting).
- **Rate limiting** is per saved server, defaulting to 1 request/second plus the
  adapter's documented minimum; the HTTP layer also retries 429/5xx with backoff
  and honours `Retry-After`.

## Known gaps / deliberate non-goals (0.1.0)

| Gap | Notes / plan |
| --- | --- |
| Read-only product | No uploads, favourites, pool edits or tag edits. The adapters expose only read endpoints plus the vote/favourite helpers that are not yet surfaced in the UI. |
| No tag autocomplete | Would need a per-site tag endpoint; `supportsTagSearch` capability is already declared. |
| Pools/forks browsing | `matchRoute` recognises pool URLs, but no pool listing UI yet. |
| No integrity check after download | The worker records the filename/size the browser reports; verifying `md5` against the site is future work. |
| No bulk “download whole search” | Queueing is per page; “queue all loaded” covers the current listing. |
| Live network tests are not automated | By design (no credentials in CI, no hammering the sites); covered manually. `npm run smoke` exercises the built bundle against the offline mock instead. |
| Chrome/Edge/Brave only | Built on `chrome.*` MV3 APIs. Firefox would need a `browser.*` shim and manifest tweaks. |
| No i18n | All strings are English literals in the view layer. |
| Mirror links are not resolved | The collector stores and downloads the URL a post links to; it does not follow provider redirects to a direct file (Mega/Drive landing pages stay pages). A resolver per provider would be a plugin of its own. |
| No content hashes in a task package | A `.torrent` verifies pieces; here the bytes sit behind provider pages that the sites never hash. The manifest records what the exporting machine observed (status, filename, bytes) and nothing more - see [docs/TASKS.md](TASKS.md) §4. |
| No task-level scheduler | Tasks start when pressed. Per-task concurrency, start times and a queue of tasks are parked until the model earns them. |
| Preview modules ship inside `dist/` | `dist/preview/*.js` is inert in the extension (the UI only imports it when `chrome.runtime.id` is missing); excluding it from the build would shave a few KB. |
| No release packaging | `dist/` is loadable unpacked; a zipped CRX/XPI and a CI workflow are not set up yet. |

## Next steps (suggested order)

1. **Download-integrity pass**: stream `chrome.downloads.onChanged` byte counts
   into `bsm.queue` so rows show real progress, then compare size/md5 when the site
   reports a hash and flag mismatches in the row.
2. **Archive picture packing** (ZIP/CBZ/PDF per post, offscreen document) as an
   optional output mode in the panel's settings, mirroring the Rule 34 picture
   modes.
3. **Tag autocomplete + favourites/history browsing** using the sites' tag and
   favourites endpoints, behind the existing capability flags (Anime Boxes parity).
4. **Zip packaging + CI**: build artifact upload, `npm run verify` as a workflow,
   a version-bump script.
5. **Exclude the preview modules from release builds** (build flag) and ship a
   `dist-preview` variant for the harness.
6. **Pool/favourites browsing** for e621/Danbooru (adapters already recognise the
   routes; the UI needs a second listing mode).
7. **More adapters**: register common DAPI forks via `createGelbooruLikeAdapter`
   and add a first-class adapter for a Danbooru-style instance to validate that the
   contract scales beyond the three targets.
8. **Firefox/Manifest parity pass** if a second browser target is required
   (the side panel has no Firefox equivalent, so the popup fallback earns its keep).
