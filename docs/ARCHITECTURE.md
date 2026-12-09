# Architecture & Project Structure

## Overview

The project is a monorepo with a **Next.js 16 frontend** and a **Rust/Axum backend** serving several utility tools. The frontend is a fully static export (no server-side rendering at runtime), served via nginx or GitHub Pages. The backend is a single Rust binary that handles all calculations, authentication, and data persistence.

```
Browser ──→ nginx (port 8080) ──→ Next.js static HTML/JS/CSS
                │
                ↓
         Rust/Axum API (port 3001)
                │
          ┌─────┴─────┐
          ▼           ▼
     PostgreSQL     Redis
   (user data,    (sessions,
   dice history)  anonymous history)
```

---

## Frontend Architecture

The frontend uses **Next.js 16 App Router** with `output: 'export'` (fully static). All API calls go through a single typed client. Components follow strict single-source-of-responsibility patterns.

### Component Hierarchy

```
RootLayout (app/layout.tsx)
├── AuthProviderClient        — auth context (user, login, logout)
├── ThemeInitializer          — applies saved theme before first paint
├── Skip-to-content link      — accessibility (keyboard / screen reader)
├── Header                    — navigation, user controls, theme toggle
├── BackendBanner             — shows warning when API is unreachable
├── ErrorBoundary             — catches render errors, shows fallback UI
├── <page>                    — one of:
│   └── ToolPage              — owns the <h1>, emoji, gradient, description
│       └── <ToolComponent>   — FatLossCalculator, DiceRoller, etc.
│           ├── CardSection   — titled section with colored bar
│           ├── ErrorAlert    — error display
│           └── ...           — tool-specific UI
└── Footer                    — shared footer with tech stack badges
```

### Key Architectural Rules

| Rule | Component |
|------|-----------|
| Single `<h1>` per page | `ToolPage` — never in tool components |
| Section heading with colored bar | `CardSection` — never inline |
| Error display | `ErrorAlert` — never ad-hoc `<div className="...error...">` |
| Backend API calls | `lib/api/client.ts` — never raw `fetch()` in components |
| Tailwind color | `slate-*` throughout — no `gray-*` in tool components |
| Animations | `lib/animations.ts` — no inlined keyframe class strings |

### State Management

There is no global state library. State lives in:
- **React component state** — ephemeral UI state (form values, loading flags)
- **AuthContext** — user authentication state, persisted to `localStorage`
- **localStorage** — theme preference, dice history (offline fallback)
- **Backend session** — Redis-backed `sid` HttpOnly cookie (authenticated)

---

## Backend Architecture

The backend follows a strict two-layer separation:

```
HTTP request
    ↓
src/api/<name>.rs     — Axum handler: parse request, call tools layer, return response
    ↓
src/tools/<name>.rs   — Pure business logic: no Axum types, no HTTP concerns
    ↓
PostgreSQL / Redis
```

### Adding a New Tool

**Backend:**
1. `src/tools/my_tool.rs` — pure calculation logic
2. `src/api/my_tool.rs` — Axum handler calling tools layer
3. Register in `src/api/mod.rs`: `pub mod my_tool;`
4. Mount route in `src/app.rs`
5. Add SQL migration in `migrations/` if storage needed

**Frontend:**
1. `frontend/components/tools/MyTool.tsx` — client component, no `<h1>`
2. `frontend/app/tools/my-tool/page.tsx` — uses `ToolPage` wrapper
3. Add to tools grid in `frontend/app/page.tsx`
4. Add typed API function in `frontend/lib/api/client.ts`
5. Tests in `frontend/__tests__/mytool.test.tsx`

---

## Offline computation (`lib/local/`)

Every tool has a browser-side implementation in `frontend/lib/local/`, and
`lib/api/client.ts` falls back to it when the backend is unreachable. That is what makes the
GitHub Pages build work at all.

Two rules follow from this:

1. **`lib/local/*` mirrors `backend/src/tools/*.rs`.** If you change a formula or a constant
   on one side, change it on the other, or an online user and an offline user get different
   answers with nothing to signal it. `__tests__/local_compute.test.ts` pins the blood level
   substance list in order for exactly this reason.
