import { useEffect, useMemo, useRef, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import {
  ArrowLeft,
  FileText,
  FolderOpen,
  SquarePen,
  Trash2,
  X,
} from 'lucide-react'
import { AuthGate } from './components/AuthGate'
import { CoPilotPane } from './components/CoPilotPane'
import { DownloadMenu } from './components/DownloadMenu'
import { Navbar } from './components/Navbar'
import {
  PORTFOLIO_DESIGN_STYLES,
  PortfolioOnboardingCard,
} from './components/PortfolioOnboardingCard'
import { PortfolioWorkspace } from './components/PortfolioWorkspace'
import {
  type BuilderTab,
  ResumeBuilderPane,
} from './components/ResumeBuilderPane'
import { computeAtsScore } from './lib/atsScore'
import {
  apiCreateApplication,
  apiDeleteApplication,
  apiListApplications,
  apiUpdateApplication,
  createLocalApplication,
  isJobTracked,
  isSafeHttpUrl,
  readStoredApplications,
  writeStoredApplications,
} from './lib/jobApplications'
import { supabase } from './lib/supabase'
import {
  buildExportBaseName,
  exportResumeAsPng,
} from './lib/exportResumePng'
import {
  buildLiveResumeData,
  type CustomBulletRecord,
  parsePastedResumeText,
  type ProfileMode,
  type ProfileOverrides,
  SAMPLE_PROFILE_OVERRIDES,
  STARTER_PROFILE_OVERRIDES,
} from './data/mockCoraData'
import type {
  CareerRoadmapData,
  ChatMessage,
  CompanyPlaybookId,
  JobApplication,
  JobApplicationInput,
  JobOpportunity,
  JobSearchFilters,
  JobsSubTab,
  PortfolioDesignStyle,
  PortfolioDetailsInput,
  PortfolioFile,
  PortfolioFilesResponse,
  ResumeDocument,
  ResumeEntry,
  ResumeSectionKey,
  ResumeTemplateId,
  ToolkitToolId,
  VerifiedBullet,
} from './types/cora'

const TOOLKIT_DRAFTING_LABELS: Record<ToolkitToolId, string> = {
  cover_letter: 'Drafting cover letter...',
  linkedin_optimizer: 'Optimizing LinkedIn profile...',
  career_roadmap: 'Building career roadmap...',
}

const DEFAULT_LINKEDIN_SCREENSHOT_PROMPT =
  'Optimize my current LinkedIn profile from this screenshot.'

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024

function stripTransientMessageFields(msgs: ChatMessage[]): ChatMessage[] {
  return msgs.map(({ attachedImagePreviewUrl: _drop, ...rest }) => rest)
}

function resolveImageMimeType(file: File): string | null {
  const lowerType = (file.type || '').split(';')[0].trim().toLowerCase()
  if (lowerType === 'image/jpg') return 'image/jpeg'
  if (
    lowerType === 'image/png' ||
    lowerType === 'image/jpeg' ||
    lowerType === 'image/webp'
  ) {
    return lowerType
  }
  const lowerName = file.name.toLowerCase()
  if (lowerName.endsWith('.png')) return 'image/png'
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg'
  }
  if (lowerName.endsWith('.webp')) return 'image/webp'
  return null
}

function readFileAsBase64Image(
  file: File,
): Promise<{ imageData: string; mimeType: string }> {
  const mimeType = resolveImageMimeType(file)
  if (!mimeType) {
    return Promise.reject(
      new Error('Please upload a PNG, JPG, JPEG, or WebP image.'),
    )
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const commaIdx = result.indexOf(',')
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : ''
      if (!base64) {
        reject(new Error('Could not read the selected image file.'))
        return
      }
      resolve({ imageData: base64, mimeType })
    }
    reader.onerror = () => {
      reject(new Error('Could not read the selected image file.'))
    }
    reader.readAsDataURL(file)
  })
}

const DEFAULT_JOB_FILTERS: JobSearchFilters = {
  role: '',
  companyTypes: [],
  workMode: 'all',
  experienceLevel: 'all',
  jobType: 'all',
}

const CHAT_HISTORY_STORAGE_KEY = 'cora.chat_history.v1'
const LIBRARY_ITEMS_STORAGE_KEY = 'cora.library_items.v1'
const CAREER_ROADMAPS_STORAGE_KEY = 'cora.career_roadmaps.v1'
const PORTFOLIO_FILES_STORAGE_KEY = 'cora.portfolio_files.v1'
const PORTFOLIO_MESSAGES_STORAGE_KEY = 'cora.portfolio_messages.v1'
const TEMPLATE_STORAGE_KEY = 'cora.resume_template.v1'

interface CareerRoadmapRecord {
  id: string
  target_role: string
  roadmap_data: CareerRoadmapData
  completed_task_ids: string[]
  updated_at: string
}

function readStoredRoadmaps(): Record<string, CareerRoadmapRecord> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = window.localStorage.getItem(CAREER_ROADMAPS_STORAGE_KEY)
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return parsed as Record<string, CareerRoadmapRecord>
  } catch {
    return {}
  }
}

function writeStoredRoadmaps(
  roadmaps: Record<string, CareerRoadmapRecord>,
): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(
      CAREER_ROADMAPS_STORAGE_KEY,
      JSON.stringify(roadmaps),
    )
  } catch {
    // Ignore storage quota or private browsing errors
  }
}
const API_BASE_URL = (
  import.meta.env.VITE_API_URL?.trim() || 'http://localhost:8000'
).replace(/\/+$/, '')

const TEMPLATE_LABELS: Record<ResumeTemplateId, string> = {
  classic: 'Classic',
  modern: 'Modern',
  minimal: 'Minimal',
  executive: 'Executive',
}

function normalizeTemplateId(raw: unknown): ResumeTemplateId {
  if (
    raw === 'classic' ||
    raw === 'modern' ||
    raw === 'minimal' ||
    raw === 'executive'
  ) {
    return raw
  }
  return 'classic'
}

function readStoredTemplate(): ResumeTemplateId {
  if (typeof window === 'undefined') return 'classic'
  try {
    return normalizeTemplateId(window.localStorage.getItem(TEMPLATE_STORAGE_KEY))
  } catch {
    return 'classic'
  }
}

interface ChatApiResponse {
  reply: string
  resume_json: Record<string, unknown>
  verified_facts: string[]
  updated_section: ResumeSectionKey | null
  action_taken:
    | 'chat'
    | 'lock_fact'
    | 'edit_resume'
    | 'job_researcher'
    | 'change_template'
    | 'career_roadmap'
  jobs?: JobOpportunity[]
  target_location?: string | null
  template?: ResumeTemplateId | null
  roadmap_data?: CareerRoadmapData | null
  completed_task_ids?: string[]
}

interface ResearchJobsApiResponse {
  jobs: JobOpportunity[]
  cached?: boolean
  exact_location?: string | null
}

interface ParsePdfApiResponse {
  resume_json: Record<string, unknown>
  verified_facts: string[]
  filename: string
  summary_message: string
}

interface ResumeSessionState {
  profileMode: ProfileMode
  playbookId: CompanyPlaybookId | null
  profile: ProfileOverrides
  factsByProbe: Partial<Record<string, string>>
  verifiedProbes: string[]
  customEntries: ResumeEntry[]
  customBullets: CustomBulletRecord[]
  verifiedFacts?: string[]
  template?: ResumeTemplateId
  remoteResumeData?: {
    resume: ResumeDocument
    bullets: VerifiedBullet[]
  } | null
}

interface ChatHistoryItem {
  id: string
  title: string
  created_at: string
  updated_at: string
  messages: ChatMessage[]
  resume_json: ResumeDocument
  bullets: VerifiedBullet[]
  session_state: ResumeSessionState
}

interface LibraryItem {
  id: string
  kind: 'resume' | 'file'
  title: string
  target_role: string
  file_name?: string
  updated_at: string
  resume_json: ResumeDocument
  bullets: VerifiedBullet[]
  session_state: ResumeSessionState
}

function readStorageArray<T>(key: string): T[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as T[]) : []
  } catch {
    return []
  }
}

function writeStorageArray<T>(key: string, items: T[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, JSON.stringify(items))
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function buildChatTitle(msgs: ChatMessage[]): string {
  const firstUser = msgs.find((m) => m.role === 'user') ?? msgs[0]
  if (!firstUser) return 'Untitled Chat'
  const normalized = firstUser.content.replace(/\s+/g, ' ').trim()
  if (!normalized) return 'Untitled Chat'
  return normalized.length > 46
    ? `${normalized.slice(0, 46).trim()}…`
    : normalized
}

function buildLibraryTitle(
  resume: ResumeDocument,
  customEntries: ResumeEntry[],
): string {
  if (resume.candidateName) {
    return resume.candidateName
  }
  if (customEntries[0]?.title) {
    return customEntries[0].title
  }
  if (resume.headline) {
    return resume.headline
  }
  return 'Untitled Resume'
}

function normalizeBackendResume(
  raw: Record<string, unknown> | undefined,
  fallback: { resume: ResumeDocument; bullets: VerifiedBullet[] },
): { resume: ResumeDocument; bullets: VerifiedBullet[] } {
  if (!raw || typeof raw !== 'object') {
    return fallback
  }

  const resume: ResumeDocument = {
    candidateName:
      typeof raw.candidateName === 'string'
        ? raw.candidateName
        : fallback.resume.candidateName,
    headline:
      typeof raw.headline === 'string'
        ? raw.headline
        : fallback.resume.headline,
    email: typeof raw.email === 'string' ? raw.email : fallback.resume.email,
    phone: typeof raw.phone === 'string' ? raw.phone : fallback.resume.phone,
    location:
      typeof raw.location === 'string'
        ? raw.location
        : fallback.resume.location,
    links: Array.isArray(raw.links)
      ? raw.links.map((item) => String(item))
      : fallback.resume.links,
    summary:
      typeof raw.summary === 'string' ? raw.summary : fallback.resume.summary,
    skills: Array.isArray(raw.skills)
      ? (raw.skills as ResumeDocument['skills'])
      : fallback.resume.skills,
    experience: Array.isArray(raw.experience)
      ? (raw.experience as ResumeEntry[])
      : fallback.resume.experience,
    projects: Array.isArray(raw.projects)
      ? (raw.projects as ResumeEntry[])
      : fallback.resume.projects,
    education: Array.isArray(raw.education)
      ? (raw.education as ResumeDocument['education'])
      : fallback.resume.education,
    template:
      raw.template === 'classic' ||
      raw.template === 'modern' ||
      raw.template === 'minimal' ||
      raw.template === 'executive'
        ? raw.template
        : fallback.resume.template,
  }

  const bullets: VerifiedBullet[] = Array.isArray(raw.bullets)
    ? (raw.bullets as VerifiedBullet[])
    : fallback.bullets

  return { resume, bullets }
}

function createUuid(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16)
    const val = char === 'x' ? rand : (rand & 0x3) | 0x8
    return val.toString(16)
  })
}

function emptyResumeDocument(): ResumeDocument {
  return {
    candidateName: '',
    headline: '',
    email: '',
    phone: '',
    location: '',
    links: [],
    summary: '',
    skills: [],
    experience: [],
    projects: [],
    education: [],
  }
}

function createWelcomeMessage(): ChatMessage {
  return {
    id: 'welcome-greeting',
    role: 'assistant',
    content:
      "Hi! Tell me the role you're targeting or upload your resume to get started.",
  }
}

function deriveUserInitial(user: User | null): string {
  if (!user) return 'C'
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    ''
  const trimmedName = fullName.trim()
  if (trimmedName) {
    return trimmedName[0].toUpperCase()
  }
  const email = user.email?.trim() ?? ''
  if (email) {
    return email[0].toUpperCase()
  }
  return 'C'
}

function deriveUserDisplayName(user: User | null): string | null {
  if (!user) return null
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    ''
  if (fullName.trim()) {
    return fullName.trim()
  }
  return user.email ?? null
}

function deriveUserFirstName(user: User | null): string | null {
  if (!user) return null
  const fullName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    ''
  const first = fullName.trim().split(/\s+/)[0]
  return first || null
}

function formatUpdatedDate(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Recently'
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date)
}

function hasSavedResumeContent(
  resume: ResumeDocument,
  bullets: VerifiedBullet[],
): boolean {
  return Boolean(
    bullets.length > 0 ||
      resume.candidateName ||
      resume.headline ||
      resume.summary ||
      resume.skills.length > 0 ||
      resume.experience.length > 0 ||
      resume.projects.length > 0 ||
      resume.education.length > 0,
  )
}

function extractTopSkills(
  resume: ResumeDocument,
  limit = 8,
): { shown: string[]; extraCount: number } {
  const all: string[] = []
  const seen = new Set<string>()
  for (const group of resume.skills ?? []) {
    if (!group || !Array.isArray(group.items)) continue
    for (const rawItem of group.items) {
      const skill = String(rawItem ?? '').trim()
      const key = skill.toLowerCase()
      if (skill && !seen.has(key)) {
        seen.add(key)
        all.push(skill)
      }
    }
  }
  return {
    shown: all.slice(0, limit),
    extraCount: Math.max(0, all.length - limit),
  }
}

const PORTFOLIO_INTENT_VERBS =
  '(?:build|create|make|generate|design|craft|develop|want|need|venum|pannu|pannan|panna|open|launch|turn|convert|setup|show|help|start)'

function isPortfolioIntent(rawText: string): boolean {
  const text = rawText.replace(/\s+/g, ' ').trim().toLowerCase()
  if (!text || text.length > 220) return false
  if (!/\bportfolio\b/.test(text)) return false

  if (
    /^(?:my\s+|a\s+|new\s+)?portfolio(?:\s+(?:website|site|page|builder|workspace))?[!?.]*$/.test(
      text,
    ) ||
    /\bmy\s+portfolio\b/.test(text) ||
    /\bportfolio\s+(?:website|site|page|builder|workspace|tab)\b/.test(text) ||
    /\bresume\s+vachu\s+portfolio\b/.test(text)
  ) {
    return true
  }

  const verbBefore = new RegExp(`\\b${PORTFOLIO_INTENT_VERBS}\\b.*\\bportfolio\\b`)
  const verbAfter = new RegExp(`\\bportfolio\\b.*\\b${PORTFOLIO_INTENT_VERBS}\\b`)
  return verbBefore.test(text) || verbAfter.test(text)
}

