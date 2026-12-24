# Research notes — December 2026 (phase B)

Evidence gathered on **2026-12-22** against the live services and the official
documentation, before touching any code. Everything below is either reproduced
here or pinned by a test (`tests/adapters/research-2026-12.test.ts`,
`tests/core/phase-a-regressions.test.ts`). Items that need a decision are listed
at the end rather than implemented.

---

## 1. e621 keeps its tag categories — with `mode=extended`

**Question:** did the November 2026 posts-format change take the tag *categories*
away, leaving `artist` / `character` columns empty?

**Answer:** no. `GET /posts.json?limit=1&mode=extended` (anonymous, 2026-12-22)
returns a bare array whose `tags` is an object of category lists:

```json
"tags": {
  "general": ["3_panel_comic", "…"],
  "artist": ["nanoff"],
  "contributor": [],
  "copyright": [],
  "character": ["jenny_(nanoff)", "miles_(nanoff)"],
  "species": ["felid", "…"],
  "invalid": [],
  "meta": ["2026", "artist_name", "comic", "hi_res"],
  "lore": ["mother_(lore)", "…"]
}
```

Notes that matter for this codebase:

- The categories are **`general`, `artist`, `contributor`, `copyright`,
  `character`, `species`, `invalid`, `meta`, `lore`**. `contributor` and `lore`
  are new relative to the pre-2026 flat strings.
- Without `mode=extended` the same request carries one flat `tags` array, so the
  artist/character/copyright columns and the `{artist}` naming token go empty.
- The listing request already asked for `mode=extended`; the **single-post**
  request did not. Fixed: `buildPostRequest` now appends `mode=extended`, so the
  panel's "this post" card and the queue's post lookup keep their categories.
- `contributor` is deliberately **not** folded into `artistTags`: e621 uses it for
  people who worked on the post without being the artist (colourists, translators,
  re-uploaders). Inventing an artist from it would produce wrong file names. The
  tags are still present in `post.tags`.

## 2. Pawchive's search endpoint is narrow

**Question:** the adapter builds `?tag=` and `?q=`; what does `/api/v1/posts`
actually honour?

Measured anonymously on `https://pawchive.pw/api/v1/posts`:

| Request | Result |
| --- | --- |
| `?q=test&o=0` | filtered feed (title/body matches) — **works** |
| `?q=ab&o=0` (2 chars) | the unfiltered recent feed — the term is **ignored** |
| `?tag=zzzznotatag&o=0` | the unfiltered recent feed — `tag` is **ignored** |
| `?o=100` | paging by offset, 50 per page — unchanged |

Consequences, now implemented:

- a `tag:foo` query is sent as `q=foo` for Pawchive (`tagAsQuery`), instead of
  silently listing the whole site;
- a term shorter than three characters is refused with an `incomplete-config`
  error and a hint, instead of returning "everything" as if it were a match;
- creator listings (`?service/creator/posts` style paths the adapter already uses)
  are unaffected.

Also confirmed while sampling: attachment and file objects carry their own
`server: "https://nN.pawchive.pw"` (already handled), and `file: {}` appears for
posts whose media is still pending — the adapter must not treat an empty object as
a broken payload (already handled by the `preview_only` / deferred work).

## 3. The User-Agent rule leaked out of the extension

**Finding:** the declarativeNetRequest rule built in `src/core/userAgent.ts` used
only `requestDomains` + `resourceTypes: ['xmlhttprequest']`. That matches *every*
XHR to the saved booru, whoever starts it: the site's own page scripts, other
extensions, and any tab the user happens to have open. All of them were sent with
`BooruServerManager/0.2.0 (by <username> on e621)`, an identity header that reads
as this extension's account.

**Documented fix:** Chrome's `initiatorDomains` condition restricts a rule to
requests initiated by the listed domains, and an extension's own requests carry
the extension id as their initiator (Chrome 101+; the same trick is documented on
MDN and widely used for exactly this "only my own requests" case).

Implemented as `userAgentRuleCondition(domains, initiator)`, which adds
`initiatorDomains: [chrome.runtime.id]` and keeps the old behaviour only where no
extension id exists (tests, preview harness).

**Still needs a real browser:** confirming that the header is *still* applied to
the extension's own fetches after the scope was added. The unit test pins the
condition, not Chrome's matching. Add this to the release checklist (see
`docs/MANUAL_TESTS.md`).

## 4. Page numbering, re-checked

- **Gelbooru** `page=post&s=list&pid=0` → post ids `15546705`, `15546704`, … (the
  newest). Zero-based, as fixed in the review pass.
- **Danbooru** `posts.json?page=1&limit=2&tags=cat` → ids `12837596`, `12837587`
  (newest first). One-based, and anonymous requests are limited to two tags —
  which is why the adapter warns instead of failing on longer anonymous queries.
- **safebooru.org** (dapi) remains zero-based, as confirmed earlier.

## 5. PR #5 — triage (merged 2026-12-24, code superseded)

