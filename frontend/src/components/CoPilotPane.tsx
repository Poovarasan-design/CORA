import {
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  ArrowLeft,
  ArrowUp,
  Check,
  ClipboardPaste,
  Compass,
  Copy,
  FileText,
  FileUp,
  Image,
  Kanban,
  Layers,
  Menu,
  Pencil,
  Plus,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react'
import type {
  CareerRoadmapData,
  ChatMessage,
  ToolkitToolId,
} from '../types/cora'
import {
  CareerRoadmapCard,
  serializeRoadmapPlainText,
} from './CareerRoadmapCard'
import { CoraLogo } from './CoraLogo'

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

interface ToolkitItemConfig {
  id: ToolkitToolId | 'job_tracker'
  label: string
  description: string
  icon: typeof FileText
  active: boolean
  placeholder?: string
}

const TOOLKIT_ITEMS: readonly ToolkitItemConfig[] = [
  {
    id: 'cover_letter',
    label: 'Cover Letter',
    description: 'Tailored letter from your resume & JD',
    icon: FileText,
    active: true,
    placeholder: 'Paste the job description or role/company details...',
  },
  {
    id: 'linkedin_optimizer',
    label: 'LinkedIn Optimizer',
    description: 'Headline, About & keywords',
    icon: UserCheck,
    active: true,
    placeholder:
      'Optimize from your resume, attach a LinkedIn screenshot (+), or type your target role & skills...',
  },
  {
    id: 'career_roadmap',
    label: 'Career Roadmap',
    description: 'Skill gaps, learning path & projects',
    icon: Compass,
    active: true,
    placeholder: 'Tell me your target role and timeline (e.g., 2027 SDE fresher)...',
  },
  {
    id: 'job_tracker',
    label: 'Job Application Tracker',
    description: 'Track applications, stages & follow-ups',
    icon: Kanban,
    active: true,
  },
]

const TOOLKIT_ACTIVE_META: Record<
  ToolkitToolId,
  { label: string; icon: typeof FileText; placeholder: string }
> = {
  cover_letter: {
    label: 'Cover Letter',
    icon: FileText,
    placeholder: 'Paste the job description or role/company details...',
  },
  linkedin_optimizer: {
    label: 'LinkedIn Optimizer',
    icon: UserCheck,
    placeholder:
      'Optimize from your resume, attach a LinkedIn screenshot (+), or type your target role & skills...',
  },
  career_roadmap: {
    label: 'Career Roadmap',
    icon: Compass,
    placeholder: 'Tell me your target role and timeline (e.g., 2027 SDE fresher)...',
  },
}

type DraftingMode = 'upload' | 'jobs' | 'chat'

const STATUS_STEPS: Record<DraftingMode, readonly string[]> = {
  upload: [
    'Reading your document...',
    'Extracting experience & skills...',
    'Structuring your resume...',
  ],
  jobs: [
    'Checking your profile...',
    'Searching matching roles...',
    'Ranking best matches...',
  ],
  chat: [
    'Reading your message...',
    'Thinking through the best angle...',
    'Drafting response...',
  ],
}

const JOB_STATUS_RE = /\b(job|jobs|role|roles|hiring|openings?)\b/i

function resolveDraftingMode(
  draftingLabel: string,
  latestUserContent: string,
): DraftingMode {
  if (draftingLabel.toLowerCase().includes('parsing')) {
    return 'upload'
  }
  if (JOB_STATUS_RE.test(latestUserContent)) {
    return 'jobs'
  }
  return 'chat'
}

function renderInlineMarkdown(text: string, keyPrefix: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={`${keyPrefix}-b-${idx}`} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      )
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={`${keyPrefix}-c-${idx}`}
          className="rounded border border-slate-200 bg-slate-100 px-1 py-0.5 font-mono text-[12px] text-slate-800"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return part
  })
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

type MarkdownBlock = {
  kind: 'p' | 'ul' | 'ol' | 'h'
  level?: number
  items: string[]
}

function serializeBlocksPlainText(blocks: MarkdownBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.kind === 'ul') {
      parts.push(block.items.map((item) => `- ${stripInlineMarkdown(item)}`).join('\n'))
    } else if (block.kind === 'ol') {
      parts.push(
        block.items
          .map((item, idx) => `${idx + 1}. ${stripInlineMarkdown(item)}`)
          .join('\n'),
      )
    } else {
      parts.push(block.items.map((line) => stripInlineMarkdown(line)).join('\n'))
    }
  }
  return parts.join('\n\n').trim()
}

const FEEDBACK_ONLY_HEADINGS = new Set(['quick audit', 'visual tip'])
const PASTE_READY_LINKEDIN_HEADINGS = [
  'headline',
  'about section',
  'about',
  'experience / project highlights',
  'experience & project highlights',
  'top keywords',
  'searchable keywords',
]