2. **Two tools are deliberately local-only.** The Elterngeld optimizer and the blood level
   calculator handle income, tax and health data, so they have no endpoint and no Rust
   counterpart to drift from — `lib/local/elterngeld.ts` is the whole implementation. Do not
   "complete" the pattern by adding a backend route for them.

---

## Internationalisation

English and German, switched from the header and persisted in `localStorage`. Hand-rolled in
`lib/i18n` — no dependency.

The site is a static export, so a localized route tree would double the build output and
break the flat `tools/<name>.html` layout the deployment relies on. Language is therefore a
client concern: the provider renders `DEFAULT_LANGUAGE` first so hydration matches the
pre-rendered HTML, then reads the stored preference in an effect. Never read `localStorage`
during render.

`en` is declared `as const`, and `de` is typed against a *widened* version of it. That keeps
key-completeness checking — a missing or misspelled key is a build error — while allowing
the strings themselves to differ. Typing `de: typeof en` instead demands identical strings
and fails the build.

---

## Authentication & Sessions

```
Register/Login
    ↓
POST /api/auth/login  (credentials verified against argon2id hash)
    ↓
Session created in Redis  (24h TTL)
    ↓
HttpOnly `sid` cookie set on response
    ↓
Every request: session_middleware reads cookie → looks up session → loads user
    ↓
AuthenticatedUser extractor provides user info to handlers
```

Unauthenticated users can still use most tools. Dice history falls back to Redis session history (anonymous, 1h TTL), then to localStorage. For programmatic/AI agent access (e.g. eBay Seller Studio), `AuthenticatedUser` also accepts `Authorization: Bearer tools_pat_<token>`, verified against SHA-256 hashes in `user_api_tokens`.

---

## Database Schema

| Table | Purpose |
|-------|---------|
| `users` | User accounts (id, email, argon2 hash, display_name, created_at) |
| `oauth_accounts` | OIDC/OAuth linked accounts (provider, subject, user_id) |
| `user_api_tokens` | Scoped Personal Access Tokens (`tools_pat_...`, SHA-256 hashed) |
| `elterngeld_inputs` | Saved optimizer scenarios, one owner each (`user_id`, `name`, JSONB `payload`) |
| `dice_rolls` | Dice roll history (user_id nullable, payload jsonb, created_at) |
| `substances` | Reference data for blood level calculator |
| `training_*` | Training Tracker measurements, exercises, plans, workout sessions, sets |
| `ebay_user_settings` | Per-user marketplace, shipping defaults, encrypted eBay OAuth & Vision LLM keys |
| `ebay_items` | Per-user eBay listings (SKU, price, aspects JSONB, multi-photo URLs, per-item shipping override, listing status) |
| `ebay_category_rules` | Cached eBay Taxonomy aspect & condition rules per marketplace/category |
| `ebay_temp_images` | Temporary public hosted JPEG photos with expiration TTL (`token` lookup) |

---

## CI/CD Architecture

### Workflow Pipeline

```
Push to PR branch
    ↓
ci.yml (Backend tests + Frontend tests + Build artifacts)
    │
    ├─ backend: Postgres + Redis services → psql migrations → cargo test
    ├─ frontend: pnpm install → vitest
    └─ build-artifacts: cargo build --release --locked + next build (on push to main)

Push to main
    ↓
ci.yml → release.yml (semantic-release → GitHub Release + version tag)
              ↓
         publish-on-ci-success.yml (on v*.*.* tag → Docker images to GHCR)
```

### Key CI Decisions

| Decision | Rationale |
|----------|-----------|
| `Cargo.lock` committed | Reproducible builds; `--locked` flag in CI ensures lock file stays in sync |
| Database migrations in CI | `psql` runs migration SQL files before `cargo test` to ensure schema exists |
| Stable Rust only | `dtolnay/rust-toolchain@stable` in all workflows; `rustfmt.toml` uses only stable-compatible options |
| No CHANGELOG push | `@semantic-release/git` removed because branch protection blocks direct pushes to main; release notes live in GitHub Releases |
| `RUSTSEC-2023-0071` ignored in audit | Transitive `rsa` vulnerability with no upstream fix; tracked via `--ignore` flag |

