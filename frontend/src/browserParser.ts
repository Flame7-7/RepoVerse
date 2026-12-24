import { Language, Parser, type Node } from '@vscode/tree-sitter-wasm'
import runtime from '@vscode/tree-sitter-wasm/wasm/tree-sitter.wasm?url'
import javascript from '@vscode/tree-sitter-wasm/wasm/tree-sitter-javascript.wasm?url'
import python from '@vscode/tree-sitter-wasm/wasm/tree-sitter-python.wasm?url'
import tsx from '@vscode/tree-sitter-wasm/wasm/tree-sitter-tsx.wasm?url'
import typescript from '@vscode/tree-sitter-wasm/wasm/tree-sitter-typescript.wasm?url'
import type { FileAnalysis, GraphNode, Import, SymbolItem } from './api'

const grammars = { javascript, python, tsx, typescript }
const parsers = new Map<string, Promise<Parser>>()
let initialized: Promise<void> | undefined

function parserFor(grammar: keyof typeof grammars) {
  const existing = parsers.get(grammar)
  if (existing) return existing
  initialized ??= Parser.init({ locateFile: () => runtime }).catch((error: unknown) => {
    initialized = undefined
    throw error
  })
  const load = initialized.then(async () => {
    const language = await Language.load(grammars[grammar])
    const parser = new Parser()
    parser.setLanguage(language)
    return parser
  }).catch((error: unknown) => {
    parsers.delete(grammar)
    throw error
  })
  parsers.set(grammar, load)
  return load
}

const nodeBuiltins = new Set((
  'assert async_hooks buffer child_process cluster console constants crypto dgram diagnostics_channel dns domain events '
  + 'fs http http2 https inspector module net os path perf_hooks process punycode querystring readline repl stream '
  + 'string_decoder sys timers tls trace_events tty url util v8 vm wasi worker_threads zlib'
).split(' '))
const pythonBuiltins = new Set((
  '__future__ argparse array ast asyncio base64 binascii bisect builtins bz2 calendar cmath collections concurrent '
  + 'contextlib contextvars copy csv ctypes dataclasses datetime decimal difflib dis email enum errno faulthandler '
  + 'fnmatch fractions functools gc getopt getpass gettext glob gzip hashlib heapq hmac html http importlib inspect io '
  + 'ipaddress itertools json keyword linecache locale logging lzma marshal math mimetypes multiprocessing numbers '
  + 'operator os pathlib pdb pickle pkgutil platform pprint queue random re secrets selectors shlex shutil signal '
  + 'socket sqlite3 ssl stat statistics string struct subprocess sys sysconfig tarfile tempfile textwrap threading '
  + 'time timeit tokenize tomllib traceback types typing unicodedata unittest urllib uuid warnings weakref xml zipfile zoneinfo '
  + 'abc atexit code codecs configparser copyreg doctest filecmp fileinput graphlib imaplib lib2to3 ntpath posixpath '
  + 'profile pstats py_compile pydoc reprlib runpy sched site smtpd smtplib socketserver stringprep termios tracemalloc '
  + 'turtle venv wave webbrowser wsgiref xmlrpc zipapp zipimport'
).split(' '))
const moduleExtensions = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json', '.d.ts']
const limit = 350

function normalizePath(base: string[], specifier: string) {
  const parts = [...base]
  for (const part of specifier.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!parts.length) return null
      parts.pop()
    } else parts.push(part)
  }
  return parts.join('/')
}

function resolved(specifier: string, line: number, kind: Import['kind'], target: string | null = null,
  packageName: string | null = null): Import {
  return { specifier, kind, target, package: packageName, line }
}

function pythonPath(stem: string, paths: ReadonlySet<string>) {
  return [`${stem}.py`, `${stem}.pyi`, `${stem}/__init__.py`, `${stem}/__init__.pyi`].find((path) => paths.has(path))
}

function resolvePython(module: string, name: string, path: string, paths: ReadonlySet<string>, line: number) {
  const prefix = /^\.+/.exec(module)?.[0].length ?? 0
  const specifier = name ? `${module}${module.endsWith('.') ? '' : '.'}${name}` : module
  const stem = module.slice(prefix).replaceAll('.', '/')
  const member = name && name !== '*' ? name.replaceAll('.', '/') : ''
  if (prefix) {
    const home = path.split('/').slice(0, -1)
    if (prefix > home.length) return resolved(specifier, line, 'unresolved')
    const base = [...home.slice(0, home.length - prefix + 1), stem].filter(Boolean).join('/')
    const target = (member && pythonPath(`${base}/${member}`, paths)) || pythonPath(base, paths)
    return target ? resolved(specifier, line, 'internal', target) : resolved(specifier, line, 'unresolved')
  }
  for (const root of ['', 'src/']) {
    const target = (member && pythonPath(`${root}${stem}/${member}`, paths)) || pythonPath(`${root}${stem}`, paths)
    if (target) return resolved(specifier, line, 'internal', target)
  }
  const packageName = module.split('.')[0]
  return pythonBuiltins.has(packageName)
    ? resolved(specifier, line, 'standard') : resolved(specifier, line, 'external', null, packageName)
}

