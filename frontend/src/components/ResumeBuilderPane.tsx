import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Briefcase,
  Check,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'
import { DownloadMenu } from './DownloadMenu'
import { JobApplicationTracker } from './JobApplicationTracker'
import { renderFormattedText } from '../lib/formatResumeText'
import { isJobTracked } from '../lib/jobApplications'
import type {
  CompanyTier,
  ExperienceLevelFilter,
  JobApplication,
  JobApplicationInput,
  JobOpportunity,
  JobSearchFilters,
  JobsSubTab,
  JobTypeFilter,
  ResumeDocument,
  ResumeSectionKey,
  ResumeTemplateId,
  VerifiedBullet,
  WorkModeFilter,
} from '../types/cora'

export type BuilderTab = 'page' | 'jobs' | 'portfolio'

const TEMPLATE_OPTIONS: readonly { id: ResumeTemplateId; label: string }[] = [
  { id: 'classic', label: 'Classic' },
  { id: 'modern', label: 'Modern' },
  { id: 'minimal', label: 'Minimal' },
  { id: 'executive', label: 'Executive' },
]

const COMPANY_TYPE_OPTIONS: readonly { id: CompanyTier; label: string }[] = [
  { id: 'tier1_mnc', label: 'Tier-1 / MNC' },
  { id: 'tier2_midsize', label: 'Tier-2 / Mid-size' },
  { id: 'tier3_local', label: 'Tier-3 / Local & SME' },
  { id: 'startup', label: 'Startups' },
]

const WORK_MODE_OPTIONS: readonly { id: WorkModeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'remote', label: 'Remote' },
  { id: 'hybrid', label: 'Hybrid' },
  { id: 'onsite', label: 'On-site' },
]

const EXPERIENCE_OPTIONS: readonly {
  id: ExperienceLevelFilter
  label: string
}[] = [
  { id: 'all', label: 'All' },
  { id: 'intern', label: 'Intern' },
  { id: 'fresher', label: 'Fresher / Entry-level' },
  { id: '0-2', label: '0–2 yrs' },
  { id: '2-5', label: '2–5 yrs' },
  { id: 'senior', label: 'Senior' },
]

const JOB_TYPE_OPTIONS: readonly { id: JobTypeFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'full-time', label: 'Full-time' },
  { id: 'part-time', label: 'Part-time' },
  { id: 'internship', label: 'Internship' },
  { id: 'contract', label: 'Contract' },
]

const DEFAULT_JOB_FILTERS: JobSearchFilters = {
  role: '',
  companyTypes: [],
  workMode: 'all',
  experienceLevel: 'all',
  jobType: 'all',
}

const COMPANY_TIER_BADGE_STYLES: Record<CompanyTier, string> = {
  tier1_mnc: 'border-indigo-200/80 bg-indigo-50/80 text-indigo-700',
  tier2_midsize: 'border-sky-200/80 bg-sky-50/80 text-sky-700',
  tier3_local: 'border-emerald-200/80 bg-emerald-50/80 text-emerald-700',
  startup: 'border-amber-200/80 bg-amber-50/80 text-amber-800',
}

const COMPANY_TIER_DEFAULT_LABELS: Record<CompanyTier, string> = {
  tier1_mnc: 'Tier-1 / MNC',
  tier2_midsize: 'Tier-2 / Mid-size',
  tier3_local: 'Tier-3 / Local',
  startup: 'Startup',
}

function isSafeHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test((url || '').trim())
}

const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim() || 'http://localhost:8000'
).replace(/\/+$/, '')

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
    const baseOptions =
      !query || 'remote'.startsWith(query) ? ['Remote'] : []

    if (trimmedQuery.length < 2 || remoteState.query !== trimmedQuery) {
      return baseOptions
    }

    const merged: string[] = [...baseOptions]
    const seen = new Set(baseOptions.map((item) => item.toLowerCase()))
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
    <div ref={containerRef} className="relative min-w-0 flex-1">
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
        placeholder="Any city, state, country, or Remote"
        className="w-full rounded-md border border-slate-200 bg-white py-1.5 pr-8 pl-8 text-xs text-slate-900 transition-[border-color,box-shadow] duration-150 placeholder:truncate placeholder:text-slate-400 focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
      />

      {value.trim() && (
        <button
          type="button"
          onClick={() => {
            onChange('')
            setOpen(false)
            setHighlightedIndex(-1)
          }}
          aria-label="Clear location"
          className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
        >
          <X className="size-3" aria-hidden="true" />
        </button>
      )}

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
  richText?: boolean
  onCommit: (nextValue: string) => void
}

