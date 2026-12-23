import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Briefcase,
  Check,
  MapPin,
  Sparkles,
} from 'lucide-react'
import { buildAtsXrayLines } from '../data/mockCoraData'
import { DownloadMenu } from './DownloadMenu'
import type {
  JobOpportunity,
  ResumeDocument,
  ResumeSectionKey,
  ResumeTemplateId,
  VerifiedBullet,
} from '../types/cora'

export type BuilderTab = 'page' | 'xray' | 'jobs'

const TEMPLATE_OPTIONS: readonly { id: ResumeTemplateId; label: string }[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'modern', label: 'Modern' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'executive', label: 'Executive' },
]

const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim() || 'http://localhost:8000'
).replace(/\/+$/, '')

const LOCATION_PRESETS = [
  'Remote',
  'Hybrid',
  'Chennai',
  'Bengaluru',
  'Hyderabad',
  'Mumbai',
  'Pune',
  'Delhi NCR',
  'Noida',
  'Gurugram',
  'Coimbatore',
  'Madurai',
  'Kochi',
  'Kolkata',
  'Ahmedabad',
  'India',
  'Berlin',
  'London',
  'Singapore',
  'Dubai',
  'United States',
] as const

interface LocationAutocompleteProps {
  value: string
  onChange: (value: string) => void
}

