import { BookOpen, FileCode2, Search } from 'lucide-react'
import { useState } from 'react'
import type { FileAnalysis } from './api'
import { explainCode, starterTerms, type CodeQuestion } from './explain'

export function CodeExplainer({ analysis, language, question, onAsk, onJump, onPick }: {
  analysis: FileAnalysis | undefined
  language: string | null
  question: CodeQuestion | null
  onAsk: (question: CodeQuestion) => void
  onJump?: (line: number) => void
  onPick: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const lesson = question && explainCode(question, analysis, language)
  const dependency = analysis?.imports.find(({ kind }) => kind === 'internal') ?? analysis?.imports[0]
  const definition = analysis?.symbols.find(({ kind }) => kind === 'function')
  const type = analysis?.symbols.find(({ kind }) => kind === 'class')
  const examples = [
    dependency && { text: dependency.specifier, line: dependency.line },
    definition && { text: definition.name, line: definition.line },
    type && { text: type.name, line: type.line },
  ].filter((item) => item !== undefined)

  return <div className="inspector-list code-explainer">
    <form className="explain-search" onSubmit={(event) => {
      event.preventDefault()
      if (query.trim()) onAsk({ text: query })
    }}>
      <label htmlFor="explain-query">Look up a code term</label>
      <div>
        <Search size={15} aria-hidden="true" />
        <input id="explain-query" value={query} maxLength={120}
          placeholder="Try import, class, or a name in this file"
          onChange={(event) => setQuery(event.target.value)} />
        <button disabled={!query.trim()}>Explain</button>
      </div>
    </form>
    <div className="explain-answer" aria-live="polite">
      {lesson ? <article className="lesson-card">
        <div className="lesson-heading">
          <BookOpen size={17} aria-hidden="true" />
          <h3>{lesson.title}</h3>
        </div>
        <dl>
          <div><dt>What it means</dt><dd>{lesson.meaning}</dd></div>
          <div><dt>How it works</dt><dd>{lesson.how}</dd></div>
        </dl>
        {((onJump && lesson.line !== undefined) || lesson.target) && <div className="lesson-actions">
          {onJump && lesson.line !== undefined && <button type="button" onClick={() => onJump(lesson.line!)}>
            <FileCode2 size={13} aria-hidden="true" /> Show line {lesson.line}
          </button>}
          {lesson.target && <button type="button" onClick={() => onPick(lesson.target!)}>Open dependency</button>}
        </div>}
      </article> : question ? <div className="lesson-empty">
        <h3>Choose a keyword or a detected name</h3>
        <p>There’s no explanation for <code>{question.text}</code>. Try a shorter selection, a common term below, or a name from this file.</p>
      </div> : <div className="lesson-empty">
        <h3>Read the source one piece at a time</h3>
        <p>Pick a term below, or select a word or line in Source and use Explain selection. RepoVerse uses a glossary and the definitions it detects in the file.</p>
      </div>}
    </div>
    {examples.length > 0 && <section className="explain-topics" aria-label="Examples from this file">
      <h3>Found in this file</h3>
      <div>{examples.map((item) => <button type="button" key={JSON.stringify(item)}
        onClick={() => onAsk(item)}>{item.text}</button>)}</div>
    </section>}
    <section className="explain-topics" aria-label="Common code terms">
      <h3>Common terms</h3>
      <div>{starterTerms.map((term) => <button type="button" key={term}
        onClick={() => onAsk({ text: term })}>{term}</button>)}</div>
    </section>
  </div>
}
