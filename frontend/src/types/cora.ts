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

export interface JobOpportunity {
  title: string
  company: string
  location: string
  match_score: number
  matching_skills: string[]
  missing_skills: string[]
  reason: string
  apply_url: string
}