function normalizeSectionHeading(heading: string): string {
  return stripInlineMarkdown(heading)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

function shouldShowSectionCopyButton(
  heading: string,
  isLinkedInResponse: boolean,
): boolean {
  const normalized = normalizeSectionHeading(heading)
  if (
    FEEDBACK_ONLY_HEADINGS.has(normalized) ||
    normalized.startsWith('quick audit') ||
    normalized.startsWith('visual tip')
  ) {
    return false
  }
  if (!isLinkedInResponse) return true
  return PASTE_READY_LINKEDIN_HEADINGS.some(
    (allowed) => normalized === allowed || normalized.startsWith(allowed),
  )
}

function AssistantMarkdown({
  content,
  enableSectionCopy = false,
  isLinkedInResponse = false,
}: {
  content: string
  enableSectionCopy?: boolean
  isLinkedInResponse?: boolean
}) {
  const [copiedSectionIdx, setCopiedSectionIdx] = useState<number | null>(null)
  const sectionCopyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (sectionCopyTimerRef.current !== null) {
        window.clearTimeout(sectionCopyTimerRef.current)
      }
    }
  }, [])

  async function handleCopySection(sectionIdx: number, text: string) {
    if (!text) return
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        return
      }
      await navigator.clipboard.writeText(text)
      setCopiedSectionIdx(sectionIdx)
      if (sectionCopyTimerRef.current !== null) {
        window.clearTimeout(sectionCopyTimerRef.current)
      }
      sectionCopyTimerRef.current = window.setTimeout(() => {
        setCopiedSectionIdx((prev) => (prev === sectionIdx ? null : prev))
        sectionCopyTimerRef.current = null
      }, 1500)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const blocks: MarkdownBlock[] = []

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/)
    if (headingMatch) {
      blocks.push({
        kind: 'h',
        level: headingMatch[1].length,
        items: [headingMatch[2]],
      })
      continue
    }
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/)
    if (bulletMatch) {
      const last = blocks[blocks.length - 1]
      if (last && last.kind === 'ul') {
        last.items.push(bulletMatch[1])
      } else {
        blocks.push({ kind: 'ul', items: [bulletMatch[1]] })
      }
      continue
    }
    const orderedMatch = trimmed.match(/^\d+\.\s+(.+)$/)
    if (orderedMatch) {
      const last = blocks[blocks.length - 1]
      if (last && last.kind === 'ol') {
        last.items.push(orderedMatch[1])
      } else {
        blocks.push({ kind: 'ol', items: [orderedMatch[1]] })
      }
      continue
    }
    if (/^[-*_]{3,}$/.test(trimmed)) {
      continue
    }
    const last = blocks[blocks.length - 1]
    if (last && last.kind === 'p') {
      last.items.push(trimmed)
    } else {
      blocks.push({ kind: 'p', items: [trimmed] })
    }
  }

  const sections: {
    heading: string | null
    headingLevel: number
    blocks: MarkdownBlock[]
  }[] = []

  for (const block of blocks) {
    if (block.kind === 'h') {
      sections.push({
        heading: block.items[0],
        headingLevel: block.level ?? 3,
        blocks: [],
      })
    } else if (sections.length > 0) {
      sections[sections.length - 1].blocks.push(block)
    } else {
      sections.push({ heading: null, headingLevel: 3, blocks: [block] })
    }
  }

  function renderBlock(block: MarkdownBlock, keyPrefix: string) {
    if (block.kind === 'ul') {
      return (
        <ul key={`${keyPrefix}-ul`} className="list-disc space-y-1 pl-4">
          {block.items.map((item, iIdx) => (
            <li key={`${keyPrefix}-li-${iIdx}`}>
              {renderInlineMarkdown(item, `${keyPrefix}-${iIdx}`)}
            </li>
          ))}
        </ul>
      )
    }
    if (block.kind === 'ol') {
      return (
        <ol key={`${keyPrefix}-ol`} className="list-decimal space-y-1 pl-4">
          {block.items.map((item, iIdx) => (
            <li key={`${keyPrefix}-oli-${iIdx}`}>
              {renderInlineMarkdown(item, `${keyPrefix}-o-${iIdx}`)}
            </li>
          ))}
        </ol>
      )
    }
    return (
      <p key={`${keyPrefix}-p`} className="whitespace-pre-line">
        {block.items.map((line, lIdx) => (
          <span key={`${keyPrefix}-l-${lIdx}`}>
            {lIdx > 0 ? '\n' : null}
            {renderInlineMarkdown(line, `${keyPrefix}-${lIdx}`)}
          </span>
        ))}
      </p>
    )
  }

  return (
    <div className="space-y-2 text-sm leading-relaxed text-slate-800">
      {sections.map((section, sIdx) => {
        const canCopySection =
          Boolean(section.heading) &&
          enableSectionCopy &&
          shouldShowSectionCopyButton(section.heading!, isLinkedInResponse)
        const plainSectionBody = canCopySection
          ? serializeBlocksPlainText(section.blocks)
          : ''
        const isSectionCopied = copiedSectionIdx === sIdx

        if (!section.heading) {
          return (
            <div key={`sec-${sIdx}`} className="space-y-1.5">
              {section.blocks.map((block, bIdx) =>
                renderBlock(block, `${sIdx}-${bIdx}`),
              )}
            </div>
          )
        }

        return (
          <div
            key={`sec-${sIdx}`}
            className={
              enableSectionCopy
                ? 'space-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/45 p-2.5'
                : 'space-y-1.5 pt-1'
            }
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                className={
                  section.headingLevel === 1
                    ? 'text-sm font-semibold text-slate-900'
                    : 'text-[13px] font-semibold tracking-tight text-slate-900'
                }
              >
                {renderInlineMarkdown(section.heading, `h-${sIdx}`)}
              </h3>

              {canCopySection && plainSectionBody && (
                <button
                  type="button"
                  onClick={() => void handleCopySection(sIdx, plainSectionBody)}
                  aria-label={
                    isSectionCopied
                      ? `Copied ${stripInlineMarkdown(section.heading)}`
                      : `Copy ${stripInlineMarkdown(section.heading)}`
                  }
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 transition-colors duration-150 hover:border-slate-300 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  {isSectionCopied ? (
                    <>
                      <Check
                        className="size-3 text-[#10B981]"
                        aria-hidden="true"
                      />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="size-3 text-slate-400" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {section.blocks.map((block, bIdx) =>
              renderBlock(block, `${sIdx}-${bIdx}`),
            )}
          </div>
        )
      })}
    </div>
  )
}

interface LiveStatusIndicatorProps {
  mode: DraftingMode
  customLabel?: string
}

function LiveStatusIndicator({ mode, customLabel }: LiveStatusIndicatorProps) {
  const steps = STATUS_STEPS[mode]
  const [stepIndex, setStepIndex] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setStepIndex((prev) => (prev < steps.length - 1 ? prev + 1 : prev))
    }, 1500)
    return () => window.clearInterval(timer)
  }, [steps.length])

  const label =
    customLabel && customLabel !== 'Drafting' ? customLabel : steps[stepIndex]

  return (
    <div
      className="relative flex h-6 items-center gap-3"
      role="status"
      aria-live="polite"
    >
      <div className="flex h-6 w-6 shrink-0 items-center justify-center">
        <CoraLogo size={22} />
      </div>
      <div className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden="true"
          className="h-3 w-3 shrink-0 animate-spin rounded-full border-[1.5px] border-slate-200 border-t-indigo-500 motion-reduce:animate-none"
        />
        <span
          key={label}
          className="cora-fade-in cora-status-shimmer truncate text-xs leading-5 font-medium whitespace-nowrap"
        >
          {label}
        </span>
      </div>
    </div>
  )
}

