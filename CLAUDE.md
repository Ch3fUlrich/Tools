# CLAUDE.md — Agent Instructions for Tools Repository

This file is read automatically by Claude Code at the start of every session.
Follow these instructions precisely — they represent the team's agreed conventions.

---

## Project Overview

A monorepo containing a **Next.js frontend** and a **Rust/Axum backend** serving eight tools:
Fat Loss Calculator, Dice Roller, Blood Level Calculator, N26 Transaction Analyzer, Timeline
Builder, Training Tracker, Elterngeld Optimizer, and eBay Seller Studio. The frontend is
statically exported and talks to the backend REST API, falling back to `lib/local/` when
appropriate.

Available in English and German (`lib/i18n`, hand-rolled, switched from the header).

**Two tools are deliberately backend-free.** The Elterngeld Optimizer and the offline path of
the Blood Level Calculator handle tax and health data, so they compute in the browser and have
no endpoint. Do not add one. (Logged-in users can optionally save Elterngeld scenario JSON.)

---

## Repository Structure

```
/
├── frontend/              # Next.js 16 App Router (pnpm workspace)
│   ├── app/               # Pages and layouts (App Router)
│   │   ├── page.tsx       # Home — tool grid
│   │   └── tools/
│   │       ├── dice/
│   │       ├── fat-loss/
│   │       ├── bloodlevel/
│   │       ├── n26/
│   │       ├── timeline/
│   │       ├── training/
│   │       ├── elterngeld/
│   │       └── ebay-seller/
│   ├── components/
│   │   ├── auth/          # Auth context, forms, guards
│   │   ├── charts/        # Recharts wrappers (LineChart, Boxplot, Histogram)
│   │   ├── icons/         # SVG icon components
│   │   ├── layout/        # Header, UserControls
│   │   ├── tools/         # One component per tool + ebay/ & elterngeld/ & training/ & ToolPage
│   │   └── ui/            # Reusable primitives (Button, Card, CardSection, ErrorAlert, …)
│   ├── lib/
│   │   ├── api/           # client.ts (single source of truth) + ebay.ts (re-exported by client.ts)
│   │   ├── animations.ts  # Reusable Tailwind animation class strings
│   │   ├── ebayOptions.ts # Fallback shipping/options matching backend/src/tools/ebay/options.rs
│   │   ├── sanitizeHtml.ts# Strict allowlist HTML sanitizer for eBay descriptions
│   │   ├── theme.ts       # Theme persistence (localStorage + system preference)
│   │   ├── i18n/          # Language helpers + EN/DE catalogues (key-checked at build time)
│   │   ├── local/         # Browser-side computation; mirrors backend/src/tools/
│   │   ├── test-utils.tsx # TestWrapper for rendering with providers
│   │   └── types/         # Shared TypeScript types (dice.ts, ebay.ts)
│   ├── __mocks__/         # next/font stub — a build-time transform Vitest cannot run
│   ├── __tests__/         # All Vitest test files
│   ├── app/globals.css    # CSS custom properties, Tailwind @layer, component classes
│   └── vitest.setup.ts    # Global test setup (mocks, localStorage, fetch)
├── backend/               # Rust workspace (Axum 0.7, SQLx, Redis)
│   ├── src/
│   │   ├── api/           # HTTP handlers (one file per tool)
│   │   ├── tools/         # Business logic (one file per tool + ebay/ module)
│   │   ├── middleware/    # Session middleware (sid cookie OR Bearer tools_pat_ PAT)
│   │   └── main.rs / lib.rs / app.rs
│   ├── migrations/        # SQL migrations (date-prefixed)
│   └── tests/             # Rust integration tests (incl. ebay_seller_tests.rs)
├── .claude/               # Project skills (test-and-lint.md, ebay-seller/SKILL.md) & /new-tool
├── .github/workflows/     # CI/CD (frontend.yml, backend.yml, ci.yml, …)
├── docs/                  # ARCHITECTURE.md, DEVELOPMENT.md, DOCKER.md, EBAY_SELLER.md, AI_ASSISTANT.md
├── scripts/generate-csp.mjs  # Build-time CSP (postbuild); hashes Next's inline scripts
├── .mcp.json              # Project-scoped MCP servers — see the MCP section below
├── SECURITY.md            # Reporting policy, controls in place, known gaps
├── docker-compose.yml     # Full-stack dev environment (supports BACKEND_HOST_PORT override)
├── AGENTS.md / .agents/AGENTS.md  # Synchronized agent instructions
└── CLAUDE.md              # This file
```

---

## MCP Servers — read this before concluding a server is "missing"

