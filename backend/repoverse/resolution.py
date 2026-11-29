import json
import posixpath
import re
import sys
from dataclasses import dataclass, field
from pathlib import PurePosixPath

from .models import Import
from .parsers import Reference

JS_EXTENSIONS = (".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".json", ".d.ts")
JSON_STRING = r'"(?:[^"\\]|\\.)*"'
JSONC_COMMENTS = re.compile(rf"{JSON_STRING}|//[^\n]*|/\*.*?\*/", re.DOTALL)
JSONC_TRAILING_COMMAS = re.compile(rf"{JSON_STRING}|,(?=\s*[}}\]])")
NODE_MODULES = {
    "assert",
    "async_hooks",
    "buffer",
    "child_process",
    "cluster",
    "console",
    "constants",
    "crypto",
    "dgram",
    "diagnostics_channel",
    "dns",
    "domain",
    "events",
    "fs",
    "http",
    "http2",
    "https",
    "inspector",
    "module",
    "net",
    "os",
    "path",
    "perf_hooks",
    "process",
    "punycode",
    "querystring",
    "readline",
    "repl",
    "stream",
    "string_decoder",
    "sys",
    "timers",
    "tls",
    "trace_events",
    "tty",
    "url",
    "util",
    "v8",
    "vm",
    "wasi",
    "worker_threads",
    "zlib",
}


def read_config(source: str) -> dict:
    def keep_strings(match: re.Match) -> str:
        return match[0] if match[0].startswith('"') else ""

    try:
        without_comments = JSONC_COMMENTS.sub(keep_strings, source.lstrip("\ufeff"))
        cleaned = JSONC_TRAILING_COMMAS.sub(keep_strings, without_comments)
        data = json.loads(cleaned)
    except (ValueError, RecursionError):
        return {}
    return data if isinstance(data, dict) else {}


@dataclass
class ModuleConfig:
    root: str
    base: str | None = None
    aliases: dict[str, list[str]] = field(default_factory=dict)


class Resolver:
    def __init__(self, paths: set[str], configs: dict[str, str]):
        self.paths = paths
        self.js_configs: dict[str, ModuleConfig] = {}
        self.packages: dict[str, str] = {}
        self.python_prefixes: set[tuple[str, str]] = set()
        for path in paths:
            if path.endswith((".py", ".pyi")):
                parts = path.split("/")
                for index in range(len(parts)):
                    self.python_prefixes.add(("/".join(parts[:index]), parts[index].split(".")[0]))
        for path, source in sorted(configs.items()):
            root, filename = posixpath.split(path)
            config = read_config(source)
            if filename == "package.json":
                name = config.get("name")
                entry = config.get("module") or config.get("main") or "index"
                if isinstance(name, str) and name and isinstance(entry, str):
                    self.packages[name] = posixpath.join(root, entry)
                continue
            if root in self.js_configs and filename == "jsconfig.json":
                continue
            options = config.get("compilerOptions")
            if not isinstance(options, dict):
                continue
            aliases = options.get("paths")
            base = options.get("baseUrl")
            self.js_configs[root] = ModuleConfig(
                root,
                posixpath.join(root, base) if isinstance(base, str) else None,
                {
                    key: [value for value in values[:10] if isinstance(value, str)]
                    for key, values in list(aliases.items())[:100]
                    if isinstance(values, list)
                }
                if isinstance(aliases, dict)
                else {},
            )

    def js_file(self, path: str) -> str | None:
        path = posixpath.normpath(path)
        suffix = PurePosixPath(path).suffix
        substitutions = {
            ".js": (".ts", ".tsx"),
            ".jsx": (".tsx",),
            ".mjs": (".mts",),
            ".cjs": (".cts",),
        }
        candidates = [path[: -len(suffix)] + ext for ext in substitutions.get(suffix, ())]
        candidates.append(path)
        candidates.extend(path + ext for ext in JS_EXTENSIONS)
        candidates.extend(posixpath.join(path, "index" + ext) for ext in JS_EXTENSIONS)
        return next((item for item in candidates if item in self.paths), None)

    def python_file(self, base: str, module: str) -> str | None:
        stem = posixpath.join(base, module.replace(".", "/")).rstrip("/")
        candidates = [f"{stem}/__init__.py", f"{stem}/__init__.pyi"] if stem else ["__init__.py"]
        if stem:
            candidates.extend([f"{stem}.py", f"{stem}.pyi"])
        return next((path for path in candidates if path in self.paths), None)

    def python(self, path: str, ref: Reference) -> tuple[str | None, bool, str]:
        module = ref.specifier
        relative = len(module) - len(module.lstrip("."))
        if relative:
            folders = path.split("/")[:-1]
            if relative > len(folders) + 1:
                return None, True, ""
            root = "/".join(folders[: len(folders) - relative + 1])
            names = [module[relative:]]
            if ref.base is not None:
                names.append(ref.base[relative:])
            return (
                next((hit for name in names if (hit := self.python_file(root, name))), None),
                True,
                "",
            )

        folders = path.split("/")[:-1]
        roots = ["/".join(folders[: i + 1]) for i, part in enumerate(folders) if part == "src"]
        roots.extend(["src", ""])
        package = module.split(".")[0]
        names = [module] + ([ref.base] if ref.base is not None else [])
        for name in names:
            for root in roots:
                target = self.python_file(root, name)
                if target:
                    return target, True, package
        return None, any((root, package) in self.python_prefixes for root in roots), package

    def javascript(self, path: str, module: str) -> tuple[str | None, bool, str]:
        if module in {".", ".."} or module.startswith(("./", "../", "/")):
            candidate = (
                module.lstrip("/")
                if module.startswith("/")
                else posixpath.join(posixpath.dirname(path), module)
            )
            return self.js_file(candidate), True, ""
        package = (
            "/".join(module.split("/")[:2]) if module.startswith("@") else module.split("/")[0]
        )
        if module.startswith("node:"):
            return None, False, module
        directory = posixpath.dirname(path)
        while directory not in self.js_configs and directory:
            directory = posixpath.dirname(directory)
        config = self.js_configs.get(directory)
        if config:
            for alias, paths in sorted(
                config.aliases.items(), key=lambda item: ("*" in item[0], -len(item[0]))
            ):
                wildcard = re.fullmatch(re.escape(alias).replace(r"\*", "(.*)", 1), module)
                if wildcard:
                    for mapped in paths:
                        tail = wildcard[1] if wildcard.groups() else ""
                        candidate = posixpath.join(
                            config.base or config.root,
                            mapped.replace("*", tail),
                        )
                        target = self.js_file(candidate)
                        if target:
                            return target, True, package
                    return None, True, package
            if config.base is not None:
                target = self.js_file(posixpath.join(config.base, module))
                if target:
                    return target, True, package
        if package in self.packages:
            entry = self.packages[package]
            if module == package:
                return self.js_file(entry), True, package
            candidate = posixpath.join(posixpath.dirname(entry), module[len(package) + 1 :])
            return self.js_file(candidate), True, package
        return None, module.startswith(("#", "@/")), package

    def resolve(self, path: str, language: str | None, ref: Reference) -> Import:
        target, local, package = (
            self.python(path, ref)
            if language == "Python"
            else self.javascript(
                path,
                ref.specifier,
            )
        )
        standard = (
            package in sys.stdlib_module_names
            if language == "Python"
            else package in NODE_MODULES or package.startswith("node:")
        )
        status = (
            "internal"
            if target is not None
            else "unresolved"
            if local
            else "standard"
            if standard
            else "external"
        )
        return Import(
            specifier=ref.specifier,
            line=ref.line,
            target=target,
            kind=status,
            package=package if status == "external" else None,
        )