function EditableText({
  value,
  placeholder,
  ariaLabel,
  className = '',
  singleLine = true,
  editable = true,
  richText = false,
  onCommit,
}: EditableTextProps) {
  const [isEditing, setIsEditing] = useState(false)
  const editRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!richText || !isEditing) return
    const el = editRef.current
    if (!el) return
    el.focus()
    const selection = window.getSelection()
    if (selection) {
      const range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
      selection.removeAllRanges()
      selection.addRange(range)
    }
  }, [richText, isEditing])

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
        {value
          ? richText
            ? renderFormattedText(value)
            : value
          : placeholder || ''}
      </span>
    )
  }

  if (richText && !isEditing) {
    return (
      <span
        role="textbox"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-multiline={!singleLine}
        onClick={() => setIsEditing(true)}
        onFocus={() => setIsEditing(true)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            setIsEditing(true)
          }
        }}
        className={`inline-block min-w-[2ch] cursor-text rounded-sm px-0.5 -mx-0.5 transition-colors hover:bg-slate-100/80 focus:bg-indigo-50/40 focus:ring-1 focus:ring-indigo-300/70 focus:outline-none print:m-0 print:bg-transparent print:p-0 print:ring-0 ${className}`}
      >
        {value ? (
          renderFormattedText(value)
        ) : (
          <span className="no-print text-slate-300">{placeholder || ''}</span>
        )}
      </span>
    )
  }

  return (
    <span
      ref={richText ? editRef : undefined}
      key={richText ? 'rich-edit' : value}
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
      onBlur={(event) => {
        commitFromElement(event.currentTarget)
        if (richText) setIsEditing(false)
      }}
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
  hasSearchedJobs?: boolean
  exactSearchedLocation?: string | null
  jobsError?: string | null
  jobLocation?: string
  jobFilters?: JobSearchFilters
  onChangeJobLocation?: (value: string) => void
  onChangeJobFilters?: (next: JobSearchFilters) => void
  onResetJobFilters?: () => void
  onSwitchToRemote?: () => void
  onBroadenJobSearch?: () => void
  onFindMatchingJobs?: () => void
  onTailorJob?: (job: JobOpportunity) => void
  jobsSubTab?: JobsSubTab
  onJobsSubTabChange?: (subTab: JobsSubTab) => void
  applications?: JobApplication[]
  isLoadingApplications?: boolean
  applicationsError?: string | null
  isGuestMode?: boolean
  onTrackJob?: (job: JobOpportunity) => Promise<void> | void
  onCreateApplication?: (input: JobApplicationInput) => Promise<void> | void
  onUpdateApplication?: (
    appId: string,
    patch: Partial<JobApplicationInput>,
  ) => Promise<void> | void
  onDeleteApplication?: (appId: string) => Promise<void> | void
  onGenerateCoverLetter?: (app: JobApplication) => void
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
  hasSearchedJobs = false,
  exactSearchedLocation = null,
  jobsError = null,
  jobLocation = '',
  jobFilters = DEFAULT_JOB_FILTERS,
  onChangeJobLocation,
  onChangeJobFilters,
  onResetJobFilters,
  onSwitchToRemote,
  onBroadenJobSearch,
  onFindMatchingJobs,
  onTailorJob,
  jobsSubTab: controlledJobsSubTab,
  onJobsSubTabChange,
  applications = [],
  isLoadingApplications = false,
  applicationsError = null,
  isGuestMode = false,
  onTrackJob,
  onCreateApplication,
  onUpdateApplication,
  onDeleteApplication,
  onGenerateCoverLetter,
  template = 'classic',
  onTemplateChange,
}: ResumeBuilderPaneProps) {
  const [internalActiveTab, setInternalActiveTab] = useState<BuilderTab>('page')
  const [internalJobsSubTab, setInternalJobsSubTab] =
    useState<JobsSubTab>('search')
  const [filtersOpen, setFiltersOpen] = useState(true)
  const activeTab = controlledActiveTab ?? internalActiveTab
  const activeJobsSubTab = controlledJobsSubTab ?? internalJobsSubTab
  const activeTemplate: ResumeTemplateId = template

  function setJobsSubTab(nextSubTab: JobsSubTab) {
    if (controlledJobsSubTab === undefined) {
      setInternalJobsSubTab(nextSubTab)
    }
    onJobsSubTabChange?.(nextSubTab)
  }

  const activeFilterCount =
    jobFilters.companyTypes.length +
    (jobFilters.workMode !== 'all' ? 1 : 0) +
    (jobFilters.experienceLevel !== 'all' ? 1 : 0) +
    (jobFilters.jobType !== 'all' ? 1 : 0)

  function toggleCompanyType(tier: CompanyTier) {
    if (!onChangeJobFilters) return
    const exists = jobFilters.companyTypes.includes(tier)
    const nextTypes = exists
      ? jobFilters.companyTypes.filter((item) => item !== tier)
      : [...jobFilters.companyTypes, tier]
    onChangeJobFilters({ ...jobFilters, companyTypes: nextTypes })
  }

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
    const order: BuilderTab[] = ['page', 'jobs', 'portfolio']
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

          <button
            id="tab-portfolio"
            type="button"
            role="tab"
            aria-selected={activeTab === 'portfolio'}
            onClick={() => setActiveTab('portfolio')}
            onKeyDown={handleTabKeyDown}
            className={`relative shrink-0 whitespace-nowrap pb-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
              activeTab === 'portfolio'
                ? 'text-cora-slate after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-cora-indigo'
                : 'text-slate-500 hover:text-cora-slate'
            }`}
          >
            Portfolio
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
                  richText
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
                                richText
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
                                richText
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

        {/* Jobs Panel */}
        <div
          role="tabpanel"
          aria-labelledby="tab-jobs"
          hidden={activeTab !== 'jobs'}
          className="no-print cora-panel-in space-y-3.5"
        >
          {/* Studio Sub-Toggle: Search Jobs | My Applications */}
          <div className="flex items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Jobs view"
              className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeJobsSubTab === 'search'}
                onClick={() => setJobsSubTab('search')}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                  activeJobsSubTab === 'search'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                Search Jobs
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeJobsSubTab === 'applications'}
                onClick={() => setJobsSubTab('applications')}
                className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                  activeJobsSubTab === 'applications'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>My Applications</span>
                <span
                  className={`rounded px-1 py-0 text-[10px] font-semibold tabular-nums ${
                    activeJobsSubTab === 'applications'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {applications.length}
                </span>
              </button>
            </div>
          </div>

          {activeJobsSubTab === 'applications' ? (
            <JobApplicationTracker
              applications={applications}
              isLoading={isLoadingApplications}
              error={applicationsError}
              isGuestMode={isGuestMode}
              onCreateApplication={onCreateApplication ?? (() => undefined)}
              onUpdateApplication={onUpdateApplication ?? (() => undefined)}
              onDeleteApplication={onDeleteApplication ?? (() => undefined)}
              onGenerateCoverLetter={onGenerateCoverLetter ?? (() => undefined)}
              onSwitchToSearchJobs={() => setJobsSubTab('search')}
            />
          ) : !canExport ? (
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
                className="space-y-2.5 rounded-xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_3px_rgba(15,23,42,0.03)]"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="relative min-w-0">
                    <Search
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      aria-label="Role or keywords"
                      value={jobFilters.role}
                      onChange={(event) =>
                        onChangeJobFilters?.({
                          ...jobFilters,
                          role: event.target.value,
                        })
                      }
                      placeholder="Role or keywords (e.g. Frontend Dev)"
                      className="w-full rounded-md border border-slate-200 bg-white py-1.5 pr-8 pl-8 text-xs text-slate-900 transition-[border-color,box-shadow] duration-150 placeholder:truncate placeholder:text-slate-400 focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                    />
                    {jobFilters.role.trim() && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeJobFilters?.({ ...jobFilters, role: '' })
                        }
                        aria-label="Clear role or keywords"
                        className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                      >
                        <X className="size-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <LocationAutocomplete
                    value={jobLocation}
                    onChange={(nextValue) => onChangeJobLocation?.(nextValue)}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={filtersOpen}
                      aria-controls="cora-job-filters-panel"
                      onClick={() => setFiltersOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                    >
                      <SlidersHorizontal
                        className="size-3 text-slate-500"
                        aria-hidden="true"
                      />
                      <span>Filters</span>
                      {activeFilterCount > 0 && (
                        <span className="rounded bg-indigo-100 px-1 py-0 text-[10px] font-semibold tabular-nums text-indigo-700">
                          {activeFilterCount}
                        </span>
                      )}
                    </button>

                    {activeFilterCount > 0 && onResetJobFilters && (
                      <button
                        type="button"
                        onClick={onResetJobFilters}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={isResearchingJobs}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white transition-[color,background-color,transform] duration-150 hover:bg-slate-800 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none sm:w-auto"
                  >
                    <Briefcase className="size-3.5" aria-hidden="true" />
                    <span>
                      {isResearchingJobs ? 'Searching...' : 'Find Matching Jobs'}
                    </span>
                  </button>
                </div>

                {filtersOpen && (
                  <div
                    id="cora-job-filters-panel"
                    className="space-y-2.5 border-t border-slate-100 pt-2.5"
                  >
                    <div>
                      <p className="mb-1.5 text-[11px] font-medium text-slate-500">
                        Company Tier / Type
                      </p>
                      <div
                        role="group"
                        aria-label="Filter by company tier"
                        className="flex flex-wrap gap-1.5"
                      >
                        <button
                          type="button"
                          aria-pressed={jobFilters.companyTypes.length === 0}
                          onClick={() =>
                            onChangeJobFilters?.({
                              ...jobFilters,
                              companyTypes: [],
                            })
                          }
                          className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                            jobFilters.companyTypes.length === 0
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          All
                        </button>
                        {COMPANY_TYPE_OPTIONS.map((option) => {
                          const selected = jobFilters.companyTypes.includes(
                            option.id,
                          )
                          return (
                            <button
                              key={option.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => toggleCompanyType(option.id)}
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                                selected
                                  ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                              }`}
                            >
                              {option.label}
                            </button>
                          )
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-500">
                          Work Mode
                        </span>
                        <select
                          value={jobFilters.workMode}
                          onChange={(event) =>
                            onChangeJobFilters?.({
                              ...jobFilters,
                              workMode: event.target.value as WorkModeFilter,
                            })
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 transition-colors focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                        >
                          {WORK_MODE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-500">
                          Experience Level
                        </span>
                        <select
                          value={jobFilters.experienceLevel}
                          onChange={(event) =>
                            onChangeJobFilters?.({
                              ...jobFilters,
                              experienceLevel: event.target
                                .value as ExperienceLevelFilter,
                            })
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 transition-colors focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                        >
                          {EXPERIENCE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[11px] font-medium text-slate-500">
                          Job Type
                        </span>
                        <select
                          value={jobFilters.jobType}
                          onChange={(event) =>
                            onChangeJobFilters?.({
                              ...jobFilters,
                              jobType: event.target.value as JobTypeFilter,
                            })
                          }
                          className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-800 transition-colors focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                        >
                          {JOB_TYPE_OPTIONS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  </div>
                )}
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
                  className="space-y-3"
                >
                  <span className="visually-hidden">Finding matching jobs</span>
                  {[0, 1, 2].map((skeletonIdx) => (
                    <div
                      key={skeletonIdx}
                      aria-hidden="true"
                      className="animate-pulse rounded-xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)] motion-reduce:animate-none"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-2">
                          <div className="h-4 w-2/3 rounded bg-slate-200" />
                          <div className="flex gap-2">
                            <div className="h-3 w-28 rounded bg-slate-100" />
                            <div className="h-3 w-16 rounded bg-slate-100" />
                          </div>
                        </div>
                        <div className="h-5 w-20 shrink-0 rounded-md bg-slate-100" />
                      </div>
                      <div className="mt-3 h-3 w-full rounded bg-slate-100" />
                      <div className="mt-1.5 h-3 w-5/6 rounded bg-slate-100" />
                      <div className="mt-3 flex gap-1.5">
                        <div className="h-5 w-14 rounded-md bg-slate-100" />
                        <div className="h-5 w-16 rounded-md bg-slate-100" />
                        <div className="h-5 w-12 rounded-md bg-slate-100" />
                      </div>
                      <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3">
                        <div className="h-4 w-28 rounded bg-slate-100" />
                        <div className="h-7 w-24 rounded-md bg-slate-100" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : jobs.length === 0 ? (
                <div className="cora-panel-in flex min-h-[220px] flex-col items-center justify-center rounded-md border border-slate-200/90 bg-white px-6 py-10 text-center">
                  <p className="text-xs font-semibold text-slate-800">
                    {hasSearchedJobs
                      ? exactSearchedLocation
                        ? `No verified openings found in ${exactSearchedLocation} right now.`
                        : 'No jobs matched those filters right now.'
                      : 'Ready to match roles against your resume'}
                  </p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
                    {hasSearchedJobs
                      ? exactSearchedLocation
                        ? 'CORA only returns roles verified for that exact city. Switch to Remote or broaden your search to see more openings.'
                        : 'Try broadening your company tiers, work mode, or location and search again.'
                      : 'Enter any city worldwide (or Remote), adjust filters, and click “Find Matching Jobs” to see exact-location roles.'}
                  </p>
                  {hasSearchedJobs && (
                    <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                      {onSwitchToRemote && (
                        <button
                          type="button"
                          onClick={onSwitchToRemote}
                          className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-[color,background-color,transform] duration-100 hover:bg-slate-800 active:scale-[0.98]"
                        >
                          <span>Switch to Remote</span>
                        </button>
                      )}
                      {onBroadenJobSearch && (
                        <button
                          type="button"
                          onClick={onBroadenJobSearch}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98]"
                        >
                          <span>Broaden Search</span>
                        </button>
                      )}
                      {!onBroadenJobSearch && activeFilterCount > 0 && onResetJobFilters && (
                        <button
                          type="button"
                          onClick={onResetJobFilters}
                          className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-slate-50 active:scale-[0.98]"
                        >
                          <RotateCcw className="size-3" aria-hidden="true" />
                          <span>Reset filters</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {jobs.map((job, idx) => {
                    const tierKey: CompanyTier =
                      job.company_type ?? 'tier2_midsize'
                    const tierLabel =
                      job.company_type_label ||
                      COMPANY_TIER_DEFAULT_LABELS[tierKey]
                    const tierBadgeStyle = COMPANY_TIER_BADGE_STYLES[tierKey]
                    const isDirectLink = job.link_type === 'direct'
                    const safeUrl = isSafeHttpUrl(job.apply_url)
                    const applyLabel = isDirectLink
                      ? 'Apply'
                      : 'Search & Apply'
                    const applySourceHint = isDirectLink
                      ? 'Direct posting'
                      : job.apply_source
                        ? `via ${job.apply_source}`
                        : null

                    return (
                      <article
                        key={`${job.title}-${job.company}-${idx}`}
                        style={{ animationDelay: `${Math.min(idx * 35, 180)}ms` }}
                        className="cora-card-in rounded-md border border-slate-200/90 bg-white p-4 transition-[border-color,background-color] duration-150 hover:border-slate-300 motion-reduce:transition-none"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-900">
                              {job.title}
                            </h3>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                              <span className="font-medium text-slate-800">
                                {job.company}
                              </span>
                              <span
                                className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${tierBadgeStyle}`}
                              >
                                {tierLabel}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <MapPin
                                  className="size-3 shrink-0 text-slate-400"
                                  aria-hidden="true"
                                />
                                <span>{job.location}</span>
                              </span>
                              {job.work_mode && (
                                <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                  {job.work_mode}
                                </span>
                              )}
                              {job.job_type && (
                                <span className="text-slate-400">
                                  {job.job_type}
                                </span>
                              )}
                              {job.experience_level && (
                                <span className="text-slate-400">
                                  · {job.experience_level}
                                </span>
                              )}
                            </div>
                          </div>

                          <span className="shrink-0 rounded-md border border-indigo-200/80 bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-indigo-700">
                            {job.match_score}% Match
                          </span>
                        </div>

                        <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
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
                          <div className="flex flex-wrap items-center gap-2">
                            {safeUrl ? (
                              <a
                                href={job.apply_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded text-xs font-semibold text-[#4F46E5] transition-colors duration-150 hover:text-indigo-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                              >
                                <span>{applyLabel}</span>
                                <ArrowUpRight
                                  className="size-3.5"
                                  aria-hidden="true"
                                />
                              </a>
                            ) : (
                              <span className="text-xs text-slate-400">
                                Link unavailable
                              </span>
                            )}
                            {applySourceHint && safeUrl && (
                              <span className="text-[11px] text-slate-400">
                                {applySourceHint}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {onTrackJob &&
                              (() => {
                                const tracked = isJobTracked(applications, job)
                                return (
                                  <button
                                    type="button"
                                    disabled={tracked}
                                    onClick={() => {
                                      if (!tracked) void onTrackJob(job)
                                    }}
                                    className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                                      tracked
                                        ? 'cursor-default border-emerald-200 bg-emerald-50 text-emerald-700'
                                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                                    }`}
                                  >
                                    {tracked ? (
                                      <>
                                        <Check
                                          className="size-3 text-emerald-600"
                                          aria-hidden="true"
                                        />
                                        <span>Tracked</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus
                                          className="size-3 text-slate-500"
                                          aria-hidden="true"
                                        />
                                        <span>Track</span>
                                      </>
                                    )}
                                  </button>
                                )
                              })()}
                            {onTailorJob && (
                              <button
                                type="button"
                                onClick={() => onTailorJob(job)}
                                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                              >
                                <Sparkles
                                  className="size-3 text-indigo-500"
                                  aria-hidden="true"
                                />
                                <span>Tailor Resume</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