Adapted from `../agent-skills/CLAUDE.md`, which is the authoritative source. Every failure
mode below is **silent**: nothing errors, you just get the wrong answer or no tool at all.

### Scope precedence — the trap

A same-named server in `~/.claude.json` (**user scope**) silently **overrides** this repo's
`.mcp.json` (project scope). The bridge still answers — about the wrong graph.

| Server | Correct scope | Why |
|---|---|---|
| `omnigraph` | **project** (`.mcp.json`), one per repo | A bridge serves exactly one graph, fixed by `OMNIGRAPH_GRAPH_ID`; no tool takes a graph argument. A user-scope entry pinned to `memory` hides every repo's graph. |
| `graphify` | **user** (`~/.claude.json`), exactly one | It is cwd-relative, so a single definition serves whichever repo you launch from. It takes no per-repo entry, so nothing can shadow it — do not "fix" it out of user scope. |
| `serena`, `context7` | user | Not graph-scoped. |

Guard — `omnigraph` must **not** appear in the output:

```bash
python -c "import json,pathlib;print(sorted((json.loads((pathlib.Path.home()/'.claude.json').read_text()).get('mcpServers') or {})))"
```

### Two servers — the other trap

There are **two** omnigraph servers holding **different graphs** behind **different tokens**:

| | URL | Notes |
|---|---|---|
| Local dev stack | `http://localhost:8080` | Docker container `omnigraph-server`. Token is the one in `agent-skills/infra/mcp-servers/.env.shared`. |
| Central | `https://omnigraph.ohje.ooguy.com` | The one the user means by "the remote". Takes a **different** token, not present on every workstation. |

Every API call answers about whichever you are pointed at, and says nothing about which
that is. So **a 404 from the wrong server is indistinguishable from a graph that does not
exist.** That is not hypothetical: on 2026-08-28 an agent verified against localhost three
ways (`graphs_list`, `snapshot`, a real `load`), reported "the `tools` graph does not exist
on the remote", and was wrong — it had never looked at the remote.

`OMNIGRAPH_BASE_URL` is therefore **required** in `.mcp.json`, with no `:-` default. Unset
fails the bridge loudly rather than quietly answering about localhost.

Before stating anything about what a graph contains or whether it exists:

```bash
bash scripts/omnigraph-preflight.sh
```

It prints the server, names it LOCAL or CENTRAL, lists the graphs, and says whether this
repo's graph is present — and on a 404 it tells you to check the other server before
concluding anything. Say **"localhost"** or **"the central server"** in reports, never a
bare "the remote".

### Failure modes

| Symptom | Cause | Fix |
|---|---|---|
| Tool **absent entirely** — no prompt, no error | project server in `.mcp.json` never approved | add it to `.claude/settings.local.json` → `enabledMcpjsonServers` (a tracked `.mcp.json` cannot approve itself; `.claude/` is gitignored, so this is per-machine) |
| Graph answers describe **another repo**, or `0 rows` | user-scope `omnigraph` shadowing this repo's | remove it from `~/.claude.json` (guard above) |
| `missing bearer token` | `OMNIGRAPH_TOKEN` unset | export it; it is also recoverable from `~/.claude.json.bak-omnigraph-npx` |
| `fetch failed` | omnigraph-server not running | it is a Docker container, `omnigraph-server` on `127.0.0.1:8080` — check `docker ps`, probe `curl -H "Authorization: Bearer $OMNIGRAPH_TOKEN" localhost:8080/healthz` (note: `/healthz`, **not** `/health`) |
| `404` on every graph call | **either** you are on the wrong server **or** that graph does not exist | run `scripts/omnigraph-preflight.sh` first. Only after confirming the server is right: creating a graph is an **operator** action (`omnigraph cluster apply`); the API has no `POST /graphs`, only `GET` |
| `invalid bearer token` / `401` | local token used against the central server (or vice versa) | the two servers take different tokens; `.env.shared` holds the **local** one |
| Bridge fails to start, `OMNIGRAPH_BASE_URL` empty | it is required on purpose — no default | export it explicitly; see **Two servers** above |
| Graphify MCP returns nothing | `graphify-out/graph.json` not built | `graphify update .` (the output dir is gitignored) |

### Do not conclude a server is uninstalled from a `PATH` check

`omnigraph` is neither a CLI nor a global npm/uv package, so `command -v`, `npm ls -g` and
`uv tool list` all come back empty **by construction** — that proves nothing. It runs as a
Docker container plus an `npx @modernrelay/omnigraph-mcp` bridge. Check `docker ps` and
`~/.claude.json*` backups before saying it is absent.

