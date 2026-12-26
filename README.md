# RepoVerse

**Every codebase is a universe.**

RepoVerse turns a public GitHub repository into a navigable 3D map. Orbit the repository, enter directory systems, and open files to read syntax-highlighted source and follow imports. The same navigation works in a 2D graph and a keyboard-accessible directory list.

Open the [live RepoVerse preview](https://flame7-7.github.io/RepoVerse/) and try the bundled Click example or paste a public GitHub repository URL. Click opens from a pinned 8.1.8 snapshot with its dependency graph and source previews, even when GitHub’s API quota runs out. [Try the Click demo](https://flame7-7.github.io/RepoVerse/?repo=pallets%2Fclick)

## Quick start with Docker

Start the web and API containers from the project root.

```sh
docker compose up --build
```

Open [RepoVerse on localhost:8080](http://localhost:8080) and paste a public GitHub repository URL. Compose binds the web port to loopback and proxies API calls to the FastAPI container. To configure GitHub authentication, copy `.env.example` to `.env` and set `GITHUB_TOKEN` there. For Redis, set `REDIS_URL=redis://redis:6379/0` and start with `docker compose --profile redis up --build`.

## Local development

Install Node.js 22.12+ or 24+, Python 3.12–3.14, and [uv](https://docs.astral.sh/uv/getting-started/installation/). On Windows PowerShell, use `npm.cmd` if the PowerShell execution policy blocks `npm`.

Use one terminal for the API.

```sh
cd backend
uv sync --locked
uv run --locked uvicorn repoverse.main:app --reload
```

Use a second terminal for the frontend.

```sh
cd frontend
npm ci
npm run dev
```

Open [RepoVerse on localhost:5173](http://localhost:5173). The development proxy points at port 8000. Set `REPOVERSE_API_TARGET` in the Vite server environment if the API uses another address. FastAPI exposes its interactive schema at [localhost:8000/docs](http://localhost:8000/docs).

## How it works

1. The API validates the GitHub URL and verifies public visibility. It resolves the default branch to a commit and reads the corresponding Git tree. File paths and parent IDs form the hierarchy. Blobs stay on GitHub until analysis or inspection needs them.
2. The renderer opens from the tree response. A second request downloads a bounded sample of source and extracts static references with Python’s `ast` and the JavaScript and TypeScript Tree-sitter grammars. Resolved internal imports become directed graph edges.
3. The explorer lays out a directory page on deterministic orbital rings. Instanced meshes draw celestial bodies in a batch. Both renderers project cross-directory dependencies onto visible ancestor nodes. Clicking a file loads its immutable blob and parser results into the inspector.
4. The API reuses commit snapshots and blob content through an in-memory cache, or shares those results through Redis. Source is parsed as text and rendered as escaped syntax tokens.

See the [architecture notes](docs/architecture.md) for dependency resolution rules, settings, and sampling limits. See the [demo guide](docs/demo.md) for a recording shot list and screenshot instructions.

## Hosted preview

The GitHub Pages build uses the same explorer and fetches public commit and tree data directly from GitHub. It retrieves source at the selected commit and analyzes up to 24 files automatically in the browser with Tree-sitter WebAssembly. Opening an eligible file also analyzes that file. The preview uses GitHub’s anonymous request quota. The Docker build provides the FastAPI engine, optional token and Redis, and JavaScript and TypeScript workspace alias resolution.

To build or preview the GitHub Pages variant locally, set `VITE_HOSTED_PREVIEW=true`, run `npm run build` in `frontend/`, and serve the `frontend/dist/` directory. The [deployment workflow](.github/workflows/pages.yml) sets the correct base path and publishes from `main` with GitHub Actions. Enable **GitHub Actions** as the Pages source when using the workflow in a fork.

For Vercel, import the repository with `frontend` as the root directory. The build uses `/api/github-repository` to fetch and cache public directory trees for ten minutes. Add a read-only GitHub token as the sensitive, server-side `GITHUB_TOKEN` environment variable and redeploy to enable authenticated requests. The function also works anonymously. If it is unavailable or GitHub limits its requests, the browser tries GitHub directly. Source files still come from GitHub at the chosen commit, and the browser handles parsing.

The bundled example includes source from Click under its [BSD-3-Clause license](frontend/public/examples/click/LICENSE.txt). The export is reproducible from a local Click Git checkout with `uv run --locked python -m repoverse.export_example /path/to/click ../frontend/public/examples/click` from `backend/`.

## Share a view

Use **Copy link** in the explorer to share the current repository, folder, or file and its 3D or 2D view. A link opens the default branch snapshot available at the time it’s opened. If the linked path is unavailable, RepoVerse opens the repository root and shows a notice.

## Beginner mode

Turn on **Beginner mode** in the explorer toolbar to learn what the map shows. Open a file and use **Explain** to look up a code term, function, class, or import. You can also select a word or line in **Source** and choose **Explain selection**. When an explanation matches a detected definition or import, it can take you to the original line or linked file.

Explanations use a built-in glossary and the file’s static analysis. Coverage includes common programming terms and detected Python, JavaScript, and TypeScript definitions and imports.

## Checks

Run the commands from their respective directories.

```sh
# backend/
uv run --locked ruff check .
uv run --locked ruff format --check .
uv run --locked pytest
```

```sh
# frontend/
npm run lint
npm test
npm run build
```

The automated suite uses a mocked upstream and needs no GitHub token. A live smoke test uses a public repository URL via the application.

## Contributing and licensing

See [CONTRIBUTING.md](CONTRIBUTING.md). RepoVerse uses the [MIT license](LICENSE). Source displayed from public repositories is governed by each repository’s own terms.