### Workflow Reference

| Workflow | Trigger | What it does |
|----------|---------|-------------|
| `ci.yml` | PRs + push to main | Smoke tests, backend tests (Postgres + Redis), frontend tests, build artifacts |
| `backend.yml` | Push/PR touching `backend/` | Cargo test, clippy, fmt (no DB services — unit tests only) |
| `frontend.yml` | Push/PR touching `frontend/` | Vitest, ESLint, build, Codecov upload |
| `integration-tests.yml` | After CI succeeds | Full integration tests with Postgres + Redis |
| `release.yml` | After CI succeeds on main | Semantic-release → GitHub Release + version tag |
| `publish-on-ci-success.yml` | Version tags (`v*.*.*`) | Multi-arch Docker images → GHCR |
| `gh-pages.yml` | Push to main | Build static site → deploy to GitHub Pages |
| `cargo-audit.yml` | Weekly + Cargo.toml/lock changes | Dependency security audit (`--ignore RUSTSEC-2023-0071`) |
| `commitlint.yml` | PRs | Validate conventional commit messages |
| `automerge-dependabot.yml` | Dependabot PRs | Auto-merge + auto-approve via `gh pr merge` |

---

## Project Structure

```
Tools/
│
├── frontend/                          Next.js 16 App Router (pnpm workspace)
│   ├── app/
│   │   ├── layout.tsx                 Root layout — providers, header, backend banner
│   │   ├── page.tsx                   Home page — tool selection grid
│   │   ├── globals.css                All CSS: custom properties, Tailwind @layer, component classes
│   │   ├── auth/page.tsx              Login / register page
│   │   ├── auth/oidc/callback/        OIDC OAuth2 callback handler
│   │   └── tools/
│   │       ├── dice/page.tsx          Dice roller tool page
│   │       ├── fat-loss/page.tsx      Fat loss calculator tool page
│   │       ├── bloodlevel/page.tsx    Blood level calculator tool page
│   │       ├── n26/page.tsx           N26 transaction analyzer tool page
│   │       ├── timeline/page.tsx      Timeline builder tool page
│   │       ├── training/page.tsx      Training tracker tool page
│   │       ├── elterngeld/page.tsx    Elterngeld optimizer tool page
│   │       └── ebay-seller/page.tsx   eBay Seller Studio page
│   │
│   ├── components/
│   │   ├── auth/                      Auth context, login/register forms, user profile, protected routes
│   │   ├── charts/                    Recharts wrappers — LineChart, Boxplot, Histogram
│   │   ├── i18n/LanguageProvider.tsx  Language context + useTranslation()
│   │   ├── icons/                     SVG icon components (Dice, Die faces, Sun/Moon, etc.)
│   │   ├── layout/                    Header, Footer, UserControls, LanguageToggle
│   │   ├── tools/
│   │   │   ├── ToolPage.tsx           Page layout wrapper — owns the sole <h1>
│   │   │   ├── DiceRoller.tsx         Dice roller with multi-config, modifiers, charts
│   │   │   ├── DiceHistory.tsx        Roll history list with local/server sync indicator
│   │   │   ├── FatLossCalculator.tsx  Calorie/weight input with body composition output
│   │   │   ├── FatLossVisualization.tsx  Fat:muscle loss pie/bar charts
│   │   │   ├── BloodLevelCalculator.tsx  Pharmacokinetic blood-level curves (absorption + elimination)
│   │   │   ├── N26Analyzer.tsx        N26 bank JSON export analysis and categorization
│   │   │   ├── TimelineBuilder.tsx    Editable timeline figure (wraps the vanilla editor)
│   │   │   ├── TrainingTracker.tsx    Workout logging, energy model, muscle heat map
│   │   │   ├── training/              Training sub-panels (ActiveWorkout, ExerciseCatalog, …)
│   │   │   ├── ElterngeldOptimizer.tsx   German Elterngeld vs income tax decision tool
│   │   │   ├── elterngeld/            ScenarioTable, FilingAdvice, TradeoffChart, MethodNotes, Sources
│   │   │   └── ebay/                  EbaySellerTool, ListingPreviewCard, ListingGridView, ListingTableView, ListingEditorModal, ShippingPicker, AiPhotoIntake, EbaySettingsPanel, EbayAgentGuide
│   │   └── ui/
│   │       ├── Button.tsx             Typed button (primary, ghost, success, danger variants)
│   │       ├── Card.tsx               Card container
│   │       ├── CardSection.tsx        Section with gradient colored-bar heading
│   │       ├── ErrorAlert.tsx         Styled error banner
│   │       ├── ErrorBoundary.tsx     React error boundary (class component)
│   │       ├── BackendBanner.tsx      Amber banner when backend is unreachable
│   │       ├── Counter.tsx            +/– numeric counter
│   │       ├── NumberInput.tsx        Validated numeric input
│   │       ├── ModernCheckbox.tsx     Styled checkbox
│   │       ├── ThemeToggle.tsx        Light/dark toggle
│   │       ├── ClientOnly.tsx         SSR boundary wrapper
│   │       ├── DieSelect.tsx          Die type dropdown (d4 … d20 + custom)
│   │       └── Dropdown.tsx           Generic select wrapper
│   │
│   ├── lib/
│   │   ├── api/
│   │   │   ├── client.ts             Every backend API call — single source of truth
│   │   │   └── ebay.ts               Typed eBay Seller Studio client (re-exported by client.ts)
│   │   ├── animations.ts             Reusable Tailwind animation class strings
│   │   ├── ebayOptions.ts            Fallback shipping/option catalogue matching backend/src/tools/ebay/options.rs
│   │   ├── sanitizeHtml.ts           Strict allowlist HTML sanitizer for listing descriptions
│   │   ├── theme.ts                  Theme persistence (localStorage + system preference)
│   │   ├── i18n/                     Language helpers + the EN/DE message catalogues
│   │   ├── local/                    Browser-side computation (see "Offline computation")
│   │   │   ├── bloodLevel.ts         API adapter for the PK model
│   │   │   ├── pharmacokinetics.ts   Bateman absorption + saturating (ethanol) elimination
│   │   │   ├── substanceDatabase.ts  17 substances with per-route PK data and citations
│   │   │   ├── germanTax.ts          § 32a EStG tariff, SolZ, § 32b Progressionsvorbehalt
│   │   │   ├── elterngeld.ts         BEEG model — no backend counterpart, by design
│   │   │   ├── dice.ts, fatLoss.ts, n26.ts, training*.ts
│   │   ├── test-utils.tsx            TestWrapper for rendering components with providers
│   │   └── types/                    Shared TypeScript types (dice.ts, ebay.ts)
│   │
│   ├── __mocks__/next-font-google.ts Stub — next/font is a build-time transform Vitest cannot run
│   ├── __tests__/                    All Vitest test files
│   ├── vitest.setup.ts               Global test setup — stubs fetch, localStorage, ResizeObserver
│   └── next.config.ts                Static export config; GitHub Pages basePath support
│
├── backend/                          Rust workspace (Axum 0.7, SQLx, Redis)
│   ├── src/
│   │   ├── main.rs                   Entry point — binds port, sets up tracing, runs migrations
│   │   ├── lib.rs                    Crate root — module declarations
│   │   ├── app.rs                    Router — registers all routes + middleware layers
│   │   ├── api/
│   │   │   ├── auth.rs               Login, register, logout, GET /auth/me, PUT /auth/profile
│   │   │   ├── oidc.rs               OIDC start + callback
│   │   │   ├── dice.rs               POST /tools/dice/roll — server-side random number generation
│   │   │   ├── dice_history.rs       POST /tools/dice/save, GET /tools/dice/history
│   │   │   ├── fat_loss.rs           POST /tools/fat-loss — body composition calculation
│   │   │   ├── bloodlevel.rs         POST /tools/bloodlevel/calculate, GET /substances
│   │   │   ├── n26_analyzer.rs       POST /tools/n26-analyzer — transaction categorization
│   │   │   └── ebay.rs               /api/tools/ebay/* — catalog, options, images, AI vision, CSV, publish, PATs
│   │   ├── tools/
│   │   │   ├── auth.rs               argon2id hashing, user registration helpers
│   │   │   ├── session.rs            Redis session CRUD (create, get, destroy)
│   │   │   ├── dice.rs               Dice rolling algorithm (CSPRNG, advantage/disadvantage)
│   │   │   ├── fat_loss.rs           Fat vs muscle loss formula (1 kg fat=7000 kcal, 1 kg muscle=1200 kcal)
│   │   │   ├── bloodlevel.rs         Pharmacokinetic elimination model (half-life decay)
│   │   │   ├── n26_analyzer.rs       JSON parsing, transaction aggregation by category
│   │   │   └── ebay/                 options, crypto, csv_export, validation, images, ebay_client, llm_vision
│   │   └── middleware/
│   │       └── session_middleware.rs  AuthenticatedUser extractor — reads sid cookie or Bearer tools_pat_ token
│   ├── migrations/                   SQL migrations (date-prefixed, run by sqlx on startup)
│   ├── Cargo.lock                    Committed for reproducible builds (--locked in CI)
│   └── tests/                        Integration tests (require TEST_DATABASE_URL)
│
├── docker/
│   ├── frontend.Dockerfile           Multi-stage: Node 24 Alpine builder → nginx-unprivileged runtime
│   ├── backend.Dockerfile            Multi-stage: Rust builder (musl) → distroless/static runtime
│   ├── nginx.conf                    Nginx config template (PORT env var substitution)
│   ├── security-headers.generated.conf  CSP (build-generated), X-Frame-Options, etc.
│   ├── docker-entrypoint.sh          Validates PORT, substitutes nginx template, execs nginx
│   └── healthcheck/healthcheck.go    Tiny Go binary for backend container healthcheck
│
├── .github/workflows/
│   ├── frontend.yml                  Frontend: tests, lint, build, Codecov
│   ├── backend.yml                   Backend: cargo test, clippy, fmt
│   ├── ci.yml                        Full CI: smoke tests, backend+frontend tests, build artifacts
│   ├── integration-tests.yml         Full integration tests (triggered after CI succeeds)
│   ├── cargo-audit.yml               Rust dependency security audit (weekly + on Cargo changes)
│   ├── release.yml                   Semantic-release on main → GitHub Release (no branch push)
│   ├── gh-pages.yml                  Build static site → deploy to gh-pages branch
│   ├── publish-on-ci-success.yml     Docker image build & push to GHCR (on version tags)
│   ├── commitlint.yml                PR commit message validation (Conventional Commits)
│   └── automerge-dependabot.yml      Auto-merge + auto-approve Dependabot PRs
│
├── .releaserc.json                  Semantic-release plugin config (commit-analyzer + github)
│
├── docs/
│   ├── ARCHITECTURE.md               This file — architecture overview and file tree
│   ├── DEVELOPMENT.md                Development setup and workflow guide
│   ├── DOCKER.md                     Docker deployment guide
│   ├── CONTRIBUTING.md               Contribution guidelines
│   ├── SECURITY.md                   Security policy and vulnerability reporting
│   ├── DESIGN.md                     UI/UX design principles and color system
│   ├── EBAY_SELLER.md                eBay Seller Studio guide and remote agent API
│   └── AI_ASSISTANT.md               AI tooling, skills, slash commands, and pitfalls
│
├── .claude/
│   ├── commands/new-tool.md          /new-tool scaffold command
│   └── skills/
│       ├── test-and-lint.md          Pre-push local verification checklist
│       └── ebay-seller/SKILL.md      AI agent skill for eBay Seller Studio API
│
├── docker-compose.yml                Full-stack dev: backend + frontend + Postgres + Redis
├── CLAUDE.md                         Agent conventions (read by Claude Code at session start)
├── README.md                         Project overview and quick start
└── start.sh                          Helper script to start both servers locally
```