function isAllowedResumeFile(file: File): boolean {
  const lowerName = file.name.toLowerCase()
  const isPdf = lowerName.endsWith('.pdf') || file.type === 'application/pdf'
  const isImage =
    /\.(png|jpe?g|webp)$/i.test(lowerName) ||
    ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)
  return isPdf || isImage
}

function isImageFile(file: File): boolean {
  const lowerName = file.name.toLowerCase()
  return (
    /\.(png|jpe?g|webp)$/i.test(lowerName) || file.type.startsWith('image/')
  )
}

function validatePendingFile(
  file: File,
  activeTool: ToolkitToolId | null = null,
): string | null {
  if (!isAllowedResumeFile(file)) {
    return activeTool === 'linkedin_optimizer'
      ? 'Unsupported file type. Please select a PNG, JPG, JPEG, WebP screenshot, or PDF resume.'
      : 'Unsupported file type. Please select a PDF, PNG, JPG, JPEG, or WebP resume.'
  }
  if (file.size === 0) {
    return 'The selected file is empty. Please choose a valid file.'
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'That file exceeds the 5 MB upload limit. Please select a smaller PDF or image.'
  }
  return null
}

interface CoPilotPaneProps {
  messages: ChatMessage[]
  draftInput: string
  attachedFileName: string | null
  activeTool?: ToolkitToolId | null
  completedTasksByRoadmap?: Record<string, string[]>
  variant?: 'default' | 'portfolio'
  onBackToResume?: () => void
  portfolioOnboardingSlot?: ReactNode
  isMenuOpen: boolean
  isDrafting?: boolean
  draftingLabel?: string
  firstName?: string | null
  menuButtonRef?: RefObject<HTMLButtonElement | null>
  onOpenMenu: () => void
  onChangeDraft: (value: string) => void
  onChangeActiveTool?: (tool: ToolkitToolId | null) => void
  onOpenJobTracker?: () => void
  onToggleRoadmapTask?: (
    roadmapId: string,
    taskId: string,
    roadmap: CareerRoadmapData,
  ) => void
  onSendMessage: (overrideText?: string) => void
  onEditMessage?: (messageId: string, nextContent: string) => void
  onAttachPdf: (
    file: File,
    userMessage?: string,
    activeTool?: ToolkitToolId | null,
  ) => void
  onRemovePdf: () => void
  onPasteResumeText: (rawText: string) => void
  onLoadSampleProfile: () => void
}

