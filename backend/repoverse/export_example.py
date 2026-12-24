"""Export the pinned Click example from a local Git object database."""

import argparse
import json
import subprocess
from pathlib import Path
from urllib.parse import quote

from pydantic import BaseModel

from .config import Settings
from .graph import build_snapshot
from .models import Analysis, Edge, FileAnalysis, FileSource, Repository, Warning
from .resolution import Resolver
from .service import RepositoryService

CLICK_REVISION = "934813e4d421071a1b3db3973c02fe2721359a6e"  # Click 8.1.8


def write_json(path: Path, value: object):
    def encode(item: object):
        if isinstance(item, BaseModel):
            return item.model_dump(mode="json")
        raise TypeError(type(item).__name__)

    path.write_text(
        json.dumps(value, default=encode, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )


def export_example(checkout: Path, output: Path):
    def git(*args: str) -> bytes:
        return subprocess.check_output(["git", "-C", str(checkout), *args])

    entries = []
    for line in git("ls-tree", "-rlz", CLICK_REVISION).split(b"\0"):
        if not line:
            continue
        info, path = line.decode("utf-8").split("\t", 1)
        mode, kind, sha, size = info.split()
        if kind == "blob" and size.isdecimal():
            entries.append(dict(mode=mode, type=kind, sha=sha, size=int(size), path=path))

    repository = Repository(
        name="click",
        full_name="pallets/click",
        default_branch="main",
        revision=CLICK_REVISION,
        url="https://github.com/pallets/click",
    )
    snapshot = build_snapshot(repository, {"tree": entries}, Settings(_env_file=None))
    snapshot.graph.warnings.append(
        Warning(code="bundled_example", message="Bundled example from Click 8.1.8.")
    )
    resolver = Resolver(set(snapshot.blobs), {})
    analysis = Analysis()
    sources = {}
    edges = set()
    packages = set()
    for node in snapshot.graph.nodes:
        if node.kind != "file" or node.analysis == "too_large":
            continue
        raw = git("cat-file", "blob", snapshot.blobs[node.path])
        try:
            source = (
                raw.decode("utf-16")
                if raw.startswith((b"\xff\xfe", b"\xfe\xff"))
                else raw.decode("utf-8-sig")
            )
        except UnicodeError:
            continue
        if "\x00" in source:
            continue
        details = FileAnalysis(status=node.analysis)
        if node.analysis == "pending":
            details = RepositoryService.analyze_file(node, source, resolver)
            analysis.files[node.path] = details
            for item in details.imports:
                if item.target is not None and item.target != node.path:
                    edges.add((node.path, item.target))
                if item.package:
                    packages.add(item.package)
        sources[node.path] = FileSource(
            path=node.path,
            source=source,
            url=f"{repository.url}/blob/{CLICK_REVISION}/{quote(node.path, safe='/')}",
            analysis=details,
        )

    analysis.edges = [Edge(source=source, target=target) for source, target in sorted(edges)]
    analysis.external_packages = sorted(packages)
    output.mkdir(parents=True, exist_ok=True)
    write_json(output / "graph.json", snapshot.graph)
    write_json(output / "analysis.json", analysis)
    write_json(output / "sources.json", sources)
    (output / "LICENSE.txt").write_bytes(git("show", f"{CLICK_REVISION}:LICENSE.txt"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path)
    parser.add_argument("output", type=Path)
    options = parser.parse_args()
    export_example(options.checkout, options.output)