function inferPortfolioDesignStyle(
  rawText: string,
): PortfolioDesignStyle | undefined {
  const lower = rawText.toLowerCase()
  if (
    /\b(?:grand|animated|glassmorph|parallax|wow|flashy|rich)\b/.test(lower)
  ) {
    return 'grand_animated'
  }
  if (/\b(?:developer dark|dark mode|dark theme|dark minimal|dark)\b/.test(lower)) {
    return 'developer_dark'
  }
  if (/\b(?:editorial|serif|magazine)\b/.test(lower)) {
    return 'editorial_serif'
  }
  if (/\b(?:minimal clean|minimalist|minimal)\b/.test(lower)) {
    return 'minimal_clean'
  }
  return undefined
}

function buildResumeJsonFromDetails(
  details: PortfolioDetailsInput,
): Record<string, unknown> {
  const skillItems = details.skills
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  const links = [details.github.trim(), details.linkedin.trim()].filter(Boolean)

  const projectLines = details.projects
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  const projects: ResumeEntry[] = []
  const bullets: VerifiedBullet[] = []

  projectLines.forEach((line, index) => {
    const match = line.match(/^(.+?)(?:\s+[—–-]\s+|:\s+)(.+)$/)
    const title = match ? match[1].trim() : line
    const description = match ? match[2].trim() : ''
    const entryId = `manual-proj-${index + 1}`
    projects.push({
      id: entryId,
      section: 'projects',
      title,
      organization: '',
      period: '',
    })
    if (description) {
      bullets.push({
        id: `manual-proj-bullet-${index + 1}`,
        entryId,
        probeKey: 'manual_portfolio_details',
        text: description,
        sourceFact: line,
        isLiveVerified: true,
      })
    }
  })

  return {
    candidateName: details.name.trim(),
    headline: details.targetRole.trim(),
    email: details.email.trim(),
    phone: '',
    location: '',
    links,
    summary: details.bio.trim(),
    skills:
      skillItems.length > 0 ? [{ category: 'Skills', items: skillItems }] : [],
    experience: [],
    projects,
    education: [],
    bullets,
  }
}

