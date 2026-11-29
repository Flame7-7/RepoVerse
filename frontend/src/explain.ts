import type { FileAnalysis, Import, SymbolItem } from './api'

export interface CodeQuestion {
  text: string
  line?: number
}

interface Lesson {
  title: string
  meaning: string
  how: string
  line?: number
  target?: string
}

const lessons = {
  import: {
    title: 'Import',
    meaning: 'An import lets this file use code defined somewhere else.',
    how: 'The language finds the named module and makes it, or a name from it, available in this file. A module can be a nearby file, part of the standard library, or an installed package.',
  },
  function: {
    title: 'Function',
    meaning: 'A function is a reusable group of instructions.',
    how: 'Defining a function gives those instructions a name or a value you can call later. A call can pass values into its parameters and get a result back.',
  },
  class: {
    title: 'Class',
    meaning: 'A class describes a kind of object, including the data it holds and operations it can perform.',
    how: 'Code can create individual objects from a class. Each object can hold its own values while using the methods defined on the class.',
  },
  variable: {
    title: 'Variable',
    meaning: 'A variable is a name that refers to a value.',
    how: 'An assignment gives a name a value. Later expressions can use the name to read that value. JavaScript and TypeScript use const and let to declare names.',
  },
  return: {
    title: 'Return',
    meaning: 'A return statement finishes the current function call.',
    how: 'When the function reaches return, it stops running its body and hands the returned value back to the caller.',
  },
  parameter: {
    title: 'Parameters and arguments',
    meaning: 'Parameters are the names for a function’s inputs. Arguments are the values passed in a call.',
    how: 'If greet has a parameter named name, a call such as greet("Ada") gives name the value "Ada" for that call.',
  },
  collection: {
    title: 'List or array',
    meaning: 'A list or array keeps values in an order.',
    how: 'In Python, JavaScript, and TypeScript, positions start at zero. If names contains ["Ada", "Lin"], names[0] reads "Ada".',
  },
  output: {
    title: 'Print or log a value',
    meaning: 'Python’s print and JavaScript’s console.log show a value while the program runs.',
    how: 'Place a value inside the parentheses to send it to the program’s output or console. For example, print("Hello") displays Hello.',
  },
  condition: {
    title: 'Condition',
    meaning: 'A condition lets code choose between different actions.',
    how: 'An if statement tests an expression. It runs its body when the test passes. An else branch runs when the earlier test fails.',
  },
  loop: {
    title: 'Loop',
    meaning: 'A loop repeats a group of instructions.',
    how: 'A for loop often works through a collection one item at a time. A while loop repeats while its condition is true.',
  },
  async: {
    title: 'Async and await',
    meaning: 'Async code can wait for an operation such as a network request.',
    how: 'Await pauses the current async function until the operation produces a result. The runtime can work on other tasks during that wait.',
  },
  exception: {
    title: 'Error handling',
    meaning: 'Error handling gives code a way to respond when an operation fails.',
    how: 'Code inside try can raise or throw an error. A matching except block in Python or catch block in JavaScript or TypeScript handles it.',
  },
  type: {
    title: 'Type',
    meaning: 'A type describes what kinds of values a name or expression can hold.',
    how: 'A type checker uses declarations and annotations to check how code uses a value. In TypeScript, most type declarations disappear when the code is compiled to JavaScript.',
  },
  interface: {
    title: 'Interface',
    meaning: 'In TypeScript, an interface describes which properties and methods a value should have.',
    how: 'The type checker compares a value’s shape to the interface. The interface is used for checking and is erased from the compiled JavaScript.',
  },
  comment: {
    title: 'Comment',
    meaning: 'A comment is a note for people reading the source.',
    how: 'A comment does not run as a program instruction. It can explain a decision, document a limitation, or point to related code.',
  },
} satisfies Record<string, Lesson>

type Topic = keyof typeof lessons

