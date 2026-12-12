# eJournal — Journal Management & Review System

An archival-grade academic document platform for creating, authoring, reviewing, evaluating, and exporting structured scientific laboratory journals. Built around a modular block-based visual editor with mathematical typesetting, 2D chemical reaction rendering, scientific data plotting, real-time WebSocket/SSE collaboration, incremental block-level versioning, and institutional governance for **Charotar University of Science and Technology (CHARUSAT)** constituent institutes.

---

## Table of Contents

1. [Tech Stack](#tech-stack)
2. [Architecture Evolution: Before vs. After](#architecture-evolution-before-vs-after)
3. [System Architecture Diagrams (Mermaid)](#system-architecture-diagrams-mermaid)
4. [Repository & Project Structure](#repository--project-structure)
5. [Backend Architecture & Module Reference](#backend-architecture--module-reference)
6. [Frontend Architecture & Module Reference](#frontend-architecture--module-reference)
7. [Performance Improvements & Engineering Gains](#performance-improvements--engineering-gains)
8. [Getting Started](#getting-started)
9. [Testing, Benchmarking & Verification](#testing-benchmarking--verification)
10. [Documentation](#documentation)

---

## Tech Stack

| Layer | Technology | Source & Role in Repository |
|-------|-----------|-----------------------------|
| **Frontend Framework** | Next.js `16.2.10` (App Router, Turbopack), React `19.2.4`, TypeScript `^5` | `frontend/src/app/**` — SSR/client hybrid workspace, block editor, print compilation |
| **Styling & UI Primitives** | Tailwind CSS `^4`, `tw-animate-css`, shadcn/ui, `@base-ui/react`, `lucide-react` | `frontend/src/app/globals.css`, `frontend/src/components/ui/*` — design tokens, portals, ISO A4 `@media print` |
| **Client & Server State** | Zustand `^5.0.14`, TanStack React Query `^5.101.2`, `react-hook-form` + `zod` | `use-document-store.ts`, `lib/store.ts`, `lib/query-provider.tsx` — delta dirty tracking & query invalidation |
| **Block Editor & Code** | Custom Block Engine + `@hello-pangea/dnd`, `@uiw/react-codemirror` (`lang-cpp`, `lang-java`, `lang-javascript`, `lang-python`) | `frontend/src/app/editor/[journalId]/**` — drag-and-drop academic blocks & ligature code blocks |
| **Mathematics & Chemistry** | KaTeX `^0.18.1`, `smiles-drawer` `^2.4.2`, PubChem REST API fallback | `katex-renderer.tsx`, `inline-math-text.tsx`, `math-shortcuts.ts`, `lib/chemistry/*` |
| **Data Visualization** | Custom SVG `CartesianChart` engine (Heckbert scales, OLS regressions, `log10`, error bars) | `frontend/src/components/editor/cartesian-chart.tsx`, `blocks/graph-block.tsx` |
| **Backend API & Runtime** | FastAPI `>=0.139.2`, Python `>=3.12`, Pydantic `>=2.13.4`, Uvicorn `>=0.51.0` | `backend/app/main.py`, `backend/app/api/v1/*` — versioned async REST, WebSockets, SSE |
| **Database Drivers** | MongoDB Atlas via `motor` `>=3.7.1` (AsyncIO) + `pymongo` `>=4.17.0` (Sync/Scripts) | `backend/app/core/database.py`, `backend/app/repositories/*` — dual pooled clients |
| **Caching & Rate Limiting** | Redis `>=8.0.1` (`redis:7-alpine`) with in-memory sliding-window fallback | `backend/app/core/redis.py`, `backend/app/dependencies/rate_limit.py` |
| **Media Storage & Email** | Cloudinary `>=1.45.0` (+ confined local disk fallback), Gmail SMTP / Resend / Brevo | `backend/app/api/v1/upload.py`, `backend/app/utils/email.py` |
| **Observability** | `structlog` `>=26.1.0`, JSON Nginx access logging with `$http_x_correlation_id` | `backend/app/core/logging.py`, `nginx/nginx.conf` |
| **Infrastructure & Tooling** | Docker, Docker Compose, Nginx reverse proxy, [Bun](https://bun.sh), [uv](https://docs.astral.sh/uv/) | `docker-compose.yml`, `nginx/nginx.conf`, `frontend/package.json`, `backend/pyproject.toml` |

---

## Architecture Evolution: Before vs. After

Over successive engineering iterations, **eJournal** transitioned from a monolithic synchronous prototype into a high-concurrency, delta-driven, multi-disciplinary academic authoring and institutional review system.

### 1. Database Concurrency & Startup Lifecycle

#### Before
- Routes and services executed synchronous PyMongo queries directly inside async FastAPI handlers, stalling the single asyncio event loop under concurrent student auto-saves or classroom gradebook queries.
- Startup ran sequential remote MongoDB pings and synchronous index checks, lengthening boot time and blocking Uvicorn worker readiness.
- Long-lived WebSocket connections and SSE announcement streams prevented Uvicorn `--reload` / `Ctrl+C` shutdown on Windows (`timeout_graceful_shutdown=None` deadlock).

#### After (`58e4c81`, `main.py`, `database.py`)
- **Dual Pooled MongoDB Architecture:** [`backend/app/core/database.py`](backend/app/core/database.py) initializes both an asynchronous `AsyncIOMotorClient` (`get_async_database()`, `get_async_collection()`) for high-concurrency HTTP/WebSocket handlers and a `MongoClient` (`get_database()`) for maintenance scripts, executing startup `ping` health checks concurrently via `asyncio.gather()`.
- **Non-Blocking Index Verification:** [`backend/app/main.py`](backend/app/main.py) verifies all MongoDB indexes inside a background task (`asyncio.create_task`) with a per-collection `index_information()` cache in [`backend/scripts/create_indexes.py`](backend/scripts/create_indexes.py), keeping boot fast.
- **Graceful Teardown Guard:** [`backend/app/main.py`](backend/app/main.py) patches `uvicorn.server.Server.shutdown` with `timeout_graceful_shutdown = 1`, triggers `app.state.shutdown_event` for SSE loops, and calls `websocket_manager.close_all()` before shutting down lingering sockets.

---

### 2. Document Persistence, Auto-Save & Version History

#### Before (`36b6fd3`, `58e4c81`, `759e82c`, `a023830`, `2f99ef0`)
- **Full-Document Overwrites:** Every periodic auto-save transmitted the entire `blocks[]` array over `PUT /journals/{journalId}`, scaling payload bandwidth linearly $O(N)$ with document size.
- **Snapshot Bloat:** Every revision duplicated every unchanged block inside `journal_versions`, inflating MongoDB Atlas storage.
- **Keystroke Loss & False 409 Conflicts:** Saving while typing caused `setRevision` to wipe dirty tracking for in-flight blocks; stale `localStorage` snapshots could rehydrate old blocks upon reopening; new block creation triggered optimistic concurrency `409` mismatches.

#### After
- **Incremental Delta Sync (`PATCH /journals/{journalId}/blocks/delta`):** [`use-document-store.ts`](frontend/src/app/editor/%5BjournalId%5D/use-document-store.ts) tracks `dirtyBlockIds`, `isStructureDirty`, `isOrderDirty`, and `isTitleDirty`. Auto-save transmits only modified blocks (`DeltaBlockUpdateRequest`), cutting write payload size from full-document $O(N)$ to $O(\Delta B)$.
- **Snapshot Acknowledgment Without Dropping In-Flight Keystrokes:** `acknowledgeSave()` hashes saved block states (`savedBlockSnapshotMap`) and compares against current in-memory blocks—clearing `dirtyBlockIds` *only* for blocks whose content remained unchanged since the request departed.
- **Immutable Block-Delta Versioning (`journal_block_versions`):** [`BlockVersionRepository`](backend/app/repositories/block_version_repository.py) stores per-block deltas keyed by `(journalId, blockId, revisionNumber)` via idempotent `UpdateOne(..., upsert=True)` `bulk_write`. Historical revisions reconstruct any point-in-time state through an index-aligned aggregation pipeline (`$match -> $sort -> $group($first)`), while [`backend/scripts/benchmark_versioning.py`](backend/scripts/benchmark_versioning.py) benchmarks storage, reconstruction latency, and index plans (`explain("executionStats")`).

---

### 3. Real-Time Collaboration & Cache Consistency

#### Before
- Students and teachers had to manually reload pages to see newly published assignments, review annotations, grading outcomes, or campus-wide administrative announcements.
- Client-side `Access-Control` / session hydration drifted across cross-origin Vercel + FastAPI Cloud deployments (`0e5ecd3`, `844bc9d`, `cbd776d`).

#### After (`f34634d`, `ea841ef`, `websocket_manager.py`)
- **Per-User Async WebSocket Multiplexing:** [`ConnectionManager`](backend/app/core/websocket_manager.py) maintains asyncio-locked active socket lists per `user_id` with dead-socket pruning and concurrent `broadcast_to_users()` fan-out.
- **Reactive Query Invalidation:** Incoming WebSocket notification payloads invalidate targeted TanStack React Query cache keys live (`assignments`, `journals`, `classrooms`, `notifications`), updating dashboards without page reload, paired with a dynamic route resolver ([`notification-resolver.ts`](frontend/src/lib/notification-resolver.ts)).
- **SSE Broadcast Stream & Resiliency:** Campus announcements stream cleanly with `app.state.shutdown_event` awareness; cross-domain auth supports both `HttpOnly` cookies and `Bearer` headers alongside cookie sync on profile completion.

---

### 4. Institutional Governance & Role Workflows

#### Before
- Basic role checks without institutional department constraints, administrative oversight consoles, or academic term lockouts.

#### After (`27b9a16`, `e76eae6`, `d6801a3`, `fbf9417`)
- **CHARUSAT Structural Registry:** [`academic-constants.ts`](frontend/src/lib/academic-constants.ts) centralizes `9` constituent CHARUSAT institutes (`PDPIAS`, `CSPIT`, `DEPSTAR`, `RPCP`, `CMPICA`, `ARIP`, `MTIN`, `CIPS`, `I2IM`), `19` academic departments, and `8` semesters—enforced across onboarding, classroom rosters, and [`bulk-student-import-modal.tsx`](frontend/src/components/admin/bulk-student-import-modal.tsx).
- **Admin Command Center & Governance:** Dedicated `/admin/*` suite (`analytics`, `announcements`, `audit-logs`, `classrooms`, `faculty`, `integrity`, `journals`, `students`) supporting role delegation, pending setup highlights, side-by-side comparison drawers, deep classroom purge safeguards, NAAC/accreditation portfolio exports, and **Term Seal Freezing** (`HTTP 423 Locked` in [`JournalService`](backend/app/services/journal_service.py)).

---

### 5. Authoring Intelligence, Symbol Input & Pagination

#### Before (`4be330c`, `91f2517`, `acee7b8`, `0ba41a8`)
- **Destructive Auto-Replace:** `applyMathShortcuts()` ran eager `\bword\b` regexes on every keystroke (`\bpi\b -> π`), making it impossible to type words like `pipette`, `alphabet`, or `multiple` (`pipette` became `πpette`).
- **Broken PDF Page Breaks:** `page_break` blocks applied `print:hidden` (`display: none !important`) in preview mode and sat inside `flex-col` containers that caused Chromium print pagination to ignore `break-after: page`.
- **Outline Navigation:** Basic static list without minimap feedback or scroll spy.

#### After
- **Non-Destructive Opt-In Symbol Suggestions:** [`math-shortcuts.ts`](frontend/src/lib/math-shortcuts.ts) restricts immediate replacement to unambiguous operators (`<=`, `->`, `+/-`, `sqrt(...)`, superscripts/subscripts, and whitespace-delimited `\pi `) while [`useSymbolSuggestion` + `SymbolSuggestionPill`](frontend/src/components/editor/use-symbol-suggestion.tsx) measures caret pixel coordinates via a transient offscreen mirror element and displays a floating `[ π  pi  Tab ]` pill. Continuing to type (`pipette`) or pressing `Space`/`Esc` dismisses it immediately; clicking or pressing `Tab` inserts the symbol and preserves cursor position across Paragraph, Heading, Observation, and Result blocks.
- **Working A4 Print Pagination:** [`block-renderer.tsx`](frontend/src/app/editor/%5BjournalId%5D/block-renderer.tsx), [`editor/[journalId]/page.tsx`](frontend/src/app/editor/%5BjournalId%5D/page.tsx), and [`compile-journal/page.tsx`](frontend/src/app/classrooms/%5Bid%5D/compile-journal/page.tsx) switch print ancestors to `print:block` and keep `page-break-after` on a `1px` invisible block boundary (`print:h-px`), hiding only the screen indicator line/badge (`print:hidden`).
- **Stepped Minimap TOC & Scroll Spy:** [`table-of-contents.tsx`](frontend/src/app/editor/%5BjournalId%5D/table-of-contents.tsx) provides collapsible stepped minimap indicators synchronized with active scroll position.

---

### 6. Scientific Visualization, Chemistry & Adaptive Media

#### Before (`d3af81f`, `55d09a7`, `94dcfd5`, `9c18795`)
- **Media Gallery:** Triple-nested bordered cards (`box-in-box`), `w-full` forced upscaling blurring small icons/logos, equal-track height stretching between transparent logos and tall mobile screenshots, and hover-only delete icons inaccessible on touchscreens.
- **Chemistry Reaction Block:** Local curriculum dictionary only (`curriculum-compounds.ts`), returning zero results for external molecules like `ibuprofen` / `ibu`.
- **Graph Block (`CartesianChart`):** Nested bordered containers, emojis (`📊`), hardcoded `#2563eb`/`#ef4444` colors, numeric-only X filtering (blocking categorical bar charts), linear regression only, non-self-contained SVG exports missing titles/axes/equations, and mouse-only tooltips.

#### After
- **Intelligent Adaptive Image Gallery ([`image-block.tsx`](frontend/src/app/editor/%5BjournalId%5D/blocks/image-block.tsx)):** Flattens Edit Mode to a single border, preserves 1:1 pixel sharpness (`width: auto; height: auto; max-width: 100%;`), runs a silent shadow CORS `fetch` + `createImageBitmap` `64×64` canvas density analyzer to keep sparse transparent logos compact while prioritizing dense wide figures (commit graphs/schematics), adds 60fps `--item-h` / `--fig-sync-h` corner drag resizing (`Independent` by default + `Linked` / `Shift+Drag` sync), a `1:1` native zoom lightbox, and A4 print clamping (`max-height: 85mm`) with a 3-day backend Recycle Bin.
- **Hybrid Offline + PubChem Reaction Engine ([`reaction-block.tsx`](frontend/src/app/editor/%5BjournalId%5D/blocks/reaction-block.tsx), [`iupac-resolver.ts`](frontend/src/lib/chemistry/iupac-resolver.ts)):** Instant offline ranking over curriculum compounds paired with debounced `fetchPubChemSuggestions()` autocomplete (`AbortController` + `sessionStorage` + in-memory cache), 2D molecular rendering via [`SmilesRenderer`](frontend/src/lib/chemistry/smiles-renderer.tsx), and chemical equations via [`mhchem-loader.ts`](frontend/src/lib/chemistry/mhchem-loader.ts).
- **Multi-Subject `CartesianChart` ([`cartesian-chart.tsx`](frontend/src/components/editor/cartesian-chart.tsx), [`graph-block.tsx`](frontend/src/app/editor/%5BjournalId%5D/blocks/graph-block.tsx)):** Unslopped flat canvas with categorical X bands, grouped/zero-baseline bars, 1–4 Y series overlays with grayscale-safe shapes/dashes, `Linear` / `Quadratic` / `Exponential` curve fits with original-$y$-space $R^2$, `Log₁₀` scale with non-positive domain guards, `±σ` error-bar column mapping, 4-quadrant origin crosshairs, keyboard `ArrowLeft`/`ArrowRight` traversal, `<title>`/`<desc>` + `sr-only` data tables, and standalone white-paper SVG + `2×` PNG export.

---

### Before vs. After Architecture Comparison

| Capability | Legacy / Initial Architecture | Current Production Architecture |
| :--- | :--- | :--- |
| **MongoDB Access** | Sync PyMongo calls inside async routes | Dual pool (`Motor` async for routes + `PyMongo` sync for scripts) + concurrent ping |
| **Auto-Save Transport** | Full `blocks[]` `PUT` payload every save | Incremental `PATCH /blocks/delta` sending only changed blocks |
| **Versioning Storage** | Full document snapshot per revision | Block-level immutable deltas (`journal_block_versions`) + `$match/$sort/$group` reconstruction |
| **Save Concurrency** | Blanket `dirty = false` on save return (lost in-flight edits) | Hash-checked `acknowledgeSave()` retaining dirty state for mid-flight keystrokes |
| **Notifications & Sync** | Manual polling / page reloads | Persistent per-user WebSocket `ConnectionManager` + SSE broadcasts + React Query invalidation |
| **Symbol Input** | Eager `\bpi\b` auto-replace breaking `"pipette"` | Tiered unambiguous shortcuts + caret-anchored opt-in `SymbolSuggestionPill` (`Tab`/click) |
| **Chemistry Lookup** | Static local compound array only | Local relevance search + cached, abortable PubChem REST autocomplete & SMILES resolution |
| **Graph & Chart Engine** | Single-series numeric XY, linear fit, incomplete HTML-dependent SVG export | Categorical + numeric X, multi-series (1–4), `Linear`/`Quad`/`Exp` fits, `Log₁₀`, `±σ` error bars, standalone SVG + `2×` PNG |
| **Image Gallery** | Box-in-box nesting, forced `w-full` blur, hover-only delete | Flattened layout, shadow-CORS `<canvas>` density classifier, 60fps per-item or synced drag resize, `1:1` inspect, 3-day Recycle Bin |
| **Print / PDF Output** | `print:hidden` broken page breaks inside flex columns; dark-mode bleed | Block-flow `print:block` + `1px` `page-break-after`; forced light-paper ISO A4 `@media print` |

---

## System Architecture Diagrams (Mermaid)

### 1. High-Level System & Infrastructure Topology

```mermaid
flowchart TB
    subgraph Client["Client Tier (Browser / Mobile PWA)"]
        UI["Next.js 16 App Router UI"]
        Zustand["Zustand Stores (useDocumentStore & Auth)"]
        TQ["TanStack React Query Cache"]
        SciEngines["Client Scientific Engines (KaTeX, SmilesDrawer, CartesianChart, Formula Eval)"]
        LocalDraft["localStorage Draft Recovery Snapshot"]
    end

    subgraph Edge["Gateway & Reverse Proxy"]
        Nginx["Nginx Gateway (:80) — Gzip, Security Headers, Correlation ID, WS/HTTP Proxy"]
    end

    subgraph Backend["FastAPI Async Application (:8000 /api/v1)"]
        API["13 Versioned API Routers + WS/SSE Endpoints"]
        RateLimit["RateLimiter Dependency (Redis Sliding Counter / Memory Fallback)"]
        Services["Service Layer (Journal, Classroom, Assignment, Comment, Gradebook, Admin)"]
        Repos["Repository Layer (12 Repositories + BaseRepository)"]
        WSManager["WebSocket ConnectionManager (Per-User asyncio.Lock Registry)"]
    end

    subgraph DataInfra["Data, Cache & External Integrations"]
        MongoAsync["MongoDB Atlas (Motor Async Pool + PyMongo Sync Pool)"]
        Redis["Redis 7 Alpine (Rate Limits & Cache)"]
        Cloudinary["Cloudinary CDN + Local Confined Disk Fallback"]
        PubChem["PubChem REST API (Client Fallback w/ sessionStorage Cache)"]
        Email["Gmail SMTP / Resend / Brevo Transactional Mail"]
    end

    UI --> Zustand
    UI --> TQ
    UI --> SciEngines
    Zustand <--> LocalDraft
    UI -->|"HTTP/HTTPS + WS + SSE"| Nginx
    Nginx -->|"HTTP :3000"| UI
    Nginx -->|"REST / WS / SSE :8000"| API
    API --> RateLimit
    RateLimit --> Redis
    API --> Services
    Services --> Repos
    Services --> WSManager
    WSManager -->|"Real-Time Push"| Nginx
    Repos --> MongoAsync
    API -->|"Image Upload / 3-Day Trash"| Cloudinary
    Services -->|"OTP & Alerts"| Email
    SciEngines -.->|"Debounced Autocomplete"| PubChem
```

---

### 2. Document Auto-Save & Incremental Block-Delta Versioning Flow

```mermaid
sequenceDiagram
    autonumber
    participant User as Student Editor
    participant Store as useDocumentStore (Zustand)
    participant Local as localStorage Recovery
    participant API as FastAPI /journals/{id}/blocks/delta
    participant Service as JournalService
    participant DB as MongoDB (journals & journal_block_versions)

    User->>Store: Edit Block B2 (typing / formula / resize)
    Store->>Store: Add B2 to dirtyBlockIds & set syncStatus="unsaved"
    Store->>Local: Save draft recovery snapshot (title, blocks, clientRevision)

    Note over Store,API: Debounced Auto-Save Snapshot Captured (Map of B2 contentHash)
    Store->>API: PATCH /blocks/delta (dirty blocks + clientRevision)
    Note over User,Store: User continues typing in Block B2 during network flight

    API->>Service: Validate ownership, workflow state, Term Seal (HTTP 423) & revision
    Service->>DB: Update journals active blocks + increment revisionNumber
    Service->>DB: bulk_write upsert block deltas into journal_block_versions
    DB-->>Service: Committed serverRevision
    Service-->>API: BlockUpdateResponse (serverRevision, savedAt)
    API-->>Store: 200 OK

    Store->>Store: acknowledgeSave(serverRevision, savedBlockSnapshotMap)
    alt Block B2 hash unchanged since flight start
        Store->>Store: Remove B2 from dirtyBlockIds, syncStatus="synced"
    else User typed further in B2 while saving
        Store->>Store: Retain B2 in dirtyBlockIds & schedule next delta save
    end
```

---

### 3. Before vs. After Versioning Storage & Historical Reconstruction

```mermaid
flowchart LR
    subgraph Before["Before: Full-Snapshot Versioning"]
        B_Edit["Edit 1 Block in 20-Block Journal"]
        B_Save["PUT Full 20-Block JSON Payload"]
        B_Store["Store Full 20-Block Copy in journal_versions"]
        B_Edit --> B_Save --> B_Store
    end

    subgraph After["After: Block-Level Delta Versioning"]
        A_Edit["Edit 1 Block in 20-Block Journal"]
        A_Save["PATCH /blocks/delta (1 Changed Block Only)"]
        A_Meta["journal_versions: Lightweight Metadata + blockOrder Array"]
        A_Delta["journal_block_versions: Only Modified Block Delta (journalId, blockId, revisionNumber)"]
        A_Reconstruct["Historical Read: $match -> $sort -> $group($first)"]
        A_Edit --> A_Save
        A_Save --> A_Meta
        A_Save --> A_Delta
        A_Meta --> A_Reconstruct
        A_Delta --> A_Reconstruct
    end
```

---

### 4. MongoDB Collections & Entity Relationships

```mermaid
erDiagram
    USERS ||--o{ CLASSROOM_MEMBERSHIPS : enrolls
    USERS ||--o{ CLASSROOMS : teaches
    USERS ||--o{ JOURNALS : authors
    USERS ||--o{ NOTIFICATIONS : receives
    USERS ||--o{ PROFILE_CHANGE_REQUESTS : submits
    USERS ||--o{ AUDIT_LOGS : triggers
    USERS ||--o{ ASSETS : owns

    CLASSROOMS ||--o{ CLASSROOM_MEMBERSHIPS : contains
    CLASSROOMS ||--o{ ASSIGNMENTS : schedules
    CLASSROOMS ||--o{ ANNOUNCEMENTS : broadcasts

    ASSIGNMENTS ||--o{ JOURNALS : instantiates
    JOURNALS ||--o{ JOURNAL_VERSIONS : tracks_revisions
    JOURNALS ||--o{ JOURNAL_BLOCK_VERSIONS : stores_deltas
    JOURNALS ||--o{ COMMENTS : receives_annotations
```

---

### 5. Journal Workflow, Review & Institutional Term Seal State Machine

```mermaid
stateDiagram-v2
    [*] --> Draft: Student initializes journal from Assignment
    Draft --> Submitted: POST /submit (before deadline)
    Draft --> LateSubmitted: POST /submit (after deadline)
    Submitted --> Draft: POST /unsubmit (if allowed & before deadline)
    Submitted --> ChangesRequested: Teacher POST /request-changes
    LateSubmitted --> ChangesRequested: Teacher POST /request-changes
    ChangesRequested --> Submitted: Student edits & resubmits
    Submitted --> Approved: Teacher POST /approve + rubric marks
    LateSubmitted --> Approved: Teacher POST /approve + rubric marks

    Draft --> TermSealed: Admin seals classroom term (HTTP 423 Locked)
    ChangesRequested --> TermSealed: Admin seals classroom term (HTTP 423 Locked)
    Approved --> [*]
```

---

### 6. Frontend Block Editor & Scientific Engine Pipeline

```mermaid
flowchart TD
    EditorPage["editor/[journalId]/page.tsx (DragDropContext + Preview + Print Flow)"]
    BlockWrap["BlockWrapper (Desktop Gutter / Mobile Touch Strip / SlashMenu)"]
    Renderer["BlockRenderer (Dispatches 13 Block Types + A4 Page Break)"]

    EditorPage --> BlockWrap --> Renderer

    subgraph TextBlocks["Text & Symbol Blocks"]
        Para["ParagraphBlock"]
        Head["HeadingBlock"]
        Obs["ObservationBlock"]
        Res["ResultBlock"]
        Ref["ReferenceBlock"]
    end

    subgraph StemBlocks["STEM, Data & Media Blocks"]
        Eq["EquationBlock"]
        Chem["ReactionBlock"]
        Tbl["TableBlock + Formula/Spreadsheet Modals"]
        Graph["GraphBlock + CartesianChart"]
        Img["ImageBlock + Recycle Bin + 1:1 Zoom"]
        Code["CodeBlock (CodeMirror 6)"]
    end

    Renderer --> TextBlocks
    Renderer --> StemBlocks

    SymHook["useSymbolSuggestion + SymbolSuggestionPill (Caret Mirror & Tab Accept)"]
    MathCut["applyMathShortcuts (Unambiguous Operators & Backslash Rules)"]
    Katex["InlineMathText & KatexRenderer"]
    ChemLib["searchCurriculumCompounds + PubChem + SmilesRenderer + mhchem"]

    TextBlocks --> SymHook
    TextBlocks --> MathCut
    TextBlocks --> Katex
    Eq --> Katex
    Chem --> ChemLib
    Tbl -->|"Linked Table Source"| Graph
```

---

## Repository & Project Structure

```text
PDPIS/
├── README.md                              # Comprehensive architecture & developer guide
├── docker-compose.yml                     # Orchestrates frontend, backend, redis, and nginx
├── .env.example                           # Environment template for Atlas, Redis, JWT, SMTP
├── AGENTS.md                              # Autonomous engineering workflow & skill rules
├── documents/                             # Authoritative product, design, and engineering specs
│   ├── PRD.md                             # Product requirements & functional specs
│   ├── RULES.md                           # Non-negotiable security, DB, API, and workflow rules
│   ├── ARCHITECTURE.md                    # Core architectural design specification
│   ├── DESIGN.md                          # Visual tokens, typography, and HIG design spec
│   └── PHASES.md                          # Phased engineering roadmap
├── nginx/
│   └── nginx.conf                         # Reverse proxy, security headers, gzip, WebSocket upgrade
├── backend/                               # FastAPI Python >=3.12 service (uv-managed)
│   ├── Dockerfile
│   ├── main.py                            # ASGI entrypoint wrapper
│   ├── pyproject.toml                     # Python dependencies & pytest/httpx dev tooling
│   ├── app/
│   │   ├── main.py                        # Lifespan, DNS fallback, Uvicorn teardown guard
│   │   ├── api/v1/
│   │   │   ├── router.py                  # Aggregates 13 /api/v1 sub-routers
│   │   │   ├── health.py                  # Health & dependency diagnostics
│   │   │   ├── auth.py                    # Register, login, OTP verify/resend, password reset
│   │   │   ├── profile.py                 # Student/faculty onboarding & duplicate enrollment check
│   │   │   ├── classroom.py               # Classroom CRUD, join codes, roster & archival
│   │   │   ├── assignment.py              # Practical experiments, rubrics, deadlines, clusters
│   │   │   ├── journal.py                 # Journals, delta block endpoints, checkpoints, review
│   │   │   ├── comment.py                 # Block annotations, suggestions, question replies
│   │   │   ├── upload.py                  # Magic-byte validation, SVG sanitize, Cloudinary/local trash
│   │   │   ├── notification.py            # WebSocket notifications stream & unread state
│   │   │   ├── gradebook.py               # Multi-experiment grading matrices & analytics
│   │   │   ├── admin.py                   # Institutional command center, role delegation, audits
│   │   │   └── announcement.py            # Campus announcements & SSE live stream
│   │   ├── core/
│   │   │   ├── config.py                  # Pydantic Settings & CORS/environment normalization
│   │   │   ├── constants.py               # Standardized ErrorCode enums & domain constants
│   │   │   ├── database.py                # Dual Motor (async) + PyMongo (sync) pool manager
│   │   │   ├── logging.py                 # structlog structured logger setup
│   │   │   ├── redis.py                   # Resilient Redis client with offline lazy recovery
│   │   │   └── websocket_manager.py       # Per-user WebSocket registry & broadcast dispatcher
│   │   ├── dependencies/
│   │   │   ├── auth.py                    # Cookie/Bearer JWT decoding & RoleChecker RBAC
│   │   │   └── rate_limit.py              # Redis sliding counter w/ in-memory fallback
│   │   ├── middleware/
│   │   │   └── error_handler.py           # Global AppException & validation envelopes
│   │   ├── repositories/                  # Strictly isolated MongoDB CRUD & aggregation classes
│   │   │   ├── base.py
│   │   │   ├── user_repository.py
│   │   │   ├── classroom_repository.py
│   │   │   ├── classroom_membership_repository.py
│   │   │   ├── assignment_repository.py
│   │   │   ├── journal_repository.py
│   │   │   ├── version_repository.py
│   │   │   ├── block_version_repository.py
│   │   │   ├── comment_repository.py
│   │   │   ├── asset_repository.py
│   │   │   ├── notification_repository.py
│   │   │   ├── audit_log_repository.py
│   │   │   ├── announcement_repository.py
│   │   │   └── profile_change_request_repository.py
│   │   ├── schemas/                       # Strict Pydantic v2 request/response contracts
│   │   ├── services/                      # Pure business logic & RBAC workflow enforcement
│   │   └── utils/                         # Bcrypt/JWT security & non-blocking SMTP emailer
│   ├── scripts/
│   │   ├── create_indexes.py              # Idempotent MongoDB index builder
│   │   ├── seed.py                        # Institutional seed script
│   │   ├── benchmark_versioning.py        # Empirical snapshot vs block-delta benchmark
│   │   ├── migrate_notifications.py       # Notification schema migration utility
│   │   └── migrate_snapshot_versions.py   # Legacy snapshot -> block-delta migrator
│   └── tests/                             # 19 pytest suites covering auth, security, versioning, WS
└── frontend/                              # Next.js 16 + TypeScript + Tailwind v4 client
    ├── Dockerfile
    ├── package.json
    └── src/
        ├── middleware.ts                  # Edge auth cookie/route guard
        ├── app/
        │   ├── layout.tsx                 # Inter & Fira Code fonts, KaTeX CSS, global docks/banners
        │   ├── globals.css                # Apple HIG tokens, textured canvas, print A4 & figure grid CSS
        │   ├── providers.tsx              # QueryClient, ThemeProvider & WebSocket listener wiring
        │   ├── page.tsx                   # Landing / entry route redirector
        │   ├── auth/                      # login, register, verify (OTP), change-password
        │   ├── profile/                   # setup (CHARUSAT onboarding) & profile management
        │   ├── dashboard/                 # Role-aware student/teacher workspace
        │   ├── classrooms/[id]/           # Classroom hub, grades matrix, compile-journal A4 exporter
        │   ├── admin/                     # Institutional governance dashboard & 8 admin subpages
        │   └── editor/[journalId]/        # Block-based document authoring & review cockpit
        │       ├── page.tsx               # DragDropContext, auto-save delta orchestrator, print header
        │       ├── use-document-store.ts  # Zustand document state, snapshot hashes & local recovery
        │       ├── block-renderer.tsx     # Renders 13 block types + A4 page_break boundary
        │       ├── block-wrapper.tsx      # Gutter controls, mobile touch bar, action menus
        │       ├── toolbox/               # FloatingToolbox, collapsed rail, tree branches, accent tokens
        │       └── blocks/                # heading, paragraph, equation, reaction, table, graph,
        │                                  # image, code, observation, result, reference
        ├── components/
        │   ├── admin/                     # Accreditation export, bulk student CSV, comparison drawer
        │   ├── classroom/                 # Experiment publishing & rubric builder modals
        │   ├── editor/                    # CartesianChart, formula/spreadsheet modals, symbol pill,
        │   │                              # annotation toolbar & version history drawer
        │   ├── navigation/                # Mobile bottom dock, calendar sheet, classroom switcher
        │   ├── ui/                        # GlassDropdown, ModalPortal, AdaptiveSheet, LiquidTooltip
        │   ├── inline-math-text.tsx       # Hybrid prose + inline $...$ KaTeX parser
        │   ├── katex-renderer.tsx         # Natural-math compiler & display KaTeX renderer
        │   └── notification-bell.tsx      # Live WebSocket notification popover
        └── lib/
            ├── api.ts                     # Fetch wrapper with auth headers & session expiry signals
            ├── academic-constants.ts      # CHARUSAT university, 9 institutes, 19 departments
            ├── math-shortcuts.ts          # Tiered unambiguous shortcuts + opt-in symbol detection
            ├── table-formula.ts           # Spreadsheet cell expression evaluator
            ├── notification-resolver.ts   # Notification target route resolution
            ├── store.ts                   # Auth user & global session state
            └── chemistry/                 # curriculum-compounds, iupac-resolver, mhchem, smiles-renderer
```

---

## Backend Architecture & Module Reference

The FastAPI backend strictly enforces separation of concerns: **Routers (`api/v1/`)** handle HTTP/WebSocket transport and RBAC guards, **Services (`services/`)** implement business workflows and audit logging, **Repositories (`repositories/`)** isolate all database queries, and **Schemas (`schemas/`)** validate payloads via Pydantic v2.

### Application Boot & Lifecycle (`backend/app/main.py`)
1. **Resilient DNS Fallback:** Configures Google (`8.8.8.8`, `8.8.4.4`) and Cloudflare (`1.1.1.1`) resolvers so MongoDB Atlas `+srv` DNS queries resolve reliably in restricted Windows/campus networks.
2. **Async Startup Sequence:** Connects dual MongoDB pools (`connect_to_mongodb()`), spawns non-blocking index creation (`_verify_indexes_background()`), ensures the default Super Administrator account exists (`must_change_password: True` on first bootstrap), initializes Redis (`connect_to_redis()`), and binds `app.state.shutdown_event`.
3. **Deadlock-Free Teardown:** Wraps Uvicorn's shutdown handler to set a `1s` graceful timeout, notify SSE streams immediately, and proactively close active WebSockets via `websocket_manager.close_all()`.

### Core Infrastructure (`backend/app/core/`)
- **`config.py`:** Parses `.env` settings via `pydantic-settings`, supporting flexible JSON-array or comma-separated `BACKEND_CORS_ORIGINS` (`17e902a`), MongoDB pool sizes (`MONGODB_MIN_POOL_SIZE`, `MONGODB_MAX_POOL_SIZE`), JWT expiry windows (`JWT_ACCESS_TOKEN_EXPIRE_MINUTES=30`, `JWT_REFRESH_TOKEN_EXPIRE_DAYS=7`), and multi-provider email/Cloudinary keys.
- **`database.py`:** Manages `_motor_client` (`AsyncIOMotorClient`) and `_sync_client` (`MongoClient`) with `certifi` TLS CA bundles, `retryWrites=True`, 3-attempt exponential retry, and concurrent startup ping verification.
- **`redis.py` & `dependencies/rate_limit.py`:** `RateLimiter` executes atomic `INCR` + `EXPIRE` Redis pipelines per client IP and action; if Redis is temporarily offline, it degrades seamlessly to a sliding-window timestamp bucket in memory without breaking authentication or API availability.
- **`websocket_manager.py`:** Thread/task-safe `ConnectionManager` grouping active WebSockets by authenticated `user_id` under `asyncio.Lock()`, automatically pruning dead sockets on send failure.

### Security, Authentication & RBAC (`backend/app/dependencies/auth.py`, `app/utils/`)
- **Dual-Channel JWT Resolution:** Supports both `HttpOnly` cookies (same-origin / Nginx proxy) and `Authorization: Bearer` headers (cross-origin Vercel + cloud API deployments).
- **RBAC Enforcement (`RoleChecker`):** Enforces strict role separation across `student`, `teacher`, and `admin`, checks account status (`active`, `suspended`, `pending_setup`), and respects delegated faculty administrative permissions (`Option A` governance safeguards).
- **Transactional Mail (`app/utils/email.py`):** Sends non-blocking OTP verification and alert emails via Gmail SMTP with fallback support for Resend and Brevo APIs.

### API v1 Sub-Routers (`backend/app/api/v1/router.py`)
| Router Module | Prefix / Scope | Key Responsibilities |
| :--- | :--- | :--- |
| `health.py` | `/health` | Service readiness, MongoDB/Redis health diagnostics |
| `auth.py` | `/auth` | Student registration, login, 6-digit OTP verification/resend, password change/reset |
| `profile.py` | `/profile` | Academic onboarding, live enrollment uniqueness validation, profile change requests |
| `classroom.py` | `/classrooms` | Subject classrooms, unique `joinCode` enrollment, batch routing, archive/freeze |
| `assignment.py` | `/assignments` | Practical experiment definitions, dynamic grading rubrics (max-marks validation), deadlines |
| `journal.py` | `/journals` | Draft creation, full save, `/blocks/delta`, atomic block insert/delete/reorder, submit/unsubmit, teacher approve/request-changes, checkpoints & version reconstruction |
| `comment.py` | `/journals/*/annotations` | Inline block annotations (`Comment`, `Suggestion`, `Highlight`, `Warning`, `Approval`, `Question`) & threaded replies |
| `upload.py` | `/uploads` | Magic-byte binary image signature verification (`JPG`, `PNG`, `WEBP`, `SVG`), SVG XML sanitization, Cloudinary CDN / local disk storage (`5 MB` limit), and 3-day Recycle Bin restore/permanent purge |
| `notification.py` | `/notifications` | REST unread listing/mark-read + authenticated WebSocket notification stream |
| `gradebook.py` | `/gradebook` | Cross-experiment 2D classroom grading matrix & export analytics |
| `admin.py` | `/admin` | Institutional analytics, defaulters radar, bulk student import, faculty delegation, audit logs, accreditation export, deep purge |
| `announcement.py` | `/announcements` | Campus-wide broadcast announcements & live SSE push stream |

### Repository & Versioning Layer (`backend/app/repositories/`)
All database queries are isolated behind `BaseRepository` (`_to_str_id` serialization prevents leaking raw BSON `ObjectId` objects). Notably:
- **`BlockVersionRepository` (`journal_block_versions`):** Stores block-level deltas on compound unique key `(journalId, blockId, revisionNumber)`. Reconstructs any historical revision via an index-backed pipeline:
  1. `$match` on `journalId`, `blockId in blockOrder`, `revisionNumber <= max_revision`
  2. `$sort` on `(blockId ASC, revisionNumber DESC)`
  3. `$group` by `blockId` taking `$first` snapshot per block
- **Startup Indexing (`scripts/create_indexes.py`):** Maintains compound indexes across all `12` core collections (`users`, `classrooms`, `classroom_memberships`, `assignments`, `journals`, `journal_versions`, `journal_block_versions`, `comments`, `approvals`, `notifications`, `audit_logs`, `profile_change_requests`), eliminating full-collection scans on student dashboards and revision histories.

---

## Frontend Architecture & Module Reference

### App Router Surfaces (`frontend/src/app/`)
- **Auth & Onboarding (`auth/*`, `profile/setup`):** Login, student self-registration, 6-digit OTP verification, forced initial password rotation (`/auth/change-password`), and CHARUSAT role-specific profile setup (`/profile/setup`) with debounced enrollment availability validation.
- **Role-Aware Workspace (`/dashboard`, `/classrooms/[id]`):** Displays enrolled subjects, assignment clusters, practical status indicators, mobile practicals hub (`MobileBottomDock`, `MobileCalendarSheet`, `MobileClassroomSheet`), and per-classroom grading matrices (`/classrooms/[id]/grades`).
- **Academic Journal Export (`/classrooms/[id]/compile-journal`):** Compiles either a single practical or an entire classroom practical manual (Cover Page + Certificate + Index + Practical Sections + Faculty Signature block) onto a forced light-mode ISO A4 `.academic-paper` layout.
- **Admin Command Center (`/admin/*`):** Institutional metrics, announcements composer, immutable audit-log viewer, student/faculty directories with pending-setup flags, academic integrity checks, and CSV bulk onboarding.

### Editor State & Delta Auto-Save (`frontend/src/app/editor/[journalId]/`)
- **`use-document-store.ts`:** Central Zustand store holding `blocks[]`, `clientRevision`, `serverRevision`, `dirtyBlockIds[]`, `isStructureDirty`, `isOrderDirty`, `isTitleDirty`, and `syncStatus`. Every local edit persists an emergency snapshot to `localStorage` (`ejournal_recovery_{journalId}`) that clears upon confirmed save (`setRevision` / `acknowledgeSave`).
- **`page.tsx`:** Coordinates `@hello-pangea/dnd` block reordering, delta payload batching, `409 Conflict` recovery dialog (`conflict-dialog.tsx`), submission checklists (`submit-dialog.tsx`), sealed-term dialogs (`term-sealed-dialog.tsx`), floating desktop toolbox, mobile keyboard toolbar, stepped minimap TOC, and review drawer.
- **`block-wrapper.tsx` & `block-renderer.tsx`:** Wraps every block with hover desktop gutter controls (plus persistent touch action strips on mobile `< lg`), slash-menu block insertion, and dispatches `13` block types (`heading`, `paragraph`, `equation`, `reaction`, `table`, `graph`, `image`, `code`, `observation`, `result`, `reference`, `divider`, `page_break`).

### Scientific, Mathematical & Media Modules
| Subsystem | Key Files | Functionality |
| :--- | :--- | :--- |
| **Natural Math & LaTeX** | `katex-renderer.tsx`, `inline-math-text.tsx` | Compiles `$...$` inline math & multi-line aligned display equations (`=`), auto-scales fractions, normalizes Unicode subscripts/Greek characters, and preserves physical units (`15 m/s`, `9.8 m/s^2`, `°C`) |
| **Non-Destructive Symbol Suggestions** | `math-shortcuts.ts`, `use-symbol-suggestion.tsx` | Instant operators (`<=`, `->`, `+/-`, `sqrt`) + superscript/subscript translation; caret-mirror `SymbolSuggestionPill` offers opt-in Greek/symbol conversion via click or `Tab` without corrupting words like `pipette` |
| **Chemical Equations & 2D Structures** | `blocks/reaction-block.tsx`, `lib/chemistry/iupac-resolver.ts`, `smiles-renderer.tsx`, `mhchem-loader.ts` | Three modes (`Equation`, `Molecule`, `Reaction Scheme`), ranked offline curriculum compound search + cached/abortable PubChem autocomplete fallback, and client-side SMILES 2D structural SVG rendering |
| **Multi-Subject Plotting Engine** | `blocks/graph-block.tsx`, `components/editor/cartesian-chart.tsx` | Links dynamically to any document `TableBlock`; supports `Scatter`, `Line`, grouped/zero-baseline `Bar` (numeric & categorical X), `1–4` Y-series overlays, `Linear` / `Quadratic` / `Exponential` fits, `Log₁₀` axis, `±σ` error bars, 4-quadrant origin crosshairs, keyboard/SR accessibility, and standalone white-paper SVG + `2×` PNG export |
| **Spreadsheet & Formula Engine** | `blocks/table-block.tsx`, `table-formula-modal.tsx`, `table-spreadsheet-modal.tsx`, `lib/table-formula.ts` | Excel/TSV/CSV grid paste, column formulas with precision formatting, and live graph recalculation |
| **Adaptive Image Gallery** | `blocks/image-block.tsx` | Flattened single-border container, 1:1 natural sizing for small icons (`<= 220px`), shadow-CORS `64×64` canvas density heuristic separating sparse transparent logos from dense wide visuals, 60fps per-item (`--item-h`) or `Linked` (`--fig-sync-h`) corner drag resize, `1:1` zoom modal, and 3-day Recycle Bin drawer |
| **Code & Technical Blocks** | `blocks/code-block.tsx` | CodeMirror 6 integration (`Python`, `C++`, `Java`, `JavaScript`) with Fira Code ligatures and print-safe wrapping |

### Design System & Print Engine (`frontend/src/app/globals.css`)
- **Theme Tokens:** OKLCH-calibrated Light and Obsidian Slate Dark palettes (`--background`, `--card`, `--popover`, `--chart-1`..`--chart-5`), plus a 3-tier vector procedural canvas (`.bg-textured-workspace`: radial auras, Cartesian SVG dot grid, archival micro-grain).
- **ISO A4 Print Pipeline (`@media print`):** Forces `color-scheme: light` and `#ffffff` backgrounds, strips navigation/buttons/scrollbars/shadows, preserves syntax & `<mark>` highlights, breaks block containers out of Flexbox (`print:block`) so `.page-break-after` triggers clean new pages, fits multi-image grids (`max-height: 85mm`), and prevents mid-block splits (`break-inside: avoid`).

---

## Performance Improvements & Engineering Gains

1. **Non-Blocking Async I/O Path:** Moving active request paths from sync PyMongo to `Motor` (`AsyncIOMotorClient`) unblocks the FastAPI event loop under concurrent auto-saves, WebSocket broadcasts, and gradebook reads, while `asyncio.gather` runs both MongoDB client startup pings concurrently.
2. **Sub-Millisecond Index Startup Checks:** `create_indexes.py` caches `db[col].index_information()` per collection and reuses the shared database pool inside a background task, avoiding redundant TLS handshakes and `index_exists` round-trips at boot.
3. **O(ΔB) Delta Network Sync & Immutable Block Versioning:** Replacing full-document `PUT` saves with `PATCH /blocks/delta` reduces auto-save payloads to modified blocks only, and `journal_block_versions` eliminates storing unchanged block copies on every revision.
4. **In-Flight Keystroke Protection (`acknowledgeSave`):** Block-hash comparison prevents auto-save responses from clearing dirty markers on blocks modified while the HTTP request was in flight, eliminating silent keystroke loss without locking the UI.
5. **60fps Zero-Re-Render Image Resizing:** Updating `--item-h` / `--fig-sync-h` CSS custom properties directly on DOM refs inside `requestAnimationFrame` keeps drag resizing fluid at 60fps with `0` React reconciliations per drag frame and commits `updateBlock` once on `pointerup`.
6. **Cached, Zero-Backend Client Scientific Intelligence:**
   - Chemistry PubChem autocomplete deduplicates offline hits, debounces requests, cancels stale calls via `AbortController`, and caches resolved molecules in `Map` + `sessionStorage`.
   - Image density analysis samples a transient `64×64` `<canvas>` (`< 16 KB`) once per URL and caches results without blocking initial image paint.
   - `CartesianChart` renders pure vector SVG client-side with memoized Heckbert scaling and regression solvers—requiring zero backend compute or external charting bundle dependencies.
7. **Zero-Latency Fallback Resilience:** Rate limiting (`RateLimiter`), Redis pools, email dispatch, and local draft recovery (`localStorage`) all maintain graceful fallbacks so transient Redis or network outages do not halt student writing.

---

## Getting Started

### Prerequisites

- [Bun](https://bun.sh) (frontend runtime)
- [uv](https://docs.astral.sh/uv/) (Python package manager)
- [Docker](https://www.docker.com/) & Docker Compose
- MongoDB Atlas account (free tier)

### Setup

1. Clone the repository
2. Copy `.env.example` to `.env` and fill in your MongoDB Atlas URI and other secrets
3. Start all services:
   ```bash
   docker-compose up
   ```
4. Access the application:
   - Frontend: http://localhost:3000
   - Backend API: http://localhost:8000/api/v1/health
   - Gateway (via Nginx): `http://localhost`

### Local Development (without Docker)

**Frontend:**
```bash
cd frontend
bun install
bun dev
```

**Backend:**
```bash
cd backend
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

### Environment Variables (`.env.example`)

| Variable | Purpose |
| :--- | :--- |
| `NODE_ENV`, `ENVIRONMENT` | Runtime mode (`development` / `production`) |
| `NEXT_PUBLIC_API_URL` | Frontend base API URL (`http://localhost:8000/api/v1` or Nginx `/api/v1`) |
| `BACKEND_HOST`, `BACKEND_PORT` | FastAPI listen address (`0.0.0.0:8000`) |
| `BACKEND_CORS_ORIGINS` | Allowed frontend origins (JSON list or comma-separated) |
| `MONGODB_URI`, `MONGODB_DATABASE` | MongoDB Atlas connection string and target database (`ejournal`) |
| `REDIS_URL` | Redis connection URI (`redis://redis:6379/0`) |
| `JWT_SECRET_KEY`, `JWT_ALGORITHM`, `JWT_ACCESS_TOKEN_EXPIRE_MINUTES`, `JWT_REFRESH_TOKEN_EXPIRE_DAYS` | Token signing & expiration windows (`30m` access, `7d` refresh) |
| `LOG_LEVEL` | `structlog` output verbosity (`INFO`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_EMAIL`, `SMTP_APP_PASSWORD`, `SMTP_FROM_NAME` | Primary Gmail SMTP transactional mailer (`RESEND_API_KEY` / `BREVO_API_KEY` optional fallbacks) |
| `CLOUDINARY_URL` *(or `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`)* | Optional cloud image storage (falls back to local disk under `backend/uploads/`) |

---

## Testing, Benchmarking & Verification

### Backend Automated Test Suite (`19` Pytest Modules)

Run inside `backend/`:
```bash
uv run pytest
```

Coverage across `backend/tests/`:
- **Auth & Security:** `test_auth.py`, `test_security_remediations.py`, `test_health.py`
- **Institutional Workflows & Governance:** `test_profile_governance.py`, `test_batch_routing.py`, `test_admin_phase1.py`, `test_admin_phase2.py`, `test_admin_phase3.py`
- **Classrooms, Assignments & Grading:** `test_classrooms.py`, `test_assignment_clusters.py`, `test_assignment_rubric_and_lifecycle.py`, `test_gradebook.py`
- **Editor, Versioning, Media & Realtime:** `test_journals.py`, `test_incremental_versioning.py`, `test_submission_workflow.py`, `test_annotations_approvals.py`, `test_recycle_bin.py`, `test_announcements_notifications.py`, `test_websocket_notifications.py`

### Database Scripts & Empirical Benchmarks

Run from `backend/`:
```bash
# Verify & create all MongoDB collection indexes
uv run python -m scripts.create_indexes

# Seed sample institutional data
uv run python -m scripts.seed

# Benchmark O(1) active reads, legacy snapshot reads, and incremental block-delta reconstruction
uv run python -m scripts.benchmark_versioning
```

### Frontend Verification

Run inside `frontend/`:
```bash
bun run lint
npx tsc --noEmit
bun run build
```

---

## Documentation

All project documentation is in the `documents/` directory:

- `PRD.md` — Product requirements
- `RULES.md` — Engineering constraints
- `ARCHITECTURE.md` — System architecture
- `DESIGN.md` — UI/UX design system
- `PHASES.md` — Implementation roadmap
