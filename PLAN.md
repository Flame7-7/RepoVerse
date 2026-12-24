# RepoVerse implementation plan

RepoVerse is a self-hostable React and FastAPI application that turns a public GitHub repository into a navigable architecture graph. The application uses GitHub as its only repository data source.

## Architecture

| Path | Responsibility |
| --- | --- |
| `backend/repoverse/` | FastAPI routes, GitHub client, snapshot and blob caching, graph normalization, and static analysis |
| `backend/tests/` | Parser, graph, input validation, and API regression tests |
| `frontend/src/` | React UI, Zustand navigation, typed API client, R3F universe, 2D graph, and code inspector |
| `docs/` | Architecture, operating limits, and demo recording |
| `.github/` | CI and issue templates |

The API returns a directory skeleton pinned to an immutable Git commit. The client opens the universe as soon as that skeleton arrives. A separate request adds bounded dependency analysis, and the inspector fetches source on demand using the same commit. GitHub credentials and caches stay on the server. The client renders a deterministic, scoped subset of the graph so directory traversal and camera movement stay responsive.

## Phases and acceptance criteria

- [x] **Phase 1. Ingestion and exploration.** A validated public GitHub URL returns repository metadata and a normalized hierarchy. The 3D scene displays the root and children, and users can select nodes, navigate scopes, orbit, zoom, and pan. The mocked API flow and live `pallets/click` tree both passed.
- [x] **Phase 2. Static analysis and inspection.** Python AST and JavaScript/TypeScript Tree-sitter produce symbols, internal edges, external imports, and explicit unresolved states. Parser and resolution tests passed. The browser opened live Click source, jumped to a detected function, followed an internal import, and applied a language filter.
- [x] **Phase 3. Visual and performance refinement.** The launch sequence moves from an animated space landing into the universe. WebGL detection and context-loss handling select the 2D view. Reduced-motion preferences shorten transitions and snap the camera. Browser checks passed on desktop and at 390 px for the launch, orbital selection, graph switching, source inspection, and paged traversal of a large directory.
- [x] **Phase 4. Open-source packaging.** The README, architecture and demo guides, Docker and Redis profiles, environment example, MIT license, contribution guide, issues, and CI are in place. Backend Ruff checks and 21 tests passed. Frontend ESLint, 7 tests, and the production build passed. The Docker smoke test verified the proxied landing page, URL validation, health check, Redis cache round trip, and TypeScript parser on Python 3.12.

## Technical decisions

- A fixed GitHub API origin and structured identifiers define the upstream trust boundary. Source is parsed as inert text and displayed as escaped tokens.
- Git trees describe hierarchy without cloning or installing repository dependencies. Files are read by validated blob SHA and the API applies tree, source, and time budgets.
- Directory-scoped rendering, instanced WebGL nodes, and a 2D view share the same normalized graph and navigation state.
- Python parsing uses `ast`. JavaScript and TypeScript use the upstream Tree-sitter grammars. Source imports that cannot be resolved statically retain their original specifier and status.
- Bounded in-memory caching runs by default. Redis can share cached results across processes when configured.

## Verification notes

Live browser checks exercised Python on Click and JavaScript on Express. The Vite repository tree and paged directory navigation worked, and GitHub rate-limited its source preview. TypeScript also passed the automated API and container checks. Vite reports a large lazy-loaded WebGL chunk at approximately 246 kB gzip.

## Beginner mode

The explorer has an optional map guide and an Explain tab in the file inspector. Explanations use the glossary and existing parsed imports and definitions. Detected entries link to source lines and resolved internal dependencies. The mode also accepts text selected in the source viewer.

Frontend lint, the production build, and 11 tests passed. Browser checks used the existing API fixture because GitHub rate-limited the live request. The checks covered glossary lookup, source selection, navigation to a detected function and dependency, and the mobile layout.

## Public preview

- [x] Add a reproducible, pinned Click snapshot with source and parser results so the main example opens without a GitHub request.
- [x] Add a GitHub Pages build that resolves public repository trees in the browser and analyzes Python, JavaScript, and TypeScript with lazily loaded Tree-sitter WebAssembly.
- [x] Configure the public Pages deployment to build and publish from `main`.

The public preview uses the same graph interfaces and navigation as the self-hosted app. The browser reads at most 24 source files in the background and fetches other files on demand. The self-hosted build uses FastAPI and supports server-side authentication, Redis, and workspace alias resolution.