const glossary = new Map<string, Topic>([
  ['import', 'import'], ['imports', 'import'], ['from', 'import'], ['require', 'import'],
  ['dependency', 'import'], ['def', 'function'], ['function', 'function'], ['lambda', 'function'],
  ['arrow function', 'function'], ['=>', 'function'], ['class', 'class'],
  ['variable', 'variable'], ['const', 'variable'], ['let', 'variable'], ['var', 'variable'],
  ['parameter', 'parameter'], ['parameters', 'parameter'], ['argument', 'parameter'], ['arguments', 'parameter'],
  ['list', 'collection'], ['array', 'collection'], ['print', 'output'], ['console.log', 'output'],
  ['return', 'return'], ['if', 'condition'], ['elif', 'condition'], ['else', 'condition'],
  ['condition', 'condition'], ['for', 'loop'], ['while', 'loop'], ['loop', 'loop'],
  ['async', 'async'], ['await', 'async'], ['async and await', 'async'],
  ['try', 'exception'], ['except', 'exception'], ['catch', 'exception'], ['throw', 'exception'],
  ['raise', 'exception'], ['type', 'type'], ['interface', 'interface'], ['comment', 'comment'],
])

export const starterTerms = ['import', 'function', 'class', 'return', 'async']

function explainImport(item: Import): Lesson {
  const details = {
    internal: `The analyzer linked it to ${item.target}. Open that file to see where the imported code is defined.`,
    external: `It comes from the ${item.package ?? item.specifier} package, outside this repository. The project’s environment supplies it.`,
    standard: 'It comes from modules shipped with the language or its runtime.',
    unresolved: 'The analyzer could not match it to a file here. Read the original statement to see the path or name the code requests.',
  }
  return {
    title: item.specifier,
    meaning: 'This import lets the file refer to another module or to a name it provides.',
    how: details[item.kind],
    line: item.line,
    target: item.target ?? undefined,
  }
}

function explainSymbol(item: SymbolItem): Lesson {
  return {
    ...lessons[item.kind],
    title: `${item.name} · ${item.kind}`,
    line: item.line,
  }
}

export function explainCode(
  question: CodeQuestion,
  analysis: FileAnalysis | undefined,
  language: string | null,
): Lesson | undefined {
  const text = question.text.trim().split(/\r?\n/, 1)[0].trim()
  if (!text) return undefined

  const name = text.replace(/^(['"`])(.*)\1$/, '$2')
  const symbolName = name.replace(/\(\)$/, '')
  const imports = analysis?.imports ?? []
  const symbols = analysis?.symbols ?? []
  const matchingImport = imports.find((item) => item.specifier === name && item.line === question.line)
    ?? imports.find((item) => item.specifier === name)
  if (matchingImport) return explainImport(matchingImport)

  const matchingSymbol = symbols.find((item) => item.name === symbolName && item.line === question.line)
    ?? symbols.find((item) => item.name === symbolName)
  if (matchingSymbol) return explainSymbol(matchingSymbol)

  const topic = glossary.get(symbolName.toLowerCase())
  if (topic) return { ...lessons[topic], line: question.line }

  const supported = language === 'Python' || language === 'JavaScript' || language === 'TypeScript'
  if (!supported) return undefined

  const isComment = language === 'Python' ? text.startsWith('#') : /^(\/\/|\/\*)/.test(text)
  if (isComment) {
    return { ...lessons.comment, line: question.line }
  }

  const keyword = text.match(/^(?:export\s+(?:default\s+)?)?([a-z]+)\b/)?.[1]
  const declaration = symbols.find((item) => item.line === question.line)
  if (declaration && /^(async|function|def|class|const|let|var)$/.test(keyword ?? '')) {
    return explainSymbol(declaration)
  }

  const lineImports = imports.filter((item) => item.line === question.line)
  const importExpression = /^(?:import[\s(]|from\s|export\s+[{*].*?\bfrom\s|require\s*\()/.test(text)
    || (lineImports.length > 0 && /\b(?:require|import)\s*\(/.test(text))
  if (importExpression && lineImports.length === 1) {
    return explainImport(lineImports[0])
  }

  if (importExpression) return { ...lessons.import, line: question.line }
  const lineTopic = keyword && glossary.get(keyword)
  return lineTopic ? { ...lessons[lineTopic], line: question.line } : undefined
}
