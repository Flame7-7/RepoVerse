from repoverse.config import Settings
from repoverse.github import parse_repo_url
from repoverse.graph import build_snapshot
from repoverse.models import Repository
from repoverse.parsers import parse_source
from repoverse.resolution import Resolver
from repoverse.service import RepositoryService


def imports(path, language, source, files, configs=None):
    resolver = Resolver(set(files), configs or {})
    parsed = parse_source(path, language, source)
    return [resolver.resolve(path, language, reference) for reference in parsed.references], parsed


def test_python_src_layout_and_relative_imports():
    results, parsed = imports(
        "src/solar/sub/explorer.py",
        "Python",
        "from .. import physics\nfrom solar.physics import angle\nimport requests\n"
        "from . import missing\nclass Navigator:\n    async def travel(self): pass\n",
        ["src/solar/physics.py", "src/solar/__init__.py"],
    )
    assert [(item.kind, item.target, item.package) for item in results] == [
        ("internal", "src/solar/physics.py", None),
        ("internal", "src/solar/physics.py", None),
        ("external", None, "requests"),
        ("unresolved", None, None),
    ]
    assert [(item.kind, item.name, item.line) for item in parsed.symbols] == [
        ("class", "Navigator", 5),
        ("function", "travel", 6),
    ]


def test_typescript_alias_relative_reexport_and_dynamic_import():
    results, parsed = imports(
        "packages/ui/src/explorer.tsx",
        "TypeScript",
        """import type { Star } from "@/star";
export { fly } from "./flight.js";
import React from "react";
const next = () => import("./pilot");
export class Universe { orbit() {} }
const view = <div />;
""",
        ["packages/ui/src/star.ts", "packages/ui/src/flight.ts", "packages/ui/src/pilot/index.ts"],
        {
            "packages/ui/tsconfig.json": """{
            // JSONC commonly appears in tsconfig.
            "compilerOptions": {"baseUrl": ".", "paths": {"@/*": ["src/*"]},}, // Trailing comment.
        }"""
        },
    )
    assert [item.target for item in results] == [
        "packages/ui/src/star.ts",
        "packages/ui/src/flight.ts",
        None,
        "packages/ui/src/pilot/index.ts",
    ]
    assert results[2].package == "react"
    assert [symbol.name for symbol in parsed.symbols] == ["next", "Universe", "orbit"]
    assert not parsed.partial


def test_commonjs_partial_and_scoped_packages():
    results, parsed = imports(
        "index.js",
        "JavaScript",
        'const local = require("./local"); const pg = require("@org/package/client"); const bad = ;',
        ["local.js"],
    )
    assert [(item.kind, item.target, item.package) for item in results] == [
        ("internal", "local.js", None),
        ("external", None, "@org/package"),
    ]
    assert parsed.partial
    assert parse_source("x.py", "Python", "def invalid(").partial


def test_graph_filters_and_rolls_up_directory_sizes():
    files = [
        ("src/core.py", 15, "100644"),
        ("src/large.ts", 2_000, "100644"),
        ("examples/show.rs", 8, "100644"),
        ("node_modules/hidden.js", 7, "100644"),
        ("package-lock.json", 8, "100644"),
        ("image.png", 9, "100644"),
        ("pointer.py", 10, "120000"),
    ]
    ref = parse_repo_url("https://github.com/acme/orbits.git")
    tree = {
        "truncated": True,
        "tree": [
            {"path": path, "size": size, "mode": mode, "type": "blob", "sha": "e" * 40}
            for path, size, mode in files
        ],
    }
    snapshot = build_snapshot(
        Repository(
            name=ref.name, full_name=ref.slug, default_branch="main", revision="a" * 40, url=ref.url
        ),
        tree,
        Settings(max_source_bytes=1024),
    )
    nodes = {node.id: node for node in snapshot.graph.nodes}
    assert set(snapshot.blobs) == {"src/core.py", "src/large.ts", "examples/show.rs"}
    assert nodes["src"].size == 2015
    assert nodes[""].size == 2023
    assert nodes["src/core.py"].analysis == "pending"
    assert nodes["src/large.ts"].analysis == "too_large"
    assert nodes["examples/show.rs"].analysis == "unsupported"
    assert snapshot.graph.warnings[0].code == "github_tree_limit"
    assert [node.path for node in RepositoryService.analysis_order(list(nodes.values()))][
        -1
    ] == "examples/show.rs"
