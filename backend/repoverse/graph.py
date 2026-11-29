from itertools import accumulate
from pathlib import PurePosixPath

from .config import Settings
from .github import is_sha
from .models import Graph, GraphNode, Language, Repository, Snapshot, Warning

SUPPORTED = {"Python", "JavaScript", "TypeScript"}
LANGUAGES: dict[str, Language] = {
    ".py": "Python",
    ".pyi": "Python",
    ".js": "JavaScript",
    ".jsx": "JavaScript",
    ".mjs": "JavaScript",
    ".cjs": "JavaScript",
    ".ts": "TypeScript",
    ".tsx": "TypeScript",
    ".mts": "TypeScript",
    ".cts": "TypeScript",
    ".json": "JSON",
    ".jsonc": "JSON",
    ".md": "Markdown",
    ".mdx": "Markdown",
    ".rst": "Markdown",
    ".html": "HTML",
    ".css": "CSS",
    ".scss": "CSS",
    ".yml": "YAML",
    ".yaml": "YAML",
    ".toml": "TOML",
    ".sh": "Shell",
    ".go": "Go",
    ".rs": "Rust",
    ".java": "Java",
    ".rb": "Ruby",
}
IGNORED_DIRS = {
    ".git",
    "node_modules",
    "dist",
    "build",
    "coverage",
    "vendor",
    "__pycache__",
    "target",
    ".cache",
    ".venv",
    "venv",
    ".next",
    ".nuxt",
    ".turbo",
    ".pytest_cache",
    "generated",
}
IGNORED_FILES = {
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lock",
    "uv.lock",
    "poetry.lock",
    "pipfile.lock",
    "cargo.lock",
    "composer.lock",
    "gemfile.lock",
    "go.sum",
}
BINARY_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".avif",
    ".bmp",
    ".tif",
    ".tiff",
    ".pdf",
    ".svg",
    ".woff",
    ".woff2",
    ".ttf",
    ".otf",
    ".zip",
    ".gz",
    ".tar",
    ".bz2",
    ".xz",
    ".7z",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
    ".bin",
    ".pyc",
    ".pyo",
    ".class",
    ".jar",
    ".wasm",
    ".mp4",
    ".mp3",
    ".wav",
    ".webm",
    ".ogg",
    ".db",
    ".sqlite",
    ".pack",
    ".snap",
    ".map",
    ".pem",
    ".der",
    ".p12",
    ".onnx",
    ".parquet",
}


def graph_order(path: str) -> tuple:
    parts = path.split("/")
    secondary = {"test", "tests", "__tests__", "examples", "docs", "benchmark", "benchmarks"}
    return (
        2 if secondary.intersection(part.lower() for part in parts[:-1]) else 0,
        len(parts),
        path,
    )


def build_snapshot(repository: Repository, tree: dict, settings: Settings) -> Snapshot:
    root = GraphNode(id="", path="", name=repository.name, kind="repository")
    nodes: dict[str, GraphNode] = {"": root}
    blobs = {}
    warnings = []
    candidates = []
    depth_limited = False
    node_limited = False
    for entry in tree.get("tree", []):
        if entry.get("type") != "blob" or entry.get("mode") not in {"100644", "100755"}:
            continue
        path = entry.get("path", "")
        parts = path.split("/")
        if not path or any(part in {"", ".", ".."} for part in parts) or len(path) > 1000:
            continue
        if set(part.lower() for part in parts[:-1]) & IGNORED_DIRS:
            continue
        filename = parts[-1].lower()
        suffix = PurePosixPath(filename).suffix
        if (
            filename.startswith(".env")
            or filename in IGNORED_FILES
            or filename.endswith((".min.js", ".min.css", ".generated.ts", ".generated.js"))
            or suffix in BINARY_EXTENSIONS
        ):
            continue
        if len(parts) > settings.max_tree_depth:
            depth_limited = True
            continue
        sha, size = entry.get("sha"), entry.get("size")
        if is_sha(sha) and isinstance(size, int) and size >= 0:
            candidates.append((path, parts, suffix, sha, size))

    for path, parts, suffix, sha, size in sorted(candidates, key=lambda item: graph_order(item[0]))[
        : settings.max_files
    ]:
        ancestors = list(accumulate(parts[:-1], lambda parent, part: f"{parent}/{part}"))
        missing = sum(1 for directory in ancestors if directory not in nodes)
        if len(nodes) + missing + 1 > settings.max_files * 3 + 1:
            node_limited = True
            continue
        parent = ""
        for directory, part in zip(ancestors, parts[:-1], strict=True):
            if directory not in nodes:
                nodes[directory] = GraphNode(
                    id=directory,
                    path=directory,
                    name=part,
                    kind="directory",
                    parent_id=parent,
                )
            parent = directory
        language = LANGUAGES.get(suffix, "Other")
        status = "unsupported"
        if size > settings.max_source_bytes:
            status = "too_large"
        elif language in SUPPORTED:
            status = "pending"
        nodes[path] = GraphNode(
            id=path,
            path=path,
            name=parts[-1],
            kind="file",
            parent_id=parent,
            language=language,
            size=size,
            analysis=status,
        )
        blobs[path] = sha

    # Nodes enter the dictionary after their ancestors, so a reverse pass can roll up size.
    for node in reversed(list(nodes.values())):
        if node.parent_id is not None:
            nodes[node.parent_id].size += node.size

    if tree.get("truncated"):
        warnings.append(
            Warning(code="github_tree_limit", message="GitHub returned a partial file tree.")
        )
    if len(candidates) > settings.max_files:
        warnings.append(
            Warning(code="file_limit", message=f"Showing up to {settings.max_files:,} files.")
        )
    if depth_limited:
        warnings.append(
            Warning(code="depth_limit", message="Very deeply nested files were skipped.")
        )
    if node_limited:
        warnings.append(
            Warning(
                code="node_limit",
                message="The combined file and directory count reached its limit.",
            )
        )
    return Snapshot(
        graph=Graph(repository=repository, nodes=list(nodes.values()), warnings=warnings),
        blobs=blobs,
    )