export function App() {
  const [profileMode, setProfileMode] = useState<ProfileMode>('starter')
  const [playbookId, setPlaybookId] = useState<CompanyPlaybookId | null>(null)
  const [attachedFileName, setAttachedFileName] = useState<string | null>(null)
  const [authUser, setAuthUser] = useState<User | null>(null)
  const [authInitialized, setAuthInitialized] = useState(!supabase)
  const [isGuestMode, setIsGuestMode] = useState(false)

  const [profile, setProfile] = useState<ProfileOverrides>(
    STARTER_PROFILE_OVERRIDES,
  )
  const [factsByProbe, setFactsByProbe] = useState<Partial<Record<string, string>>>(
    {},
  )
  const [verifiedProbes, setVerifiedProbes] = useState<string[]>([])
  const [customEntries, setCustomEntries] = useState<ResumeEntry[]>([])
  const [customBullets, setCustomBullets] = useState<CustomBulletRecord[]>([])
  const [verifiedFacts, setVerifiedFacts] = useState<string[]>([])
  const [remoteResumeData, setRemoteResumeData] = useState<{
    resume: ResumeDocument
    bullets: VerifiedBullet[]
  } | null>(null)

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    createWelcomeMessage(),
  ])
  const [draftInput, setDraftInput] = useState('')
  const [activeTool, setActiveTool] = useState<ToolkitToolId | null>(null)

  const [menuOpen, setMenuOpen] = useState(false)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [hoveredLibraryItemId, setHoveredLibraryItemId] = useState<
    string | null
  >(null)
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null)
  const [hasUserActivity, setHasUserActivity] = useState(false)
  const [isDrafting, setIsDrafting] = useState(false)
  const [draftingLabel, setDraftingLabel] = useState('Drafting')
  const [isExportingPdf, setIsExportingPdf] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [jobs, setJobs] = useState<JobOpportunity[]>([])
  const [isResearchingJobs, setIsResearchingJobs] = useState(false)
  const [hasSearchedJobs, setHasSearchedJobs] = useState(false)
  const [exactSearchedLocation, setExactSearchedLocation] = useState<
    string | null
  >(null)
  const [jobsError, setJobsError] = useState<string | null>(null)
  const [jobsSubTab, setJobsSubTab] = useState<JobsSubTab>('search')
  const [jobApplications, setJobApplications] = useState<JobApplication[]>([])
  const [isLoadingApplications, setIsLoadingApplications] = useState(false)
  const [applicationsError, setApplicationsError] = useState<string | null>(null)
  const [jobLocation, setJobLocation] = useState('')
  const [jobFilters, setJobFilters] =
    useState<JobSearchFilters>(DEFAULT_JOB_FILTERS)
  const [template, setTemplate] = useState<ResumeTemplateId>('classic')
  const [activeTab, setActiveTab] = useState<BuilderTab>('page')
  const [mobileView, setMobileView] = useState<'chat' | 'resume'>('chat')
  const [portfolioMobileView, setPortfolioMobileView] = useState<
    'chat' | 'workspace'
  >('workspace')
  const [portfolioFiles, setPortfolioFiles] = useState<PortfolioFile[]>(() =>
    readStorageArray<PortfolioFile>(PORTFOLIO_FILES_STORAGE_KEY),
  )
  const [portfolioMessages, setPortfolioMessages] = useState<ChatMessage[]>(() =>
    readStorageArray<ChatMessage>(PORTFOLIO_MESSAGES_STORAGE_KEY),
  )
  const [portfolioDraftInput, setPortfolioDraftInput] = useState('')
  const [portfolioCustomDesignPrompt, setPortfolioCustomDesignPrompt] =
    useState('')
  const [isGeneratingPortfolio, setIsGeneratingPortfolio] = useState(false)
  const [portfolioError, setPortfolioError] = useState<string | null>(null)
  const [portfolioDesignStyle, setPortfolioDesignStyle] =
    useState<PortfolioDesignStyle>('grand_animated')
  const [portfolioManualResume, setPortfolioManualResume] = useState<Record<
    string,
    unknown
  > | null>(null)
  const [hasUnseenResumeUpdate, setHasUnseenResumeUpdate] = useState(false)
  const [resumeUpdatePulse, setResumeUpdatePulse] = useState(false)
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 1023.98px)').matches
      : false,
  )
  const [highlightedSection, setHighlightedSection] =
    useState<ResumeSectionKey | null>(null)

  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const libraryButtonRef = useRef<HTMLButtonElement>(null)
  const requestAbortRef = useRef<AbortController | null>(null)
  const highlightTimerRef = useRef<number | null>(null)
  const pulseTimerRef = useRef<number | null>(null)
  const hoverPreviewTimerRef = useRef<number | null>(null)
  const previousUserIdRef = useRef<string | null>(null)
  const mobileViewRef = useRef<'chat' | 'resume'>('chat')
  const jobRoleEditedRef = useRef(false)
  const previewObjectUrlsRef = useRef<string[]>([])

  const [chatHistory, setChatHistory] = useState<ChatHistoryItem[]>(() =>
    readStorageArray<ChatHistoryItem>(CHAT_HISTORY_STORAGE_KEY),
  )
  const [libraryItems, setLibraryItems] = useState<LibraryItem[]>(() =>
    readStorageArray<LibraryItem>(LIBRARY_ITEMS_STORAGE_KEY),
  )
  const [roadmapsById, setRoadmapsById] = useState<
    Record<string, CareerRoadmapRecord>
  >(() => readStoredRoadmaps())

  const completedTasksByRoadmap = useMemo<Record<string, string[]>>(() => {
    const map: Record<string, string[]> = {}
    for (const [id, record] of Object.entries(roadmapsById)) {
      map[id] = Array.isArray(record.completed_task_ids)
        ? record.completed_task_ids
        : []
    }
    return map
  }, [roadmapsById])

  const liveResumeData = useMemo(() => {
    if (remoteResumeData) {
      return remoteResumeData
    }
    return buildLiveResumeData({
      profileMode,
      playbookId,
      profile,
      factsByProbe,
      verifiedProbes,
      customEntries,
      customBullets,
      uploadedFileName: attachedFileName,
    })
  }, [
    remoteResumeData,
    profileMode,
    playbookId,
    profile,
    factsByProbe,
    verifiedProbes,
    customEntries,
    customBullets,
    attachedFileName,
  ])

  const atsScore = useMemo(
    () => computeAtsScore(liveResumeData.resume, liveResumeData.bullets),
    [liveResumeData.resume, liveResumeData.bullets],
  )

  const currentSessionState = useMemo<ResumeSessionState>(
    () => ({
      profileMode,
      playbookId,
      profile,
      factsByProbe,
      verifiedProbes,
      customEntries,
      customBullets,
      verifiedFacts,
      template,
      remoteResumeData,
    }),
    [
      profileMode,
      playbookId,
      profile,
      factsByProbe,
      verifiedProbes,
      customEntries,
      customBullets,
      verifiedFacts,
      template,
      remoteResumeData,
    ],
  )

  useEffect(() => {
    if (!authInitialized || authUser || !isGuestMode) return
    if (typeof window === 'undefined') return
    try {
      window.localStorage.setItem(TEMPLATE_STORAGE_KEY, template)
    } catch {
      // Ignore storage quota or private browsing errors
    }
  }, [authInitialized, authUser, isGuestMode, template])

  useEffect(() => {
    mobileViewRef.current = mobileView
  }, [mobileView])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia('(max-width: 1023.98px)')
    const handleChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (authInitialized && !authUser && isGuestMode) {
      writeStorageArray(CHAT_HISTORY_STORAGE_KEY, chatHistory)
    }
  }, [authInitialized, authUser, isGuestMode, chatHistory])

  useEffect(() => {
    mobileViewRef.current = mobileView
  }, [mobileView])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const media = window.matchMedia('(max-width: 1023.98px)')
    const handleChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (authInitialized && !authUser && isGuestMode) {
      writeStorageArray(LIBRARY_ITEMS_STORAGE_KEY, libraryItems)
    }
  }, [authInitialized, authUser, isGuestMode, libraryItems])

  useEffect(() => {
    if (authInitialized && !authUser && isGuestMode) {
      writeStoredRoadmaps(roadmapsById)
    }
  }, [authInitialized, authUser, isGuestMode, roadmapsById])

  useEffect(() => {
    if (typeof window === 'undefined') return
    writeStorageArray(PORTFOLIO_FILES_STORAGE_KEY, portfolioFiles)
  }, [portfolioFiles])

  useEffect(() => {
    if (typeof window === 'undefined') return
    writeStorageArray(PORTFOLIO_MESSAGES_STORAGE_KEY, portfolioMessages)
  }, [portfolioMessages])

  useEffect(() => {
    if (!supabase) return
    const client = supabase
    let cancelled = false

    async function hydrateRemoteWorkspace(user: User | null) {
      if (cancelled) return

      if (!user) {
        previousUserIdRef.current = null
        setAuthUser(null)
        setActiveTab('page')
        setChatHistory(readStorageArray<ChatHistoryItem>(CHAT_HISTORY_STORAGE_KEY))
        setLibraryItems(readStorageArray<LibraryItem>(LIBRARY_ITEMS_STORAGE_KEY))
        setRoadmapsById(readStoredRoadmaps())
        setAuthInitialized(true)
        return
      }

      const isUserTransition = previousUserIdRef.current !== user.id
      previousUserIdRef.current = user.id
      setAuthUser(user)
      setIsGuestMode(false)

      if (isUserTransition) {
        if (requestAbortRef.current !== null) {
          requestAbortRef.current.abort()
          requestAbortRef.current = null
        }
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current)
          highlightTimerRef.current = null
        }
        setIsDrafting(false)
        setDraftingLabel('Drafting')
        setHighlightedSection(null)
        setProfileMode('starter')
        setPlaybookId(null)
        setAttachedFileName(null)
        setProfile(STARTER_PROFILE_OVERRIDES)
        setFactsByProbe({})
        setVerifiedProbes([])
        setCustomEntries([])
        setCustomBullets([])
        setMessages([createWelcomeMessage()])
        setDraftInput('')
        setActiveTool(null)
        setVerifiedFacts([])
        setRemoteResumeData(null)
        setActiveChatId(null)
        setActiveLibraryId(null)
        setHasUserActivity(false)
        setExportError(null)
        setJobs([])
        setIsResearchingJobs(false)
        setHasSearchedJobs(false)
        setExactSearchedLocation(null)
        setJobsError(null)
        setJobLocation('')
        setJobFilters(DEFAULT_JOB_FILTERS)
        jobRoleEditedRef.current = false
        setTemplate('classic')
        setActiveTab('page')
        setMenuOpen(false)
        setLibraryOpen(false)
        setChatHistory([])
        setLibraryItems([])
        setRoadmapsById({})
        setPortfolioFiles([])
        setPortfolioMessages([])
        setPortfolioDraftInput('')
        setPortfolioCustomDesignPrompt('')
        setPortfolioError(null)
        setPortfolioDesignStyle('grand_animated')
        setPortfolioManualResume(null)
        setJobsSubTab('search')
        setJobApplications([])
        setApplicationsError(null)
      }

      setAuthInitialized(true)

      if (!isUserTransition) return

      const [sessionsRes, libraryRes, roadmapsRes] = await Promise.all([
        client
          .from('sessions')
          .select('id, title, messages, resume_json, verified_facts, updated_at')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
        client
          .from('library_items')
          .select(
            'id, title, subtitle, resume_json, verified_facts, source, updated_at',
          )
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
        client
          .from('career_roadmaps')
          .select('id, target_role, roadmap_data, completed_task_ids, updated_at')
          .eq('user_id', user.id)
          .order('updated_at', { ascending: false }),
      ])

      if (cancelled) return

      if (!roadmapsRes.error && Array.isArray(roadmapsRes.data)) {
        const mappedRoadmaps: Record<string, CareerRoadmapRecord> = {}
        for (const row of roadmapsRes.data) {
          const rowId = String(row.id)
          if (!row.roadmap_data || typeof row.roadmap_data !== 'object') {
            continue
          }
          mappedRoadmaps[rowId] = {
            id: rowId,
            target_role: String(row.target_role || ''),
            roadmap_data: row.roadmap_data as CareerRoadmapData,
            completed_task_ids: Array.isArray(row.completed_task_ids)
              ? row.completed_task_ids.map((id) => String(id))
              : [],
            updated_at: String(row.updated_at),
          }
        }
        setRoadmapsById(mappedRoadmaps)
      }

      if (!sessionsRes.error && Array.isArray(sessionsRes.data)) {
        const mappedChats: ChatHistoryItem[] = sessionsRes.data.map((row) => {
          const normalized = normalizeBackendResume(
            row.resume_json as Record<string, unknown>,
            { resume: emptyResumeDocument(), bullets: [] },
          )
          const rowFacts = Array.isArray(row.verified_facts)
            ? (row.verified_facts as string[])
            : []
          return {
            id: String(row.id),
            title: String(row.title || 'Untitled Chat'),
            created_at: String(row.updated_at),
            updated_at: String(row.updated_at),
            messages: Array.isArray(row.messages)
              ? (row.messages as ChatMessage[])
              : [],
            resume_json: normalized.resume,
            bullets: normalized.bullets,
            session_state: {
              profileMode: 'starter',
              playbookId: null,
              profile: STARTER_PROFILE_OVERRIDES,
              factsByProbe: {},
              verifiedProbes: [],
              customEntries: [],
              customBullets: [],
              verifiedFacts: rowFacts,
              template: normalizeTemplateId(normalized.resume.template),
              remoteResumeData: normalized,
            },
          }
        })
        setChatHistory(mappedChats)
      }

      if (!libraryRes.error && Array.isArray(libraryRes.data)) {
        const mappedLibrary: LibraryItem[] = libraryRes.data.map((row) => {
          const normalized = normalizeBackendResume(
            row.resume_json as Record<string, unknown>,
            { resume: emptyResumeDocument(), bullets: [] },
          )
          const rowFacts = Array.isArray(row.verified_facts)
            ? (row.verified_facts as string[])
            : []
          return {
            id: String(row.id),
            kind: row.source === 'uploaded_pdf' ? 'file' : 'resume',
            title: String(row.title || 'Untitled Resume'),
            target_role: String(
              row.subtitle || normalized.resume.headline || 'Software Engineer',
            ),
            updated_at: String(row.updated_at),
            resume_json: normalized.resume,
            bullets: normalized.bullets,
            session_state: {
              profileMode: 'starter',
              playbookId: null,
              profile: STARTER_PROFILE_OVERRIDES,
              factsByProbe: {},
              verifiedProbes: [],
              customEntries: [],
              customBullets: [],
              verifiedFacts: rowFacts,
              template: normalizeTemplateId(normalized.resume.template),
              remoteResumeData: normalized,
            },
          }
        })
        setLibraryItems(mappedLibrary)
      }
    }

    void client.auth.getSession().then(({ data }) => {
      void hydrateRemoteWorkspace(data.session?.user ?? null)
    })

    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((_event, session) => {
      void hydrateRemoteWorkspace(session?.user ?? null)
    })

    return () => {
      cancelled = true
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (requestAbortRef.current !== null) {
        requestAbortRef.current.abort()
      }
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current)
      }
      if (hoverPreviewTimerRef.current !== null) {
        window.clearTimeout(hoverPreviewTimerRef.current)
      }
      for (const url of previewObjectUrlsRef.current) {
        URL.revokeObjectURL(url)
      }
      previewObjectUrlsRef.current = []
    }
  }, [])

  useEffect(() => {
    if (!menuOpen && !libraryOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      if (libraryOpen) {
        clearHoverPreview()
        setLibraryOpen(false)
        requestAnimationFrame(() => libraryButtonRef.current?.focus())
      } else if (menuOpen) {
        clearHoverPreview()
        setMenuOpen(false)
        requestAnimationFrame(() => menuButtonRef.current?.focus())
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [menuOpen, libraryOpen])

  function clearPendingTimers() {
    if (requestAbortRef.current !== null) {
      requestAbortRef.current.abort()
      requestAbortRef.current = null
    }
    setIsDrafting(false)
    setDraftingLabel('Drafting')
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = null
    }
    setHighlightedSection(null)
  }

  function triggerResumePulse() {
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current)
      pulseTimerRef.current = null
    }
    setResumeUpdatePulse(false)
    requestAnimationFrame(() => {
      setResumeUpdatePulse(true)
      pulseTimerRef.current = window.setTimeout(() => {
        setResumeUpdatePulse(false)
        pulseTimerRef.current = null
      }, 850)
    })
  }

  function triggerSectionHighlight(section: ResumeSectionKey | null) {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
      highlightTimerRef.current = null
    }
    setHighlightedSection(section)
    if (section) {
      triggerResumePulse()
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedSection(null)
        highlightTimerRef.current = null
      }, 1800)
    }
  }

  function hasSubstantiveResume(
    state: ResumeSessionState,
    resume: ResumeDocument,
    bulletCount: number,
  ): boolean {
    return (
      bulletCount > 0 ||
      state.customEntries.length > 0 ||
      Boolean(resume.candidateName) ||
      resume.skills.length > 0 ||
      resume.experience.length > 0 ||
      resume.projects.length > 0 ||
      resume.education.length > 0
    )
  }

  function syncSessionToSupabase(item: ChatHistoryItem) {
    if (!supabase || !authUser) return
    void supabase.from('sessions').upsert({
      id: item.id,
      user_id: authUser.id,
      title: item.title,
      messages: stripTransientMessageFields(item.messages),
      resume_json: {
        ...item.resume_json,
        template:
          item.session_state.template ?? item.resume_json.template ?? template,
        bullets: item.bullets,
      },
      verified_facts: item.session_state.verifiedFacts ?? [],
      updated_at: item.updated_at,
    })
  }

  function syncCareerRoadmapToSupabase(record: CareerRoadmapRecord) {
    if (!supabase || !authUser) return
    void supabase.from('career_roadmaps').upsert({
      id: record.id,
      user_id: authUser.id,
      target_role: record.target_role,
      roadmap_data: record.roadmap_data,
      completed_task_ids: record.completed_task_ids,
      updated_at: record.updated_at,
    })
  }

  function handleToggleRoadmapTask(
    roadmapId: string,
    taskId: string,
    roadmapData: CareerRoadmapData,
  ) {
    const existing = roadmapsById[roadmapId]
    const currentIds = Array.isArray(existing?.completed_task_ids)
      ? existing.completed_task_ids
      : []
    const nextIds = currentIds.includes(taskId)
      ? currentIds.filter((id) => id !== taskId)
      : [...currentIds, taskId]
    const updated: CareerRoadmapRecord = {
      id: roadmapId,
      target_role: roadmapData.target_role,
      roadmap_data: roadmapData,
      completed_task_ids: nextIds,
      updated_at: new Date().toISOString(),
    }
    setRoadmapsById((prev) => ({ ...prev, [roadmapId]: updated }))
    syncCareerRoadmapToSupabase(updated)
  }

  function syncLibraryItemToSupabase(item: LibraryItem) {
    if (!supabase || !authUser) return
    void supabase.from('library_items').upsert({
      id: item.id,
      user_id: authUser.id,
      title: item.title,
      subtitle: item.target_role,
      resume_json: {
        ...item.resume_json,
        template:
          item.session_state.template ?? item.resume_json.template ?? template,
        bullets: item.bullets,
      },
      verified_facts: item.session_state.verifiedFacts ?? [],
      source: item.kind === 'file' ? 'uploaded_pdf' : 'generated',
      updated_at: item.updated_at,
    })
  }

  function commitWorkspaceTurn(
    nextMessages: ChatMessage[],
    nextState: ResumeSessionState,
    uploadedFileName: string | null = null,
    skipLibrary = false,
    chatIdOverride?: string,
    libraryIdOverride?: string,
  ): string | null {
    const { resume, bullets } =
      nextState.remoteResumeData ??
      buildLiveResumeData({
        ...nextState,
        uploadedFileName,
      })
    const now = new Date().toISOString()
    let resolvedChatId: string | null = chatIdOverride ?? activeChatId

    if (nextMessages.some((msg) => msg.role === 'user')) {
      const chatId = resolvedChatId ?? createUuid()
      resolvedChatId = chatId
      if (!activeChatId) {
        setActiveChatId(chatId)
      }

      const existing = chatHistory.find((item) => item.id === chatId)
      const nextItem: ChatHistoryItem = {
        id: chatId,
        title: buildChatTitle(nextMessages),
        created_at: existing?.created_at ?? now,
        updated_at: now,
        messages: stripTransientMessageFields(nextMessages),
        resume_json: resume,
        bullets,
        session_state: nextState,
      }

      setChatHistory((prev) => [
        nextItem,
        ...prev.filter((item) => item.id !== chatId),
      ])
      syncSessionToSupabase(nextItem)
    }

    if (!skipLibrary && hasSubstantiveResume(nextState, resume, bullets.length)) {
      const libId = libraryIdOverride ?? activeLibraryId ?? createUuid()
      if (!activeLibraryId) {
        setActiveLibraryId(libId)
      }

      const existingLib = libraryItems.find((item) => item.id === libId)
      const nextLibraryItem: LibraryItem = {
        id: libId,
        kind: existingLib?.kind ?? 'resume',
        title: buildLibraryTitle(resume, nextState.customEntries),
        target_role: resume.headline || 'Software Engineer',
        file_name: existingLib?.file_name,
        updated_at: now,
        resume_json: resume,
        bullets,
        session_state: nextState,
      }

      setLibraryItems((prev) => [
        nextLibraryItem,
        ...prev.filter((item) => item.id !== libId),
      ])
      syncLibraryItemToSupabase(nextLibraryItem)
    }

    return resolvedChatId
  }

  function applySessionState(state: ResumeSessionState) {
    setProfileMode(state.profileMode)
    setPlaybookId(state.playbookId)
    setProfile(state.profile)
    setFactsByProbe(state.factsByProbe)
    setVerifiedProbes(state.verifiedProbes)
    setCustomEntries(state.customEntries)
    setCustomBullets(state.customBullets)
    setVerifiedFacts(state.verifiedFacts ?? [])
    setTemplate(
      normalizeTemplateId(
        state.template ?? state.remoteResumeData?.resume.template,
      ),
    )
    setRemoteResumeData(state.remoteResumeData ?? null)
  }

  function saveCurrentChatToHistory() {
    if (!hasUserActivity || !messages.some((msg) => msg.role === 'user')) return

    const idToSave = activeChatId ?? createUuid()
    const now = new Date().toISOString()
    const existing = chatHistory.find((item) => item.id === idToSave)
    const snapshot: ChatHistoryItem = {
      id: idToSave,
      title: buildChatTitle(messages),
      created_at: existing?.created_at ?? now,
      updated_at: now,
      messages: stripTransientMessageFields(messages),
      resume_json: liveResumeData.resume,
      bullets: liveResumeData.bullets,
      session_state: currentSessionState,
    }

    setChatHistory((prev) => [
      snapshot,
      ...prev.filter((item) => item.id !== idToSave),
    ])
    syncSessionToSupabase(snapshot)
  }

  function resetWorkspaceState() {
    clearPendingTimers()
    setProfileMode('starter')
    setPlaybookId(null)
    setAttachedFileName(null)
    setProfile(STARTER_PROFILE_OVERRIDES)
    setFactsByProbe({})
    setVerifiedProbes([])
    setCustomEntries([])
    setCustomBullets([])
    setMessages([createWelcomeMessage()])
    setDraftInput('')
    setActiveTool(null)
    setVerifiedFacts([])
    setRemoteResumeData(null)
    setActiveChatId(null)
    setActiveLibraryId(null)
    setHasUserActivity(false)
    setExportError(null)
    setJobs([])
    setIsResearchingJobs(false)
    setHasSearchedJobs(false)
    setExactSearchedLocation(null)
    setJobsError(null)
    setJobLocation('')
    setJobFilters(DEFAULT_JOB_FILTERS)
    jobRoleEditedRef.current = false
    setTemplate('classic')
    setActiveTab('page')
    setMobileView('chat')
    setHasUnseenResumeUpdate(false)
    setResumeUpdatePulse(false)
  }

  function handleNewChat() {
    saveCurrentChatToHistory()
    resetWorkspaceState()
    setLibraryOpen(false)
    setMenuOpen(false)
  }

  function handleRestoreChat(chatId: string) {
    const target = chatHistory.find((item) => item.id === chatId)
    if (!target) return

    clearPendingTimers()
    if (activeChatId !== chatId && messages.length > 0) {
      saveCurrentChatToHistory()
    }

    applySessionState(target.session_state)
    setMessages(target.messages)
    setDraftInput('')
    setActiveTool(null)
    setAttachedFileName(null)
    setActiveChatId(target.id)
    setActiveLibraryId(null)
    setHasUserActivity(true)
    setLibraryOpen(false)
    setMenuOpen(false)
  }

  function handleDeleteChat(chatId: string) {
    setChatHistory((prev) => prev.filter((item) => item.id !== chatId))
    if (activeChatId === chatId) {
      setActiveChatId(null)
    }
    if (supabase && authUser) {
      void supabase
        .from('sessions')
        .delete()
        .eq('id', chatId)
        .eq('user_id', authUser.id)
    }
  }

  async function getAuthHeaders(): Promise<Record<string, string>> {
    if (!supabase || !authUser) return {}
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  }

  function clearHoverPreview() {
    if (hoverPreviewTimerRef.current !== null) {
      window.clearTimeout(hoverPreviewTimerRef.current)
      hoverPreviewTimerRef.current = null
    }
    setHoveredLibraryItemId(null)
  }

  function scheduleHoverPreview(itemId: string) {
    if (isMobileViewport) return
    if (hoverPreviewTimerRef.current !== null) {
      window.clearTimeout(hoverPreviewTimerRef.current)
    }
    hoverPreviewTimerRef.current = window.setTimeout(() => {
      setHoveredLibraryItemId(itemId)
      hoverPreviewTimerRef.current = null
    }, 120)
  }

  function handleOpenLibraryItem(itemId: string) {
    const target = libraryItems.find((item) => item.id === itemId)
    if (!target) return

    clearHoverPreview()
    const resolvedResume =
      target.session_state.remoteResumeData?.resume ?? target.resume_json
    const resolvedBullets =
      target.session_state.remoteResumeData?.bullets ?? target.bullets
    const resolvedTemplate = normalizeTemplateId(
      target.session_state.template ?? resolvedResume.template,
    )
    const nextRemote =
      target.session_state.remoteResumeData ??
      (hasSavedResumeContent(resolvedResume, resolvedBullets)
        ? {
            resume: { ...resolvedResume, template: resolvedTemplate },
            bullets: resolvedBullets,
          }
        : null)

    applySessionState({
      ...target.session_state,
      template: resolvedTemplate,
      remoteResumeData: nextRemote
        ? {
            resume: { ...nextRemote.resume, template: resolvedTemplate },
            bullets: nextRemote.bullets,
          }
        : null,
    })
    setAttachedFileName(
      target.kind === 'file' && !nextRemote
        ? (target.file_name ?? target.title)
        : null,
    )
    const savedLoc = resolvedResume.location?.trim() ?? ''
    if (savedLoc && !jobLocation.trim()) {
      setJobLocation(savedLoc)
    }
    const savedRole = resolvedResume.headline?.trim() ?? ''
    if (savedRole) {
      jobRoleEditedRef.current = false
      setJobFilters((prev) => ({ ...prev, role: savedRole }))
    }
    setActiveLibraryId(target.id)
    setActiveTab('page')
    setHasUnseenResumeUpdate(false)
    setLibraryOpen(false)
    setMenuOpen(false)
    if (isMobileViewport) {
      setMobileView('resume')
    }
    triggerResumePulse()
  }

  function handleDeleteLibraryItem(itemId: string) {
    if (hoveredLibraryItemId === itemId) {
      clearHoverPreview()
    }
    setLibraryItems((prev) => prev.filter((item) => item.id !== itemId))
    if (activeLibraryId === itemId) {
      setActiveLibraryId(null)
    }
    if (supabase && authUser) {
      void supabase
        .from('library_items')
        .delete()
        .eq('id', itemId)
        .eq('user_id', authUser.id)
    }
  }

  function handleExportPdf() {
    setExportError(null)
    const previousTitle = document.title
    document.title = buildExportBaseName(liveResumeData.resume.candidateName)

    const restoreTitle = () => {
      document.title = previousTitle
      window.removeEventListener('afterprint', restoreTitle)
    }
    window.addEventListener('afterprint', restoreTitle)

    // Let the browser print dialog render the vector, selectable-text A4 sheet
    requestAnimationFrame(() => {
      try {
        window.print()
      } catch {
        setExportError('Unable to open the print dialog for PDF export.')
        restoreTitle()
      }
      window.setTimeout(restoreTitle, 1500)
    })
  }

  async function handleExportPng() {
    if (isExportingPdf) return
    setExportError(null)
    setIsExportingPdf(true)

    try {
      await exportResumeAsPng(
        liveResumeData.resume,
        liveResumeData.bullets,
        template,
      )
    } catch {
      setExportError('Unable to generate the PNG snapshot right now.')
    } finally {
      setIsExportingPdf(false)
    }
  }

  function handleChangeJobFilters(next: JobSearchFilters) {
    if (next.role !== jobFilters.role) {
      jobRoleEditedRef.current = true
    }
    setJobFilters(next)
  }

  function handleResetJobFilters() {
    setJobFilters((prev) => ({
      ...prev,
      companyTypes: [],
      workMode: 'all',
      experienceLevel: 'all',
      jobType: 'all',
    }))
  }

  async function handleResearchJobs(overrides?: {
    location?: string
    filters?: JobSearchFilters
  }) {
    if (isResearchingJobs) return
    const nextLocation = (overrides?.location ?? jobLocation).trim()
    const nextFilters = overrides?.filters ?? jobFilters
    setJobsError(null)
    setIsResearchingJobs(true)

    try {
      const authHeaders = await getAuthHeaders()
      const response = await fetch(`${API_BASE_URL}/api/v1/research-jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          resume_json: {
            ...liveResumeData.resume,
            bullets: liveResumeData.bullets,
          },
          location: nextLocation || undefined,
          role: nextFilters.role.trim() || undefined,
          company_types: nextFilters.companyTypes,
          work_mode: nextFilters.workMode,
          experience_level: nextFilters.experienceLevel,
          job_type: nextFilters.jobType,
        }),
      })

      if (!response.ok) {
        let detail = `Unable to fetch job matches (HTTP ${response.status}).`
        try {
          const err = (await response.json()) as { detail?: string }
          if (err?.detail) detail = err.detail
        } catch {
          // Ignore non-JSON error
        }
        setJobsError(detail)
        return
      }

      const data = (await response.json()) as ResearchJobsApiResponse
      const nextJobs = Array.isArray(data.jobs) ? data.jobs : []
      setJobs(nextJobs)
      setExactSearchedLocation(data.exact_location ?? null)
      setHasSearchedJobs(true)
      setActiveTab('jobs')
      setJobsSubTab('search')
    } catch {
      setJobsError(
        `Unable to reach backend at ${API_BASE_URL} to research jobs.`,
      )
    } finally {
      setIsResearchingJobs(false)
    }
  }

  function handleSwitchToRemote() {
    const nextFilters: JobSearchFilters = { ...jobFilters, workMode: 'remote' }
    setJobLocation('Remote')
    setJobFilters(nextFilters)
    void handleResearchJobs({ location: 'Remote', filters: nextFilters })
  }

  function handleBroadenJobSearch() {
    const nextFilters: JobSearchFilters = {
      ...jobFilters,
      companyTypes: [],
      workMode: 'all',
      experienceLevel: 'all',
      jobType: 'all',
    }
    setJobLocation('')
    setJobFilters(nextFilters)
    void handleResearchJobs({ location: '', filters: nextFilters })
  }

  useEffect(() => {
    let cancelled = false
    async function loadApplications() {
      setApplicationsError(null)
      if (authUser && supabase) {
        setIsLoadingApplications(true)
        try {
          const authHeaders = await getAuthHeaders()
          const rows = await apiListApplications(API_BASE_URL, authHeaders)
          if (!cancelled) {
            setJobApplications(rows)
          }
        } catch (err) {
          if (!cancelled) {
            setApplicationsError(
              err instanceof Error
                ? err.message
                : 'Unable to load job applications.',
            )
          }
        } finally {
          if (!cancelled) {
            setIsLoadingApplications(false)
          }
        }
        return
      }
      if (!cancelled) {
        setIsLoadingApplications(false)
        setJobApplications(readStoredApplications())
      }
    }
    if (authInitialized) {
      void loadApplications()
    }
    return () => {
      cancelled = true
    }
  }, [authInitialized, authUser])

  function handleOpenJobTracker() {
    setActiveTab('jobs')
    setJobsSubTab('applications')
    setMobileView('resume')
  }

  async function handleCreateApplication(input: JobApplicationInput) {
    setApplicationsError(null)
    if (authUser && supabase) {
      try {
        const authHeaders = await getAuthHeaders()
        const created = await apiCreateApplication(
          API_BASE_URL,
          authHeaders,
          input,
        )
        setJobApplications((prev) => [created, ...prev])
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to save application.'
        setApplicationsError(msg)
        throw err
      }
      return
    }
    const local = createLocalApplication(input)
    setJobApplications((prev) => {
      const next = [local, ...prev]
      writeStoredApplications(next)
      return next
    })
  }

  async function handleUpdateApplication(
    appId: string,
    patch: Partial<JobApplicationInput>,
  ) {
    setApplicationsError(null)
    if (authUser && supabase) {
      try {
        const authHeaders = await getAuthHeaders()
        const updated = await apiUpdateApplication(
          API_BASE_URL,
          authHeaders,
          appId,
          patch,
        )
        setJobApplications((prev) =>
          prev.map((item) => (item.id === appId ? updated : item)),
        )
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to update application.'
        setApplicationsError(msg)
        throw err
      }
      return
    }
    setJobApplications((prev) => {
      const nowIso = new Date().toISOString()
      const next = prev.map((item) => {
        if (item.id !== appId) return item
        return {
          ...item,
          ...(patch.company !== undefined ? { company: patch.company.trim() } : {}),
          ...(patch.role !== undefined ? { role: patch.role.trim() } : {}),
          ...(patch.location !== undefined ? { location: patch.location.trim() } : {}),
          ...(patch.job_url !== undefined ? { job_url: patch.job_url.trim() } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...(patch.applied_date !== undefined
            ? { applied_date: patch.applied_date?.trim() || null }
            : {}),
          ...(patch.salary !== undefined ? { salary: patch.salary.trim() } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes.trim() } : {}),
          updated_at: nowIso,
        }
      })
      writeStoredApplications(next)
      return next
    })
  }

  async function handleDeleteApplication(appId: string) {
    setApplicationsError(null)
    if (authUser && supabase) {
      try {
        const authHeaders = await getAuthHeaders()
        await apiDeleteApplication(API_BASE_URL, authHeaders, appId)
        setJobApplications((prev) => prev.filter((item) => item.id !== appId))
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Unable to delete application.'
        setApplicationsError(msg)
      }
      return
    }
    setJobApplications((prev) => {
      const next = prev.filter((item) => item.id !== appId)
      writeStoredApplications(next)
      return next
    })
  }

  async function handleTrackJob(job: JobOpportunity) {
    if (isJobTracked(jobApplications, job)) return
    const safeUrl = isSafeHttpUrl(job.apply_url) ? job.apply_url : ''
    try {
      await handleCreateApplication({
        company: job.company,
        role: job.title,
        location: job.location,
        job_url: safeUrl,
        status: 'Saved',
      })
    } catch {
      // Error surfaced via applicationsError alert banner
    }
  }

  function handleGenerateCoverLetterForApplication(app: JobApplication) {
    const contextLines = [
      `Write a tailored cover letter for the ${app.role} role at ${app.company}.`,
    ]
    const details: string[] = []
    if (app.location) details.push(`Location: ${app.location}`)
    if (app.salary) details.push(`Compensation: ${app.salary}`)
    if (app.job_url && isSafeHttpUrl(app.job_url)) {
      details.push(`Job URL: ${app.job_url}`)
    }
    if (details.length > 0) contextLines.push(details.join(' | '))
    if (app.notes) contextLines.push(`Notes: ${app.notes}`)
    contextLines.push('Paste the full job description here if you have it.')

    setActiveTool('cover_letter')
    setDraftInput(contextLines.join('\n'))
    setMobileView('chat')
  }

  function handleTailorJob(job: JobOpportunity) {
    const metaParts = [
      job.company_type_label,
      job.location,
      job.work_mode,
      job.job_type,
      job.experience_level,
    ].filter(Boolean)
    const metaText = metaParts.length > 0 ? ` (${metaParts.join(' · ')})` : ''
    const matchedText =
      job.matching_skills.length > 0
        ? ` My matching skills: ${job.matching_skills.join(', ')}.`
        : ''
    const missingText =
      job.missing_skills.length > 0
        ? ` Missing skills mentioned: ${job.missing_skills.join(', ')}—ask me if I have experience with any of them so we can weave verified details in.`
        : ''
    const prompt = `Help me tailor my resume for ${job.title} at ${job.company}${metaText}.${matchedText}${missingText}`

    setMobileView('chat')
    if (isDrafting) {
      setDraftInput(prompt)
      return
    }
    void handleSendMessage(prompt)
  }

  function handleContinueAsGuest() {
    resetWorkspaceState()
    setTemplate(readStoredTemplate())
    setChatHistory(readStorageArray<ChatHistoryItem>(CHAT_HISTORY_STORAGE_KEY))
    setLibraryItems(readStorageArray<LibraryItem>(LIBRARY_ITEMS_STORAGE_KEY))
    setRoadmapsById(readStoredRoadmaps())
    setMenuOpen(false)
    setLibraryOpen(false)
    setIsGuestMode(true)
  }

  async function handleSignOut() {
    previousUserIdRef.current = null
    if (supabase) {
      await supabase.auth.signOut()
    }
    setAuthUser(null)
    setIsGuestMode(false)
    setRoadmapsById({})
    setPortfolioFiles([])
    setPortfolioMessages([])
    setPortfolioDraftInput('')
    setPortfolioCustomDesignPrompt('')
    setPortfolioError(null)
    setPortfolioDesignStyle('grand_animated')
    setPortfolioManualResume(null)
    setJobsSubTab('search')
    setJobApplications(readStoredApplications())
    setApplicationsError(null)
    resetWorkspaceState()
    setMenuOpen(false)
    setLibraryOpen(false)
  }

  async function handleSendMessage(
    overrideText?: string,
    options?: {
      resumeData?: { resume: ResumeDocument; bullets: VerifiedBullet[] }
      verifiedFacts?: string[]
      baseMessages?: ChatMessage[]
      baseState?: ResumeSessionState
      chatIdOverride?: string
      libraryIdOverride?: string
      skipAppendUserMessage?: boolean
      forceSend?: boolean
      targetLocationOverride?: string
      attachedFileNameOverride?: string
      attachedImagePreviewUrl?: string
      activeToolOverride?: ToolkitToolId | null
      imagePayload?: { imageData: string; mimeType: string }
    },
  ) {
    if (isDrafting && !options?.forceSend) return
    const textToSend = (overrideText ?? draftInput).trim()
    if (!textToSend && !attachedFileName && !options?.imagePayload) return

    const effectiveContent =
      textToSend ||
      (options?.imagePayload
        ? DEFAULT_LINKEDIN_SCREENSHOT_PROMPT
        : `Uploaded ${attachedFileName} for ATS review.`)
    const sentJobLocation = (
      options?.targetLocationOverride ?? jobLocation
    ).trim()
    const sentActiveTool: ToolkitToolId | null =
      options?.activeToolOverride !== undefined
        ? options.activeToolOverride
        : overrideText
          ? null
          : activeTool

    const snapshotState: ResumeSessionState = options?.baseState ?? {
      profileMode,
      playbookId,
      profile,
      factsByProbe,
      verifiedProbes,
      customEntries,
      customBullets,
      verifiedFacts,
      template,
      remoteResumeData,
    }
    const snapshotResumeData = options?.resumeData ?? liveResumeData
    const snapshotVerifiedFacts = options?.verifiedFacts ?? verifiedFacts

    // Auto-switch from main dashboard chat to Portfolio Workspace on portfolio intent
    if (
      !sentActiveTool &&
      !options?.imagePayload &&
      isPortfolioIntent(effectiveContent)
    ) {
      if (options?.baseMessages) {
        setMessages(options.baseMessages)
      }
      const inferredStyle = inferPortfolioDesignStyle(effectiveContent)
      const effectiveStyle = inferredStyle ?? portfolioDesignStyle
      if (inferredStyle) {
        setPortfolioDesignStyle(inferredStyle)
      }
      if (!overrideText) {
        setDraftInput('')
      }
      if (attachedFileName && !options?.attachedFileNameOverride) {
        setAttachedFileName(null)
      }
      setActiveTab('portfolio')
      const hasResume = hasSavedResumeContent(
        snapshotResumeData.resume,
        snapshotResumeData.bullets,
      )
      if (hasResume) {
        setPortfolioManualResume(null)
        setPortfolioMobileView('workspace')
        void handleGeneratePortfolio(effectiveContent, {
          forceFresh: portfolioFiles.length === 0,
          resumeOverride: {
            ...snapshotResumeData.resume,
            bullets: snapshotResumeData.bullets,
          },
          designStyleOverride: effectiveStyle,
        })
      } else {
        setPortfolioMobileView('chat')
      }
      return
    }
    const snapshotAttachedFile = options?.skipAppendUserMessage
      ? null
      : (options?.attachedFileNameOverride ?? attachedFileName)
    const baseMessages = options?.baseMessages ?? messages

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: effectiveContent,
      attachedFileName: snapshotAttachedFile ?? undefined,
      attachedImagePreviewUrl: options?.attachedImagePreviewUrl,
      activeTool: sentActiveTool ?? undefined,
    }

    const pendingMessages = options?.skipAppendUserMessage
      ? baseMessages
      : [...baseMessages, userMsg]
    const requestMessages = options?.skipAppendUserMessage
      ? [...baseMessages, { role: 'user' as const, content: effectiveContent }]
      : pendingMessages

    if (!options?.skipAppendUserMessage) {
      setMessages(pendingMessages)
    }
    setHasUserActivity(true)
    setIsDrafting(true)
    setDraftingLabel(
      sentActiveTool === 'linkedin_optimizer' && options?.imagePayload
        ? 'Analyzing LinkedIn profile...'
        : sentActiveTool
          ? TOOLKIT_DRAFTING_LABELS[sentActiveTool]
          : 'Drafting',
    )
    if (!overrideText) {
      setDraftInput('')
      setActiveTool(null)
    }
    if (snapshotAttachedFile && !options?.attachedFileNameOverride) {
      setAttachedFileName(null)
    }

    if (requestAbortRef.current !== null) {
      requestAbortRef.current.abort()
    }
    const controller = new AbortController()
    requestAbortRef.current = controller

    try {
      const authHeaders = await getAuthHeaders()
      if (controller.signal.aborted) return
      const response = await fetch(`${API_BASE_URL}/api/v1/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        signal: controller.signal,
        body: JSON.stringify({
          messages: requestMessages.map((msg) => ({
            role: msg.role,
            content: msg.content,
          })),
          resume_json: {
            ...snapshotResumeData.resume,
            template: snapshotState.template ?? template,
            bullets: snapshotResumeData.bullets,
          },
          verified_facts: snapshotVerifiedFacts,
          target_location: sentJobLocation || undefined,
          template: snapshotState.template ?? template,
          active_tool: sentActiveTool ?? undefined,
          image_data: options?.imagePayload?.imageData,
          mime_type: options?.imagePayload?.mimeType,
        }),
      })

      if (!response.ok) {
        let serverDetail: string | null = null
        try {
          const errBody = (await response.json()) as { detail?: string }
          if (errBody?.detail) {
            serverDetail = errBody.detail
          }
        } catch {
          // Ignore non-JSON error body
        }
        const httpErr = new Error(serverDetail ?? `HTTP ${response.status}`)
        if (serverDetail) {
          httpErr.name = 'CoraApiError'
        }
        throw httpErr
      }

      let data: ChatApiResponse | null = null
      const contentType = response.headers.get('content-type') || ''
      if (contentType.includes('text/event-stream') && response.body) {
        const reader = response.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let streamedText = ''
        const streamMsgId = `assistant-${Date.now() + 1}`
        let insertedStreamMsg = false

        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          const events = buffer.split('\n\n')
          buffer = events.pop() ?? ''

          for (const rawEvent of events) {
            const dataLine = rawEvent
              .split('\n')
              .find((line) => line.startsWith('data:'))
            if (!dataLine) continue
            const jsonText = dataLine.slice(5).trim()
            if (!jsonText) continue
            const parsed = JSON.parse(jsonText) as Record<string, unknown>

            if (parsed.type === 'status' && typeof parsed.label === 'string') {
              setDraftingLabel(parsed.label)
            } else if (
              parsed.type === 'delta' &&
              typeof parsed.text === 'string'
            ) {
              streamedText += parsed.text
              if (!insertedStreamMsg) {
                insertedStreamMsg = true
                setIsDrafting(false)
              }
              setMessages([
                ...pendingMessages,
                {
                  id: streamMsgId,
                  role: 'assistant',
                  content: streamedText,
                },
              ])
            } else if (parsed.type === 'error') {
              throw new Error(String(parsed.detail || 'Stream error'))
            } else if (parsed.type === 'done') {
              data = parsed as unknown as ChatApiResponse
            }
          }
        }
      } else {
        data = (await response.json()) as ChatApiResponse
      }

      if (!data) {
        throw new Error('Empty stream response')
      }
      const nextResumeData = normalizeBackendResume(
        data.resume_json,
        snapshotResumeData,
      )
      const nextVerifiedFacts = Array.isArray(data.verified_facts)
        ? data.verified_facts
        : snapshotVerifiedFacts

      const statusBySection: Record<ResumeSectionKey, string> = {
        summary: 'Updated Summary',
        skills: 'Updated Skills',
        experience: 'Locked into Experience',
        projects: 'Locked into Projects',
        education: 'Updated Education',
      }

      const switchedTemplate =
        data.template &&
        (data.template === 'classic' ||
          data.template === 'modern' ||
          data.template === 'minimal' ||
          data.template === 'executive')
          ? data.template
          : null
      const resolvedTemplate =
        switchedTemplate ?? snapshotState.template ?? template
      const syncedResumeData = switchedTemplate
        ? {
            resume: { ...nextResumeData.resume, template: switchedTemplate },
            bullets: nextResumeData.bullets,
          }
        : nextResumeData

      const rawRoadmap = data.roadmap_data
      const roadmapData =
        rawRoadmap &&
        typeof rawRoadmap === 'object' &&
        Array.isArray(rawRoadmap.phases) &&
        rawRoadmap.phases.length > 0
          ? rawRoadmap
          : undefined
      const roadmapId = roadmapData ? createUuid() : undefined

      if (roadmapData && roadmapId) {
        const nextRoadmapRecord: CareerRoadmapRecord = {
          id: roadmapId,
          target_role: roadmapData.target_role,
          roadmap_data: roadmapData,
          completed_task_ids: Array.isArray(data.completed_task_ids)
            ? data.completed_task_ids.map((id) => String(id))
            : [],
          updated_at: new Date().toISOString(),
        }
        setRoadmapsById((prev) => ({
          ...prev,
          [roadmapId]: nextRoadmapRecord,
        }))
        syncCareerRoadmapToSupabase(nextRoadmapRecord)
      }

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content: data.reply,
        roadmapId,
        roadmapData,
        statusLabel:
          data.action_taken === 'change_template' && switchedTemplate
            ? `Switched to ${TEMPLATE_LABELS[switchedTemplate]} Layout`
            : data.updated_section && data.action_taken !== 'chat'
              ? statusBySection[data.updated_section]
              : undefined,
      }

      const nextState: ResumeSessionState = {
        ...snapshotState,
        verifiedFacts: nextVerifiedFacts,
        template: resolvedTemplate,
        remoteResumeData: syncedResumeData,
      }
      const finalMessages = [...pendingMessages, assistantMsg]

      setVerifiedFacts(nextVerifiedFacts)
      setRemoteResumeData(syncedResumeData)
      if (switchedTemplate) {
        setTemplate(switchedTemplate)
      }
      setMessages(finalMessages)
      commitWorkspaceTurn(
        finalMessages,
        nextState,
        null,
        false,
        options?.chatIdOverride,
        options?.libraryIdOverride,
      )

      if (data.updated_section) {
        triggerSectionHighlight(data.updated_section)
      }
      if (
        Boolean(data.updated_section && data.action_taken !== 'chat') ||
        Boolean(switchedTemplate) ||
        (Array.isArray(data.jobs) && data.jobs.length > 0)
      ) {
        triggerResumePulse()
        if (mobileViewRef.current === 'chat') {
          setHasUnseenResumeUpdate(true)
        }
      }
      const returnedLocation =
        typeof data.target_location === 'string'
          ? data.target_location.trim()
          : ''
      if (returnedLocation && returnedLocation !== sentJobLocation) {
        setJobLocation(returnedLocation)
      }
      const parsedHeadline = syncedResumeData.resume.headline.trim()
      if (parsedHeadline && !jobRoleEditedRef.current) {
        setJobFilters((prev) =>
          prev.role === parsedHeadline ? prev : { ...prev, role: parsedHeadline },
        )
      }
      if (
        data.action_taken === 'job_researcher' ||
        (Array.isArray(data.jobs) && data.jobs.length > 0)
      ) {
        const nextChatJobs = Array.isArray(data.jobs) ? data.jobs : []
        setJobs(nextChatJobs)
        setExactSearchedLocation(returnedLocation || sentJobLocation || null)
        setHasSearchedJobs(true)
        setActiveTab('jobs')
        setJobsSubTab('search')
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }

      const errorMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content:
          error instanceof Error && error.name === 'CoraApiError'
            ? error.message
            : `Unable to reach the CORA backend at ${API_BASE_URL}. Start the FastAPI server (\`uvicorn main:app --reload\`) and try again.`,
      }
      const finalMessages = [...pendingMessages, errorMsg]
      setMessages(finalMessages)
      commitWorkspaceTurn(
        finalMessages,
        snapshotState,
        null,
        false,
        options?.chatIdOverride,
        options?.libraryIdOverride,
      )
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null
        setIsDrafting(false)
        setDraftingLabel('Drafting')
      }
    }
  }

  function handleEditMessage(messageId: string, nextContent: string) {
    if (isDrafting) return
    const trimmed = nextContent.trim()
    if (!trimmed) return
    const targetIndex = messages.findIndex((msg) => msg.id === messageId)
    if (targetIndex === -1) return
    const targetMsg = messages[targetIndex]
    if (targetMsg.role !== 'user') return
    const truncatedBase = messages.slice(0, targetIndex)
    void handleSendMessage(trimmed, {
      baseMessages: truncatedBase,
      attachedFileNameOverride: targetMsg.attachedFileName,
      activeToolOverride: targetMsg.activeTool ?? null,
    })
  }

  async function handleAttachPdf(
    file: File,
    userMessage?: string,
    tool?: ToolkitToolId | null,
  ) {
    if (isDrafting) return

    const snapshotState: ResumeSessionState = {
      profileMode,
      playbookId,
      profile,
      factsByProbe,
      verifiedProbes,
      customEntries,
      customBullets,
      verifiedFacts,
      template,
      remoteResumeData,
    }
    const snapshotResumeData = liveResumeData

    const lowerName = file.name.toLowerCase()
    const isPdf =
      lowerName.endsWith('.pdf') || file.type === 'application/pdf'
    const isImage =
      /\.(png|jpe?g|webp)$/i.test(lowerName) ||
      ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)
    const fileLabel = isImage ? 'image' : 'PDF'
    const trimmedMessage = (userMessage ?? '').trim()
    const hasCustomMessage = trimmedMessage.length > 0

    // LinkedIn Optimizer Mode 2: analyze screenshot directly via Gemini multimodal chat
    if (tool === 'linkedin_optimizer' && isImage) {
      if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
        const msg =
          file.size === 0
            ? 'The selected image file is empty. Please choose a valid PNG, JPG, JPEG, or WebP screenshot.'
            : 'That image exceeds the 5 MB upload limit. Please upload a smaller screenshot.'
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now() + 1}`,
            role: 'assistant',
            content: msg,
          },
        ])
        return
      }
      try {
        const imagePayload = await readFileAsBase64Image(file)
        const previewUrl = URL.createObjectURL(file)
        previewObjectUrlsRef.current.push(previewUrl)
        setActiveTool(null)
        await handleSendMessage(
          trimmedMessage || DEFAULT_LINKEDIN_SCREENSHOT_PROMPT,
          {
            activeToolOverride: 'linkedin_optimizer',
            attachedFileNameOverride: file.name,
            attachedImagePreviewUrl: previewUrl,
            imagePayload,
          },
        )
      } catch (err) {
        setMessages((prev) => [
          ...prev,
          {
            id: `assistant-${Date.now() + 1}`,
            role: 'assistant',
            content:
              err instanceof Error
                ? err.message
                : 'Unable to read the selected screenshot. Please try another PNG, JPG, or WebP image.',
          },
        ])
      }
      return
    }

    const sentActiveTool: ToolkitToolId | null = hasCustomMessage
      ? (tool ?? null)
      : null

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: hasCustomMessage ? trimmedMessage : `Uploaded ${file.name}`,
      attachedFileName: file.name,
      activeTool: sentActiveTool ?? undefined,
    }

    const pendingMessages = [...messages, userMsg]
    setMessages(pendingMessages)
    setHasUserActivity(true)
    setAttachedFileName(null)
    if (sentActiveTool) {
      setActiveTool(null)
    }

    const maxUploadBytes = 5 * 1024 * 1024
    if (!isPdf && !isImage) {
      const errorMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content:
          'Unsupported file type. Please upload a PDF, PNG, JPG, JPEG, or WebP resume.',
      }
      const finalMessages = [...pendingMessages, errorMsg]
      setMessages(finalMessages)
      commitWorkspaceTurn(finalMessages, snapshotState, null, true)
      return
    }

    if (file.size === 0) {
      const errorMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content: `The selected ${fileLabel} file is empty. Please choose a valid resume file.`,
      }
      const finalMessages = [...pendingMessages, errorMsg]
      setMessages(finalMessages)
      commitWorkspaceTurn(finalMessages, snapshotState, null, true)
      return
    }

    if (file.size > maxUploadBytes) {
      const errorMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content:
          'That file exceeds the 5 MB upload limit. Please upload a smaller PDF or image.',
      }
      const finalMessages = [...pendingMessages, errorMsg]
      setMessages(finalMessages)
      commitWorkspaceTurn(finalMessages, snapshotState, null, true)
      return
    }

    setIsDrafting(true)
    setDraftingLabel(isImage ? 'Parsing image' : 'Parsing PDF')

    if (requestAbortRef.current !== null) {
      requestAbortRef.current.abort()
    }
    const controller = new AbortController()
    requestAbortRef.current = controller

    try {
      const formData = new FormData()
      formData.append('file', file)
      const authHeaders = await getAuthHeaders()
      if (controller.signal.aborted) return

      const response = await fetch(`${API_BASE_URL}/api/v1/parse-pdf`, {
        method: 'POST',
        headers: authHeaders,
        body: formData,
        signal: controller.signal,
      })

      if (!response.ok) {
        let detail = `Unable to parse ${fileLabel} (HTTP ${response.status}).`
        try {
          const errBody = (await response.json()) as { detail?: string }
          if (errBody?.detail) {
            detail = errBody.detail
          }
        } catch {
          // Ignore non-JSON error body
        }
        const errorMsg: ChatMessage = {
          id: `assistant-${Date.now() + 1}`,
          role: 'assistant',
          content: detail,
        }
        const finalMessages = [...pendingMessages, errorMsg]
        setMessages(finalMessages)
        commitWorkspaceTurn(finalMessages, snapshotState, null, true)
        return
      }

      const data = (await response.json()) as ParsePdfApiResponse
      const nextResumeData = normalizeBackendResume(
        data.resume_json,
        snapshotResumeData,
      )
      const mergedFacts = Array.from(
        new Set([...verifiedFacts, ...(data.verified_facts ?? [])]),
      )

      const nextState: ResumeSessionState = {
        ...snapshotState,
        verifiedFacts: mergedFacts,
        remoteResumeData: nextResumeData,
      }

      const assistantMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content: data.summary_message,
        statusLabel: isImage ? 'Parsed Resume Image' : 'Parsed Resume PDF',
      }
      const finalMessages = [...pendingMessages, assistantMsg]

      const now = new Date().toISOString()
      const existingFile = libraryItems.find(
        (item) => item.kind === 'file' && item.file_name === data.filename,
      )
      const fileLibId = existingFile?.id ?? createUuid()

      setVerifiedFacts(mergedFacts)
      setRemoteResumeData(nextResumeData)
      setActiveLibraryId(fileLibId)
      setMessages(finalMessages)

      const parsedLocation = nextResumeData.resume.location.trim()
      const effectiveJobLocation = jobLocation.trim() || parsedLocation
      if (!jobLocation.trim() && parsedLocation) {
        setJobLocation(parsedLocation)
      }
      const parsedHeadline = nextResumeData.resume.headline.trim()
      if (parsedHeadline) {
        jobRoleEditedRef.current = false
        setJobFilters((prev) => ({ ...prev, role: parsedHeadline }))
      }

      const nextFileItem: LibraryItem = {
        id: fileLibId,
        kind: 'file',
        title: nextResumeData.resume.candidateName || data.filename,
        target_role:
          nextResumeData.resume.headline ||
          `${isImage ? 'Image' : 'PDF'} · ${data.filename}`,
        file_name: data.filename,
        updated_at: now,
        resume_json: nextResumeData.resume,
        bullets: nextResumeData.bullets,
        session_state: nextState,
      }

      setLibraryItems((prev) => [
        nextFileItem,
        ...prev.filter((item) => item.id !== fileLibId),
      ])
      syncLibraryItemToSupabase(nextFileItem)

      const committedChatId = commitWorkspaceTurn(
        finalMessages,
        nextState,
        null,
        true,
      )

      if (nextResumeData.resume.experience.length > 0) {
        triggerSectionHighlight('experience')
      } else if (nextResumeData.resume.projects.length > 0) {
        triggerSectionHighlight('projects')
      } else if (nextResumeData.resume.skills.length > 0) {
        triggerSectionHighlight('skills')
      } else {
        triggerSectionHighlight('summary')
      }
      if (mobileViewRef.current === 'chat') {
        setHasUnseenResumeUpdate(true)
      }

      if (hasCustomMessage && !controller.signal.aborted) {
        await handleSendMessage(trimmedMessage, {
          resumeData: nextResumeData,
          verifiedFacts: mergedFacts,
          baseMessages: finalMessages,
          baseState: nextState,
          chatIdOverride: committedChatId ?? undefined,
          libraryIdOverride: fileLibId,
          skipAppendUserMessage: true,
          forceSend: true,
          targetLocationOverride: effectiveJobLocation,
          activeToolOverride: sentActiveTool,
        })
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return
      }
      const errorMsg: ChatMessage = {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content: `Unable to reach the CORA backend at ${API_BASE_URL} to parse this PDF. Start the FastAPI server (\`uvicorn main:app --reload\`) and try again.`,
      }
      const finalMessages = [...pendingMessages, errorMsg]
      setMessages(finalMessages)
      commitWorkspaceTurn(finalMessages, snapshotState, null, true)
    } finally {
      if (requestAbortRef.current === controller) {
        requestAbortRef.current = null
        setIsDrafting(false)
        setDraftingLabel('Drafting')
      }
    }
  }

  function handleLoadSampleProfile() {
    clearPendingTimers()
    const nextState: ResumeSessionState = {
      profileMode: 'sample',
      playbookId: null,
      profile: SAMPLE_PROFILE_OVERRIDES,
      factsByProbe: {},
      verifiedProbes: [],
      customEntries: [],
      customBullets: [],
      verifiedFacts: [],
      template,
      remoteResumeData: null,
    }
    const nextMessages: ChatMessage[] = [
      {
        id: `user-${Date.now()}`,
        role: 'user',
        content: 'Load sample student profile.',
      },
      {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content:
          'Loaded the sample student profile for Aravind S. You can update any header field, add skills, or share new project facts in chat to see live fact-locking.',
        statusLabel: 'Loaded Sample Draft',
        followUps: [
          'Add Docker, Redis',
          'Change name to Priya Nair',
          'Targeting Backend Intern at Amazon',
        ],
      },
    ]

    applySessionState(nextState)
    setMessages(nextMessages)
    setActiveChatId(null)
    setActiveLibraryId(null)
    setHasUserActivity(false)
    const sampleRole = buildLiveResumeData({
      ...nextState,
      uploadedFileName: null,
    }).resume.headline.trim()
    if (sampleRole) {
      jobRoleEditedRef.current = false
      setJobFilters((prev) => ({ ...prev, role: sampleRole }))
    }
    triggerSectionHighlight('experience')
    if (mobileView === 'chat') {
      setHasUnseenResumeUpdate(true)
    }
  }

  function handlePasteResumeText(rawText: string) {
    const parsed = parsePastedResumeText({
      rawText,
      profile,
    })

    const nextState: ResumeSessionState = {
      profileMode,
      playbookId,
      profile: parsed.nextProfile,
      factsByProbe,
      verifiedProbes,
      customEntries:
        parsed.entries.length > 0
          ? [...customEntries, ...parsed.entries]
          : customEntries,
      customBullets:
        parsed.bullets.length > 0
          ? [...customBullets, ...parsed.bullets]
          : customBullets,
      verifiedFacts,
      template,
      remoteResumeData: null,
    }

    const nextMessages: ChatMessage[] = [
      ...messages,
      {
        id: `user-${Date.now()}`,
        role: 'user',
        content:
          rawText.length > 180 ? `${rawText.slice(0, 180).trim()}…` : rawText,
      },
      {
        id: `assistant-${Date.now() + 1}`,
        role: 'assistant',
        content: parsed.summaryMessage,
        statusLabel:
          parsed.bullets.length > 0 || parsed.nextProfile.extraSkills.length > 0
            ? 'Imported Verified Facts'
            : undefined,
      },
    ]

    applySessionState(nextState)
    setMessages(nextMessages)
    setHasUserActivity(true)
    commitWorkspaceTurn(nextMessages, nextState, attachedFileName)

    if (parsed.bullets.some((b) => b.section === 'experience')) {
      triggerSectionHighlight('experience')
    } else if (parsed.bullets.length > 0) {
      triggerSectionHighlight('projects')
    } else if (parsed.nextProfile.extraSkills.length > 0) {
      triggerSectionHighlight('skills')
    } else if (parsed.nextProfile.candidateName !== profile.candidateName) {
      triggerSectionHighlight('summary')
    }
    if (mobileView === 'chat') {
      setHasUnseenResumeUpdate(true)
    }
  }

  function handleTemplateChange(nextTemplate: ResumeTemplateId) {
    setTemplate(nextTemplate)
    const nextRemote = {
      resume: { ...liveResumeData.resume, template: nextTemplate },
      bullets: liveResumeData.bullets,
    }
    if (remoteResumeData) {
      setRemoteResumeData(nextRemote)
    }
    if (hasUserActivity) {
      const nextState: ResumeSessionState = {
        ...currentSessionState,
        template: nextTemplate,
        remoteResumeData: remoteResumeData ? nextRemote : null,
      }
      commitWorkspaceTurn(messages, nextState, attachedFileName, true)
    }
  }

  function handleResumeChange(updatedResume: ResumeDocument) {
    const nextRemote = {
      resume: updatedResume,
      bullets: liveResumeData.bullets,
    }
    const nextState: ResumeSessionState = {
      ...currentSessionState,
      remoteResumeData: nextRemote,
    }
    setRemoteResumeData(nextRemote)
    commitWorkspaceTurn(messages, nextState, attachedFileName)
  }

  function handleBulletChange(bulletId: string, nextText: string) {
    const trimmed = nextText.trim()
    const nextBullets = trimmed
      ? liveResumeData.bullets.map((bullet) =>
          bullet.id === bulletId
            ? { ...bullet, text: trimmed, sourceFact: trimmed }
            : bullet,
        )
      : liveResumeData.bullets.filter((bullet) => bullet.id !== bulletId)
    const nextRemote = {
      resume: liveResumeData.resume,
      bullets: nextBullets,
    }
    const nextState: ResumeSessionState = {
      ...currentSessionState,
      remoteResumeData: nextRemote,
    }
    setRemoteResumeData(nextRemote)
    commitWorkspaceTurn(messages, nextState, attachedFileName)
  }

  function handleBackdropClick() {
    clearHoverPreview()
    if (libraryOpen) {
      setLibraryOpen(false)
    } else {
      setMenuOpen(false)
    }
  }

  const userDisplayName = deriveUserDisplayName(authUser)
  const userFirstName = deriveUserFirstName(authUser)
  const userInitial = deriveUserInitial(authUser)
  const hoveredLibraryItem =
    menuOpen && libraryOpen && hoveredLibraryItemId
      ? (libraryItems.find((item) => item.id === hoveredLibraryItemId) ?? null)
      : null
  const hoveredPreviewResume = hoveredLibraryItem
    ? (hoveredLibraryItem.session_state.remoteResumeData?.resume ??
      hoveredLibraryItem.resume_json)
    : null
  const hoveredPreviewSkills = hoveredPreviewResume
    ? extractTopSkills(hoveredPreviewResume, 8)
    : { shown: [], extraCount: 0 }
  const hoveredPreviewTemplate = hoveredLibraryItem
    ? normalizeTemplateId(
        hoveredLibraryItem.session_state.template ??
          hoveredPreviewResume?.template,
      )
    : 'classic'

  if (!authInitialized) {
    return (
      <div className="flex h-dvh w-full items-center justify-center bg-cora-paper text-cora-slate">
        <span className="text-sm font-semibold tracking-tight text-slate-500">
          CORA
        </span>
      </div>
    )
  }

  if (!authUser && !isGuestMode) {
    return <AuthGate onContinueAsGuest={handleContinueAsGuest} />
  }

  const canExportResume =
    liveResumeData.bullets.length > 0 ||
    Boolean(liveResumeData.resume.candidateName) ||
    Boolean(liveResumeData.resume.summary) ||
    liveResumeData.resume.skills.length > 0 ||
    liveResumeData.resume.experience.length > 0 ||
    liveResumeData.resume.projects.length > 0 ||
    liveResumeData.resume.education.length > 0

  async function handleGeneratePortfolio(
    overrideInstructions?: string,
    options?: {
      forceFresh?: boolean
      baseMessages?: ChatMessage[]
      resumeOverride?: Record<string, unknown>
      designStyleOverride?: PortfolioDesignStyle
      customDesignPrompt?: string
      userLabel?: string
    },
  ) {
    if (isGeneratingPortfolio) return
    const selectedStyle =
      options?.designStyleOverride ?? portfolioDesignStyle
    const selectedStyleLabel =
      PORTFOLIO_DESIGN_STYLES.find((s) => s.id === selectedStyle)?.label ??
      'Grand Animated'
    const isFromToolbar =
      overrideInstructions === undefined &&
      Boolean(options?.forceFresh) &&
      !options?.userLabel &&
      options?.customDesignPrompt === undefined
    const rawInstructions = isFromToolbar
      ? ''
      : (overrideInstructions ?? portfolioDraftInput).trim()
    const explicitCustomPrompt = options?.customDesignPrompt?.trim()
    if (options?.customDesignPrompt !== undefined) {
      setPortfolioCustomDesignPrompt(explicitCustomPrompt ?? '')
    }
    const isIterativeEdit = !options?.forceFresh && portfolioFiles.length > 0
    const payloadCustomDesignPrompt =
      explicitCustomPrompt !== undefined
        ? explicitCustomPrompt || undefined
        : isFromToolbar
          ? portfolioCustomDesignPrompt || undefined
          : !isIterativeEdit && rawInstructions
            ? rawInstructions
            : undefined
    const userBubbleText = options?.userLabel
      ? options.userLabel
      : isFromToolbar
        ? portfolioFiles.length > 0
          ? `Regenerate portfolio (${selectedStyleLabel}).`
          : `Generate my portfolio website (${selectedStyleLabel}).`
        : rawInstructions ||
          explicitCustomPrompt ||
          `Generate my portfolio website (${selectedStyleLabel}).`

    const resumePayload =
      options?.resumeOverride ??
      portfolioManualResume ?? {
        ...liveResumeData.resume,
        bullets: liveResumeData.bullets,
      }

    const userMsg: ChatMessage = {
      id: `pf-user-${Date.now()}`,
      role: 'user',
      content: userBubbleText,
    }

    setPortfolioMessages((prev) => [
      ...(options?.baseMessages ?? prev),
      userMsg,
    ])
    if (
      overrideInstructions === undefined &&
      !isFromToolbar &&
      !options?.userLabel
    ) {
      setPortfolioDraftInput('')
    }
    setPortfolioError(null)
    setIsGeneratingPortfolio(true)
    setPortfolioMobileView('workspace')

    try {
      const authHeaders = await getAuthHeaders()
      const response = await fetch(
        `${API_BASE_URL}/api/portfolio/generate-files`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders },
          body: JSON.stringify({
            resume_json: resumePayload,
            design_style: selectedStyle,
            custom_design_prompt: payloadCustomDesignPrompt,
            instructions: rawInstructions || undefined,
            existing_files: options?.forceFresh ? [] : portfolioFiles,
          }),
        },
      )

      if (!response.ok) {
        let detail = `Unable to generate portfolio (HTTP ${response.status}).`
        try {
          const errBody = (await response.json()) as { detail?: string }
          if (errBody?.detail) detail = errBody.detail
        } catch {
          // Ignore non-JSON error body
        }
        setPortfolioError(detail)
        setPortfolioMessages((prev) => [
          ...prev,
          {
            id: `pf-assistant-${Date.now() + 1}`,
            role: 'assistant',
            content: detail,
          },
        ])
        return
      }

      const data = (await response.json()) as PortfolioFilesResponse
      const nextFiles = Array.isArray(data.files) ? data.files : []
      if (nextFiles.length === 0) {
        throw new Error('No portfolio files were returned.')
      }
      setPortfolioFiles(nextFiles)
      setPortfolioMessages((prev) => [
        ...prev,
        {
          id: `pf-assistant-${Date.now() + 1}`,
          role: 'assistant',
          content:
            data.summary ||
            'Generated your responsive 3-file portfolio website.',
          statusLabel: `Updated ${nextFiles.length} files`,
        },
      ])
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : `Unable to reach backend at ${API_BASE_URL} to generate portfolio files.`
      setPortfolioError(msg)
      setPortfolioMessages((prev) => [
        ...prev,
        {
          id: `pf-assistant-${Date.now() + 1}`,
          role: 'assistant',
          content: msg,
        },
      ])
    } finally {
      setIsGeneratingPortfolio(false)
    }
  }

  function switchMobileView(nextView: 'chat' | 'resume') {
    setMobileView(nextView)
    if (nextView === 'resume') {
      setHasUnseenResumeUpdate(false)
    }
  }

  return (
    <div className="relative flex h-dvh w-full flex-col overflow-hidden bg-cora-paper text-cora-slate print:h-auto print:overflow-visible">
      <Navbar
        isSignedIn={Boolean(authUser)}
        userInitial={userInitial}
        userDisplayName={userDisplayName}
        isMenuOpen={menuOpen}
        atsScore={atsScore}
        hideAtsScore={activeTab === 'portfolio'}
        onOpenMenu={() => setMenuOpen(true)}
        onSignOut={() => void handleSignOut()}
        onNewSession={handleNewChat}
      />

      {/* Mobile / Tablet Sub-Header Control Bar (< lg) */}
      {activeTab === 'portfolio' ? (
        <div className="no-print relative z-20 flex shrink-0 items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#FAF9F6] px-3 py-2 lg:hidden">
          <div
            role="tablist"
            aria-label="Switch between Portfolio Chat and Workspace"
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={portfolioMobileView === 'chat'}
              onClick={() => setPortfolioMobileView('chat')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 ${
                portfolioMobileView === 'chat'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={portfolioMobileView === 'workspace'}
              onClick={() => setPortfolioMobileView('workspace')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 ${
                portfolioMobileView === 'workspace'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Workspace
            </button>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('page')}
            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Back to Resume
          </button>
        </div>
      ) : (
      <div className="no-print relative z-20 shrink-0 border-b border-[#E2E8F0] bg-[#FAF9F6] px-3 pt-2 pb-1.5 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Switch between Chat and Resume"
            className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === 'chat'}
              onClick={() => switchMobileView('chat')}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                mobileView === 'chat'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Chat
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mobileView === 'resume'}
              onClick={() => switchMobileView('resume')}
              className={`relative inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                mobileView === 'resume'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Resume</span>
              {hasUnseenResumeUpdate && mobileView === 'chat' && (
                <span
                  aria-label="Updated"
                  className={`h-1.5 w-1.5 rounded-full bg-[#4F46E5] ${
                    resumeUpdatePulse ? 'cora-dot-pulse' : ''
                  }`}
                />
              )}
            </button>
          </div>

          <DownloadMenu
            disabled={!canExportResume}
            isExporting={isExportingPdf}
            compact
            menuId="cora-download-menu-mobile"
            onExportPdf={handleExportPdf}
            onExportPng={() => void handleExportPng()}
          />
        </div>

        <div className="mt-1 flex items-center justify-center gap-2 text-[11px] leading-4">
          <span className="inline-flex shrink-0 items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wide text-slate-700 uppercase tabular-nums sm:hidden">
            ATS SCORE: {atsScore.hasContent ? `${atsScore.overall}%` : '--'}
          </span>
          <p className="truncate text-center">
            {mobileView === 'chat' ? (
              hasUnseenResumeUpdate ? (
                <span className="font-medium text-[#4F46E5]">
                  Updated! Tap Resume to view changes
                </span>
              ) : (
                <span className="text-slate-500">
                  Switch to Resume to view live updates &amp; Jobs
                </span>
              )
            ) : (
              <span className="text-slate-400">Tap Chat to keep editing</span>
            )}
          </p>
        </div>

        {exportError && (
          <p role="alert" className="mt-1 text-center text-[11px] text-rose-600">
            {exportError}
          </p>
        )}
      </div>
      )}

      <main
        className={`print-reset relative flex-1 min-h-0 w-full overflow-hidden ${
          activeTab === 'portfolio'
            ? ''
            : 'mx-auto max-w-[1440px] p-2.5 sm:p-4'
        }`}
      >
        {activeTab === 'portfolio' ? (
          <div className="no-print flex h-full min-h-0 w-full overflow-hidden bg-white">
            {/* Left Pane: Compact VS Code–Style Side Chat (~296px so Live Preview gets ~980px desktop width) */}
            <div
              className={`h-full min-h-0 shrink-0 flex-col lg:flex lg:w-[290px] xl:w-[300px] ${
                portfolioMobileView === 'chat' ? 'flex w-full' : 'hidden'
              }`}
            >
              <CoPilotPane
                variant="portfolio"
                onBackToResume={() => setActiveTab('page')}
                messages={portfolioMessages}
                draftInput={portfolioDraftInput}
                attachedFileName={attachedFileName}
                activeTool={null}
                isMenuOpen={menuOpen}
                isDrafting={isGeneratingPortfolio}
                draftingLabel="Building portfolio..."
                firstName={userFirstName}
                menuButtonRef={menuButtonRef}
                onOpenMenu={() => setMenuOpen(true)}
                onChangeDraft={setPortfolioDraftInput}
                onSendMessage={(overrideText) =>
                  void handleGeneratePortfolio(overrideText)
                }
                onEditMessage={(messageId, nextContent) => {
                  if (isGeneratingPortfolio) return
                  const trimmed = nextContent.trim()
                  if (!trimmed) return
                  const targetIndex = portfolioMessages.findIndex(
                    (msg) => msg.id === messageId,
                  )
                  if (targetIndex === -1) return
                  const targetMsg = portfolioMessages[targetIndex]
                  if (targetMsg.role !== 'user') return
                  const truncatedBase = portfolioMessages.slice(0, targetIndex)
                  void handleGeneratePortfolio(trimmed, {
                    baseMessages: truncatedBase,
                    forceFresh: targetIndex === 0,
                  })
                }}
                onAttachPdf={handleAttachPdf}
                onRemovePdf={() => setAttachedFileName(null)}
                onPasteResumeText={handlePasteResumeText}
                onLoadSampleProfile={handleLoadSampleProfile}
                portfolioOnboardingSlot={
                  <PortfolioOnboardingCard
                    hasResumeData={canExportResume}
                    designStyle={portfolioDesignStyle}
                    isGenerating={isGeneratingPortfolio}
                    onChangeDesignStyle={setPortfolioDesignStyle}
                    onUseResume={(customPrompt) => {
                      const trimmedPrompt = customPrompt?.trim() ?? ''
                      const presetLabel =
                        PORTFOLIO_DESIGN_STYLES.find(
                          (s) => s.id === portfolioDesignStyle,
                        )?.label ?? 'Grand Animated'
                      setPortfolioManualResume(null)
                      void handleGeneratePortfolio(undefined, {
                        forceFresh: true,
                        resumeOverride: {
                          ...liveResumeData.resume,
                          bullets: liveResumeData.bullets,
                        },
                        designStyleOverride: portfolioDesignStyle,
                        customDesignPrompt: trimmedPrompt,
                        userLabel: trimmedPrompt
                          ? `Build my portfolio from my active resume: ${trimmedPrompt}`
                          : `Build my portfolio (${presetLabel}) from my active resume.`,
                      })
                    }}
                    onSubmitDetails={(details) => {
                      const manualResume = buildResumeJsonFromDetails(details)
                      const trimmedPrompt =
                        details.customDesignPrompt?.trim() ?? ''
                      const presetLabel =
                        PORTFOLIO_DESIGN_STYLES.find(
                          (s) => s.id === portfolioDesignStyle,
                        )?.label ?? 'Grand Animated'
                      setPortfolioManualResume(manualResume)
                      const who = details.name.trim()
                        ? ` for ${details.name.trim()}`
                        : ''
                      void handleGeneratePortfolio(undefined, {
                        forceFresh: true,
                        resumeOverride: manualResume,
                        designStyleOverride: portfolioDesignStyle,
                        customDesignPrompt: trimmedPrompt,
                        userLabel: trimmedPrompt
                          ? `Build portfolio${who}: ${trimmedPrompt}`
                          : `Build portfolio${who} (${presetLabel}) using my entered details.`,
                      })
                    }}
                  />
                }
              />
            </div>

            {/* Middle/Right Pane: File Explorer Strip + Code/Preview Workspace */}
            <div
              className={`min-h-0 min-w-0 flex-1 flex-col lg:flex ${
                portfolioMobileView === 'workspace' ? 'flex' : 'hidden'
              }`}
            >
              <PortfolioWorkspace
                files={portfolioFiles}
                candidateName={liveResumeData.resume.candidateName}
                isGenerating={isGeneratingPortfolio}
                error={portfolioError}
                onGenerate={() =>
                  void handleGeneratePortfolio(undefined, { forceFresh: true })
                }
              />
            </div>
          </div>
        ) : (
        <div className="print-reset relative h-full min-h-0 overflow-hidden lg:grid lg:grid-cols-2 lg:grid-rows-1 lg:items-stretch lg:gap-4">
          <div
            inert={isMobileViewport && mobileView !== 'chat'}
            className={`no-print absolute inset-0 flex h-full min-h-0 flex-col overflow-clip rounded-xl transition-[transform,opacity] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:static lg:pointer-events-auto lg:translate-x-0 lg:opacity-100 ${
              mobileView === 'chat'
                ? 'translate-x-0 opacity-100'
                : '-translate-x-full opacity-0 pointer-events-none'
            }`}
          >
            <CoPilotPane
              messages={messages}
              draftInput={draftInput}
              attachedFileName={attachedFileName}
              activeTool={activeTool}
              completedTasksByRoadmap={completedTasksByRoadmap}
              isMenuOpen={menuOpen}
              isDrafting={isDrafting}
              draftingLabel={draftingLabel}
              firstName={userFirstName}
              menuButtonRef={menuButtonRef}
              onOpenMenu={() => setMenuOpen(true)}
              onChangeDraft={setDraftInput}
              onChangeActiveTool={setActiveTool}
              onOpenJobTracker={handleOpenJobTracker}
              onToggleRoadmapTask={handleToggleRoadmapTask}
              onSendMessage={handleSendMessage}
              onEditMessage={handleEditMessage}
              onAttachPdf={handleAttachPdf}
              onRemovePdf={() => setAttachedFileName(null)}
              onPasteResumeText={handlePasteResumeText}
              onLoadSampleProfile={handleLoadSampleProfile}
            />
          </div>

          <div
            inert={isMobileViewport && mobileView !== 'resume'}
            className={`print-reset absolute inset-0 h-full min-h-0 transition-[transform,opacity] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:static lg:pointer-events-auto lg:translate-x-0 lg:opacity-100 ${
              mobileView === 'resume'
                ? 'translate-x-0 opacity-100'
                : 'translate-x-full opacity-0 pointer-events-none'
            }`}
          >
            <ResumeBuilderPane
              resume={liveResumeData.resume}
              bullets={liveResumeData.bullets}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onResumeChange={handleResumeChange}
              onBulletChange={handleBulletChange}
              highlightedSection={highlightedSection}
              resumeUpdatedPulse={resumeUpdatePulse}
              isExporting={isExportingPdf}
              exportError={exportError}
              onExportPdf={handleExportPdf}
              onExportPng={() => void handleExportPng()}
              jobs={jobs}
              isResearchingJobs={isResearchingJobs}
              hasSearchedJobs={hasSearchedJobs}
              exactSearchedLocation={exactSearchedLocation}
              jobsError={jobsError}
              jobLocation={jobLocation}
              jobFilters={jobFilters}
              onChangeJobLocation={setJobLocation}
              onChangeJobFilters={handleChangeJobFilters}
              onResetJobFilters={handleResetJobFilters}
              onSwitchToRemote={handleSwitchToRemote}
              onBroadenJobSearch={handleBroadenJobSearch}
              onFindMatchingJobs={() => void handleResearchJobs()}
              onTailorJob={handleTailorJob}
              jobsSubTab={jobsSubTab}
              onJobsSubTabChange={setJobsSubTab}
              applications={jobApplications}
              isLoadingApplications={isLoadingApplications}
              applicationsError={applicationsError}
              isGuestMode={!authUser}
              onTrackJob={handleTrackJob}
              onCreateApplication={handleCreateApplication}
              onUpdateApplication={handleUpdateApplication}
              onDeleteApplication={handleDeleteApplication}
              onGenerateCoverLetter={handleGenerateCoverLetterForApplication}
              template={template}
              onTemplateChange={handleTemplateChange}
            />
          </div>
        </div>
        )}

        {/* Slide-Over Menu Drawer (Global overlay with inline Library view on < lg; left-panel Menu on lg+) */}
        <aside
          id="cora-menu-drawer"
          role="dialog"
          aria-label="Workspace menu"
          aria-hidden={!menuOpen}
          onMouseDown={(event) => event.stopPropagation()}
          className={`no-print fixed inset-y-0 left-0 z-50 flex h-full w-72 max-w-[85vw] flex-col overflow-hidden rounded-r-xl border border-[#E5E7EB] border-r-slate-200 bg-white shadow-lg transition-[transform,opacity,visibility] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:absolute lg:inset-y-4 lg:left-4 lg:z-40 lg:h-auto lg:w-64 lg:rounded-l-xl lg:rounded-r-none ${
            menuOpen
              ? 'visible translate-x-0 opacity-100'
              : 'invisible pointer-events-none translate-x-[-100%] opacity-90'
          }`}
        >
          <div className="relative flex-1 min-h-0 overflow-hidden">
            {/* Primary Menu View (always visible on lg+; slides out when Library opens on < lg) */}
            <div
              inert={isMobileViewport && libraryOpen}
              className={`absolute inset-0 flex h-full flex-col transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:static lg:pointer-events-auto lg:translate-x-0 lg:opacity-100 ${
                libraryOpen
                  ? '-translate-x-full opacity-0 pointer-events-none'
                  : 'translate-x-0 opacity-100'
              }`}
            >
              <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 px-4">
                <span className="text-sm font-semibold tracking-tight text-slate-900">
                  Menu
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearHoverPreview()
                    setLibraryOpen(false)
                    setMenuOpen(false)
                  }}
                  aria-label="Close menu"
                  className="rounded-md p-1.5 text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              {/* 1. New Chat & 2. Library */}
              <div className="shrink-0 space-y-1 p-2.5">
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium text-slate-800 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  <SquarePen className="size-4 text-slate-500" aria-hidden="true" />
                  <span>New Chat</span>
                </button>

                <button
                  ref={libraryButtonRef}
                  type="button"
                  aria-expanded={libraryOpen}
                  aria-controls="cora-library-popover"
                  onClick={() => {
                    clearHoverPreview()
                    setLibraryOpen((prev) => !prev)
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                    libraryOpen
                      ? 'bg-slate-100 text-slate-900'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <FolderOpen className="size-4 text-slate-500" aria-hidden="true" />
                  <span>Library</span>
                  <span className="ml-auto rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                    {libraryItems.length}
                  </span>
                </button>
              </div>

              {/* 3. Hairline Divider + Chat History */}
              <div className="mx-3 border-t border-slate-200" />

              <div className="shrink-0 px-4 pt-3 pb-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                Chat History
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
                {chatHistory.length === 0 ? (
                  <p className="px-2.5 py-2 text-xs text-slate-400">
                    No past chats yet.
                  </p>
                ) : (
                  <div className="space-y-0.5">
                    {chatHistory.map((chat) => {
                      const isActive = chat.id === activeChatId
                      return (
                        <div
                          key={chat.id}
                          className={`group flex items-center rounded-md transition-colors duration-150 motion-reduce:transition-none ${
                            isActive
                              ? 'bg-slate-100 text-slate-900'
                              : 'text-slate-700 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleRestoreChat(chat.id)}
                            title={chat.title}
                            className="min-w-0 flex-1 truncate px-2.5 py-2 text-left text-xs font-medium"
                          >
                            {chat.title}
                          </button>

                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation()
                              handleDeleteChat(chat.id)
                            }}
                            aria-label={`Delete chat ${chat.title}`}
                            title="Delete chat"
                            className="mr-1.5 shrink-0 rounded-md p-1 text-slate-400 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-slate-200/70 hover:text-slate-700 motion-reduce:transition-none"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Inline Library View for Mobile & Tablet (< lg) */}
            <div
              inert={!isMobileViewport || !libraryOpen}
              className={`absolute inset-0 flex h-full flex-col bg-white transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none lg:hidden ${
                libraryOpen
                  ? 'translate-x-0 opacity-100'
                  : 'translate-x-full opacity-0 pointer-events-none'
              }`}
            >
              <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-2.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      clearHoverPreview()
                      setLibraryOpen(false)
                    }}
                    aria-label="Back to menu"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                  >
                    <ArrowLeft className="size-3.5" aria-hidden="true" />
                    <span>Back</span>
                  </button>
                  <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
                  <h2 className="truncate text-sm font-semibold text-slate-900">
                    Library
                  </h2>
                  <span className="shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                    {libraryItems.length}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    clearHoverPreview()
                    setLibraryOpen(false)
                    setMenuOpen(false)
                  }}
                  aria-label="Close menu"
                  className="shrink-0 rounded-md p-1.5 text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
                {libraryItems.length === 0 ? (
                  <div className="flex min-h-[160px] flex-col items-center justify-center px-4 py-6 text-center">
                    <FolderOpen
                      className="size-6 text-slate-300"
                      aria-hidden="true"
                    />
                    <p className="mt-2.5 text-xs font-medium text-slate-700">
                      No saved resumes or files yet
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      Resumes you build or upload will appear here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {libraryItems.map((item) => {
                      const subtitleRole =
                        item.target_role && item.target_role !== item.title
                          ? `${item.target_role} · `
                          : ''
                      const isActive = item.id === activeLibraryId

                      return (
                        <div
                          key={item.id}
                          role="button"
                          tabIndex={0}
                          onMouseDown={(event) => event.stopPropagation()}
                          onClick={() => handleOpenLibraryItem(item.id)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              handleOpenLibraryItem(item.id)
                            }
                          }}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-md border p-2.5 transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                            isActive
                              ? 'border-indigo-200 bg-indigo-50/40'
                              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-2">
                            <FileText
                              className="mt-0.5 size-4 shrink-0 text-slate-400"
                              aria-hidden="true"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-semibold text-slate-900">
                                {item.title}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-slate-500">
                                {subtitleRole}
                                {formatUpdatedDate(item.updated_at)}
                              </p>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onMouseDown={(event) => event.stopPropagation()}
                              onClick={(event) => {
                                event.stopPropagation()
                                handleOpenLibraryItem(item.id)
                              }}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onMouseDown={(event) => event.stopPropagation()}
                              onClick={(event) => {
                                event.stopPropagation()
                                handleDeleteLibraryItem(item.id)
                              }}
                              aria-label={`Delete ${item.title}`}
                              title="Delete"
                              className="rounded-md p-1.5 text-slate-400 transition-colors duration-150 hover:bg-slate-200/70 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </aside>

        {/* Side-Popping Library Panel + Hover Preview (Desktop lg+ only) */}
        <section
          id="cora-library-popover"
          role="dialog"
          aria-label="Library"
          aria-hidden={!(menuOpen && libraryOpen)}
          onMouseDown={(event) => event.stopPropagation()}
          onMouseLeave={clearHoverPreview}
          className={`no-print hidden lg:flex lg:absolute lg:top-4 lg:left-[17.75rem] lg:z-40 lg:max-h-[75vh] lg:w-[340px] xl:w-[400px] lg:flex-col rounded-lg border border-slate-200 bg-white shadow-xl transition-[transform,opacity,visibility] duration-[220ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            menuOpen && libraryOpen
              ? 'visible translate-x-0 scale-100 opacity-100'
              : 'invisible pointer-events-none -translate-x-3 scale-[0.98] opacity-0'
          }`}
        >
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 px-4">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Library</h2>
              <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-slate-600">
                {libraryItems.length}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                clearHoverPreview()
                setLibraryOpen(false)
              }}
              aria-label="Close library"
              className="rounded-md p-1.5 text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="min-h-[180px] flex-1 overflow-y-auto p-3">
            {libraryItems.length === 0 ? (
              <div className="flex min-h-[156px] flex-col items-center justify-center px-4 py-6 text-center">
                <FolderOpen
                  className="size-6 text-slate-300"
                  aria-hidden="true"
                />
                <p className="mt-2.5 text-xs font-medium text-slate-700">
                  No saved resumes or files yet
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Resumes you build or upload will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {libraryItems.map((item) => {
                  const subtitleRole =
                    item.target_role && item.target_role !== item.title
                      ? `${item.target_role} · `
                      : ''
                  const isActive = item.id === activeLibraryId
                  const isHovered = item.id === hoveredLibraryItemId

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      onMouseDown={(event) => event.stopPropagation()}
                      onMouseEnter={() => scheduleHoverPreview(item.id)}
                      onFocus={() => scheduleHoverPreview(item.id)}
                      onClick={() => handleOpenLibraryItem(item.id)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault()
                          handleOpenLibraryItem(item.id)
                        }
                      }}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-md border p-3 transition-[border-color,background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none ${
                        isActive
                          ? 'border-indigo-200 bg-indigo-50/40'
                          : isHovered
                            ? 'border-slate-300 bg-slate-50 shadow-[0_1px_4px_rgba(15,23,42,0.04)]'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <FileText
                          className="mt-0.5 size-4 shrink-0 text-slate-400"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="truncate text-xs font-semibold text-slate-900">
                              {item.title}
                            </p>
                            {isActive && (
                              <span className="shrink-0 rounded bg-indigo-100/80 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700">
                                Active
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            {subtitleRole}Updated{' '}
                            {formatUpdatedDate(item.updated_at)}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onMouseDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation()
                            handleOpenLibraryItem(item.id)
                          }}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          onMouseDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation()
                            handleDeleteLibraryItem(item.id)
                          }}
                          aria-label={`Delete ${item.title}`}
                          title="Delete"
                          className="rounded-md p-1.5 text-slate-400 transition-colors duration-150 hover:bg-slate-200/70 hover:text-slate-700 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                        >
                          <Trash2 className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Desktop Hover Preview Card */}
          {hoveredLibraryItem && hoveredPreviewResume && (
            <aside
              aria-label={`Preview of ${hoveredLibraryItem.title}`}
              className="cora-menu-in origin-top-left pointer-events-none absolute top-0 left-[calc(100%+0.75rem)] z-40 hidden w-[320px] xl:w-[360px] flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-xl lg:flex"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-medium text-slate-600">
                  {TEMPLATE_LABELS[hoveredPreviewTemplate]}
                </span>
                <span className="truncate">
                  Updated {formatUpdatedDate(hoveredLibraryItem.updated_at)}
                </span>
              </div>

              <h3 className="mt-3 truncate text-sm font-bold tracking-tight text-slate-900">
                {hoveredPreviewResume.candidateName || hoveredLibraryItem.title}
              </h3>
              <p className="mt-0.5 truncate text-xs font-medium text-[#4F46E5]">
                {hoveredPreviewResume.headline ||
                  hoveredLibraryItem.target_role ||
                  'Target Role'}
              </p>

              <div className="my-3 border-t border-slate-100" />

              <div>
                <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Summary
                </p>
                <p className="mt-1 line-clamp-4 text-xs leading-relaxed text-slate-600">
                  {hoveredPreviewResume.summary.trim() ||
                    'No summary added yet.'}
                </p>
              </div>

              <div className="mt-3">
                <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  Top Skills
                </p>
                {hoveredPreviewSkills.shown.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {hoveredPreviewSkills.shown.map((skill) => (
                      <span
                        key={skill}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700"
                      >
                        {skill}
                      </span>
                    ))}
                    {hoveredPreviewSkills.extraCount > 0 && (
                      <span className="rounded-md px-1.5 py-0.5 text-[11px] text-slate-400">
                        +{hoveredPreviewSkills.extraCount} more
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-slate-400">
                    No skills listed yet.
                  </p>
                )}
              </div>

              <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-2.5 text-[11px] text-slate-400">
                <span>
                  {hoveredPreviewResume.experience.length} exp ·{' '}
                  {hoveredPreviewResume.projects.length} proj ·{' '}
                  {hoveredPreviewResume.education.length} edu
                </span>
                <span className="font-medium text-slate-500">
                  Click to open
                </span>
              </div>
            </aside>
          )}
        </section>
      </main>

      {/* Subtle Click-Away Scrim for Menu Drawer (No Blur) */}
      <div
        aria-hidden="true"
        onClick={handleBackdropClick}
        className={`no-print fixed inset-0 z-40 bg-slate-900/20 transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:absolute lg:inset-x-0 lg:top-14 lg:bottom-0 lg:z-20 lg:bg-slate-900/5 ${
          menuOpen && !libraryOpen
            ? 'visible opacity-100'
            : 'invisible pointer-events-none opacity-0'
        }`}
      />

      {/* Smooth Backdrop Blur Overlay when Library is Open */}
      <div
        aria-hidden="true"
        onClick={handleBackdropClick}
        className={`no-print fixed inset-0 z-40 bg-slate-900/25 backdrop-blur-sm transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none lg:absolute lg:inset-x-0 lg:top-14 lg:bottom-0 lg:z-20 lg:bg-slate-900/15 ${
          menuOpen && libraryOpen
            ? 'visible opacity-100'
            : 'invisible pointer-events-none opacity-0'
        }`}
      />
    </div>
  )
}

export default App