### MCP servers only connect at session start

Editing `~/.claude.json` or `.mcp.json` mid-session has no effect. **Restart Claude Code.**

---

## Development Setup

### Prerequisites
- **Node.js 24** (required — vitest 4 + vite 7 needs ≥ 24)
  ```bash
  nvm use 24   # or: nvm use 24.13.0
  ```
- **pnpm** for the frontend workspace
- **Rust stable** (pinned via `rust-toolchain.toml`)

### First-time setup
```bash
pnpm install                 # install all frontend deps
cd backend && cargo build    # compile backend
```

---

## Key Commands

### Frontend
```bash
pnpm --filter frontend test --run          # run all tests once (CI mode)
pnpm --filter frontend test               # run tests in watch mode
pnpm --filter frontend run lint           # ESLint
pnpm --filter frontend run build          # production build
pnpm --filter frontend run dev            # local dev server (Turbopack)
```

### Backend

> **Windows: `dlltool.exe` is required.** The pinned toolchain is
> `x86_64-pc-windows-gnu`, whose `windows-sys` build shells out to `dlltool`. Without it
> every `cargo build`/`test`/`clippy` dies with
> `error calling dlltool 'dlltool.exe': program not found` and the backend can only be
> checked in CI. Install once with
> `winget install -e --id BrechtSanders.WinLibs.POSIX.MSVCRT`
> (MSVCRT, not UCRT — it has to match the `gnu` target's runtime). The installer adds its
> `mingw64/bin` to the user PATH, so **open a new shell** afterwards.

```bash
cd backend
cargo test                                 # unit + integration tests
cargo clippy -- -D warnings               # linter
cargo fmt                                  # formatter
TEST_DATABASE_URL=postgres://... cargo test  # integration tests with real DB
```

### Full stack
```bash
docker-compose up -d          # start Postgres + Redis
./start.sh                    # start both frontend + backend
```

---

## Architecture Patterns

### Frontend — Single Source of Responsibility

#### 1. API calls → `lib/api/client.ts` only
Never call `fetch` directly in components. All backend communication goes through `@/lib/api/client`. Add new endpoints there, export the typed response.

#### 2. Page header → `ToolPage` only
Every tool page must use the `ToolPage` wrapper. It owns:
- The `<h1>` title (only h1 on the page)
- The emoji icon with gradient background
- The description subtitle
- The outer page background and card container

```tsx
// app/tools/my-tool/page.tsx
import ToolPage from '@/components/tools/ToolPage';
import MyTool from '@/components/tools/MyTool';

export default function MyToolPage() {
  return (
    <ToolPage
      title="My Tool"
      description="What this tool does."
      emoji="🔧"
      gradientFrom="from-violet-500"
      gradientTo="to-purple-600"
    >
      <MyTool />
    </ToolPage>
  );
}
```

Tool **components** must NOT render their own `<h1>` — they only render content sections.

#### 3. Section cards → `<CardSection>` component
Every titled section inside a tool card uses `CardSection`. Never repeat the colored-bar + heading pattern inline.

```tsx
import CardSection from '@/components/ui/CardSection';

<CardSection title="Input Parameters" gradient="from-blue-500 to-emerald-600">
  {/* section content */}
</CardSection>
```

Available gradient tokens: Tailwind `from-*/to-*` class pairs. Match the tool's accent color.

#### 4. Error display → `<ErrorAlert>` component
```tsx
import ErrorAlert from '@/components/ui/ErrorAlert';

{error && <ErrorAlert error={error} />}
```

#### 5. Buttons → `<Button>` component or CSS classes from `globals.css`
Use the `Button` component for interactive buttons or the semantic CSS classes:
- `.btn-primary` — primary action
- `.btn-ghost` — secondary/reset
- `.btn-success` — add/confirm
- `.btn-danger` — destructive

#### 6. Animations → `lib/animations.ts`
Import animation class strings from `animations.ts` rather than inlining them. CSS keyframe classes (`animate-fade-in-up`, `animate-scale-in`) are defined in `globals.css`.

#### 7. Colors — use `slate-*` throughout
All tool components use `slate-*` (not `gray-*`) to match the design system. The only exception is `bg-white` on the DiceRoller results card (required by tests).

### Backend — Tool Module Pattern

Every new tool needs:
1. `src/tools/<name>.rs` — pure business logic, no HTTP concerns
2. `src/api/<name>.rs` — Axum handler that calls into tools layer
3. Register in `src/api/mod.rs` and `src/app.rs`
4. Add migration in `migrations/` if DB table needed

---

## Adding a New Tool

### Frontend
1. Create `frontend/components/tools/MyTool.tsx` (client component, no h1)
2. Create `frontend/app/tools/my-tool/page.tsx` using `ToolPage`
3. Add the tool to the `tools` array in `frontend/app/page.tsx`
4. Add API function to `frontend/lib/api/client.ts`
5. Write tests in `frontend/__tests__/mytool.test.tsx`

### Backend
1. Add `src/tools/my_tool.rs` with pure logic
2. Add `src/api/my_tool.rs` with Axum handler
3. Register in `src/api/mod.rs`: `pub mod my_tool;`
4. Mount route in `src/app.rs`
5. Add integration test in `backend/tests/`

---

## Testing

### Frontend (Vitest + Testing Library)
- All test files live in `frontend/__tests__/`
- Every test file must mock `@/lib/api/client` — never hit the real backend
- Render components inside `<TestWrapper>` to get providers
- Use `fireEvent.submit(form)` (not `fireEvent.click(button)`) for reliable form submission
- Use `waitFor(..., { timeout: 5000 })` for async UI assertions
- Never mock the localStorage or sessionStorage — `vitest.setup.ts` already stubs them

```tsx
import { TestWrapper } from '@/lib/test-utils';
vi.mock('@/lib/api/client', () => ({ myApiCall: vi.fn() }));
```

### Backend (Rust)
- Unit tests live inside `#[cfg(test)]` blocks in `src/`
- Integration tests in `backend/tests/` require `TEST_DATABASE_URL`
- CI runs SQL migrations via `psql` before `cargo test` — tests should not rely solely on inline schema creation
- Use `CREATE TABLE IF NOT EXISTS` (idempotent) — never DROP in tests
- Tests run in parallel; avoid shared mutable state
- `Cargo.lock` is committed; CI uses `--locked` for reproducible builds

---

## Git Conventions

Commits follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(tool-name): add new calculator
fix(tests): resolve flakey assertion
refactor(ui): extract CardSection component
docs: update CLAUDE.md
chore(deps): upgrade vitest to 4.x
```

Scope is optional but encouraged. Breaking changes: add `!` after scope or `BREAKING CHANGE:` in body.

Enforced by commitlint — the CI will reject non-conforming messages.

---

## CI/CD

| Workflow | Trigger | What it checks |
|---|---|---|
| `frontend.yml` | Push/PR touching `frontend/` | Tests, lint, build, Codecov upload |
| `backend.yml` | Push/PR touching `backend/` | Cargo test, clippy, fmt |
| `ci.yml` | All PRs + push to main | Smoke tests, backend (Postgres+Redis), frontend, build artifacts |
| `integration-tests.yml` | After CI succeeds | Full integration tests with Postgres + Redis |
| `cargo-audit.yml` | Scheduled + manual + Cargo.toml/lock changes | Dependency security audit (`--ignore RUSTSEC-2023-0071`) |
| `automerge-dependabot.yml` | Dependabot PRs | Auto-merge + auto-approve |
| `gh-pages.yml` | Push to main | Build and deploy static site to GitHub Pages |
| `release.yml` | After CI succeeds on main | Semantic-release → GitHub Release (no branch push) |
| `publish-on-ci-success.yml` | GitHub Release published | Build & push Docker images to GHCR (tags made with GITHUB_TOKEN do not fire `push`) |
| `commitlint.yml` | PRs | Validate conventional commit messages |

Codecov token is optional — `fail_ci_if_error: false` is set so missing token doesn't block CI.

---

## Common Pitfalls — Do Not Do These

- **Do not** add an `<h1>` inside a tool component — `ToolPage` owns the h1
- **Do not** duplicate the error alert markup — use `<ErrorAlert>`
- **Do not** duplicate the colored-bar section header — use `<CardSection>`
- **Do not** call `fetch()` directly — use `lib/api/client.ts`
- **Do not** use `gray-*` Tailwind colors in tool components — use `slate-*`
- **Do not** add `DROP TABLE` in test setup — use `CREATE TABLE IF NOT EXISTS`
- **Do not** run frontend tests with Node.js < 24 — vitest 4 requires ≥ 24
- **Do not** push without running `pnpm --filter frontend test --run` locally
- **Do not** forget to commit `Cargo.lock` after changing backend dependencies — CI uses `--locked`
- **Do not** commit generated files: `*.log`, `backend-deps.txt`, `backend-metadata.json`
- **Do not** skip commitlint hooks (`--no-verify`) — fix the commit message instead
- **Do not** add an external `@import` / `<link>` for fonts or scripts — it breaks the strict CSP and leaks visitor IPs; self-host via `next/font`
- **Do not** hand-edit `docker/security-headers.generated.conf` — it is rebuilt by `scripts/generate-csp.mjs` on every `next build`
- **Do not** assume a Tailwind utility works — Tailwind v4 does not emit many of them here (`max-w-*`, `p-6`, `text-lg`, `w-12`, `fixed`, `inset-0`, `gap-2` may be missing). Always pair layout/sizing/modal classes with inline styles and portaled modals (`ReactDOM.createPortal(..., document.body)`) because `ToolPage` uses `transform` animations that trap `position: fixed`
- **Do not** set `width: max-content` on a page-level container — it makes every wide child widen the whole page (see `.site-container` in `globals.css`)
- **Do not** hardcode constrained eBay shipping tariffs/options in UI components — fetch the single-source-of-truth catalogue from `GET /api/tools/ebay/options` (`backend/src/tools/ebay/options.rs`)

---

## Key Files Quick Reference

| File | Purpose |
|---|---|
| `frontend/app/globals.css` | All CSS custom properties + component utility classes |
| `frontend/lib/api/client.ts` | Every backend API call |
| `frontend/components/tools/ToolPage.tsx` | Single page layout + h1 header for all tools |
| `frontend/components/ui/CardSection.tsx` | Reusable card with colored-bar heading |
| `frontend/components/ui/ErrorAlert.tsx` | Reusable error display |
| `frontend/components/ui/ErrorBoundary.tsx` | React error boundary (class component) |
| `frontend/components/layout/Footer.tsx` | Shared footer component |
| `frontend/components/ui/Button.tsx` | Typed button with variants |
| `frontend/lib/animations.ts` | Reusable Tailwind animation class strings |
| `frontend/vitest.setup.ts` | Global test setup — mocks fetch, storage, ResizeObserver |
| `frontend/lib/local/germanTax.ts` | § 32a EStG tariff, SolZ, Kirchensteuer, § 32b Progressionsvorbehalt |
| `frontend/lib/local/elterngeld.ts` | BEEG Elterngeld model + scenario comparison (browser-only, no API) |
| `frontend/lib/ebayOptions.ts` | Fallback eBay shipping/options catalogue mirroring Rust `options.rs` |
| `frontend/lib/sanitizeHtml.ts` | Allowlist HTML sanitizer for eBay descriptions |
| `scripts/generate-csp.mjs` | Build-time CSP: hashes Next's inline scripts, runs as `postbuild` |
| `backend/src/lib.rs` | Backend module tree root |
| `backend/src/api/mod.rs` | Register all API modules here |
| `backend/src/tools/mod.rs` | Register all tool logic modules here |
| `backend/src/tools/ebay/options.rs` | Canonical eBay shipping tariffs & constrained options (`GET /api/tools/ebay/options`) |
| `docs/EBAY_SELLER.md` | eBay Seller Studio usage & REST API guide |
| `.claude/skills/ebay-seller/SKILL.md` | Agent skill for operating eBay Seller Studio via PAT + API |
| `.claude/skills/test-and-lint.md` | Mandatory pre-push test/lint/Docker verification checklist |
| `research.md` | Architecture decisions and background research |

---

## Component API — Quick Reference

> Read this before searching for a component. These cover ~95 % of frontend needs.

### Layout wrappers

```tsx
// Every tool page — owns the <h1>, icon, description, outer card
import ToolPage from '@/components/tools/ToolPage';
<ToolPage
  title="My Tool"          // required — rendered as <h1>
  description="One line."  // optional subtitle
  emoji="🔧"               // shown in gradient icon box
  gradientFrom="from-violet-500"  // Tailwind gradient start
  gradientTo="to-purple-600"      // Tailwind gradient end
>
  <MyTool />   {/* must NOT contain its own <h1> */}
</ToolPage>
```

```tsx
// Every titled section inside a tool — owns the colored-bar + heading
import CardSection from '@/components/ui/CardSection';
<CardSection
  title="Input Parameters"           // required
  gradient="from-blue-500 to-emerald-600"  // Tailwind gradient pair
  delay="100ms"                      // optional animation delay
  className=""                       // optional extra classes
>
  {/* content */}
</CardSection>
```

### Error / feedback

```tsx
import ErrorAlert from '@/components/ui/ErrorAlert';
{error && <ErrorAlert error={error} />}   // string or Error object
```

### Buttons

```tsx
// CSS classes (use directly on <button> or via Button component)
// btn-primary — purple gradient, white text, primary action
// btn-ghost   — transparent bg, border, secondary/reset
// btn-success — green, add/confirm
// btn-danger  — red, destructive
// remove-btn  — icon-only ✖ remove button
// btn-icon    — transparent square icon button (40×40px min)

// Component (wraps all standard button attributes)
import Button from '@/components/ui/Button';
<Button variant="primary" onClick={fn} disabled={loading}>
  Label
</Button>
// variant: 'primary' | 'ghost' | 'success' | 'default'
```

### Inputs

```tsx
// Numeric input with stepper arrows and optional unit label
import NumberInput from '@/components/ui/NumberInput';
<NumberInput
  id="fieldId"         // links to <label htmlFor="fieldId">
  value={str}          // state as string
  onChange={(v) => setStr(v)}
  step={0.1}           // stepper delta (integer → rounds, float → 2 dp)
  min={0}
  placeholder="e.g. 500"
  unit="kcal/day"      // shown inside the input, right side
  className="form-input--compact"  // optional: compact variant for tables
/>

// Integer counter with +/- (wraps NumberInput)
import Counter from '@/components/ui/Counter';
<Counter value={num} min={1} max={20} onChange={(v) => setNum(v)} />

// Styled checkbox
import ModernCheckbox from '@/components/ui/ModernCheckbox';
<ModernCheckbox
  id="myCheck"
  checked={bool}
  onChange={(v) => setBool(v)}
  label={<span className="text-sm">Label text</span>}
  ariaLabel="descriptive label"
/>
```

### Shared icons

```
frontend/components/icons/
  DiceIcon.tsx       — animated die SVG  (className prop)
  DieFaceIcon.tsx    — static die face   (sides, className props)
  StepperUpIcon.tsx  — ▲ used by NumberInput
  StepperDownIcon.tsx— ▼ used by NumberInput
```

---

## CSS Utility Classes — Quick Reference

### Buttons (defined in `globals.css`)

| Class | Appearance |
|---|---|
| `btn-primary` | Purple gradient, white text — primary action |
| `btn-ghost` | Transparent bg + border, theme-colored text — secondary/reset |
| `btn-success` | Green — add/confirm |
| `btn-danger` | Red — destructive |
| `btn-nav` | Header nav pill — border + hover gradient overlay |
| `btn-brand` | 44px square gradient — logo button |
| `btn-profile` | Round 44px — user avatar button |
| `btn-theme-toggle` | Theme sun/moon icon button |
| `btn-icon` | 40×40px transparent square icon button |
| `remove-btn` | Compact ✖ icon button (used in tables and forms) |
| `op-btn` | Small operator/toggle button (Adv/Dis/reroll `<`/`>`/`=`) |
| `op-btn.active` | Active state (white text on accent bg) |
| `op-btn.active.success` | Active green variant |
| `op-btn.active.danger` | Active red variant |
| `die-btn` | Die type display chip (D6, D20 etc.) |

### Cards & containers

| Class | Appearance |
|---|---|
| `card` | Standard card — bg, border, border-radius, shadow, padding 1.5rem |
| `tool-card` | Card with animated top-border reveal on hover |
| `popup-panel` | **Solid** bg popup (tooltips, dropdowns) — use for all popups |
| `content-box` | Larger padding variant of card |
| `site-container` | Max-width page wrapper |
| `header-container` | Header inner width constraint |

### Form elements

| Class | Appearance |
|---|---|
| `form-input` | Styled text/number/email/search input |
| `form-input h-12` | Standard 48px tall input (most forms) |
| `form-input--compact` | Shorter input for table cells |
| `modern-checkbox` | Label wrapper for `ModernCheckbox` styled checkbox |
| `number-input` | Wrapper for `NumberInput` (provides stepper positioning) |
| `number-stepper` | Up/down stepper button inside number-input |
| `stepper-wrap` | Flex container for the two steppers |

### Animation classes

| Class | Effect |
|---|---|
| `animate-fade-in-up` | Fade + slide up (default entry animation) |
| `animate-fade-in-down` | Fade + slide down (header) |
| `animate-scale-in` | Scale from 0.95 → 1 (modals, popups) |
| `animate-bounce-subtle` | Gentle bounce (nav emoji hover) |
| `spinner` | Spinning loader |

Add `style={{ animationDelay: '100ms' }}` for staggered entry.

### Navigation layout

| Class | Behaviour |
|---|---|
| `nav-responsive` | Desktop nav flex row; hidden below `--collapse-threshold` |
| `mobile-dropdown` | Hamburger container; shown below `--collapse-threshold` |
| `desktop-only` | Always hidden on screens ≤ 540px |
| `mobile-only` | Block on screens ≤ 540px |
| `nav-item` | Individual nav link container (container query for label collapse) |
| `nav-label` | Text part of nav item (hidden when container too narrow) |
| `nav-emoji` | Emoji part of nav item (always shown) |

### Dice-roller specific

| Class | Purpose |
|---|---|
| `dice-add-group` | Horizontal flex row of die-type add buttons |

---

## CSS Variables — Quick Reference

**Never use Tailwind `dark:` color classes — always use these variables.**

```
Theme / structural
  --bg              Page background (light: #f8f7ff  dark: #0d0b1a)
  --bg-secondary    Popup/card solid background (light: #ffffff  dark: #130f2a)
  --fg              Primary text
  --fg-secondary    Secondary text
  --muted           Muted/placeholder text

Accent / brand
  --accent          Purple accent (#7c3aed light / #a78bfa dark)
  --accent-hover    Darker accent on hover
  --gradient-primary   linear-gradient(135deg, #7c3aed, #a855f7)
  --gradient-secondary linear-gradient(135deg, #ec4899, #f43f5e)

Card / border
  --card-bg         Card background (near-transparent dark, white light)
  --card-border     Card border colour
  --shadow-soft     Card drop shadow

Inputs
  --input-bg        Input field background
  --input-border    Input field border
  --input-focus     Input focus ring

Header
  --header-bg       Header gradient background
  --header-border   Header bottom border
  --header-shadow   Header drop shadow

Status
  --success         Green (#10b981 / #34d399)
  --error           Red  (#ef4444 / #f87171)
  --warning         Amber (#f59e0b / #fbbf24)

Checkbox (set on * selector, not :root)
  --checkbox-border        Unchecked border
  --checkbox-checked-border Checked border
```

---

## Copy-Paste Patterns

### Tool component skeleton

```tsx
'use client';
import React, { useState } from 'react';
import CardSection from '@/components/ui/CardSection';
import ErrorAlert from '@/components/ui/ErrorAlert';
import NumberInput from '@/components/ui/NumberInput';
import { myApiCall, type MyResponse } from '@/lib/api/client';

export const MyTool: React.FC = () => {
  const [input, setInput]   = useState('');
  const [result, setResult] = useState<MyResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]   = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null); setResult(null);
    try {
      setResult(await myApiCall({ value: parseFloat(input) }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Calculation failed');
    } finally { setLoading(false); }
  };

  return (
    <div className="p-6 lg:p-8 space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

        <CardSection title="Input" gradient="from-blue-500 to-indigo-600" delay="100ms">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="input" style={{display:'block', fontSize:'0.875rem', fontWeight:500, color:'var(--fg)', marginBottom:'0.5rem'}}>
                Value
              </label>
              <NumberInput id="input" value={input} onChange={setInput} step={1} min={0} unit="unit" />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full h-12 text-base font-semibold">
              {loading ? <><span className="spinner mr-2" />Calculating…</> : 'Calculate'}
            </button>
          </form>
        </CardSection>

        <div className="space-y-6">
          {error && <ErrorAlert error={error} />}
          {result && (
            <CardSection title="Results" gradient="from-green-500 to-emerald-600" delay="200ms" className="animate-scale-in">
              {/* result display */}
            </CardSection>
          )}
        </div>

      </div>
    </div>
  );
};
export default MyTool;
```

### Popup / tooltip

```tsx
import { useRef, useState, useEffect } from 'react';
const ref = useRef<HTMLDivElement>(null);
const [open, setOpen] = useState(false);

useEffect(() => {
  const handler = (e: MouseEvent) => {
    if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
  };
  if (open) document.addEventListener('mousedown', handler);
  return () => document.removeEventListener('mousedown', handler);
}, [open]);

// JSX:
<div style={{position:'relative'}} ref={ref}>
  <button onClick={() => setOpen(o => !o)} className="btn-ghost" aria-label="Info">?</button>
  {open && (
    <div className="popup-panel animate-scale-in"
      style={{position:'absolute', bottom:'100%', right:0, marginBottom:'0.5rem',
              width:'19rem', padding:'1rem', zIndex:20}}>
      content
      {/* Caret (optional) */}
      <div style={{position:'absolute', top:'100%', right:'1rem', width:0, height:0,
                   borderLeft:'6px solid transparent', borderRight:'6px solid transparent',
                   borderTop:'6px solid var(--card-border)'}} />
    </div>
  )}
</div>
```

### SVG icon (inline — always set explicit size)

```tsx
// ALWAYS provide both width/height HTML attributes AND inline style
<svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"
     style={{width:18, height:18, color:'var(--muted)', flexShrink:0}}>
  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
</svg>
// Without both sets of attributes, Tailwind v4 may not generate sizing classes
// and the SVG falls back to browser default (300px wide).
```

### Auth form fields (inline style — preserves dark/light without Tailwind dark:)

```tsx
<label htmlFor="myField" style={{display:'block', fontSize:'0.875rem', fontWeight:500,
                                  color:'var(--fg)', marginBottom:'0.5rem'}}>
  Field Label
</label>
<input id="myField" type="text" className="form-input h-12" placeholder="…" />
```

### Test boilerplate

```tsx
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { TestWrapper } from '@/lib/test-utils';
vi.mock('@/lib/api/client', () => ({ myApiCall: vi.fn() }));

it('submits and shows result', async () => {
  const spy = vi.spyOn(apiClient, 'myApiCall').mockResolvedValue({ result: 42 });
  render(<TestWrapper><MyTool /></TestWrapper>);
  // prefer fireEvent.submit(form) over fireEvent.click(submitButton)
  fireEvent.submit(screen.getByRole('form'));
  await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 5000 });
  expect(screen.getByText('42')).toBeInTheDocument();
});
```

---

## Add New Tool — Full Checklist

### Frontend (7 steps)

- [ ] `frontend/components/tools/MyTool.tsx` — client component, NO `<h1>`, use `CardSection` + `ErrorAlert`
- [ ] `frontend/app/tools/my-tool/page.tsx` — wrap with `<ToolPage title emoji gradientFrom gradientTo>`
- [ ] `frontend/lib/api/client.ts` — add typed API function + export response type
- [ ] `frontend/app/page.tsx` — add to `tools[]` array:
  ```ts
  { title, href: '/tools/my-tool', description, gradient, glowColor, emoji, animationDelay }
  ```
- [ ] `frontend/components/layout/Header.tsx` — add `<Link>` to **both** desktop nav and mobile dropdown
- [ ] `frontend/__tests__/mytool.test.tsx` — mock `@/lib/api/client`, wrap in `<TestWrapper>`
- [ ] Run `pnpm --filter frontend test --run` — must stay at 100 % pass rate

### Backend (5 steps)

- [ ] `backend/src/tools/my_tool.rs` — pure business logic, no HTTP types
- [ ] `backend/src/api/my_tool.rs` — Axum handler calling into tools layer
- [ ] `backend/src/api/mod.rs` — `pub mod my_tool;`
- [ ] `backend/src/app.rs` — mount route in router
- [ ] `backend/migrations/YYYYMMDD_my_tool.sql` — if DB table needed (use `CREATE TABLE IF NOT EXISTS`)

---

## PR / Merge Workflow (main is CI-gated)

Ruleset 8981958 on `main` requires passing `Backend tests (Postgres + Redis)`
and `Frontend tests` checks (both from `ci.yml`, run on every PR) and forbids
deletion/force-push. There is **no required-approval step** — never disable
the ruleset to merge.

```bash
# 1. Create branch and commit
git checkout -b feat/my-feature
git add frontend/...
git commit -m "feat(my-tool): add new calculator"  # must be Conventional Commits format
git push -u origin feat/my-feature

# 2. Create PR and wait for CI
gh pr create --title "…" --body "…"
gh pr checks --watch

# 3. Merge once checks are green (or use --auto to merge when they finish)
gh pr merge <number> --merge --delete-branch
```

Dependabot patch/minor PRs are auto-approved and auto-merged by
`automerge-dependabot.yml`; major updates wait for manual review.

---

## Colour Palettes for New Tools

Pick a gradient that isn't already used by an existing tool:

| Tool | Gradient | Emoji |
|---|---|---|
| Fat Loss | `from-green-500 to-emerald-600` / `#34d399→#059669` | 🏋️ |
| N26 Analyzer | `from-blue-400 to-blue-700` / `#60a5fa→#0284c7` | 🏦 |
| Dice Roller | `from-violet-400 to-pink-500` / `#a78bfa→#ec4899` | 🎲 |
| Blood Level | `from-red-400 to-pink-700` / `#f87171→#db2777` | 🧪 |
| Elterngeld Optimizer | `from-amber-400 to-orange-500` / `#fbbf24→#f97316` | 🍼 |
| Training Tracker | `from-emerald-500 to-teal-600` | 💪 |
| Timeline Builder | `from-cyan-400 to-teal-500` | 🧭 |
| eBay Seller Studio | `from-amber-500 to-orange-600` | 🏷️ |
| **Available** | `from-fuchsia-500 to-purple-600` | 🔮 |
| **Available** | `from-sky-400 to-indigo-500` | 📡 |
