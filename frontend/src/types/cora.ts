export type CompanyPlaybookId = 'google' | 'zoho' | 'amazon' | 'tcs'

export type ResumeTemplateId = 'classic' | 'modern' | 'minimal' | 'executive'

export type ResumeSectionKey =
  | 'summary'
  | 'skills'
  | 'experience'
  | 'projects'
  | 'education'

export interface CompanyPlaybook {
  id: CompanyPlaybookId
  name: string
  formulaLabel: string
  dropdownLabel: string
  shortDisplay: string
  guidance: string
}

export interface ChatMessage {
  id: string
  role: 'assistant' | 'user'
  content: string
  followUps?: string[]
  statusLabel?: string
  attachedFileName?: string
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
