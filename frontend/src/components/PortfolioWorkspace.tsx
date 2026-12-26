import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  CodeXml,
  Copy,
  Download,
  Eye,
  Folder,
  Globe,
  PanelRight,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react'
import { triggerZipDownload } from '../lib/downloadZip'
import type { PortfolioFile } from '../types/cora'

interface PortfolioWorkspaceProps {
  files: PortfolioFile[]
  candidateName: string
  isGenerating: boolean
  error: string | null
  onGenerate: () => void
}

type WorkspaceViewMode = 'code' | 'preview'

const FILE_BADGE_META: Record<
  string,
  { badge: string; badgeClass: string; label: string }
> = {
  html: {
    badge: 'HTML',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-700',
    label: 'HTML',
  },
  css: {
    badge: 'CSS',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    label: 'CSS',
  },
  javascript: {
    badge: 'JS',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    label: 'JavaScript',
  },
}

function getFileBadge(language: string) {
  const key = language.toLowerCase()
  if (key === 'js') return FILE_BADGE_META.javascript
  return (
    FILE_BADGE_META[key] ?? {
      badge: key.slice(0, 4).toUpperCase() || 'TXT',
      badgeClass: 'border-slate-200 bg-slate-50 text-slate-600',
      label: language || 'Text',
    }
  )
}

function buildPreviewSrcDoc(files: PortfolioFile[]): string {
  const htmlFile =
    files.find((f) => f.name.toLowerCase().endsWith('.html')) ?? null
  if (!htmlFile) return ''

  const cssFiles = files.filter((f) => f.name.toLowerCase().endsWith('.css'))
  const jsFiles = files.filter(
    (f) =>
      f.name.toLowerCase().endsWith('.js') ||
      f.name.toLowerCase().endsWith('.mjs'),
  )

  const combinedCss = cssFiles
    .map((f) => f.content)
    .join('\n\n')
    .replace(/<\/style/gi, '<\\/style')
  const combinedJs = jsFiles
    .map((f) => f.content)
    .join('\n\n')
    .replace(/<\/script/gi, '<\\/script')

  let doc = htmlFile.content

  // Remove external local stylesheet & script references so inline injection takes over cleanly
  doc = doc.replace(
    /<link\b[^>]*href=["'](?:\.\.\/|\.\/|\/)?styles?\.css(?:\?[^"']*)?["'][^>]*\/?>/gi,
    '',
  )
  doc = doc.replace(
    /<script\b[^>]*src=["'](?:\.\.\/|\.\/|\/)?script\.js(?:\?[^"']*)?["'][^>]*>\s*<\/script>/gi,
    '',
  )

  if (combinedCss.trim()) {
    const styleTag = `<style data-cora-portfolio="css">\n${combinedCss}\n</style>`
    if (/<\/head>/i.test(doc)) {
      doc = doc.replace(/<\/head>/i, `${styleTag}\n</head>`)
    } else if (/<body\b[^>]*>/i.test(doc)) {
      doc = doc.replace(/<body\b[^>]*>/i, (match) => `${styleTag}\n${match}`)
    } else {
      doc = `${styleTag}\n${doc}`
    }
  }

  if (combinedJs.trim()) {
    const scriptTag = `<script data-cora-portfolio="js">\n${combinedJs}\n</script>`
    if (/<\/body>/i.test(doc)) {
      doc = doc.replace(/<\/body>/i, `${scriptTag}\n</body>`)
    } else {
      doc = `${doc}\n${scriptTag}`
    }
  }

  return doc
}

function slugifyZipName(candidateName: string): string {
  const clean = candidateName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return clean ? `${clean}-portfolio.zip` : 'cora-portfolio.zip'
}