`gh pr view 5` (2026-12-22): OPEN, 95 files, **+6557 / −2096**, branch
`arena/1778e6b9-multi-site-archive-pawchive-bo`, last touched 2026-11-10,
reported `MERGEABLE`, but that only means GitHub sees no conflict *today*.

Comparison with this branch (`git diff HEAD <pr-head>`):

| | this branch | PR #5 |
| --- | --- | --- |
| e621 2026 format (`files` / `stats` / `mode=extended`) | yes | **no** (`git grep mode=extended` finds nothing there) |
| failure-word fix, content-script build, focus retention, CI, selection logic | yes | no |
| own `src/adapters/pawchive.ts` | no (shared Kemono adapter) | yes |
| `src/core/request-policy.ts`, `src/ui/{ordered-updates,post-image}.ts` | no | yes |
| download-completion tests | yes (independent) | yes |

Nineteen files exist only in PR #5; ten exist only here. The two lines of work
fix different halves of the same code, and PR #5 predates the November API change
in three of the five supported site families.

### Harvest check: every file that exists only in PR #5

Nineteen files; each was read and judged against the current tree.

| PR #5 file(s) | Verdict |
| --- | --- |
| `src/core/request-policy.ts` (6 lines) | **Nothing to gain** — it is a Pawchive-only special case for the rate-limit bucket; this branch already buckets by host for every site (`rateKeyFor`). |
| `src/ui/ordered-updates.ts` (25 lines) | **Nothing to gain yet** — a serialiser for superseded UI responses with no caller in PR #5 either; adopting it would add dead code. |
| `src/ui/post-image.ts` (114 lines) + `tests/core/hydrus-thumbnail-ui.test.ts` | **Real, but not portable in this pass** — see the Hydrus follow-up below. |
| `src/adapters/pawchive.ts` (a second Pawchive adapter) + `tests/{adapters/pawchive,pawchive-all-files,pawchive-scope}.test.ts` | **Not adopted** — the shared Kemono adapter passes its own Pawchive tests here, and the PR's tests assert product changes we have not made (dropping the discontinued archive hosts, remapping legacy task packages), which need a decision rather than a port. |
| `tests/core/{mega-links,original-only,ui-interactions,panel-queue-ui,content-button,server-form,platform,preview-server,preview-media,request-policy,hydrus-security}.test.ts` | **Not portable** — they import modules that only exist in PR #5 (`ui/post-image`, `ui/ordered-updates`, `ui/panel-queue`'s older API, `adapters/pawchive`, `core/request-policy`) or assert those product changes. Running them here fails at import or on the first assertion. |
| `docs/FURRY34_INVESTIGATION.md` | A write-up of one third-party site's original-quality behaviour; no product code depends on it. |

### The one item worth a follow-up PR: Hydrus credentials in URLs

PR #5 was right about this, and this branch still gets it wrong: `hydrus.ts` puts
`Hydrus-Client-API-Access-Key` **in the query string** of every file and thumbnail
URL (`hydrusFileUrl(..., key, kind)`). Those URLs then land in
`chrome.downloads` history, the panel DOM (`<img src>`), diagnostics and the
exports — which contradicts the documented invariant that the UI never sees a
stored secret.

Doing it properly needs three things together, so it belongs in its own change:

1. the key moves to the `Hydrus-Client-API-Access-Key` **header** on every
   worker request;
2. a `declarativeNetRequest` `modifyHeaders` rule (scoped with
   `initiatorDomains: [runtime.id]`, exactly like the User-Agent rule) so
   `chrome.downloads.download()` can fetch a secret-free URL;
3. a `posts/thumbnail` worker endpoint returning a data URL, because an
   `<img src>` request is page-initiated and cannot carry the header — that needs
   a binary path in `HttpClient` (it currently reads text only) plus lazy image
   loading in the panel.

**Outcome (2026-12-24):** PR #5 was merged into `main` as instructed, and this
branch then merged that `main` with this tree authoritative for every file both
sides had. The merge therefore contributes PR #5's *record* plus one useful
document (`docs/FURRY34_INVESTIGATION.md`, which records why Furry34 downloads are
deliberately not claimed); its four source files were dropped as superseded, and
with them the fifteen tests that depended on them.

The three-step Hydrus fix is the next change in this area (the only security item
left). Re-open the dedicated-Pawchive-adapter question only if that API keeps
diverging.

## 6. Decisions left open

| Item | Why it needs a person |
| --- | --- |
| `LICENSE` | none in the repo; choosing one is the owner's call |
| `reference/` (≈1,000 tracked files, ~6 MB of 8.8 MB) | delete/move/keep, and whether history should be rewritten |
| vitest major upgrade (7 dev advisories, 3 critical) | a major bump touches every test file; needs a dedicated pass |
| `chrome.alarms` for auto-resume rescans | new permission + a scheduling model; needs approval |
| `initiatorDomains` in a real browser | needs a manual run against e621 with a saved profile |
