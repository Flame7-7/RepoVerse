# Architecture

```mermaid
flowchart LR
    Input[Repository URL] --> API[FastAPI]
    API --> Tree[GitHub commit and Git tree]
    API --> Blob[GitHub blobs]
    Blob --> AST[Python AST and Tree-sitter]
    API <--> Cache[Memory with optional Redis]
    Tree --> View[React explorer]
    AST --> View
    View --> Orbit[Three.js universe]
    View --> Graph[2D graph]
    Blob --> Inspector[Source inspector]
```

## API and data model

| Route | Query parameters | Response |
| --- | --- | --- |
| `/api/repository` | `url` | Repository metadata, normalized hierarchy, ingestion warnings |
| `/api/analysis` | `url`, `revision` | Per-file symbols and imports, unique directed edges, inferred external packages, coverage warnings |
| `/api/file` | `url`, `revision`, `path` | UTF-8 or BOM-marked UTF-16 source, file analysis, permanent GitHub link |
| `/api/health` | — | Process readiness |

The repository has ID `""`. Directory and file IDs are repo-relative Git paths. Every child stores its parent ID, and each directory records the sum of its included descendants’ file sizes. An import has its original specifier and line, plus its internal target, external package, standard-library status, or unresolved status. An edge represents one importing file and one imported file. The inspector builds reverse references from known edges, including files analyzed on demand.

The API resolves the current default branch to an immutable commit and follows the tree and blob SHAs for that snapshot. When a cached snapshot expires, a changed branch yields a refresh message. GitHub can truncate large recursive tree responses. RepoVerse exposes the returned subset and adds a warning. [GitHub Git trees API](https://docs.github.com/en/rest/git/trees)

## Static analysis

- Python uses `ast` for absolute and relative imports, functions, async functions, and classes. Resolution looks for modules, package initializers, and conventional `src/` roots. In `from package import name`, it first tries a child module and then the package.
- JavaScript and TypeScript use Tree-sitter for imports, re-exports, CommonJS `require`, literal dynamic imports, and named classes and functions. Resolution covers explicit paths, extension and index inference, `tsconfig.json` / `jsconfig.json` paths and base URLs, and package names found in sampled local manifests. Recognized Python and Node.js standard-library imports have their own status.
- Static resolution is best effort. Runtime-generated specifiers, arbitrary compiler plugins, inherited project configuration, conditional package exports, and Python import hooks are outside the inference model. Identifiable local references without a visible target are unresolved. Bare references that miss known local paths are classified as external.
- Unsupported languages remain visible in the hierarchy and can be previewed when GitHub provides text. A parser error, coverage budget, or rate limit can reduce the data available for a file or repository.

## Limits and settings

| Setting | Default | Effect |
| --- | --- | --- |
| `GITHUB_TOKEN` | empty | Optional server-side token with public repository read access |
| `REDIS_URL` | empty | Optional shared cache. The API falls back to memory during Redis outages |
| `MAX_FILES` | 3500 | Maximum included files |
| `MAX_TREE_DEPTH` | 25 | Maximum path segments |
| `MAX_SOURCE_BYTES` | 160000 | Maximum bytes per analyzed or previewed blob |
| `MAX_ANALYSIS_BYTES` | 8000000 | Maximum total source bytes scheduled per scan |
| `ANONYMOUS_ANALYSIS_FILES` | 24 | Blob request budget without a token, including config files |
| `AUTHENTICATED_ANALYSIS_FILES` | 160 | Blob request budget with a token, including config files |
| `CACHE_SECONDS` | 900 | Snapshot, graph, and blob cache TTL |
| `REQUEST_SECONDS` | 9 | HTTPX per-operation timeout for GitHub |
| `ANALYSIS_SECONDS` | 30 | Deadline for an analysis download batch |

Scans sample across top-level directories and prefer code over tests, examples, and documentation. A rate-limit reserve leaves room for other requests such as file previews. Failed or rate-limited batches are cached briefly so they can recover. LRU and serialized-size limits bound the in-process cache. Each 3D view draws at most 30 children at a time, and labels appear for prominent or focused bodies. The renderer redraws on demand as the camera moves or the scene changes.

## Trust boundary

Every outbound repository request uses the fixed `https://api.github.com` origin. Repository URLs require the public GitHub host and an owner and repository pair, and redirects are kept off. Content URLs from GitHub responses are ignored in favor of constructed API paths. The analysis engine has no repository checkout or execution path. The API keeps its GitHub token on the server and ignores symlinks, submodules, common binaries and generated paths. Unknown blob encodings yield an explicit preview error.

For shared hosting, place the web proxy behind HTTPS and set per-client ingress limits appropriate to the shared GitHub quota. Give Redis a private network and a bounded eviction policy. Rate-limit state and concurrent request caps are per API process.