function highlightHtmlLine(line: string, lineKey: string): ReactNode[] {
  const tokens = line.split(
    /(<!--.*?-->|<\/?[a-zA-Z0-9-]+|\s+[a-zA-Z-:]+=(?:"[^"]*"|'[^']*')|"[^"]*"|'[^']*'|\/?>)/g,
  )
  return tokens.map((part, idx) => {
    if (!part) return null
    const key = `${lineKey}-${idx}`
    if (part.startsWith('<!--')) {
      return (
        <span key={key} className="text-slate-400 italic">
          {part}
        </span>
      )
    }
    if (/^<\/?[a-zA-Z0-9-]+$/.test(part)) {
      return (
        <span key={key} className="font-medium text-indigo-700">
          {part}
        </span>
      )
    }
    if (part === '>' || part === '/>') {
      return (
        <span key={key} className="text-indigo-500">
          {part}
        </span>
      )
    }
    const attrMatch = part.match(/^(\s+)([a-zA-Z-:]+)(=)(["'][\s\S]*["'])$/)
    if (attrMatch) {
      return (
        <span key={key}>
          {attrMatch[1]}
          <span className="text-sky-700">{attrMatch[2]}</span>
          <span className="text-slate-400">{attrMatch[3]}</span>
          <span className="text-emerald-700">{attrMatch[4]}</span>
        </span>
      )
    }
    if (
      (part.startsWith('"') && part.endsWith('"')) ||
      (part.startsWith("'") && part.endsWith("'"))
    ) {
      return (
        <span key={key} className="text-emerald-700">
          {part}
        </span>
      )
    }
    return <span key={key}>{part}</span>
  })
}

function highlightCssLine(line: string, lineKey: string): ReactNode[] {
  const trimmed = line.trim()
  if (trimmed.startsWith('/*') || trimmed.startsWith('*')) {
    return [
      <span key={`${lineKey}-c`} className="text-slate-400 italic">
        {line}
      </span>,
    ]
  }
  const propMatch = line.match(/^(\s*)(--?[a-zA-Z-]+)(\s*:\s*)(.+?)(;?)$/)
  if (propMatch && !trimmed.includes('{')) {
    return [
      <span key={`${lineKey}-0`}>{propMatch[1]}</span>,
      <span key={`${lineKey}-1`} className="text-sky-700">
        {propMatch[2]}
      </span>,
      <span key={`${lineKey}-2`} className="text-slate-400">
        {propMatch[3]}
      </span>,
      <span key={`${lineKey}-3`} className="text-emerald-700">
        {propMatch[4]}
      </span>,
      <span key={`${lineKey}-4`} className="text-slate-400">
        {propMatch[5]}
      </span>,
    ]
  }
  if (trimmed.includes('{') || trimmed === '}') {
    return [
      <span key={`${lineKey}-s`} className="font-medium text-indigo-700">
        {line}
      </span>,
    ]
  }
  return [<span key={`${lineKey}-p`}>{line}</span>]
}

const JS_KEYWORD_RE =
  /^(const|let|var|function|return|if|else|for|of|in|while|new|true|false|null|undefined|async|await|try|catch|class|export|import|from|default|document|window|console)$/

function highlightJsLine(line: string, lineKey: string): ReactNode[] {
  const trimmed = line.trim()
  if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
    return [
      <span key={`${lineKey}-c`} className="text-slate-400 italic">
        {line}
      </span>,
    ]
  }
  const tokens = line.split(
    /(\/\/.*$|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|`(?:\\.|[^`])*`|\b[a-zA-Z_$][a-zA-Z0-9_$]*\b|\b\d+(?:\.\d+)?\b)/g,
  )
  return tokens.map((part, idx) => {
    if (!part) return null
    const key = `${lineKey}-${idx}`
    if (part.startsWith('//')) {
      return (
        <span key={key} className="text-slate-400 italic">
          {part}
        </span>
      )
    }
    if (
      (part.startsWith('"') && part.endsWith('"')) ||
      (part.startsWith("'") && part.endsWith("'")) ||
      (part.startsWith('`') && part.endsWith('`'))
    ) {
      return (
        <span key={key} className="text-emerald-700">
          {part}
        </span>
      )
    }
    if (/^\d+(?:\.\d+)?$/.test(part)) {
      return (
        <span key={key} className="text-amber-700">
          {part}
        </span>
      )
    }
    if (JS_KEYWORD_RE.test(part)) {
      return (
        <span key={key} className="font-medium text-indigo-700">
          {part}
        </span>
      )
    }
    return <span key={key}>{part}</span>
  })
}

function highlightLine(
  line: string,
  language: string,
  lineIdx: number,
): ReactNode {
  const key = `ln-${lineIdx}`
  const lang = language.toLowerCase()
  if (lang === 'html') return highlightHtmlLine(line, key)
  if (lang === 'css') return highlightCssLine(line, key)
  if (lang === 'javascript' || lang === 'js') return highlightJsLine(line, key)
  return line
}

export function PortfolioWorkspace({
  files,
  candidateName,
  isGenerating,
  error,
  onGenerate,
}: PortfolioWorkspaceProps) {
  const [viewMode, setViewMode] = useState<WorkspaceViewMode>('preview')
  const [openTabNames, setOpenTabNames] = useState<string[]>(() =>
    files.map((f) => f.name),
  )
  const [activeFileName, setActiveFileName] = useState<string>(
    () => files[0]?.name ?? 'index.html',
  )
  const [explorerOpen, setExplorerOpen] = useState(false)
  const [copiedFile, setCopiedFile] = useState(false)
  const copyTimerRef = useRef<number | null>(null)
  const prevFilesCountRef = useRef(files.length)

  useEffect(() => {
    const validNames = new Set(files.map((f) => f.name))
    if (files.length > 0 && prevFilesCountRef.current === 0) {
      setOpenTabNames(files.map((f) => f.name))
      setActiveFileName(files[0].name)
    } else if (files.length === 0) {
      setOpenTabNames([])
      setActiveFileName('index.html')
    } else {
      setOpenTabNames((prev) => {
        const filtered = prev.filter((name) => validNames.has(name))
        return filtered.length > 0 ? filtered : files.map((f) => f.name)
      })
      setActiveFileName((prev) =>
        validNames.has(prev) ? prev : (files[0]?.name ?? 'index.html'),
      )
    }
    prevFilesCountRef.current = files.length
  }, [files])

  const openFiles = useMemo(() => {
    const byName = new Map(files.map((f) => [f.name, f]))
    return openTabNames
      .map((name) => byName.get(name))
      .filter((f): f is PortfolioFile => Boolean(f))
  }, [files, openTabNames])

  const activeFile = useMemo(() => {
    if (openFiles.length === 0) return null
    return openFiles.find((f) => f.name === activeFileName) ?? openFiles[0]
  }, [openFiles, activeFileName])

  const copyTargetFile = activeFile ?? files[0] ?? null
  const combinedHtml = useMemo(() => buildPreviewSrcDoc(files), [files])

  const codeLines = useMemo(() => {
    if (!activeFile) return []
    return activeFile.content.replace(/\r\n/g, '\n').split('\n')
  }, [activeFile])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  async function handleCopyActiveFile() {
    if (!copyTargetFile) return
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        return
      }
      await navigator.clipboard.writeText(copyTargetFile.content)
      setCopiedFile(true)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedFile(false)
        copyTimerRef.current = null
      }, 1500)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  function handleDownloadZip() {
    if (files.length === 0) return
    const zipName = slugifyZipName(candidateName)
    triggerZipDownload(
      zipName,
      files.map((f) => ({ name: f.name, content: f.content })),
    )
  }

  function handleSelectViewMode(nextMode: WorkspaceViewMode) {
    setViewMode(nextMode)
    setExplorerOpen(nextMode === 'code')
  }

  function handleOpenFileFromExplorer(name: string) {
    setOpenTabNames((prev) => (prev.includes(name) ? prev : [...prev, name]))
    setActiveFileName(name)
    setViewMode('code')
    setExplorerOpen(true)
  }

  function handleCloseTab(name: string) {
    setOpenTabNames((prev) => {
      const idx = prev.indexOf(name)
      if (idx === -1) return prev
      const next = prev.filter((item) => item !== name)
      if (activeFileName === name) {
        const fallback = next[Math.max(0, idx - 1)] ?? ''
        setActiveFileName(fallback)
      }
      return next
    })
  }

  const hasFiles = files.length > 0

  return (
    <section
      aria-label="Portfolio Workspace"
      className="cora-workspace-in flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white"
    >
      {/* Thin VS Code–Style Top Toolbar */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 overflow-x-auto border-b border-slate-200 bg-[#FAF9F6] px-3 sm:px-4">
        <div className="flex shrink-0 items-center gap-2">
          <div
            role="tablist"
            aria-label="Portfolio view mode"
            className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'code'}
              onClick={() => handleSelectViewMode('code')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                viewMode === 'code'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <CodeXml className="size-3.5" aria-hidden="true" />
              <span>Code</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'preview'}
              onClick={() => handleSelectViewMode('preview')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                viewMode === 'preview'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Eye className="size-3.5" aria-hidden="true" />
              <span>Preview</span>
            </button>
          </div>

          {hasFiles && (
            <span className="hidden rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-slate-500 sm:inline-flex">
              {files.length} files
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {/* Show Regenerate only when files exist (no duplicate Generate button in empty state) */}
          {hasFiles && (
            <button
              type="button"
              disabled={isGenerating}
              onClick={onGenerate}
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-indigo-600 bg-[#4F46E5] px-2.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
            >
              {isGenerating ? (
                <>
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 animate-spin rounded-full border-[1.5px] border-white/40 border-t-white motion-reduce:animate-none"
                  />
                  <span>Generating…</span>
                </>
              ) : (
                <>
                  <RefreshCw className="size-3" aria-hidden="true" />
                  <span>Regenerate</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            disabled={!copyTargetFile}
            onClick={() => void handleCopyActiveFile()}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-300 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
          >
            {copiedFile ? (
              <>
                <Check className="size-3 text-[#10B981]" aria-hidden="true" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <Copy className="size-3 text-slate-400" aria-hidden="true" />
                <span>Copy File</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={!hasFiles}
            onClick={handleDownloadZip}
            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-300 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
          >
            <Download className="size-3 text-slate-400" aria-hidden="true" />
            <span>Download ZIP</span>
          </button>

          <button
            type="button"
            aria-pressed={explorerOpen}
            aria-label={explorerOpen ? 'Hide Explorer' : 'Show Explorer'}
            title={explorerOpen ? 'Hide Explorer' : 'Show Explorer'}
            onClick={() => setExplorerOpen((prev) => !prev)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
              explorerOpen
                ? 'border-slate-300 bg-slate-100 text-slate-900'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <PanelRight className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Explorer</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="shrink-0 border-b border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-700"
        >
          {error}
        </div>
      )}

      {/* Workspace Body: Center Main Viewer | Right Collapsible Explorer */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white md:flex-row">
        {/* Center Pane: Code Viewer (with Multi-File Tabs) or Live Preview */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-white">
          {!hasFiles ? (
            <div className="flex flex-1 flex-col items-center justify-center bg-white px-6 py-12 text-center">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-slate-200 bg-[#FAF9F6] text-slate-500">
                <Globe className="size-5" aria-hidden="true" />
              </div>
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                {isGenerating
                  ? 'Building your portfolio files…'
                  : 'Your portfolio workspace is ready'}
              </h3>
              <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
                {isGenerating
                  ? 'Writing responsive index.html, styles.css, and script.js with your selected style.'
                  : 'Generate a clean 3-file portfolio website from your resume, or fill in your details in Portfolio Chat.'}
              </p>
              {!isGenerating && (
                <button
                  type="button"
                  onClick={onGenerate}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-[#4F46E5] px-4 py-2 text-xs font-medium text-white transition-colors duration-150 hover:bg-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  <Sparkles className="size-3.5" aria-hidden="true" />
                  <span>Generate Portfolio</span>
                </button>
              )}
            </div>
          ) : viewMode === 'preview' ? (
            <div className="flex min-h-0 flex-1 flex-col bg-white">
              <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 text-[11px] text-slate-500">
                <span className="truncate font-mono">
                  Live Preview · index.html
                </span>
                <span className="rounded border border-emerald-200 bg-emerald-50/70 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                  Sandboxed
                </span>
              </div>
              <iframe
                title="Live portfolio preview"
                sandbox="allow-scripts"
                srcDoc={combinedHtml}
                className="min-h-0 w-full flex-1 border-0 bg-white"
              />
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-white">
              {/* VS Code–Style Open File Tabs Bar */}
              <div className="flex h-9 shrink-0 items-stretch justify-between border-b border-slate-200 bg-[#FAF9F6]">
                <div
                  role="tablist"
                  aria-label="Open portfolio files"
                  className="flex min-w-0 flex-1 items-stretch overflow-x-auto"
                >
                  {openFiles.map((file) => {
                    const isSelected = activeFile?.name === file.name
                    const meta = getFileBadge(file.language)
                    return (
                      <div
                        key={file.name}
                        className={`group flex shrink-0 items-center border-r border-slate-200 text-xs transition-colors duration-150 ${
                          isSelected
                            ? 'border-b-2 border-b-[#4F46E5] bg-white text-slate-900'
                            : 'bg-[#FAF9F6] text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={isSelected}
                          onClick={() => setActiveFileName(file.name)}
                          className="flex h-full items-center gap-1.5 py-1 pr-1 pl-3 font-mono text-[11px] font-medium focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                        >
                          <span
                            className={`inline-flex rounded border px-1 py-0 text-[9px] font-semibold ${meta.badgeClass}`}
                          >
                            {meta.badge}
                          </span>
                          <span>{file.name}</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Close ${file.name}`}
                          title={`Close ${file.name}`}
                          onClick={(event) => {
                            event.stopPropagation()
                            handleCloseTab(file.name)
                          }}
                          className="mr-1.5 rounded p-0.5 text-slate-400 opacity-70 transition-[color,opacity,background-color] duration-150 hover:bg-slate-200/70 hover:text-slate-800 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none"
                        >
                          <X className="size-3" aria-hidden="true" />
                        </button>
                      </div>
                    )
                  })}
                </div>

                {activeFile && (
                  <div className="hidden shrink-0 items-center px-3 font-mono text-[10px] text-slate-400 tabular-nums sm:flex">
                    {codeLines.length} lines ·{' '}
                    {getFileBadge(activeFile.language).label}
                  </div>
                )}
              </div>

              {activeFile ? (
                <div className="min-h-0 flex-1 overflow-auto overscroll-contain bg-white font-mono text-[12px] leading-6">
                  <table className="w-full border-collapse">
                    <tbody>
                      {codeLines.map((line, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80">
                          <td
                            aria-hidden="true"
                            className="w-12 shrink-0 select-none border-r border-slate-100 bg-[#FAF9F6]/50 px-3 text-right align-top text-[11px] text-slate-400 tabular-nums"
                          >
                            {idx + 1}
                          </td>
                          <td className="px-4 whitespace-pre text-slate-800">
                            {line.length > 0
                              ? highlightLine(line, activeFile.language, idx)
                              : ' '}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
                  <p className="text-xs font-medium text-slate-600">
                    No file open
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    Select a file from the Explorer on the right to inspect it.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Pane: Collapsible Explorer Sidebar (~200px on md+) */}
        <aside
          aria-label="Portfolio file explorer"
          aria-hidden={!explorerOpen}
          className={`cora-explorer-in shrink-0 flex-col overflow-hidden bg-[#FAF9F6]/60 transition-[width,opacity,border-color] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            explorerOpen
              ? 'flex border-t border-slate-200 md:w-[176px] md:border-t-0 md:border-l md:opacity-100'
              : 'hidden md:flex md:w-0 md:border-l-0 md:opacity-0 md:pointer-events-none'
          }`}
        >
          <div className="hidden h-9 shrink-0 items-center justify-between px-3 text-[10px] font-semibold tracking-wider text-slate-400 uppercase md:flex">
            <span>Explorer</span>
          </div>

          <div className="hidden items-center gap-1.5 px-3 pb-1.5 text-[11px] font-medium text-slate-600 md:flex">
            <Folder className="size-3.5 text-slate-400" aria-hidden="true" />
            <span>portfolio</span>
          </div>

          {hasFiles ? (
            <nav className="flex gap-1 overflow-x-auto px-2 py-2 md:flex-col md:overflow-y-auto md:px-2 md:py-1">
              {files.map((file) => {
                const isSelected =
                  viewMode === 'code' && activeFile?.name === file.name
                const isOpenTab = openTabNames.includes(file.name)
                const meta = getFileBadge(file.language)
                return (
                  <button
                    key={file.name}
                    type="button"
                    onClick={() => handleOpenFileFromExplorer(file.name)}
                    className={`flex shrink-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none md:w-full md:pl-3.5 ${
                      isSelected
                        ? 'bg-slate-200/75 font-medium text-slate-900'
                        : isOpenTab
                          ? 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                          : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <span
                      className={`inline-flex w-9 shrink-0 justify-center rounded border px-1 py-0.5 font-mono text-[9px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.badge}
                    </span>
                    <span className="truncate font-mono text-[11px]">
                      {file.name}
                    </span>
                  </button>
                )
              })}
            </nav>
          ) : (
            <p className="px-3 py-2 text-[11px] text-slate-400 md:pl-3.5">
              No files generated yet.
            </p>
          )}
        </aside>
      </div>
    </section>
  )
}