function LocationAutocomplete({ value, onChange }: LocationAutocompleteProps) {
  const [open, setOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [remoteState, setRemoteState] = useState<{
    query: string
    items: string[]
  }>({ query: '', items: [] })
  const containerRef = useRef<HTMLDivElement>(null)
  const listboxRef = useRef<HTMLUListElement>(null)
  const skipNextFetchRef = useRef(false)

  const trimmedQuery = value.trim()

  useEffect(() => {
    if (!open || trimmedQuery.length < 2) return
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false
      return
    }

    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void fetch(
        `${API_BASE_URL}/api/v1/locations?q=${encodeURIComponent(trimmedQuery)}`,
        { signal: controller.signal },
      )
        .then((res) => (res.ok ? res.json() : { suggestions: [] }))
        .then((data: { suggestions?: unknown }) => {
          if (controller.signal.aborted) return
          const list = Array.isArray(data.suggestions)
            ? data.suggestions
                .map((item) => String(item).trim())
                .filter(Boolean)
            : []
          setRemoteState({ query: trimmedQuery, items: list })
        })
        .catch((error: unknown) => {
          if (error instanceof DOMException && error.name === 'AbortError') {
            return
          }
          setRemoteState({ query: trimmedQuery, items: [] })
        })
    }, 300)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [open, trimmedQuery])

  const filtered = useMemo(() => {
    const query = trimmedQuery.toLowerCase()
    const presetMatches = query
      ? LOCATION_PRESETS.filter((loc) => loc.toLowerCase().includes(query))
      : [...LOCATION_PRESETS]

    if (trimmedQuery.length < 2 || remoteState.query !== trimmedQuery) {
      return presetMatches
    }

    const merged: string[] = [...presetMatches]
    const seen = new Set(presetMatches.map((item) => item.toLowerCase()))
    for (const suggestion of remoteState.items) {
      const key = suggestion.toLowerCase()
      if (!seen.has(key)) {
        seen.add(key)
        merged.push(suggestion)
      }
    }
    return merged
  }, [trimmedQuery, remoteState])

  const showDropdown = open && filtered.length > 0
  const activeIndex =
    highlightedIndex >= 0 && highlightedIndex < filtered.length
      ? highlightedIndex
      : -1

  useEffect(() => {
    if (!open) return

    function handleOutsideMouseDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false)
        setHighlightedIndex(-1)
      }
    }

    document.addEventListener('mousedown', handleOutsideMouseDown)
    return () => document.removeEventListener('mousedown', handleOutsideMouseDown)
  }, [open])

  useEffect(() => {
    if (!showDropdown || activeIndex < 0) return
    const listbox = listboxRef.current
    const activeEl = listbox?.children[activeIndex] as HTMLElement | undefined
    if (!listbox || !activeEl) return
    const itemTop = activeEl.offsetTop
    const itemBottom = itemTop + activeEl.offsetHeight
    if (itemTop < listbox.scrollTop) {
      listbox.scrollTop = itemTop
    } else if (itemBottom > listbox.scrollTop + listbox.clientHeight) {
      listbox.scrollTop = itemBottom - listbox.clientHeight
    }
  }, [showDropdown, activeIndex])

  function selectOption(option: string) {
    skipNextFetchRef.current = true
    onChange(option)
    setOpen(false)
    setHighlightedIndex(-1)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlightedIndex(filtered.length > 0 ? 0 : -1)
        return
      }
      if (filtered.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filtered.length)
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        setOpen(true)
        setHighlightedIndex(filtered.length > 0 ? filtered.length - 1 : -1)
        return
      }
      if (filtered.length > 0) {
        setHighlightedIndex(
          (prev) => (prev - 1 + filtered.length) % filtered.length,
        )
      }
    } else if (event.key === 'Enter') {
      if (showDropdown && activeIndex >= 0) {
        event.preventDefault()
        selectOption(filtered[activeIndex])
      } else {
        setOpen(false)
        setHighlightedIndex(-1)
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        setHighlightedIndex(-1)
      }
    }
  }

  return (
    <div ref={containerRef} className="relative min-w-[140px] flex-1">
      <MapPin
        className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400"
        aria-hidden="true"
      />
      <input
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showDropdown}
        aria-controls="cora-location-listbox"
        aria-activedescendant={
          showDropdown && activeIndex >= 0
            ? `cora-location-opt-${activeIndex}`
            : undefined
        }
        aria-label="Preferred job location"
        value={value}
        autoComplete="off"
        onFocus={() => {
          setOpen(true)
          setHighlightedIndex(-1)
        }}
        onBlur={(event) => {
          if (
            !containerRef.current?.contains(event.relatedTarget as Node | null)
          ) {
            setOpen(false)
            setHighlightedIndex(-1)
          }
        }}
        onChange={(event) => {
          onChange(event.target.value)
          setOpen(true)
          setHighlightedIndex(-1)
        }}
        onKeyDown={handleKeyDown}
        placeholder="Location (e.g. Bengaluru, Chennai, Remote)"
        className="w-full rounded-md border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 transition-[border-color,box-shadow] duration-150 placeholder:text-slate-400 focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
      />

      {showDropdown && (
        <ul
          ref={listboxRef}
          id="cora-location-listbox"
          role="listbox"
          aria-label="Suggested locations"
          className="cora-menu-in origin-top absolute top-full right-0 left-0 z-30 mt-1.5 max-h-56 overflow-y-auto overscroll-contain rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {filtered.map((option, index) => {
            const isHighlighted = index === activeIndex
            const isSelected =
              option.toLowerCase() === value.trim().toLowerCase()

            return (
              <li
                key={option}
                id={`cora-location-opt-${index}`}
                role="option"
                aria-selected={isHighlighted}
                onMouseEnter={() => setHighlightedIndex(index)}
                onMouseDown={(event) => {
                  event.preventDefault()
                  selectOption(option)
                }}
                className={`flex cursor-pointer items-center justify-between px-3 py-1.5 text-xs transition-colors ${
                  isHighlighted
                    ? 'bg-slate-100 font-medium text-slate-900'
                    : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <MapPin
                    className="size-3 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <span>{option}</span>
                </span>
                {isSelected && (
                  <Check
                    className="size-3.5 shrink-0 text-[#4F46E5]"
                    aria-hidden="true"
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

interface EditableTextProps {
  value: string
  placeholder?: string
  ariaLabel: string
  className?: string
  singleLine?: boolean
  editable?: boolean
  onCommit: (nextValue: string) => void
}

function EditableText({
  value,
  placeholder,
  ariaLabel,
  className = '',
  singleLine = true,
  editable = true,
  onCommit,
}: EditableTextProps) {
  function commitFromElement(el: HTMLSpanElement) {
    const raw = (el.textContent ?? '').replace(/\u00a0/g, ' ')
    const normalized = singleLine
      ? raw.replace(/\s+/g, ' ').trim()
      : raw.replace(/\r\n/g, '\n').trim()
    if (normalized !== value) {
      onCommit(normalized)
    }
    if (el.textContent !== normalized) {
      el.textContent = normalized
    }
  }

  if (!editable) {
    return (
      <span className={className || undefined}>
        {value || placeholder || ''}
      </span>
    )
  }

  return (
    <span
      key={value}
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-label={ariaLabel}
      aria-multiline={!singleLine}
      data-placeholder={placeholder}
      spellCheck={singleLine ? false : true}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.currentTarget.textContent = value
          event.currentTarget.blur()
        } else if (singleLine && event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
      onBlur={(event) => commitFromElement(event.currentTarget)}
      className={`inline-block min-w-[2ch] cursor-text rounded-sm px-0.5 -mx-0.5 transition-colors hover:bg-slate-100/80 focus:bg-indigo-50/40 focus:ring-1 focus:ring-indigo-300/70 focus:outline-none empty:before:pointer-events-none empty:before:text-slate-300 empty:before:content-[attr(data-placeholder)] print:m-0 print:bg-transparent print:p-0 print:ring-0 ${className}`}
    >
      {value}
    </span>
  )
}

interface ResumeBuilderPaneProps {
  resume: ResumeDocument
  bullets: VerifiedBullet[]
  activeTab?: BuilderTab
  onTabChange?: (tab: BuilderTab) => void
  onResumeChange?: (updated: ResumeDocument) => void
  onBulletChange?: (bulletId: string, nextText: string) => void
  highlightedSection?: ResumeSectionKey | null
  resumeUpdatedPulse?: boolean
  isExporting?: boolean
  exportError?: string | null
  onExportPdf?: () => void
  onExportPng?: () => void
  jobs?: JobOpportunity[]
  isResearchingJobs?: boolean
  jobsError?: string | null
  jobLocation?: string
  onChangeJobLocation?: (value: string) => void
  onFindMatchingJobs?: () => void
  onTailorJob?: (job: JobOpportunity) => void
  template?: ResumeTemplateId
  onTemplateChange?: (template: ResumeTemplateId) => void
}

export function ResumeBuilderPane({
  resume,
  bullets,
  activeTab: controlledActiveTab,
  onTabChange,
  onResumeChange,
  onBulletChange,
  highlightedSection = null,
  resumeUpdatedPulse = false,
  isExporting = false,
  exportError = null,
  onExportPdf,
  onExportPng,
  jobs = [],
  isResearchingJobs = false,
  jobsError = null,
  jobLocation = '',
  onChangeJobLocation,
  onFindMatchingJobs,
  onTailorJob,
  template = 'classic',
  onTemplateChange,
}: ResumeBuilderPaneProps) {
  const [internalActiveTab, setInternalActiveTab] = useState<BuilderTab>('page')
  const activeTab = controlledActiveTab ?? internalActiveTab
  const activeTemplate: ResumeTemplateId = template

  function setActiveTab(nextTab: BuilderTab) {
    if (controlledActiveTab === undefined) {
      setInternalActiveTab(nextTab)
    }
    onTabChange?.(nextTab)
  }

  function sectionHighlightClass(section: ResumeSectionKey): string {
    const spacingClass =
      activeTemplate === 'minimal'
        ? 'mt-6'
        : activeTemplate === 'executive'
          ? 'mt-4'
          : activeTemplate === 'modern'
            ? 'mt-3.5'
            : 'mt-3'
    return `-mx-1.5 ${spacingClass} rounded-md px-1.5 py-0.5 transition-colors duration-700 motion-reduce:transition-none print:mx-0 print:bg-transparent print:p-0 ${
      highlightedSection === section ? 'bg-indigo-50/60' : 'bg-transparent'
    }`
  }

  const baseSheetClassName =
    activeTemplate === 'modern'
      ? 'a4-paper-sheet a4-template-modern mx-auto rounded-lg border border-slate-200/90 border-t-[4px] border-t-[#4F46E5] bg-white px-5 py-6 font-sans text-cora-slate shadow-[0_2px_10px_rgba(15,23,42,0.06)] sm:px-8 sm:py-7'
      : activeTemplate === 'minimal'
        ? 'a4-paper-sheet a4-template-minimal mx-auto rounded-lg border border-slate-200/70 bg-white px-6 py-7 font-sans text-slate-800 shadow-[0_2px_10px_rgba(15,23,42,0.04)] sm:px-10 sm:py-10'
        : activeTemplate === 'executive'
          ? 'a4-paper-sheet a4-template-executive mx-auto rounded-lg border border-slate-300/80 bg-white px-5 py-6 font-[Georgia,Cambria,"Times_New_Roman",Times,serif] text-slate-900 shadow-[0_2px_10px_rgba(15,23,42,0.06)] sm:px-9 sm:py-8'
          : 'a4-paper-sheet a4-template-classic mx-auto rounded-lg border border-slate-200/90 bg-white px-4 py-5 text-cora-slate shadow-[0_2px_10px_rgba(15,23,42,0.06)] sm:px-7 sm:py-6'
  const sheetClassName = `${baseSheetClassName} cora-panel-in transition-[border-color,box-shadow] duration-300 motion-reduce:transition-none${
    resumeUpdatedPulse ? ' cora-update-pulse' : ''
  }`

  const headerClassName =
    activeTemplate === 'modern'
      ? 'relative border-b border-slate-200 pb-3.5'
      : activeTemplate === 'minimal'
        ? 'relative border-b border-slate-100 pb-5'
        : activeTemplate === 'executive'
          ? 'relative border-b-2 border-slate-900 pb-3.5 text-center'
          : 'relative border-b border-slate-300 pb-3'

  const nameClassName =
    activeTemplate === 'modern'
      ? 'font-sans text-[22px] font-bold tracking-tight text-slate-900'
      : activeTemplate === 'minimal'
        ? 'font-sans text-[22px] font-normal tracking-tight text-slate-900'
        : activeTemplate === 'executive'
          ? 'font-serif text-[28px] font-normal leading-tight tracking-wide text-slate-900'
          : 'font-display text-xl font-bold tracking-tight text-cora-slate'

  const headlineClassName =
    activeTemplate === 'modern'
      ? 'mt-0.5 text-xs font-semibold text-[#4F46E5]'
      : activeTemplate === 'minimal'
        ? 'mt-1 text-xs font-normal tracking-wide text-slate-500'
        : activeTemplate === 'executive'
          ? 'mt-1 text-[11px] font-medium tracking-[0.08em] text-slate-700 uppercase'
          : 'mt-0.5 text-xs font-medium text-slate-700'

  const sectionHeaderRowClass =
    activeTemplate === 'modern'
      ? 'flex items-center justify-between border-b border-indigo-100 pb-1'
      : activeTemplate === 'minimal'
        ? 'flex items-center justify-between pb-1'
        : activeTemplate === 'executive'
          ? 'flex items-center justify-between border-b border-slate-400/80 pb-1'
          : 'flex items-center justify-between border-b border-slate-200 pb-1'

  const sectionHeadingClass =
    activeTemplate === 'modern'
      ? 'text-[10px] font-bold tracking-[0.12em] text-[#4F46E5] uppercase'
      : activeTemplate === 'minimal'
        ? 'text-[10px] font-medium tracking-[0.2em] text-slate-400 uppercase'
        : activeTemplate === 'executive'
          ? 'text-[11px] font-semibold tracking-[0.14em] text-slate-900 uppercase'
          : 'text-[10px] font-bold tracking-wider text-slate-600 uppercase'

  function handleTemplateKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (!onTemplateChange) return
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      onTemplateChange(
        TEMPLATE_OPTIONS[(index + 1) % TEMPLATE_OPTIONS.length].id,
      )
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      onTemplateChange(
        TEMPLATE_OPTIONS[
          (index - 1 + TEMPLATE_OPTIONS.length) % TEMPLATE_OPTIONS.length
        ].id,
      )
    }
  }

  const atsLines = useMemo(
    () => buildAtsXrayLines(resume, bullets),
    [resume, bullets],
  )

  const canEdit = Boolean(onResumeChange)

  function updateResumeField<K extends keyof ResumeDocument>(
    field: K,
    nextValue: ResumeDocument[K],
  ) {
    if (!onResumeChange) return
    onResumeChange({
      ...resume,
      [field]: nextValue,
    })
  }

  function updateSkillGroup(
    index: number,
    patch: { category?: string; itemsText?: string },
  ) {
    if (!onResumeChange) return
    const nextSkills = resume.skills
      .map((group, idx) => {
        if (idx !== index) return group
        const nextCategory =
          patch.category !== undefined ? patch.category : group.category
        const nextItems =
          patch.itemsText !== undefined
            ? patch.itemsText
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean)
            : group.items
        return {
          category: nextCategory || 'Technical Skills',
          items: nextItems,
        }
      })
      .filter((group) => group.items.length > 0)
    updateResumeField('skills', nextSkills)
  }

  function updateSkillItem(
    groupIndex: number,
    itemIndex: number,
    nextValue: string,
  ) {
    if (!onResumeChange) return
    const trimmed = nextValue.trim()
    const nextSkills = resume.skills
      .map((group, gIdx) => {
        if (gIdx !== groupIndex) return group
        const nextItems = trimmed
          ? group.items.map((item, iIdx) => (iIdx === itemIndex ? trimmed : item))
          : group.items.filter((_, iIdx) => iIdx !== itemIndex)
        return { ...group, items: nextItems }
      })
      .filter((group) => group.items.length > 0)
    updateResumeField('skills', nextSkills)
  }

  function updateEntryField(
    section: 'experience' | 'projects',
    entryId: string,
    field: 'title' | 'organization' | 'period' | 'location',
    nextValue: string,
  ) {
    if (!onResumeChange) return
    const nextList = resume[section].map((entry) =>
      entry.id === entryId ? { ...entry, [field]: nextValue } : entry,
    )
    updateResumeField(section, nextList)
  }

  function updateEducationField(
    index: number,
    field: 'degree' | 'institution' | 'period' | 'detail',
    nextValue: string,
  ) {
    if (!onResumeChange) return
    const nextEducation = resume.education.map((edu, idx) =>
      idx === index ? { ...edu, [field]: nextValue } : edu,
    )
    updateResumeField('education', nextEducation)
  }

  const hasVerifiedExperience = resume.experience.some((exp) =>
    bullets.some((b) => b.entryId === exp.id),
  )
  const hasVerifiedProjects = resume.projects.some((proj) =>
    bullets.some((b) => b.entryId === proj.id),
  )
  const hasEmail = Boolean(resume.email.trim())
  const hasPhone = Boolean(resume.phone.trim())
  const hasLocation = Boolean(resume.location.trim())
  const cleanLinks = resume.links.map((l) => l.trim()).filter(Boolean)
  const hasLinks = cleanLinks.length > 0

  const canExport =
    bullets.length > 0 ||
    Boolean(resume.candidateName) ||
    Boolean(resume.summary) ||
    resume.skills.length > 0 ||
    resume.experience.length > 0 ||
    resume.projects.length > 0 ||
    resume.education.length > 0

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const order: BuilderTab[] = ['page', 'xray', 'jobs']
    const currentIndex = order.indexOf(activeTab)
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      setActiveTab(order[(currentIndex + 1) % order.length])
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setActiveTab(order[(currentIndex - 1 + order.length) % order.length])
    }
  }

  return (
    <section
      aria-label="Resume Builder"
      className="print-reset flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
    >
      {/* Pinned Header + Tabs */}
      <div className="no-print shrink-0 px-4 pt-1 lg:px-5 lg:pt-3.5">
        <div className="hidden flex-wrap items-center justify-between gap-3 lg:flex">
          <h2 className="font-display text-base font-bold tracking-tight text-cora-slate">
            Resume Builder
          </h2>

          <DownloadMenu
            disabled={!canExport}
            isExporting={isExporting}
            menuId="cora-download-menu-desktop"
            onExportPdf={onExportPdf}
            onExportPng={onExportPng}
          />
        </div>

        {exportError && (
          <p role="alert" className="mt-2 hidden text-xs text-rose-600 lg:block">
            {exportError}
          </p>
        )}

        <div
          role="tablist"
          aria-label="Resume output view"
          className="mt-1 flex items-center gap-5 overflow-x-auto border-b border-[#E5E7EB] lg:mt-3"
        >
          <button
            id="tab-page-view"
            type="button"
            role="tab"
            aria-selected={activeTab === 'page'}
            onClick={() => setActiveTab('page')}
            onKeyDown={handleTabKeyDown}
            className={`relative shrink-0 whitespace-nowrap pb-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
              activeTab === 'page'
                ? 'text-cora-slate after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-cora-indigo'
                : 'text-slate-500 hover:text-cora-slate'
            }`}
          >
            Page View
          </button>

          <button
            id="tab-ats-xray"
            type="button"
            role="tab"
            aria-selected={activeTab === 'xray'}
            onClick={() => setActiveTab('xray')}
            onKeyDown={handleTabKeyDown}
            className={`relative shrink-0 whitespace-nowrap pb-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
              activeTab === 'xray'
                ? 'text-cora-slate after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-cora-indigo'
                : 'text-slate-500 hover:text-cora-slate'
            }`}
          >
            ATS X-Ray
          </button>

          <button
            id="tab-jobs"
            type="button"
            role="tab"
            aria-selected={activeTab === 'jobs'}
            onClick={() => setActiveTab('jobs')}
            onKeyDown={handleTabKeyDown}
            className={`relative shrink-0 whitespace-nowrap pb-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
              activeTab === 'jobs'
                ? 'text-cora-slate after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-cora-indigo'
                : 'text-slate-500 hover:text-cora-slate'
            }`}
          >
            Jobs
          </button>
        </div>
      </div>

      {/* Independently Scrollable Preview Frame */}
      <div className="print-reset flex-1 min-h-0 overflow-y-auto overscroll-contain bg-cora-sand p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:p-4 sm:pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pb-4">
        {/* Page View Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-page-view"
          hidden={activeTab !== 'page'}
          className="print-reset cora-panel-in"
        >
          <div className="no-print mx-auto mb-2 flex items-center justify-between gap-2">
            <div
              role="radiogroup"
              aria-label="Resume design template"
              className="inline-flex max-w-full items-center overflow-x-auto rounded-md border border-slate-200 bg-white/90 p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
            >
              {TEMPLATE_OPTIONS.map((option, index) => {
                const isSelected = activeTemplate === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    onClick={() => onTemplateChange?.(option.id)}
                    onKeyDown={(event) => handleTemplateKeyDown(event, index)}
                    className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                      isSelected
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>

            {canEdit && (
              <p className="hidden shrink-0 text-[11px] text-slate-400 sm:block">
                Click any field to edit
              </p>
            )}
          </div>
          <article key={activeTemplate} className={sheetClassName}>
            <header className={headerClassName}>
              <div
                className={`flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2 ${
                  activeTemplate === 'executive'
                    ? 'items-center sm:justify-center'
                    : 'items-start sm:justify-between'
                }`}
              >
                <h3
                  className={`${nameClassName} order-2 min-w-0 max-w-full break-words sm:order-1`}
                >
                  <EditableText
                    value={resume.candidateName}
                    placeholder="Your Name"
                    ariaLabel="Candidate name"
                    editable={canEdit}
                    onCommit={(val) => updateResumeField('candidateName', val)}
                  />
                </h3>
                {canExport && (
                  <span
                    className={`no-print order-1 inline-flex shrink-0 items-center gap-1 rounded-md bg-cora-emerald px-2 py-0.5 font-sans text-[10px] font-semibold text-white sm:order-2 sm:text-[11px] ${
                      activeTemplate === 'executive'
                        ? 'sm:absolute sm:top-0 sm:right-0'
                        : ''
                    }`}
                  >
                    ATS-Safe
                  </span>
                )}
              </div>
              <p className={headlineClassName}>
                <EditableText
                  value={resume.headline}
                  placeholder="Target Role (e.g. Software Engineer — 2027)"
                  ariaLabel="Target role headline"
                  editable={canEdit}
                  onCommit={(val) => updateResumeField('headline', val)}
                />
              </p>
              <p
                className={`mt-1 flex flex-wrap items-center gap-y-0.5 text-[11px] ${
                  activeTemplate === 'executive' ? 'justify-center' : ''
                }`}
              >
                <EditableText
                  value={resume.email}
                  placeholder="email@example.com"
                  ariaLabel="Email"
                  editable={canEdit}
                  className={hasEmail ? 'text-slate-500' : 'no-print text-slate-500'}
                  onCommit={(val) => updateResumeField('email', val)}
                />
                <span
                  className={`px-1 text-slate-300${
                    hasEmail && (hasPhone || hasLocation || hasLinks)
                      ? ''
                      : ' no-print'
                  }`}
                >
                  ·
                </span>
                <EditableText
                  value={resume.phone}
                  placeholder="+91 00000 00000"
                  ariaLabel="Phone"
                  editable={canEdit}
                  className={hasPhone ? 'text-slate-500' : 'no-print text-slate-500'}
                  onCommit={(val) => updateResumeField('phone', val)}
                />
                <span
                  className={`px-1 text-slate-300${
                    hasPhone && (hasLocation || hasLinks) ? '' : ' no-print'
                  }`}
                >
                  ·
                </span>
                <EditableText
                  value={resume.location}
                  placeholder="City, Country"
                  ariaLabel="Location"
                  editable={canEdit}
                  className={
                    hasLocation ? 'text-slate-500' : 'no-print text-slate-500'
                  }
                  onCommit={(val) => updateResumeField('location', val)}
                />
                <span
                  className={`px-1 text-slate-300${
                    hasLocation && hasLinks ? '' : ' no-print'
                  }`}
                >
                  ·
                </span>
                <span
                  className={
                    hasLinks ? 'text-slate-500' : 'no-print text-slate-300'
                  }
                >
                  {hasLinks
                    ? cleanLinks.join(' · ')
                    : 'github.com/username · linkedin.com/in/username'}
                </span>
              </p>
            </header>

            <section className={sectionHighlightClass('summary')}>
              <div className={sectionHeaderRowClass}>
                <h4 className={sectionHeadingClass}>Summary</h4>
              </div>
              <p
                className={`mt-1.5 text-xs text-slate-700 ${
                  activeTemplate === 'minimal'
                    ? 'leading-7'
                    : 'leading-relaxed'
                }`}
              >
                <EditableText
                  value={resume.summary}
                  placeholder="Populated via chat — or click to write"
                  ariaLabel="Professional summary"
                  singleLine={false}
                  editable={canEdit}
                  className="w-full"
                  onCommit={(val) => updateResumeField('summary', val)}
                />
              </p>
            </section>

            <section className={sectionHighlightClass('skills')}>
              <div className={sectionHeaderRowClass}>
                <h4 className={sectionHeadingClass}>Technical Skills</h4>
              </div>
              {resume.skills.length > 0 ? (
                activeTemplate === 'modern' ? (
                  <div className="mt-2 space-y-2">
                    {resume.skills.map((group, groupIndex) => (
                      <div
                        key={groupIndex}
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        <EditableText
                          value={group.category}
                          placeholder="Category"
                          ariaLabel={`Skill category ${groupIndex + 1}`}
                          editable={canEdit}
                          className="mr-0.5 text-[11px] font-semibold text-slate-800"
                          onCommit={(val) =>
                            updateSkillGroup(groupIndex, { category: val })
                          }
                        />
                        {group.items.map((item, itemIndex) => (
                          <span
                            key={`${groupIndex}-${itemIndex}`}
                            className="inline-flex items-center rounded-md border border-indigo-200/70 bg-indigo-50/60 px-2 py-0.5 text-[11px] font-medium text-slate-800"
                          >
                            <EditableText
                              value={item}
                              placeholder="Skill"
                              ariaLabel={`${group.category} skill ${itemIndex + 1}`}
                              editable={canEdit}
                              onCommit={(val) =>
                                updateSkillItem(groupIndex, itemIndex, val)
                              }
                            />
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className={`mt-1.5 text-xs text-slate-700 ${
                      activeTemplate === 'minimal'
                        ? 'space-y-1 leading-6'
                        : 'space-y-0.5 leading-relaxed'
                    }`}
                  >
                    {resume.skills.map((group, groupIndex) => (
                      <p key={groupIndex}>
                        <EditableText
                          value={group.category}
                          placeholder="Category"
                          ariaLabel={`Skill category ${groupIndex + 1}`}
                          editable={canEdit}
                          className={
                            activeTemplate === 'minimal'
                              ? 'font-medium text-slate-500'
                              : 'font-semibold text-cora-slate'
                          }
                          onCommit={(val) =>
                            updateSkillGroup(groupIndex, { category: val })
                          }
                        />
                        <span
                          className={
                            activeTemplate === 'minimal'
                              ? 'font-medium text-slate-500'
                              : 'font-semibold text-cora-slate'
                          }
                        >
                          :{' '}
                        </span>
                        <EditableText
                          value={group.items.join(', ')}
                          placeholder="Skill 1, Skill 2"
                          ariaLabel={`${group.category} skills (comma-separated)`}
                          editable={canEdit}
                          onCommit={(val) =>
                            updateSkillGroup(groupIndex, { itemsText: val })
                          }
                        />
                      </p>
                    ))}
                  </div>
                )
              ) : (
                <p className="no-print mt-1.5 text-[11px] text-slate-300">—</p>
              )}
            </section>

            <section className={sectionHighlightClass('experience')}>
              <div className={sectionHeaderRowClass}>
                <h4 className={sectionHeadingClass}>Experience</h4>
                {hasVerifiedExperience && (
                  <span className="no-print inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-sans text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                    <Check
                      className="size-2.5 text-cora-emerald"
                      aria-hidden="true"
                    />
                    Fact-Locked
                  </span>
                )}
              </div>

              {resume.experience.length > 0 ? (
                <div className="mt-2 space-y-2.5">
                  {resume.experience.map((exp) => {
                    const entryBullets = bullets.filter(
                      (b) => b.entryId === exp.id,
                    )
                    return (
                      <div key={exp.id} className="resume-entry">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-xs font-bold text-cora-slate">
                            <EditableText
                              value={exp.title}
                              placeholder="Role Title"
                              ariaLabel={`Experience role title for ${exp.organization}`}
                              editable={canEdit}
                              onCommit={(val) =>
                                updateEntryField(
                                  'experience',
                                  exp.id,
                                  'title',
                                  val,
                                )
                              }
                            />
                            <span
                              className={
                                exp.title.trim() && exp.organization.trim()
                                  ? undefined
                                  : 'no-print'
                              }
                            >
                              {' '}
                              —{' '}
                            </span>
                            <EditableText
                              value={exp.organization}
                              placeholder="Company"
                              ariaLabel={`Experience organization for ${exp.title}`}
                              editable={canEdit}
                              className="font-semibold text-slate-700"
                              onCommit={(val) =>
                                updateEntryField(
                                  'experience',
                                  exp.id,
                                  'organization',
                                  val,
                                )
                              }
                            />
                          </p>
                          <span className="text-[11px] text-slate-500">
                            <EditableText
                              value={exp.period}
                              placeholder="Period"
                              ariaLabel={`Experience dates for ${exp.title}`}
                              editable={canEdit}
                              onCommit={(val) =>
                                updateEntryField(
                                  'experience',
                                  exp.id,
                                  'period',
                                  val,
                                )
                              }
                            />
                            {exp.location ? (
                              <>
                                <span
                                  className={
                                    exp.period.trim() && exp.location.trim()
                                      ? undefined
                                      : 'no-print'
                                  }
                                >
                                  {' '}
                                  ·{' '}
                                </span>
                                <EditableText
                                  value={exp.location}
                                  placeholder="Location"
                                  ariaLabel={`Experience location for ${exp.title}`}
                                  editable={canEdit}
                                  onCommit={(val) =>
                                    updateEntryField(
                                      'experience',
                                      exp.id,
                                      'location',
                                      val,
                                    )
                                  }
                                />
                              </>
                            ) : null}
                          </span>
                        </div>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-700">
                          {entryBullets.map((b) => (
                            <li
                              key={b.id}
                              title={`Source Truth: "${b.sourceFact}"`}
                              className={
                                b.isLiveVerified
                                  ? 'print-bullet-clean rounded-r border-l-2 border-cora-emerald bg-emerald-50/75 py-0.5 pl-2 transition-colors'
                                  : undefined
                              }
                            >
                              <EditableText
                                value={b.text}
                                placeholder="Bullet text"
                                ariaLabel={`Experience bullet for ${exp.title}`}
                                singleLine={false}
                                editable={Boolean(onBulletChange)}
                                className="w-full"
                                onCommit={(val) => onBulletChange?.(b.id, val)}
                              />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="no-print mt-1.5 text-[11px] text-slate-300">—</p>
              )}
            </section>

            <section className={sectionHighlightClass('projects')}>
              <div className={sectionHeaderRowClass}>
                <h4 className={sectionHeadingClass}>Projects</h4>
                {hasVerifiedProjects && (
                  <span className="no-print inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-sans text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                    <Check
                      className="size-2.5 text-cora-emerald"
                      aria-hidden="true"
                    />
                    Fact-Locked
                  </span>
                )}
              </div>

              {resume.projects.length > 0 ? (
                <div className="mt-2 space-y-2.5">
                  {resume.projects.map((proj) => {
                    const entryBullets = bullets.filter(
                      (b) => b.entryId === proj.id,
                    )
                    return (
                      <div key={proj.id} className="resume-entry">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-xs font-bold text-cora-slate">
                            <EditableText
                              value={proj.title}
                              placeholder="Project Title"
                              ariaLabel={`Project title`}
                              editable={canEdit}
                              onCommit={(val) =>
                                updateEntryField(
                                  'projects',
                                  proj.id,
                                  'title',
                                  val,
                                )
                              }
                            />
                            <span
                              className={
                                proj.title.trim() && proj.organization.trim()
                                  ? undefined
                                  : 'no-print'
                              }
                            >
                              {' '}
                              ·{' '}
                            </span>
                            <EditableText
                              value={proj.organization}
                              placeholder="Context / Org"
                              ariaLabel={`Project subtitle for ${proj.title}`}
                              editable={canEdit}
                              className="font-normal text-slate-600"
                              onCommit={(val) =>
                                updateEntryField(
                                  'projects',
                                  proj.id,
                                  'organization',
                                  val,
                                )
                              }
                            />
                          </p>
                          <span className="text-[11px] text-slate-500">
                            <EditableText
                              value={proj.period}
                              placeholder="Year"
                              ariaLabel={`Project period for ${proj.title}`}
                              editable={canEdit}
                              onCommit={(val) =>
                                updateEntryField(
                                  'projects',
                                  proj.id,
                                  'period',
                                  val,
                                )
                              }
                            />
                          </span>
                        </div>
                        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-700">
                          {entryBullets.map((b) => (
                            <li
                              key={b.id}
                              title={`Source Truth: "${b.sourceFact}"`}
                              className={
                                b.isLiveVerified
                                  ? 'print-bullet-clean rounded-r border-l-2 border-cora-emerald bg-emerald-50/75 py-0.5 pl-2 transition-colors'
                                  : undefined
                              }
                            >
                              <EditableText
                                value={b.text}
                                placeholder="Bullet text"
                                ariaLabel={`Project bullet for ${proj.title}`}
                                singleLine={false}
                                editable={Boolean(onBulletChange)}
                                className="w-full"
                                onCommit={(val) => onBulletChange?.(b.id, val)}
                              />
                            </li>
                          ))}
                        </ul>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <p className="no-print mt-1.5 text-[11px] text-slate-300">—</p>
              )}
            </section>

            <section className={sectionHighlightClass('education')}>
              <div className={sectionHeaderRowClass}>
                <h4 className={sectionHeadingClass}>Education</h4>
                {resume.education.length > 0 && (
                  <span className="no-print inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-sans text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200/80">
                    <Check
                      className="size-2.5 text-cora-emerald"
                      aria-hidden="true"
                    />
                    Fact-Locked
                  </span>
                )}
              </div>
              {resume.education.length > 0 ? (
                <div className="mt-1.5 space-y-1">
                  {resume.education.map((edu, eduIndex) => (
                    <div
                      key={eduIndex}
                      className="resume-entry flex flex-wrap items-baseline justify-between gap-2 text-xs"
                    >
                      <p className="text-cora-slate">
                        <EditableText
                          value={edu.degree}
                          placeholder="Degree"
                          ariaLabel={`Education degree ${eduIndex + 1}`}
                          editable={canEdit}
                          className="font-bold"
                          onCommit={(val) =>
                            updateEducationField(eduIndex, 'degree', val)
                          }
                        />
                        <span
                          className={
                            edu.degree.trim() && edu.institution.trim()
                              ? undefined
                              : 'no-print'
                          }
                        >
                          {' '}
                          —{' '}
                        </span>
                        <EditableText
                          value={edu.institution}
                          placeholder="Institution"
                          ariaLabel={`Education institution ${eduIndex + 1}`}
                          editable={canEdit}
                          onCommit={(val) =>
                            updateEducationField(eduIndex, 'institution', val)
                          }
                        />
                        <span
                          className={edu.detail.trim() ? undefined : 'no-print'}
                        >
                          {' '}
                          (
                        </span>
                        <EditableText
                          value={edu.detail}
                          placeholder="CGPA / Honors"
                          ariaLabel={`Education detail ${eduIndex + 1}`}
                          editable={canEdit}
                          className={edu.detail.trim() ? undefined : 'no-print'}
                          onCommit={(val) =>
                            updateEducationField(eduIndex, 'detail', val)
                          }
                        />
                        <span
                          className={edu.detail.trim() ? undefined : 'no-print'}
                        >
                          )
                        </span>
                      </p>
                      <span className="text-[11px] text-slate-500">
                        <EditableText
                          value={edu.period}
                          placeholder="Years"
                          ariaLabel={`Education period ${eduIndex + 1}`}
                          editable={canEdit}
                          onCommit={(val) =>
                            updateEducationField(eduIndex, 'period', val)
                          }
                        />
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="no-print mt-1.5 text-[11px] text-slate-300">—</p>
              )}
            </section>
          </article>
        </div>

        {/* ATS X-Ray Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-ats-xray"
          hidden={activeTab !== 'xray'}
          className="no-print cora-panel-in"
        >
          <div className="rounded-xl border border-slate-800 bg-cora-slate p-5 text-slate-100">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
              <span className="font-mono text-xs font-semibold text-emerald-400">
                ATS X-RAY · RAW LINEAR PARSER STREAM
              </span>
              <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                SINGLE-COLUMN SAFE
              </span>
            </div>

            <div className="space-y-1 overflow-x-auto font-mono text-xs leading-relaxed">
              {atsLines.map((line, index) => (
                <div key={index} className="whitespace-pre-wrap">
                  {line.tag ? (
                    <span>
                      <span className="mr-2 font-semibold text-cora-emerald">
                        [{line.tag}]
                      </span>
                      <span className="text-white">{line.text}</span>
                    </span>
                  ) : line.text ? (
                    <span className="text-slate-300">{line.text}</span>
                  ) : (
                    <span>&nbsp;</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Jobs Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-jobs"
          hidden={activeTab !== 'jobs'}
          className="no-print cora-panel-in"
        >
          {!canExport ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white px-6 py-12 text-center shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500">
                <Briefcase className="size-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-slate-900">
                Build or upload your resume first
              </h3>
              <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                Share your target role, skills, or upload a PDF in chat so CORA
                can match relevant roles and highlight skill gaps.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              <form
                onSubmit={(event) => {
                  event.preventDefault()
                  onFindMatchingJobs?.()
                }}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
              >
                <LocationAutocomplete
                  value={jobLocation}
                  onChange={(nextValue) => onChangeJobLocation?.(nextValue)}
                />

                <button
                  type="submit"
                  disabled={isResearchingJobs}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white transition-[color,background-color,transform] duration-150 hover:bg-slate-800 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
                >
                  <Briefcase className="size-3.5" aria-hidden="true" />
                  <span>
                    {isResearchingJobs ? 'Searching...' : 'Find Matching Jobs'}
                  </span>
                </button>
              </form>

              {jobsError && (
                <p
                  role="alert"
                  className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
                >
                  {jobsError}
                </p>
              )}

              {isResearchingJobs ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white p-8"
                >
                  <span className="visually-hidden">Finding matching jobs</span>
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400 motion-reduce:animate-none" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400 [animation-delay:150ms] motion-reduce:animate-none" />
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-slate-400 [animation-delay:300ms] motion-reduce:animate-none" />
                  </div>
                </div>
              ) : jobs.length === 0 ? (
                <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-slate-200/90 bg-white px-6 py-10 text-center">
                  <p className="text-xs font-medium text-slate-700">
                    Ready to match roles against your resume
                  </p>
                  <p className="mt-1 max-w-xs text-xs text-slate-400">
                    Click &ldquo;Find Matching Jobs&rdquo; above to surface
                    fitting roles, matched skills, and gaps to tailor for.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {jobs.map((job, idx) => (
                    <article
                      key={`${job.title}-${job.company}-${idx}`}
                      className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)] transition-[border-color,box-shadow] duration-150 hover:border-slate-300 hover:shadow-[0_4px_14px_rgba(15,23,42,0.06)] motion-reduce:transition-none"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {job.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {job.company} · {job.location}
                          </p>
                        </div>

                        <span className="shrink-0 rounded-md border border-indigo-200/80 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-indigo-700">
                          {job.match_score}% Match
                        </span>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-600">
                        {job.reason}
                      </p>

                      {(job.matching_skills.length > 0 ||
                        job.missing_skills.length > 0) && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {job.matching_skills.map((skill) => (
                            <span
                              key={`match-${skill}`}
                              className="rounded-md border border-emerald-200/70 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700"
                            >
                              {skill}
                            </span>
                          ))}
                          {job.missing_skills.map((skill) => (
                            <span
                              key={`miss-${skill}`}
                              className="rounded-md border border-amber-200/70 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                            >
                              + {skill}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
                        <a
                          href={job.apply_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded text-xs font-semibold text-[#4F46E5] transition-colors duration-150 hover:text-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                        >
                          <span>Search &amp; Apply</span>
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </a>

                        {onTailorJob && (
                          <button
                            type="button"
                            onClick={() => onTailorJob(job)}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-[color,background-color,border-color,transform] duration-150 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                          >
                            <Sparkles
                              className="size-3 text-indigo-500"
                              aria-hidden="true"
                            />
                            <span>Tailor Resume</span>
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
