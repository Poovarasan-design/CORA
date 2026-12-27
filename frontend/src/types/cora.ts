export type CompanyPlaybookId = 'google' | 'zoho' | 'amazon' | 'tcs'

export type ResumeTemplateId = 'classic' | 'modern' | 'minimal' | 'executive'

export type ResumeSectionKey =
  | 'summary'
  | 'skills'
  | 'experience'
  | 'projects'
  | 'education'

export type ToolkitToolId =
  | 'cover_letter'
  | 'linkedin_optimizer'
  | 'career_roadmap'

export interface CompanyPlaybook {
  id: CompanyPlaybookId
  name: string
  formulaLabel: string
  dropdownLabel: string
  shortDisplay: string
  guidance: string
}

export type RoadmapTaskType = 'learn' | 'practice' | 'project'

export interface RoadmapTask {
  id: string
  title: string
  detail: string
  type: RoadmapTaskType
}

export interface RoadmapPhase {
  phase_title: string
  goal: string
  tasks: RoadmapTask[]
}

export interface RoadmapProject {
  title: string
  tech_stack: string[]
  description: string
  highlights: string[]
}

export interface CareerRoadmapData {
  target_role: string
  timeline: string
  summary: string
  existing_skills: string[]
  missing_skills: string[]
  phases: RoadmapPhase[]
  recommended_projects: RoadmapProject[]
}

export type PortfolioDesignStyle =
  | 'minimal_clean'
  | 'developer_dark'
  | 'editorial_serif'
  | 'grand_animated'

export interface PortfolioDetailsInput {
  name: string
  targetRole: string
  bio: string
  skills: string
  projects: string
  email: string
  github: string
  linkedin: string
  customDesignPrompt?: string
}

export interface PortfolioFile {
  name: string
  language: 'html' | 'css' | 'javascript' | string
  content: string
}

export interface PortfolioFilesResponse {
  files: PortfolioFile[]
  summary: string
}

export interface ChatMessage {
  id: string
  role: 'assistant' | 'user'
  content: string
  followUps?: string[]
  statusLabel?: string
  attachedFileName?: string
  attachedImagePreviewUrl?: string
  activeTool?: ToolkitToolId
  roadmapId?: string
  roadmapData?: CareerRoadmapData
}

export interface VerifiedBullet {
  id: string
  entryId: string
  probeKey: string
  text: string
  sourceFact: string
  isLiveVerified: boolean
}

export interface ResumeEntry {
  id: string
  section?: 'experience' | 'projects'
  title: string
  organization: string
  period: string
  location?: string
}

export interface ResumeDocument {
  candidateName: string
  headline: string
  email: string
  phone: string
  location: string
  links: string[]
  summary: string
  skills: {
    category: string
    items: string[]
  }[]
  experience: ResumeEntry[]
  projects: ResumeEntry[]
  education: {
    degree: string
    institution: string
    period: string
    detail: string
  }[]
  template?: ResumeTemplateId
}

export type CompanyTier =
  | 'tier1_mnc'
  | 'tier2_midsize'
  | 'tier3_local'
  | 'startup'

export type WorkModeFilter = 'all' | 'remote' | 'hybrid' | 'onsite'

export type ExperienceLevelFilter =
  | 'all'
  | 'intern'
  | 'fresher'
  | '0-2'
  | '2-5'
  | 'senior'

export type JobTypeFilter =
  | 'all'
  | 'full-time'
  | 'part-time'
  | 'internship'
  | 'contract'

export type JobLinkType = 'direct' | 'search'

export interface JobSearchFilters {
  role: string
  companyTypes: CompanyTier[]
  workMode: WorkModeFilter
  experienceLevel: ExperienceLevelFilter
  jobType: JobTypeFilter
}

export interface JobOpportunity {
  title: string
  company: string
  company_type?: CompanyTier
  company_type_label?: string
  location: string
  work_mode?: 'Remote' | 'Hybrid' | 'On-site'
  experience_level?: string
  job_type?: 'Full-time' | 'Part-time' | 'Internship' | 'Contract'
  match_score: number
  matching_skills: string[]
  missing_skills: string[]
  reason: string
  apply_url: string
  link_type?: JobLinkType
  apply_source?: string
}

export type JobApplicationStatus =
  | 'Saved'
  | 'Applied'
  | 'Interview'
  | 'Offer'
  | 'Rejected'

export type JobsSubTab = 'search' | 'applications'

export interface JobApplication {
  id: string
  user_id?: string
  company: string
  role: string
  location: string
  job_url: string
  status: JobApplicationStatus
  applied_date: string | null
  salary: string
  notes: string
  created_at: string
  updated_at?: string | null
}

export interface JobApplicationInput {
  company: string
  role: string
  location?: string
  job_url?: string
  status?: JobApplicationStatus
  applied_date?: string | null
  salary?: string
  notes?: string
}