function resolveJavaScript(specifier: string, path: string, paths: ReadonlySet<string>, line: number) {
  if (specifier.startsWith('.')) {
    const base = normalizePath(path.split('/').slice(0, -1), specifier)
    if (base !== null) {
      const withoutSuffix = base.replace(/\.(js|jsx|mjs|cjs)$/, '')
      const extensions = base.endsWith('.mjs') ? ['.mts'] : base.endsWith('.cjs') ? ['.cts'] : ['.ts', '.tsx']
      const candidates = [base, ...extensions.map((suffix) => withoutSuffix + suffix),
        ...moduleExtensions.flatMap((suffix) => [base + suffix, `${base}/index${suffix}`])]
      const target = candidates.find((candidate) => paths.has(candidate))
      if (target) return resolved(specifier, line, 'internal', target)
    }
    return resolved(specifier, line, 'unresolved')
  }
  if (specifier.startsWith('node:') || nodeBuiltins.has(specifier.split('/')[0])) return resolved(specifier, line, 'standard')
  if (!/^(?:@[\w.-]+\/)?[\w-]/.test(specifier) || /[:\\]/.test(specifier)) return resolved(specifier, line, 'unresolved')
  const packageName = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')
  return resolved(specifier, line, 'external', null, packageName)
}

function importRecords(node: Node, file: GraphNode, paths: ReadonlySet<string>) {
  const line = node.startPosition.row + 1
  if (file.language === 'Python') {
    if (!['import_statement', 'import_from_statement', 'future_import_statement'].includes(node.type)) return []
    const module = node.childForFieldName('module_name')?.text ?? ''
    const names = node.childrenForFieldName('name').filter((name) => name !== null)
    if (!names.length && module) return [resolvePython(module, '*', file.path, paths, line)]
    return names.map((item) => {
      const name = item.childForFieldName('name')?.text ?? item.text
      return resolvePython(module || (node.type === 'future_import_statement' ? '__future__' : name),
        module || node.type === 'future_import_statement' ? name : '', file.path, paths, line)
    })
  }
  let source: Node | null = null
  if (['import_statement', 'export_statement', 'import_require_clause'].includes(node.type)) {
    source = node.childForFieldName('source')
  } else if (node.type === 'call_expression' && ['require', 'import'].includes(node.childForFieldName('function')?.text ?? '')) {
    source = node.childForFieldName('arguments')?.firstNamedChild ?? null
  }
  return source?.type === 'string' && source.namedChildCount === 1 && source.firstNamedChild?.type === 'string_fragment'
    ? [resolveJavaScript(source.firstNamedChild.text, file.path, paths, line)] : []
}

const functions = new Set(['function_definition', 'function_declaration', 'generator_function_declaration', 'method_definition'])
const classes = new Set(['class_definition', 'class_declaration', 'abstract_class_declaration'])

function definition(node: Node): SymbolItem | null {
  let kind: SymbolItem['kind'] | undefined
  if (functions.has(node.type)) kind = 'function'
  if (classes.has(node.type)) kind = 'class'
  if (node.type === 'variable_declarator') {
    const value = node.childForFieldName('value')?.type ?? ''
    if (['arrow_function', 'function_expression', 'generator_function'].includes(value)) kind = 'function'
    if (value === 'class') kind = 'class'
  }
  const name = kind && node.childForFieldName('name')
  return kind && name && !name.hasError && name.text ? { kind, name: name.text, line: node.startPosition.row + 1 } : null
}

export async function analyzeBrowserSource(file: GraphNode, source: string, paths: ReadonlySet<string>): Promise<FileAnalysis> {
  if (file.analysis !== 'pending') return { status: file.analysis, imports: [], symbols: [] }
  const grammar = file.language === 'Python' ? 'python'
    : file.language === 'JavaScript' ? 'javascript' : file.path.endsWith('.tsx') ? 'tsx' : 'typescript'
  const parser = await parserFor(grammar)
  const tree = parser.parse(source)
  if (!tree) return { status: 'unavailable', imports: [], symbols: [] }
  try {
    const imports: Import[] = []
    const symbols: SymbolItem[] = []
    const cursor = tree.walk()
    let remaining = 80_000
    try {
      do {
        if (--remaining === 0) break
        if (cursor.nodeIsNamed) {
          const node = cursor.currentNode
          imports.push(...importRecords(node, file, paths))
          const symbol = definition(node)
          if (symbol) symbols.push(symbol)
        }
        if (cursor.gotoFirstChild()) continue
        while (!cursor.gotoNextSibling() && cursor.gotoParent()) {
          if (cursor.currentDepth === 0) break
        }
      } while (cursor.currentDepth > 0)
    } finally { cursor.delete() }
    const partial = remaining === 0 || tree.rootNode.hasError || imports.length > limit || symbols.length > limit
    return { status: partial ? 'partial' : 'complete', imports: imports.slice(0, limit), symbols: symbols.slice(0, limit) }
  } finally { tree.delete() }
}
