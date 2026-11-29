import ast
from dataclasses import dataclass, field
from functools import lru_cache

import tree_sitter_javascript
import tree_sitter_typescript
from tree_sitter import Language, Node, Parser

from .models import Symbol


@dataclass
class Reference:
    specifier: str
    line: int
    base: str | None = None


@dataclass
class Parsed:
    references: list[Reference] = field(default_factory=list)
    symbols: list[Symbol] = field(default_factory=list)
    partial: bool = False


def parse_python(source: str) -> Parsed:
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError, RecursionError):
        return Parsed(partial=True)
    parsed = Parsed()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            parsed.references.extend(Reference(alias.name, node.lineno) for alias in node.names)
        elif isinstance(node, ast.ImportFrom):
            base = "." * node.level + (node.module or "")
            for alias in node.names:
                name = base + ("." if not base.endswith(".") else "") + alias.name
                parsed.references.append(Reference(name, node.lineno, base))
        elif isinstance(node, ast.ClassDef):
            parsed.symbols.append(Symbol(name=node.name, kind="class", line=node.lineno))
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            parsed.symbols.append(Symbol(name=node.name, kind="function", line=node.lineno))
    return parsed


@lru_cache(maxsize=3)
def grammar(key: str) -> Language:
    if key == "tsx":
        return Language(tree_sitter_typescript.language_tsx())
    if key == "ts":
        return Language(tree_sitter_typescript.language_typescript())
    return Language(tree_sitter_javascript.language())


def node_text(source: bytes, node: Node | None) -> str:
    return source[node.start_byte : node.end_byte].decode("utf-8") if node is not None else ""


NAMED_FUNCTIONS = {"function_declaration", "generator_function_declaration", "method_definition"}
NAMED_CLASSES = {"class_declaration", "abstract_class_declaration"}
ASSIGNED_FUNCTIONS = {"arrow_function", "function_expression", "generator_function"}


def parse_ecmascript(source: str, key: str) -> Parsed:
    encoded = source.encode("utf-8")
    root = Parser(grammar(key)).parse(encoded).root_node
    parsed = Parsed(partial=root.has_error)
    stack = [root]
    while stack:
        node = stack.pop()
        stack.extend(reversed(node.named_children))
        kind = node.type
        line = node.start_point.row + 1
        specifier = None
        if kind in {"import_statement", "export_statement", "import_require_clause"}:
            specifier = node.child_by_field_name("source")
        elif kind == "call_expression":
            function = node_text(encoded, node.child_by_field_name("function"))
            if function in {"import", "require", "require.resolve"}:
                arguments = node.child_by_field_name("arguments")
                if arguments is not None and arguments.named_child_count:
                    specifier = arguments.named_children[0]

        if specifier is not None and specifier.type in {"string", "template_string"}:
            literal = node_text(encoded, specifier)
            if len(literal) >= 2 and "\\" not in literal and "${" not in literal:
                parsed.references.append(Reference(literal[1:-1], line))

        if kind in NAMED_FUNCTIONS | NAMED_CLASSES:
            name = node_text(encoded, node.child_by_field_name("name"))
            if name:
                category = "class" if kind in NAMED_CLASSES else "function"
                parsed.symbols.append(Symbol(name=name, kind=category, line=line))
        elif kind == "variable_declarator":
            value = node.child_by_field_name("value")
            name_node = node.child_by_field_name("name")
            if value is not None and name_node is not None and name_node.type == "identifier":
                if value.type in ASSIGNED_FUNCTIONS | {"class"}:
                    category = "class" if value.type == "class" else "function"
                    parsed.symbols.append(
                        Symbol(name=node_text(encoded, name_node), kind=category, line=line)
                    )
    return parsed


def parse_source(path: str, language: str | None, source: str) -> Parsed:
    if language == "Python":
        parsed = parse_python(source)
    else:
        key = "tsx" if path.endswith(".tsx") else "ts" if language == "TypeScript" else "js"
        parsed = parse_ecmascript(source, key)
    parsed.references.sort(key=lambda item: item.line)
    parsed.symbols.sort(key=lambda item: item.line)
    return parsed
