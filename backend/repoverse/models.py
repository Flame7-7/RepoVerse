from typing import Literal

from pydantic import BaseModel, Field

Language = Literal[
    "Python",
    "TypeScript",
    "JavaScript",
    "JSON",
    "Markdown",
    "HTML",
    "CSS",
    "YAML",
    "TOML",
    "Shell",
    "Go",
    "Rust",
    "Java",
    "Ruby",
    "Other",
]
AnalysisStatus = Literal[
    "pending", "unsupported", "too_large", "complete", "partial", "unavailable"
]


class Repository(BaseModel):
    name: str
    full_name: str
    default_branch: str
    revision: str
    url: str


class GraphNode(BaseModel):
    id: str
    path: str
    name: str
    kind: Literal["repository", "directory", "file"]
    parent_id: str | None = None
    language: Language | None = None
    size: int = 0
    analysis: AnalysisStatus = "unsupported"


class Warning(BaseModel):
    code: str
    message: str


class Graph(BaseModel):
    repository: Repository
    nodes: list[GraphNode]
    warnings: list[Warning] = Field(default_factory=list)


class Symbol(BaseModel):
    name: str
    kind: Literal["function", "class"]
    line: int


class Import(BaseModel):
    specifier: str
    kind: Literal["internal", "external", "unresolved", "standard"]
    target: str | None = None
    package: str | None = None
    line: int


class FileAnalysis(BaseModel):
    status: AnalysisStatus
    imports: list[Import] = Field(default_factory=list)
    symbols: list[Symbol] = Field(default_factory=list)


class Edge(BaseModel):
    source: str
    target: str


class Analysis(BaseModel):
    files: dict[str, FileAnalysis] = Field(default_factory=dict)
    edges: list[Edge] = Field(default_factory=list)
    external_packages: list[str] = Field(default_factory=list)
    warnings: list[Warning] = Field(default_factory=list)


class FileSource(BaseModel):
    path: str
    source: str
    url: str
    analysis: FileAnalysis


class Snapshot(BaseModel):
    graph: Graph
    blobs: dict[str, str]
