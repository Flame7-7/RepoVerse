import { BookOpen, ChevronDown } from 'lucide-react'

export function BeginnerGuide({ view3D }: { view3D: boolean }) {
  return <details className="beginner-guide">
    <summary>
      <BookOpen size={15} aria-hidden="true" />
      <strong>How to read this map</strong>
      <span>Open a file and choose Explain for help with the code.</span>
      <ChevronDown className="beginner-chevron" size={15} aria-hidden="true" />
    </summary>
    <dl className="beginner-map">
      <div><dt>Repository</dt><dd>The project’s files and their version history. {view3D ? 'The central star starts at the repository.' : 'The leftmost node is the directory you’re viewing.'}</dd></div>
      <div><dt>Folder and file</dt><dd>A folder groups related files. Select one to look inside, or select a file to read its contents.</dd></div>
      <div><dt>Dependency</dt><dd>One file uses code from another. {view3D ? 'Glowing connections show these relationships.' : 'Arrows point from the code that uses an import toward where it comes from.'}</dd></div>
      <div><dt>Find your place</dt><dd>Search for a file by name. The path above the map shows the folders you’re in and lets you jump back.</dd></div>
    </dl>
  </details>
}
