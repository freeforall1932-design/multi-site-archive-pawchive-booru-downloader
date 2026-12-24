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

## 5. PR #5 — close it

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

**Recommendation:** close PR #5 as superseded, and re-open the two ideas worth
keeping as small follow-ups:

1. **A dedicated Pawchive adapter** instead of the shared Kemono one — worth it
   only if Pawchive's API keeps diverging (creator listings, `q` rules, per-file
   `server`, session-cookie favourites).
2. **One metadata budget for a site rather than a profile** — *adopted* here in
   its general form: `rateKeyFor(server)` now buckets by host, so two profiles for
   the same site share one rate limiter.

## 6. Decisions left open

| Item | Why it needs a person |
| --- | --- |
| `LICENSE` | none in the repo; choosing one is the owner's call |
| `reference/` (≈1,000 tracked files, ~6 MB of 8.8 MB) | delete/move/keep, and whether history should be rewritten |
| vitest major upgrade (7 dev advisories, 3 critical) | a major bump touches every test file; needs a dedicated pass |
| `chrome.alarms` for auto-resume rescans | new permission + a scheduling model; needs approval |
| `initiatorDomains` in a real browser | needs a manual run against e621 with a saved profile |