export function CoPilotPane({
  messages,
  draftInput,
  attachedFileName,
  activeTool = null,
  completedTasksByRoadmap = {},
  variant = 'default',
  onBackToResume,
  portfolioOnboardingSlot,
  isMenuOpen,
  isDrafting = false,
  draftingLabel = 'Drafting',
  firstName = null,
  menuButtonRef,
  onOpenMenu,
  onChangeDraft,
  onChangeActiveTool,
  onOpenJobTracker,
  onToggleRoadmapTask,
  onSendMessage,
  onEditMessage,
  onAttachPdf,
  onRemovePdf,
  onPasteResumeText,
  onLoadSampleProfile,
}: CoPilotPaneProps) {
  const [plusMenuOpen, setPlusMenuOpen] = useState(false)
  const [toolkitMenuOpen, setToolkitMenuOpen] = useState(false)
  const [pasteModalOpen, setPasteModalOpen] = useState(false)
  const [pastedText, setPastedText] = useState('')
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null)
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null)
  const [editingDraft, setEditingDraft] = useState('')
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 639.98px)').matches
      : false,
  )

  const plusButtonRef = useRef<HTMLButtonElement>(null)
  const plusMenuRef = useRef<HTMLDivElement>(null)
  const toolkitButtonRef = useRef<HTMLButtonElement>(null)
  const toolkitMenuRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const editTextareaRef = useRef<HTMLTextAreaElement>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const pasteTextareaRef = useRef<HTMLTextAreaElement>(null)
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const copyTimerRef = useRef<number | null>(null)
  const isNearBottomRef = useRef(true)

  const hasUserTurn = messages.some((msg) => msg.role === 'user')
  const showHeroWelcome = !hasUserTurn && !isDrafting
  const visibleMessages = messages.filter((msg) => msg.id !== 'welcome-greeting')

  const latestAssistantIndex = (() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].role === 'assistant') return i
    }
    return -1
  })()

  const latestUserContent = (() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].role === 'user') return visibleMessages[i].content
    }
    return ''
  })()

  const draftingMode = resolveDraftingMode(draftingLabel, latestUserContent)

  function handleThreadScroll() {
    const container = scrollContainerRef.current
    if (!container) return
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight
    isNearBottomRef.current = distanceFromBottom <= 120
  }

  useEffect(() => {
    if (!hasUserTurn && !isDrafting) {
      isNearBottomRef.current = true
      return
    }
    const container = scrollContainerRef.current
    if (container && isNearBottomRef.current) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth',
      })
    }
  }, [hasUserTurn, visibleMessages.length, isDrafting])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia('(max-width: 639.98px)')
    const handleChange = (event: MediaQueryListEvent) => {
      setIsCompactViewport(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    if (!draftInput) {
      el.style.height = ''
      return
    }
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`
  }, [draftInput])

  useEffect(() => {
    if (!pendingFile || !isImageFile(pendingFile)) {
      setPendingPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(pendingFile)
    setPendingPreviewUrl(url)
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [pendingFile])

  useEffect(() => {
    if (!plusMenuOpen && !toolkitMenuOpen) return

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node
      if (
        plusMenuOpen &&
        !plusMenuRef.current?.contains(target) &&
        !plusButtonRef.current?.contains(target)
      ) {
        setPlusMenuOpen(false)
      }
      if (
        toolkitMenuOpen &&
        !toolkitMenuRef.current?.contains(target) &&
        !toolkitButtonRef.current?.contains(target)
      ) {
        setToolkitMenuOpen(false)
      }
    }

    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (toolkitMenuOpen) {
        setToolkitMenuOpen(false)
        requestAnimationFrame(() => toolkitButtonRef.current?.focus())
      } else if (plusMenuOpen) {
        setPlusMenuOpen(false)
        requestAnimationFrame(() => plusButtonRef.current?.focus())
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [plusMenuOpen, toolkitMenuOpen])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return

    if (pasteModalOpen && !dialog.open) {
      dialog.showModal()
      requestAnimationFrame(() => pasteTextareaRef.current?.focus())
    } else if (!pasteModalOpen && dialog.open) {
      dialog.close()
    }
  }, [pasteModalOpen])

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!editingMessageId) return
    const el = editTextareaRef.current
    if (!el) return
    el.focus()
    const end = el.value.length
    el.setSelectionRange(end, end)
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [editingMessageId])

  useEffect(() => {
    if (!editingMessageId) return
    const el = editTextareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`
  }, [editingDraft, editingMessageId])

  async function handleCopyMessage(messageId: string, content: string) {
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        return
      }
      await navigator.clipboard.writeText(content)
      setCopiedMessageId(messageId)
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedMessageId((prev) => (prev === messageId ? null : prev))
        copyTimerRef.current = null
      }, 1500)
    } catch {
      // Ignore clipboard permission errors
    }
  }

  function handleStartEdit(messageId: string, content: string) {
    if (isDrafting) return
    setEditingMessageId(messageId)
    setEditingDraft(content)
  }

  function handleCancelEdit() {
    setEditingMessageId(null)
    setEditingDraft('')
  }

  function handleSaveEdit() {
    if (!editingMessageId || isDrafting) return
    const trimmed = editingDraft.trim()
    if (!trimmed) return
    const targetId = editingMessageId
    setEditingMessageId(null)
    setEditingDraft('')
    onEditMessage?.(targetId, trimmed)
  }

  function handleEditKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      handleCancelEdit()
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      handleSaveEdit()
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const validationError = validatePendingFile(file, activeTool)
    if (validationError) {
      setPendingFile(null)
      setFileError(validationError)
      textareaRef.current?.focus()
      return
    }

    setFileError(null)
    setPendingFile(file)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  function handleClearPendingFile() {
    setPendingFile(null)
    setFileError(null)
    textareaRef.current?.focus()
  }

  function handleSelectToolkitTool(toolId: ToolkitToolId) {
    setToolkitMenuOpen(false)
    setPlusMenuOpen(false)
    onChangeActiveTool?.(toolId)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  function handleClearActiveTool() {
    onChangeActiveTool?.(null)
    requestAnimationFrame(() => textareaRef.current?.focus())
  }

  function dispatchSubmit() {
    if (isDrafting) return
    const trimmed = draftInput.trim()

    if (pendingFile) {
      const fileToSend = pendingFile
      const toolToSend = activeTool
      setPendingFile(null)
      setFileError(null)
      setToolkitMenuOpen(false)
      onChangeDraft('')
      onAttachPdf(fileToSend, trimmed, toolToSend)
      return
    }

    if (!trimmed && !attachedFileName) return
    setFileError(null)
    setToolkitMenuOpen(false)
    onSendMessage()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    dispatchSubmit()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      dispatchSubmit()
    }
  }

  function handlePasteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = pastedText.trim()
    if (!trimmed) return
    onPasteResumeText(trimmed)
    setPastedText('')
    setPasteModalOpen(false)
  }

  const isPortfolioMode = variant === 'portfolio'
  const activeToolMeta = activeTool ? TOOLKIT_ACTIVE_META[activeTool] : null
  const ActiveToolIcon = activeToolMeta?.icon ?? null
  const composerPlaceholder = isPortfolioMode
    ? 'Describe your custom UI/UX (e.g., bento grid, sage green, sticky sidebar nav)...'
    : activeToolMeta
      ? activeToolMeta.placeholder
      : isCompactViewport
        ? 'Ask CORA or upload resume...'
        : 'Ask CORA or share project details...'

  const canSend = Boolean(
    (draftInput.trim().length > 0 || pendingFile !== null || attachedFileName) &&
      !isDrafting,
  )

  return (
    <section
      aria-label={isPortfolioMode ? 'Portfolio Assistant' : 'Session'}
      className={`no-print flex h-full min-h-0 flex-1 flex-col overflow-clip bg-white ${
        isPortfolioMode
          ? 'border-r border-slate-200'
          : 'rounded-xl border border-[#E5E7EB] shadow-[0_1px_3px_rgba(15,23,42,0.03)]'
      }`}
    >
      {/* Header: Back to Resume in Portfolio mode; minimal hamburger on desktop default */}
      {isPortfolioMode ? (
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-[#FAF9F6] px-3">
          <button
            type="button"
            onClick={onBackToResume}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Back to Resume</span>
          </button>
          <span className="truncate text-[11px] font-medium text-slate-400">
            Portfolio Chat
          </span>
        </div>
      ) : (
        <div className="hidden h-12 shrink-0 items-center border-b border-slate-200 px-3.5 lg:flex">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={onOpenMenu}
            aria-label="Open menu"
            aria-expanded={isMenuOpen}
            aria-controls="cora-menu-drawer"
            title="Open menu"
            className="rounded-md p-1.5 text-slate-600 transition-[color,background-color,transform] duration-100 hover:bg-slate-100 hover:text-slate-900 active:scale-95 motion-reduce:transition-none"
          >
            <Menu className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Scrollable Thread or Centered Grand Welcome */}
      <div
        ref={scrollContainerRef}
        onScroll={handleThreadScroll}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 py-4 sm:px-5 sm:py-5"
      >
        {showHeroWelcome && isPortfolioMode ? (
          portfolioOnboardingSlot ? (
            <div className="min-h-full">{portfolioOnboardingSlot}</div>
          ) : (
            <div className="cora-fade-in flex min-h-full flex-col justify-center px-1 py-4">
              <div className="mb-3 flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white">
                <CoraLogo size={24} />
              </div>
              <h3 className="text-sm font-semibold tracking-tight text-slate-900">
                Portfolio Copilot
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">
                Generate your site from your active resume, or ask for style and
                content edits anytime.
              </p>
            </div>
          )
        ) : showHeroWelcome ? (
          <div className="cora-fade-in flex min-h-full flex-col items-center justify-center px-1 py-4 text-center sm:px-3 sm:py-8">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_12px_rgba(15,23,42,0.06)] sm:mb-5">
              <CoraLogo size={44} />
            </div>

            <h2 className="font-serif text-[1.875rem] leading-[1.15] font-normal tracking-tight text-slate-900 sm:text-[2.375rem]">
              {firstName
                ? `Welcome back, ${firstName}.`
                : "Let's build your next resume."}
            </h2>

            <p className="mx-auto mt-2.5 max-w-sm text-sm leading-relaxed text-slate-500">
              Tell me the role you&apos;re targeting, or upload a PDF or image to
              get started.
            </p>

            <div className="mx-auto mt-5 flex w-full max-w-sm flex-col justify-center gap-2.5 sm:mt-6 sm:max-w-none sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Upload resume (PDF or image)"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200/90 bg-white px-4 py-2.5 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] motion-reduce:transition-none sm:w-auto sm:px-3.5 sm:py-1.5"
              >
                <FileUp className="size-3.5 shrink-0 text-slate-500" aria-hidden="true" />
                <span>Upload my resume (PDF / image)</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  onSendMessage('I am targeting a Software Engineer role.')
                }
                className="w-full rounded-md border border-slate-200/90 bg-white px-4 py-2.5 text-center text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] motion-reduce:transition-none sm:w-auto sm:px-3.5 sm:py-1.5"
              >
                Target a Software Engineer role
              </button>

              <button
                type="button"
                onClick={() =>
                  onSendMessage('Help me improve my project bullets.')
                }
                className="w-full rounded-md border border-slate-200/90 bg-white px-4 py-2.5 text-center text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] motion-reduce:transition-none sm:w-auto sm:px-3.5 sm:py-1.5"
              >
                Improve my project bullets
              </button>
            </div>
          </div>
        ) : (
          <div className="cora-fade-in space-y-6">
            {visibleMessages.map((msg, index) => {
              if (msg.role === 'assistant') {
                const showFollowUps =
                  index === latestAssistantIndex &&
                  msg.followUps &&
                  msg.followUps.length > 0
                const isCopied = copiedMessageId === msg.id
                const roadmapData = msg.roadmapData
                const roadmapKey = msg.roadmapId ?? msg.id
                const roadmapCompletedIds = roadmapData
                  ? (completedTasksByRoadmap[roadmapKey] ?? [])
                  : []
                const hasMarkdownHeadings =
                  !roadmapData && /^#{1,3}\s+/m.test(msg.content)
                const isLinkedInResponse =
                  hasMarkdownHeadings &&
                  (visibleMessages[index - 1]?.activeTool ===
                    'linkedin_optimizer' ||
                    /^#{1,3}\s+(Quick Audit|Headline|About Section|Visual Tip)\b/im.test(
                      msg.content,
                    ))
                const copyPayload = roadmapData
                  ? serializeRoadmapPlainText(roadmapData, roadmapCompletedIds)
                  : msg.content
                const showVisibleCopyButton =
                  hasMarkdownHeadings || Boolean(roadmapData)

                return (
                  <div key={msg.id} className="cora-msg-in group space-y-2.5">
                    <div className="flex items-start gap-3">
                      <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
                        <CoraLogo size={22} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1.5">
                        {roadmapData ? (
                          <CareerRoadmapCard
                            roadmapId={roadmapKey}
                            roadmap={roadmapData}
                            completedTaskIds={roadmapCompletedIds}
                            onToggleTask={onToggleRoadmapTask}
                          />
                        ) : (
                          <AssistantMarkdown
                            content={msg.content}
                            enableSectionCopy={hasMarkdownHeadings}
                            isLinkedInResponse={isLinkedInResponse}
                          />
                        )}
                        {msg.statusLabel && (
                          <p className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <Check
                              className="size-3.5 text-[#10B981]"
                              aria-hidden="true"
                            />
                            <span>{msg.statusLabel}</span>
                          </p>
                        )}
                        <div
                          className={
                            showVisibleCopyButton
                              ? 'flex items-center gap-1 pt-1'
                              : 'flex items-center gap-1 pt-0.5 opacity-70 transition-opacity duration-150 focus-within:opacity-100 motion-reduce:transition-none lg:opacity-0 lg:group-hover:opacity-100'
                          }
                        >
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyMessage(msg.id, copyPayload)
                            }
                            aria-label={
                              isCopied
                                ? 'Copied'
                                : roadmapData
                                  ? 'Copy roadmap'
                                  : hasMarkdownHeadings
                                    ? 'Copy full response'
                                    : 'Copy message'
                            }
                            title={
                              isCopied
                                ? 'Copied'
                                : roadmapData
                                  ? 'Copy roadmap'
                                  : hasMarkdownHeadings
                                    ? 'Copy full response'
                                    : 'Copy message'
                            }
                            className={
                              showVisibleCopyButton
                                ? 'inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none'
                                : 'inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none'
                            }
                          >
                            {isCopied ? (
                              <>
                                <Check
                                  className="size-3.5 text-[#10B981]"
                                  aria-hidden="true"
                                />
                                {showVisibleCopyButton && (
                                  <span className="text-emerald-700">Copied</span>
                                )}
                              </>
                            ) : (
                              <>
                                <Copy className="size-3.5" aria-hidden="true" />
                                {showVisibleCopyButton && (
                                  <span>
                                    {roadmapData ? 'Copy roadmap' : 'Copy response'}
                                  </span>
                                )}
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {showFollowUps && (
                      <div className="flex flex-wrap gap-1.5 pl-9">
                        {msg.followUps!.slice(0, 3).map((prompt) => (
                          <button
                            key={prompt}
                            type="button"
                            onClick={() => onSendMessage(prompt)}
                            className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 transition-colors duration-150 hover:bg-slate-100 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                          >
                            {prompt}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )
              }

              const isCopied = copiedMessageId === msg.id
              const isEditing = editingMessageId === msg.id
              const isPureFileUpload = Boolean(
                msg.attachedFileName &&
                  (!msg.content.trim() ||
                    msg.content.trim() === `Uploaded ${msg.attachedFileName}`),
              )
              const canEdit =
                Boolean(onEditMessage) &&
                !isDrafting &&
                !isPureFileUpload &&
                !msg.attachedImagePreviewUrl

              const msgToolMeta = msg.activeTool
                ? TOOLKIT_ACTIVE_META[msg.activeTool]
                : null
              const MsgToolIcon = msgToolMeta?.icon ?? null

              return (
                <div
                  key={msg.id}
                  className="cora-msg-in group flex flex-col items-end gap-1.5"
                >
                  {(msgToolMeta || msg.attachedFileName) && (
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {msgToolMeta && MsgToolIcon && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                          <MsgToolIcon
                            className="size-3 shrink-0 text-indigo-600"
                            aria-hidden="true"
                          />
                          <span>{msgToolMeta.label}</span>
                        </span>
                      )}

                      {msg.attachedFileName && !msg.attachedImagePreviewUrl && (
                        <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600">
                          <FileText
                            className="size-3.5 text-slate-400"
                            aria-hidden="true"
                          />
                          <span>{msg.attachedFileName}</span>
                        </span>
                      )}
                    </div>
                  )}

                  {msg.attachedImagePreviewUrl && (
                    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs">
                      <img
                        src={msg.attachedImagePreviewUrl}
                        alt={msg.attachedFileName || 'Attached screenshot'}
                        className="max-h-40 w-auto max-w-[240px] object-cover"
                      />
                    </div>
                  )}

                  {isEditing ? (
                    <div className="w-full max-w-[88%] rounded-xl border border-slate-300 bg-white p-2.5 shadow-xs focus-within:border-slate-900">
                      <textarea
                        ref={editTextareaRef}
                        aria-label="Edit message"
                        rows={2}
                        value={editingDraft}
                        onChange={(e) => setEditingDraft(e.target.value)}
                        onKeyDown={handleEditKeyDown}
                        className="max-h-56 min-h-12 w-full resize-none bg-transparent text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none"
                      />
                      <div className="mt-2 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!editingDraft.trim() || isDrafting}
                          onClick={handleSaveEdit}
                          className="rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                        >
                          Save &amp; Send
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="max-w-[82%] rounded-2xl rounded-br-sm border border-slate-200/80 bg-slate-100/90 px-4 py-2.5 text-sm leading-relaxed whitespace-pre-line text-slate-900">
                        {msg.content}
                      </div>
                      <div className="flex items-center gap-1 opacity-55 transition-opacity duration-150 focus-within:opacity-100 hover:opacity-100 group-hover:opacity-100 motion-reduce:transition-none">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleStartEdit(msg.id, msg.content)}
                            aria-label="Edit message"
                            title="Edit message"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopyMessage(msg.id, msg.content)
                          }
                          aria-label={isCopied ? 'Copied' : 'Copy message'}
                          title={isCopied ? 'Copied' : 'Copy message'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                        >
                          {isCopied ? (
                            <Check
                              className="size-3.5 text-[#10B981]"
                              aria-hidden="true"
                            />
                          ) : (
                            <Copy className="size-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )
            })}

            {isDrafting && (
              <LiveStatusIndicator
                key={draftingMode}
                mode={draftingMode}
                customLabel={draftingLabel}
              />
            )}
          </div>
        )}
      </div>

      {/* Pinned Modern Floating Composer with Interactive + Popover */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 bg-white px-3 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:px-4 lg:pb-4"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"
          onChange={handleFileChange}
          aria-label="Upload resume (PDF or image)"
          className="visually-hidden"
        />

        <label htmlFor="copilot-chat-input" className="visually-hidden">
          Ask CORA or share project details
        </label>

        <div className="relative rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-[0_2px_12px_rgba(15,23,42,0.04)] transition-[border-color,box-shadow] duration-150 focus-within:border-indigo-400/70 focus-within:ring-2 focus-within:ring-indigo-100 motion-reduce:transition-none">
          {/* + Upload Popover (bottom-up above prompt box) */}
          {plusMenuOpen && (
            <div
              ref={plusMenuRef}
              role="menu"
              aria-label="Resume input options"
              className="cora-dropup-in origin-bottom-left absolute bottom-full left-0 z-30 mb-2 w-[min(15rem,calc(100vw-2.5rem))] rounded-lg border border-slate-200 bg-white py-1.5 shadow-md sm:w-56"
            >
              <button
                type="button"
                role="menuitem"
                disabled={isDrafting}
                onClick={() => {
                  setPlusMenuOpen(false)
                  fileInputRef.current?.click()
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:pointer-events-none disabled:opacity-50"
              >
                <FileUp
                  className="size-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <span>
                  {activeTool === 'linkedin_optimizer'
                    ? 'Upload LinkedIn screenshot or resume'
                    : 'Upload resume (PDF or image)'}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false)
                  setPasteModalOpen(true)
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <ClipboardPaste
                  className="size-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <span>Paste Resume Text</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPlusMenuOpen(false)
                  onLoadSampleProfile()
                }}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
              >
                <Layers
                  className="size-3.5 text-slate-500"
                  aria-hidden="true"
                />
                <span>Load Sample Draft</span>
              </button>
            </div>
          )}

          {/* Toolkit Bottom-Up Drop-Up Menu (above prompt box) */}
          {toolkitMenuOpen && (
            <div
              ref={toolkitMenuRef}
              id="cora-toolkit-menu"
              role="menu"
              aria-label="CORA Toolkit"
              className="cora-dropup-in origin-bottom-left absolute bottom-full left-0 z-30 mb-2 max-h-[min(24rem,calc(100dvh-15rem))] w-[min(19.5rem,calc(100vw-2.5rem))] overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white p-1.5 shadow-md sm:w-80 lg:max-h-[min(24rem,calc(100dvh-11rem))]"
            >
              <div className="px-2.5 pt-1.5 pb-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                Toolkit
              </div>
              <div className="space-y-0.5">
                {TOOLKIT_ITEMS.map((item) => {
                  const ItemIcon = item.icon
                  const isSelected =
                    item.active &&
                    item.id !== 'job_tracker' &&
                    activeTool === item.id

                  if (!item.active) {
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        disabled
                        aria-disabled="true"
                        className="flex w-full cursor-not-allowed items-start gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-left opacity-65"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-400">
                          <ItemIcon className="size-3.5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-medium text-slate-600">
                              {item.label}
                            </span>
                            <span className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                              Coming soon
                            </span>
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-slate-400">
                            {item.description}
                          </span>
                        </span>
                      </button>
                    )
                  }

                  if (item.id === 'job_tracker') {
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setToolkitMenuOpen(false)
                          setPlusMenuOpen(false)
                          onOpenJobTracker?.()
                        }}
                        className="flex w-full items-start gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-left transition-colors duration-150 hover:border-slate-200 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600">
                          <ItemIcon className="size-3.5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-slate-900">
                            {item.label}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                            {item.description}
                          </span>
                        </span>
                      </button>
                    )
                  }

                  const toolId = item.id as ToolkitToolId
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      onClick={() => handleSelectToolkitTool(toolId)}
                      className={`flex w-full items-start gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors duration-150 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                        isSelected
                          ? 'border-indigo-200 bg-indigo-50/60'
                          : 'border-transparent hover:border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border ${
                          isSelected
                            ? 'border-indigo-200 bg-white text-indigo-600'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <ItemIcon className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-xs font-semibold text-slate-900">
                            {item.label}
                          </span>
                          {isSelected && (
                            <Check
                              className="size-3.5 shrink-0 text-indigo-600"
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                          {item.description}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {fileError && (
            <p role="alert" className="mb-2 px-1 text-xs text-rose-600">
              {fileError}
            </p>
          )}

          {(activeToolMeta || pendingFile || attachedFileName) && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {activeToolMeta && ActiveToolIcon && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50/70 px-2 py-1 text-xs font-medium text-indigo-700">
                  <ActiveToolIcon
                    className="size-3.5 shrink-0 text-indigo-600"
                    aria-hidden="true"
                  />
                  <span className="truncate">{activeToolMeta.label}</span>
                  <button
                    type="button"
                    onClick={handleClearActiveTool}
                    aria-label={`Remove ${activeToolMeta.label} tool`}
                    title={`Remove ${activeToolMeta.label}`}
                    className="shrink-0 rounded text-indigo-400 transition-colors hover:text-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              )}

              {pendingFile && isImageFile(pendingFile) && pendingPreviewUrl ? (
                <div className="inline-flex max-w-full items-center gap-2 rounded-md border border-slate-200 bg-slate-50 p-1 pr-2">
                  <img
                    src={pendingPreviewUrl}
                    alt={pendingFile.name}
                    className="h-10 w-10 shrink-0 rounded-[4px] border border-slate-200/80 bg-white object-cover"
                  />
                  <div className="min-w-0">
                    <p
                      className="max-w-[160px] truncate text-xs font-medium text-slate-700"
                      title={pendingFile.name}
                    >
                      {pendingFile.name}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      {activeTool === 'linkedin_optimizer'
                        ? `Screenshot · ${formatFileSize(pendingFile.size)}`
                        : formatFileSize(pendingFile.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearPendingFile}
                    aria-label={`Remove ${pendingFile.name}`}
                    title={`Remove ${pendingFile.name}`}
                    className="ml-0.5 shrink-0 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : pendingFile ? (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700">
                  {isImageFile(pendingFile) ? (
                    <Image
                      className="size-3.5 shrink-0 text-indigo-500"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileText
                      className="size-3.5 shrink-0 text-slate-500"
                      aria-hidden="true"
                    />
                  )}
                  <span
                    className="max-w-[200px] truncate"
                    title={pendingFile.name}
                  >
                    {pendingFile.name}
                  </span>
                  <button
                    type="button"
                    onClick={handleClearPendingFile}
                    aria-label={`Remove ${pendingFile.name}`}
                    className="shrink-0 rounded text-slate-400 transition-colors hover:text-slate-700"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              ) : null}

              {attachedFileName && (
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700">
                  <FileText
                    className="size-3.5 shrink-0 text-slate-500"
                    aria-hidden="true"
                  />
                  <span
                    className="max-w-[200px] truncate"
                    title={attachedFileName}
                  >
                    {attachedFileName}
                  </span>
                  <button
                    type="button"
                    onClick={onRemovePdf}
                    aria-label="Remove attached PDF"
                    className="shrink-0 rounded text-slate-400 transition-colors hover:text-slate-700"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </span>
              )}
            </div>
          )}

          <textarea
            ref={textareaRef}
            id="copilot-chat-input"
            name="copilot_chat"
            rows={1}
            value={draftInput}
            onChange={(e) => onChangeDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={composerPlaceholder}
            className="max-h-36 min-h-8 w-full resize-none bg-transparent px-0.5 py-1 text-sm leading-relaxed text-slate-900 placeholder:truncate placeholder:text-slate-400 focus:outline-none"
          />

          <div className="mt-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                ref={plusButtonRef}
                type="button"
                aria-haspopup="menu"
                aria-expanded={plusMenuOpen}
                aria-label="Add resume context"
                onClick={() => {
                  setToolkitMenuOpen(false)
                  setPlusMenuOpen((prev) => !prev)
                }}
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                  isPortfolioMode ? '' : 'active:scale-[0.98]'
                }`}
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>

              {!isPortfolioMode && (
                <button
                  ref={toolkitButtonRef}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={toolkitMenuOpen}
                  aria-controls="cora-toolkit-menu"
                  onClick={() => {
                    setPlusMenuOpen(false)
                    setToolkitMenuOpen((prev) => !prev)
                  }}
                  className={`inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                    toolkitMenuOpen || activeTool
                      ? 'border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:border-indigo-300'
                      : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  <Wrench className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Toolkit</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={!canSend}
              aria-label="Send message"
              className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                canSend
                  ? `bg-slate-900 text-white shadow-xs hover:bg-slate-800 ${
                      isPortfolioMode ? '' : 'active:scale-[0.98]'
                    }`
                  : 'cursor-not-allowed bg-slate-100 text-slate-400'
              }`}
            >
              <ArrowUp className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>

      {/* Native Modal for Paste Resume Text */}
      <dialog
        ref={dialogRef}
        onClose={() => setPasteModalOpen(false)}
        aria-labelledby="paste-resume-title"
        className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border border-slate-200 bg-white p-5 text-slate-900 shadow-lg backdrop:bg-slate-900/25"
      >
        <form onSubmit={handlePasteSubmit}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2
                id="paste-resume-title"
                className="text-sm font-semibold text-slate-900"
              >
                Paste Resume Text
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Paste raw text from an existing resume. CORA extracts only
                stated skills and bullets without inventing metrics.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPasteModalOpen(false)}
              aria-label="Close modal"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <textarea
            ref={pasteTextareaRef}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            rows={8}
            placeholder="Paste your name, skills, and project or internship bullets..."
            className="mt-3 w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />

          <div className="mt-4 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPasteModalOpen(false)}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!pastedText.trim()}
              className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
            >
              Import &amp; Fact-Lock
            </button>
          </div>
        </form>
      </dialog>
    </section>
  )
}
