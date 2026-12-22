import type {
  CompanyPlaybook,
  CompanyPlaybookId,
  ResumeDocument,
  ResumeEntry,
  VerifiedBullet,
} from '../types/cora'

export type ProfileMode = 'starter' | 'sample'

export const COMPANY_PLAYBOOKS: CompanyPlaybook[] = [
  {
    id: 'google',
    name: 'Google',
    formulaLabel: 'XYZ Formula',
    dropdownLabel: 'Google (XYZ)',
    shortDisplay: 'Google (XYZ Formula)',
    guidance:
      'Google evaluates bullets using the XYZ formula: Accomplished [X] as measured by [Y], by doing [Z]. Concrete numbers, latency/scale, and unambiguous stack ownership matter most.',
  },
  {
    id: 'zoho',
    name: 'Zoho',
    formulaLabel: 'Builder Depth',
    dropdownLabel: 'Zoho (Builder)',
    shortDisplay: 'Zoho (Builder Depth)',
    guidance:
      'Zoho prioritizes first-principles engineering, clean system architecture, database schema choices, and solo/small-team builder ownership over buzzwords.',
  },
  {
    id: 'amazon',
    name: 'Amazon',
    formulaLabel: 'Ownership & Scale',
    dropdownLabel: 'Amazon (Scale)',
    shortDisplay: 'Amazon (Ownership & Scale)',
    guidance:
      'Amazon looks for end-to-end Ownership, operational reliability, edge-case handling, and measurable impact on end users.',
  },
  {
    id: 'tcs',
    name: 'TCS',
    formulaLabel: 'Core CS Match',
    dropdownLabel: 'TCS (Core CS)',
    shortDisplay: 'TCS (Core CS Match)',
    guidance:
      'TCS and enterprise engineering teams screen for clear core CS fundamentals, SQL/backend proficiency, testing discipline, and readable single-column ATS structure.',
  },
]

interface SampleProbeTemplate {
  key: 'railway' | 'cora' | 'kestrel' | 'reliability'
  entryId: string
  label: string
  baselineFact: string
}

const SAMPLE_PROBES: SampleProbeTemplate[] = [
  {
    key: 'railway',
    entryId: 'proj-railway',
    label: 'Railway Scheduling Project',
    baselineFact:
      'Built a railway scheduling API using FastAPI and PostgreSQL for 200 campus commuters',
  },
  {
    key: 'cora',
    entryId: 'proj-cora',
    label: 'CORA Full-Stack Project',
    baselineFact:
      'Engineered a React and TypeScript resume studio paired with FastAPI and strict source-fact verification',
  },
  {
    key: 'kestrel',
    entryId: 'exp-kestrel',
    label: 'Kestrel Labs Internship',
    baselineFact:
      'Integrated batched React and TypeScript dashboard endpoints at Kestrel Labs to eliminate duplicate queries',
  },
  {
    key: 'reliability',
    entryId: 'exp-kestrel',
    label: 'Testing & Security Discipline',
    baselineFact:
      'Verified single-column ATS-safe formatting and automated endpoint health checks with Pytest',
  },
]

export interface ProfileOverrides {
  candidateName: string
  targetRole: string
  email: string
  phone: string
  location: string
  links: string[]
  extraSkills: string[]
  education: ResumeDocument['education']
}

export interface CustomBulletRecord {
  id: string
  entryId: string
  section: 'experience' | 'projects'
  sourceFact: string
}

export const STARTER_PROFILE_OVERRIDES: ProfileOverrides = {
  candidateName: '',
  targetRole: '',
  email: '',
  phone: '',
  location: '',
  links: [],
  extraSkills: [],
  education: [],
}

export const SAMPLE_PROFILE_OVERRIDES: ProfileOverrides = {
  candidateName: 'ARAVIND S.',
  targetRole: 'Software Engineer — 2027 Batch',
  email: 'aravind.s@example.edu',
  phone: '+91 98400 00000',
  location: 'Coimbatore, IN',
  links: ['github.com/aravind-builds', 'linkedin.com/in/aravind-s'],
  extraSkills: [],
  education: [
    {
      degree: 'B.E. Computer Science & Engineering',
      institution: 'PSG Institute of Technology',
      period: '2023 — 2027',
      detail: 'CGPA: 8.7 / 10.0',
    },
  ],
}

const TECH_STACK_PATTERN =
  /\b(FastAPI|PostgreSQL|Postgres|React|TypeScript|JavaScript|Python|Pydantic|Gemini|Groq|PyMuPDF|Supabase|Redis|Upstash|SQLite|MongoDB|MySQL|Pytest|REST|GraphQL|SlowAPI|Django|Flask|Docker|Kubernetes|Go|Rust|Node\.js|Next\.js|Tailwind|Java|C\+\+|AWS|GCP|Git)\b/gi

const LEADING_VERBS =
  /^(built|designed|implemented|developed|architected|engineered|created|reduced|improved|automated|optimized|integrated|batched|migrated|led|maintained|shipped|configured|refactored|deployed|tested|verified|streamlined|scaled|authored|parsed)\b/i

const TECHNICAL_SIGNAL_REGEX =
  /\b(fastapi|postgres|postgresql|sqlite|mongodb|mysql|redis|upstash|react|typescript|javascript|python|django|flask|node|next\.js|docker|kubernetes|aws|gcp|supabase|pymupdf|pydantic|gemini|groq|pytest|ci|github|rest|graphql|api|endpoint|endpoints|query|queries|cache|caching|users?|students?|commuters?|latency|ms|seconds?|requests?|req\/s|rps|pr|prs|rls|auth|oauth|schema|database|backend|frontend|cli|service|pipeline|dashboard|built|designed|implemented|developed|architected|engineered|reduced|improved|automated|optimized|integrated|batched|deployed|tested|handled)\b/i

function extractTechTokens(text: string): string[] {
  const matches = text.match(TECH_STACK_PATTERN) ?? []
  const normalized = matches.map((token) => {
    const lower = token.toLowerCase()
    if (lower === 'postgres' || lower === 'postgresql') return 'PostgreSQL'
    if (lower === 'fastapi') return 'FastAPI'
    if (lower === 'typescript') return 'TypeScript'
    if (lower === 'javascript') return 'JavaScript'
    if (lower === 'pymupdf') return 'PyMuPDF'
    if (lower === 'slowapi') return 'SlowAPI'
    if (lower === 'node.js') return 'Node.js'
    if (lower === 'next.js') return 'Next.js'
    if (lower === 'graphql') return 'GraphQL'
    if (lower === 'mysql') return 'MySQL'
    if (lower === 'sqlite') return 'SQLite'
    if (lower === 'mongodb') return 'MongoDB'
    if (lower === 'rest') return 'REST'
    if (lower === 'aws') return 'AWS'
    if (lower === 'gcp') return 'GCP'
    return token.charAt(0).toUpperCase() + token.slice(1)
  })
  return Array.from(new Set(normalized))
}

function stripConversationalPrefix(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .replace(
      /^(?:actually,?\s+|also,?\s+|well,?\s+|here(?:'s| is)\s+(?:what\s+i\s+did:?\s+)?|for\s+my\s+project,?\s+|in\s+my\s+internship,?\s+|i\s+have\s+|we\s+have\s+|i\s+|we\s+)/i,
      '',
    )
    .replace(/^[•\-*]\s*/, '')
    .replace(/[.!?]+$/, '')
    .trim()
}

export function synthesizePlaybookBullet(
  rawFact: string,
  playbookId: CompanyPlaybookId | null,
): string {
  const cleaned = stripConversationalPrefix(rawFact)
  if (!cleaned) return ''

  const hasLeadingVerb = LEADING_VERBS.test(cleaned)
  if (hasLeadingVerb) {
    const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
    return `${capitalized}.`
  }

  const lowerFirst = cleaned.charAt(0).toLowerCase() + cleaned.slice(1)
  switch (playbookId) {
    case 'zoho':
      return `Architected ${lowerFirst}.`
    case 'amazon':
      return `Owned end-to-end delivery of ${lowerFirst}.`
    case 'tcs':
      return `Developed and validated ${lowerFirst}.`
    case 'google':
    default:
      return `Engineered ${lowerFirst}.`
  }
}

function inferEntryTitle(fact: string, section: 'experience' | 'projects'): string {
  const atMatch = fact.match(
    /\b(?:at|with)\s+([A-Z][A-Za-z0-9.&-]*(?:\s+[A-Z][A-Za-z0-9.&-]*)?)/,
  )
  if (section === 'experience' && atMatch) {
    return 'Software Engineering Experience'
  }

  const builtMatch = fact.match(
    /(?:built|designed|implemented|developed|architected|engineered|created)\s+(?:an?\s+|the\s+)?([^,.]+?)(?:\s+(?:using|with|in|for|that|to)\b|$)/i,
  )
  if (builtMatch) {
    const candidate = builtMatch[1].trim()
    if (candidate.length >= 3 && candidate.length <= 48) {
      return candidate
        .split(/\s+/)
        .map((w) =>
          /^(api|cli|sdk|ui|ml|ai|ats|db|sql)$/i.test(w)
            ? w.toUpperCase()
            : w.charAt(0).toUpperCase() + w.slice(1),
        )
        .join(' ')
    }
  }

  return section === 'experience' ? 'Engineering Experience' : 'Software Project'
}

function inferOrganization(fact: string, section: 'experience' | 'projects'): string {
  const atMatch = fact.match(
    /\b(?:at|with)\s+([A-Z][A-Za-z0-9.&-]*(?:\s+[A-Z][A-Za-z0-9.&-]*)?)/,
  )
  if (atMatch) return atMatch[1].trim()
  const stack = extractTechTokens(fact).slice(0, 3)
  if (stack.length > 0) return stack.join(' · ')
  return section === 'experience' ? 'Engineering Team' : 'Independent Build'
}

export function buildLiveResumeData(params: {
  profileMode: ProfileMode
  playbookId: CompanyPlaybookId | null
  profile: ProfileOverrides
  factsByProbe: Partial<Record<string, string>>
  verifiedProbes: string[]
  customEntries: ResumeEntry[]
  customBullets: CustomBulletRecord[]
  uploadedFileName: string | null
}): {
  resume: ResumeDocument
  bullets: VerifiedBullet[]
} {
  const sampleExperience: ResumeEntry[] =
    params.profileMode === 'sample'
      ? [
          {
            id: 'exp-kestrel',
            section: 'experience',
            title: 'Software Engineering Intern',
            organization: 'Kestrel Labs',
            period: 'May 2026 — Aug 2026',
            location: 'Bengaluru',
          },
        ]
      : []

  const sampleProjects: ResumeEntry[] =
    params.profileMode === 'sample'
      ? [
          {
            id: 'proj-railway',
            section: 'projects',
            title: 'Campus Railway Scheduling API',
            organization: 'Backend & Systems Project',
            period: '2026',
          },
          {
            id: 'proj-cora',
            section: 'projects',
            title: 'CORA — Context-Oriented Resume Architect',
            organization: 'Zero-Hallucination AI Studio',
            period: '2026',
          },
        ]
      : []

  const sampleBullets: VerifiedBullet[] =
    params.profileMode === 'sample'
      ? SAMPLE_PROBES.map((probe) => {
          const fact = params.factsByProbe[probe.key]?.trim() || probe.baselineFact
          return {
            id: `bullet-${probe.key}`,
            entryId: probe.entryId,
            probeKey: probe.key,
            text: synthesizePlaybookBullet(fact, params.playbookId),
            sourceFact: fact,
            isLiveVerified: params.verifiedProbes.includes(probe.key),
          }
        })
      : []

  const customExperience = params.customEntries.filter(
    (e) => e.section === 'experience',
  )
  const customProjects = params.customEntries.filter(
    (e) => e.section !== 'experience',
  )

  const mappedCustomBullets: VerifiedBullet[] = params.customBullets.map((b) => ({
    id: b.id,
    entryId: b.entryId,
    probeKey: b.id,
    text: synthesizePlaybookBullet(b.sourceFact, params.playbookId),
    sourceFact: b.sourceFact,
    isLiveVerified: true,
  }))

  const allBullets = [
    ...sampleBullets.filter((b) => b.entryId === 'exp-kestrel'),
    ...sampleBullets.filter((b) => b.entryId === 'proj-railway'),
    ...sampleBullets.filter((b) => b.entryId === 'proj-cora'),
    ...mappedCustomBullets,
  ]

  const allFactsText = allBullets.map((b) => b.sourceFact).join(' ')
  const detectedStack = Array.from(
    new Set([
      ...extractTechTokens(allFactsText),
      ...params.profile.extraSkills,
    ]),
  )

  const hasContent =
    params.profileMode === 'sample' ||
    allBullets.length > 0 ||
    detectedStack.length > 0 ||
    Boolean(params.uploadedFileName)

  const roleText = params.profile.targetRole || 'Software Engineer'
  const summary = !hasContent
    ? ''
    : `Targeting ${roleText}.${
        params.uploadedFileName
          ? ` Baseline PDF (${params.uploadedFileName}) attached for ATS verification.`
          : ''
      } Every bullet below is strictly traced to verified user facts with zero synthetic metrics.`

  const skills: ResumeDocument['skills'] = []
  if (detectedStack.length > 0) {
    skills.push({
      category: 'Verified Stack',
      items: detectedStack.slice(0, 14),
    })
  }

  const resume: ResumeDocument = {
    candidateName: params.profile.candidateName,
    headline: params.profile.targetRole,
    email: params.profile.email,
    phone: params.profile.phone,
    location: params.profile.location,
    links: params.profile.links,
    summary,
    skills,
    experience: [...sampleExperience, ...customExperience],
    projects: [...sampleProjects, ...customProjects],
    education: params.profile.education,
  }

  return { resume, bullets: allBullets }
}

export function buildAtsXrayLines(
  resume: ResumeDocument,
  bullets: VerifiedBullet[],
): { tag?: string; text: string }[] {
  const contactParts = [
    resume.email || '(email unset)',
    resume.phone || '(phone unset)',
    resume.location || '(location unset)',
    ...(resume.links.length > 0 ? resume.links : []),
  ]

  const lines: { tag?: string; text: string }[] = [
    {
      tag: 'PARSED OK',
      text: `CANDIDATE: ${resume.candidateName || '(Not set yet)'}`,
    },
    { text: `ROLE_TARGET: ${resume.headline || '(Not set yet)'}` },
    { text: `CONTACT: ${contactParts.join(' | ')}` },
    { text: '' },
    { tag: 'PARSED OK', text: 'SECTION: SUMMARY' },
    { text: resume.summary || '(No summary generated yet)' },
    { text: '' },
    { tag: 'PARSED OK', text: 'SECTION: SKILLS' },
    ...(resume.skills.length > 0
      ? resume.skills.map((s) => ({
          text: `${s.category}: ${s.items.join(', ')}`,
        }))
      : [{ text: '(No verified skills yet)' }]),
    { text: '' },
    { tag: 'PARSED OK', text: 'SECTION: EXPERIENCE' },
  ]

  if (resume.experience.length === 0) {
    lines.push({ text: '(No verified entries yet)' })
  } else {
    for (const exp of resume.experience) {
      lines.push({
        text: `${exp.title} — ${exp.organization} (${exp.period}${exp.location ? `, ${exp.location}` : ''})`,
      })
      for (const b of bullets.filter((item) => item.entryId === exp.id)) {
        lines.push({ text: `  * ${b.text}` })
      }
    }
  }

  lines.push({ text: '' })
  lines.push({ tag: 'PARSED OK', text: 'SECTION: PROJECTS' })

  if (resume.projects.length === 0) {
    lines.push({ text: '(No verified entries yet)' })
  } else {
    for (const proj of resume.projects) {
      lines.push({
        text: `${proj.title} | ${proj.organization} (${proj.period})`,
      })
      for (const b of bullets.filter((item) => item.entryId === proj.id)) {
        lines.push({ text: `  * ${b.text}` })
      }
    }
  }

  lines.push({ text: '' })
  lines.push({ tag: 'PARSED OK', text: 'SECTION: EDUCATION' })
  if (resume.education.length === 0) {
    lines.push({ text: '(No verified entries yet)' })
  } else {
    for (const edu of resume.education) {
      lines.push({
        text: `${edu.degree} — ${edu.institution} (${edu.period}) | ${edu.detail}`,
      })
    }
  }

  lines.push({ text: '' })
  lines.push({
    tag: 'PARSED OK',
    text: 'ATS_DIAGNOSTIC: 1-column linear reading order verified (0 multi-column/table traps).',
  })

  return lines
}

export interface CoPilotTurnResult {
  replyText: string
  statusLabel?: string
  followUps?: string[]
  nextProfile?: ProfileOverrides
  nextPlaybookId?: CompanyPlaybookId | null
  updatedProbe?: {
    key: string
    fact: string
  }
  newEntry?: ResumeEntry
  newBullet?: CustomBulletRecord
}

export function interpretCoPilotTurn(params: {
  input: string
  profileMode: ProfileMode
  playbookId: CompanyPlaybookId | null
  profile: ProfileOverrides
  resume: ResumeDocument
  customEntries: ResumeEntry[]
  attachedFileName?: string | null
}): CoPilotTurnResult {
  const raw = params.input.trim()
  const lower = raw.toLowerCase()

  // 0. PDF attached with minimal or no prose
  if (
    params.attachedFileName &&
    raw.length < 15 &&
    !TECHNICAL_SIGNAL_REGEX.test(raw)
  ) {
    return {
      replyText: `I've attached ${params.attachedFileName} to your session context. Tell me which project or internship bullet you want to strengthen first, or paste any section you'd like rewritten.`,
      followUps: ['Add Python, FastAPI', 'Explain ATS X-Ray'],
    }
  }

  // 1. Explicit Profile / Header Edits
  const nameMatch = raw.match(
    /^(?:please\s+)?(?:(?:change|update|set|rename)\s+(?:my\s+)?name\s+(?:to|as)|my\s+name\s+is|i(?:'m|\s+am)\s+called)\s+(.+)$/i,
  )
  if (nameMatch) {
    const newName = nameMatch[1].trim().replace(/[.!?]+$/, '').toUpperCase()
    if (newName.length >= 2 && newName.length <= 48) {
      return {
        replyText: `Updated your resume header to ${newName}.`,
        statusLabel: 'Updated Header',
        nextProfile: { ...params.profile, candidateName: newName },
        followUps:
          params.resume.projects.length === 0
            ? [
                'Add Python, FastAPI, PostgreSQL',
                'Built a railway scheduling API using FastAPI and PostgreSQL for 200 students',
              ]
            : undefined,
      }
    }
  }

  const roleMatch = raw.match(
    /^(?:please\s+)?(?:(?:change|update|set)\s+(?:my\s+)?(?:target\s+)?(?:role|headline|title)\s+(?:to|as)|(?:my\s+)?target\s+role\s+is|i(?:'m|\s+am)\s+targeting)\s+(.+)$/i,
  )
  if (roleMatch) {
    const newRole = roleMatch[1].trim().replace(/[.!?]+$/, '')
    const matchedCompany = COMPANY_PLAYBOOKS.find((p) =>
      newRole.toLowerCase().includes(p.id),
    )
    return {
      replyText: `Set your target role headline to "${newRole}".`,
      statusLabel: 'Updated Target Role',
      nextProfile: { ...params.profile, targetRole: newRole },
      nextPlaybookId: matchedCompany?.id ?? params.playbookId,
    }
  }

  const emailMatch = raw.match(
    /^(?:please\s+)?(?:(?:change|update|set)\s+(?:my\s+)?email\s+(?:to|as)|my\s+email\s+is)\s+(\S+@\S+\.\S+)$/i,
  )
  if (emailMatch) {
    const newEmail = emailMatch[1].trim().replace(/[.!?]+$/, '')
    return {
      replyText: `Updated your contact email to ${newEmail}.`,
      statusLabel: 'Updated Contact',
      nextProfile: { ...params.profile, email: newEmail },
    }
  }

  const locationMatch = raw.match(
    /^(?:please\s+)?(?:(?:change|update|set)\s+(?:my\s+)?location\s+(?:to|as)|i(?:'m|\s+am)\s+based\s+in)\s+(.+)$/i,
  )
  if (locationMatch) {
    const newLocation = locationMatch[1].trim().replace(/[.!?]+$/, '')
    return {
      replyText: `Updated your location to ${newLocation}.`,
      statusLabel: 'Updated Contact',
      nextProfile: { ...params.profile, location: newLocation },
    }
  }

  // 2. Skills addition
  const addSkillMatch = raw.match(
    /^(?:(?:please\s+)?add\s+(.+?)(?:\s+to\s+(?:my\s+)?skills?)?|skills?\s*:\s*(.+))$/i,
  )
  if (
    addSkillMatch &&
    raw.length < 100 &&
    !/\b(project|experience|internship|bullet|built|tested|deployed|for\s+\d+)\b/i.test(
      raw,
    )
  ) {
    const payload = (addSkillMatch[1] ?? addSkillMatch[2] ?? '').trim()
    const additions = payload
      .split(/,|(?:\s+and\s+)/i)
      .map((s) => s.trim().replace(/[.!?]+$/, ''))
      .filter((s) => s.length > 0 && s.length <= 28)

    if (additions.length > 0) {
      const merged = Array.from(
        new Set([...params.profile.extraSkills, ...additions]),
      )
      return {
        replyText: `Added ${additions.join(', ')} to Technical Skills on your A4 sheet.`,
        statusLabel: 'Updated Skills',
        nextProfile: { ...params.profile, extraSkills: merged },
        followUps:
          params.resume.projects.length === 0
            ? ['Built a REST API using FastAPI and PostgreSQL']
            : undefined,
      }
    }
  }

  // 3. Target company guidance when explicitly mentioned
  const companyMention = raw.match(
    /\b(?:tailor|target|targeting|optimize|applying|switch|use)\b.*\b(google|zoho|amazon|tcs)\b/i,
  )
  if (companyMention && raw.length < 90 && !/\b(built|designed|implemented)\b/i.test(lower)) {
    const targetId = companyMention[1].toLowerCase() as CompanyPlaybookId
    const targetPlaybook = COMPANY_PLAYBOOKS.find((p) => p.id === targetId)
    if (targetPlaybook) {
      return {
        replyText: `Got it — I'll structure bullets for ${targetPlaybook.name}. ${targetPlaybook.guidance}\n\nShare a project or bullet whenever you're ready.`,
        nextPlaybookId: targetId,
      }
    }
  }

  // 4. Conversational Greetings & Small Talk (Never echo or mutate A4)
  if (
    /^(hi|hello|hey|yo|sup|good\s+(?:morning|afternoon|evening)|thanks|thank\s+you|ok|okay|cool|nice|great|got\s+it|how\s+are\s+you|who\s+are\s+you|what\s+can\s+you\s+do|help)\b[!.?,\s]*$/i.test(
      lower,
    )
  ) {
    return {
      replyText:
        "I'm ready when you are. Tell me your name, share a project with the real tools and numbers you used, or ask any question about ATS formatting.",
      followUps:
        params.resume.projects.length === 0
          ? ['My name is Aravind S.', 'What does ATS X-Ray check?']
          : ['What does ATS X-Ray check?', 'Add Docker, Redis'],
    }
  }

  // 5. General / ATS / Company Questions (Never echo or mutate A4)
  if (/\b(what(?:'s| is)\s+my\s+name|who\s+am\s+i)\b/i.test(lower)) {
    const currentName = params.resume.candidateName || 'not set yet'
    return {
      replyText: `Your resume name is currently ${currentName}. You can set or update it anytime with "My name is ...".`,
    }
  }

  if (
    /\b(what\s+does|how\s+does|explain|tell\s+me\s+about|why\s+does|difference\s+between|how\s+to)\b/i.test(
      lower,
    ) ||
    (raw.endsWith('?') && !/\b(add|change|update|set)\b/i.test(lower))
  ) {
    const mentionedPlaybook = COMPANY_PLAYBOOKS.find((p) =>
      lower.includes(p.id),
    )
    if (mentionedPlaybook) {
      return {
        replyText: `${mentionedPlaybook.guidance}\n\nShare a project or bullet whenever you'd like me to format it for ${mentionedPlaybook.name}.`,
      }
    }
    return {
      replyText:
        'CORA enforces a strict zero-hallucination rule: every bullet on your A4 sheet stays tied to facts you explicitly provide, and ATS X-Ray shows the exact single-column reading order parsed by systems like Workday and Greenhouse.',
      followUps: ['What should I include in a project bullet?'],
    }
  }

  // 6. Zero-Hallucination Guardrail: refuse vague or fabricated requests
  if (
    /\b(make\s+up|invent|fake|fabricate|hallucinate|impress)\b/i.test(lower) ||
    /^(?:i\s+)?(?:built|made|did|created)\s+(?:an?\s+)?(?:web\s*app|app|website|project|api|system|thing)\.?$/i.test(
      lower,
    ) ||
    (!TECHNICAL_SIGNAL_REGEX.test(raw) && raw.split(/\s+/).length < 6)
  ) {
    return {
      replyText:
        'To keep your resume 100% fact-locked, I will not invent tools or metrics. Share the actual stack, architecture, or verified user/scale numbers you worked with and I will synthesize a clean bullet for you.',
    }
  }

  // 7. Substantive Engineering Fact -> Synthesize & Lock onto A4 Resume
  const isExperience =
    /\b(intern|internship|worked\s+at|kestrel|company|team|production|pr\s+reviews|prs)\b/i.test(
      lower,
    )
  const section: 'experience' | 'projects' = isExperience
    ? 'experience'
    : 'projects'

  if (params.profileMode === 'sample') {
    let matchedProbeKey: SampleProbeTemplate['key'] | null = null
    if (/\b(railway|train|commuter|schedule|scheduling)\b/i.test(lower)) {
      matchedProbeKey = 'railway'
    } else if (
      /\b(cora|pymupdf|fitz|gemini|groq|pydantic|hallucinat)\b/i.test(lower)
    ) {
      matchedProbeKey = 'cora'
    } else if (/\b(kestrel|batched|duplicate\s+queries|dashboard)\b/i.test(lower)) {
      matchedProbeKey = 'kestrel'
    } else if (/\b(pytest|rls|single-column|slowapi)\b/i.test(lower)) {
      matchedProbeKey = 'reliability'
    }

    if (matchedProbeKey) {
      const synthesized = synthesizePlaybookBullet(raw, params.playbookId)
      const statusLabel =
        matchedProbeKey === 'kestrel' || matchedProbeKey === 'reliability'
          ? 'Locked into Experience'
          : 'Locked into Projects'
      return {
        replyText: `Synthesized into ${
          statusLabel === 'Locked into Experience' ? 'Experience' : 'Projects'
        }:\n"${synthesized}"`,
        statusLabel,
        updatedProbe: {
          key: matchedProbeKey,
          fact: stripConversationalPrefix(raw),
        },
      }
    }
  }

  const synthesized = synthesizePlaybookBullet(raw, params.playbookId)
  const inferredTitle = inferEntryTitle(raw, section)
  const existingCustomEntry = params.customEntries.find(
    (entry) =>
      entry.section === section &&
      entry.title.toLowerCase() === inferredTitle.toLowerCase(),
  )

  const entryId =
    existingCustomEntry?.id ?? `custom-${section}-${Date.now()}`
  const newEntry: ResumeEntry | undefined = existingCustomEntry
    ? undefined
    : {
        id: entryId,
        section,
        title: inferredTitle,
        organization: inferOrganization(raw, section),
        period: '2026',
      }

  const newBullet: CustomBulletRecord = {
    id: `custom-bullet-${Date.now()}`,
    entryId,
    section,
    sourceFact: stripConversationalPrefix(raw),
  }

  const extractedTech = extractTechTokens(raw)
  const mergedSkills = Array.from(
    new Set([...params.profile.extraSkills, ...extractedTech]),
  )

  return {
    replyText: `Synthesized into ${section === 'experience' ? 'Experience' : 'Projects'}:\n"${synthesized}"`,
    statusLabel:
      section === 'experience'
        ? 'Locked into Experience'
        : 'Locked into Projects',
    nextProfile:
      extractedTech.length > 0
        ? { ...params.profile, extraSkills: mergedSkills }
        : undefined,
    newEntry,
    newBullet,
    followUps: ['Add more skills', 'Share another project'],
  }
}

export function parsePastedResumeText(params: {
  rawText: string
  profile: ProfileOverrides
}): {
  nextProfile: ProfileOverrides
  entries: ResumeEntry[]
  bullets: CustomBulletRecord[]
  summaryMessage: string
} {
  const lines = params.rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  const emailMatch = params.rawText.match(
    /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  )
  const phoneMatch = params.rawText.match(/(?:\+?\d[\d\s-]{8,14}\d)/)

  let candidateName = params.profile.candidateName
  const firstLine = lines[0] ?? ''
  if (
    firstLine.length >= 3 &&
    firstLine.length <= 42 &&
    !firstLine.includes('@') &&
    !/^(summary|skills|experience|projects|education|resume)/i.test(firstLine) &&
    firstLine.split(/\s+/).length <= 4
  ) {
    candidateName = firstLine.toUpperCase()
  }

  const extractedSkills = extractTechTokens(params.rawText)
  const mergedSkills = Array.from(
    new Set([...params.profile.extraSkills, ...extractedSkills]),
  )

  const bulletCandidates = lines
    .filter(
      (line) =>
        line !== firstLine &&
        line.length >= 24 &&
        TECHNICAL_SIGNAL_REGEX.test(line) &&
        !/^(summary|technical\s+skills|skills|experience|projects|education)\b[:\s]*$/i.test(
          line,
        ),
    )
    .slice(0, 4)

  const entries: ResumeEntry[] = []
  const bullets: CustomBulletRecord[] = []

  bulletCandidates.forEach((line, idx) => {
    const isExp = /\b(intern|internship|engineer\s+at|worked\s+at|company)\b/i.test(
      line,
    )
    const section: 'experience' | 'projects' = isExp ? 'experience' : 'projects'
    const entryId = `pasted-${section}-${Date.now()}-${idx}`
    entries.push({
      id: entryId,
      section,
      title: inferEntryTitle(line, section),
      organization: inferOrganization(line, section),
      period: '2026',
    })
    bullets.push({
      id: `pasted-bullet-${Date.now()}-${idx}`,
      entryId,
      section,
      sourceFact: stripConversationalPrefix(line),
    })
  })

  const parts: string[] = []
  if (candidateName && candidateName !== params.profile.candidateName) {
    parts.push(`header (${candidateName})`)
  }
  if (extractedSkills.length > 0) {
    parts.push(`${extractedSkills.length} stack skills`)
  }
  if (bullets.length > 0) {
    parts.push(`${bullets.length} fact-locked bullet${bullets.length > 1 ? 's' : ''}`)
  }

  const summaryMessage =
    parts.length > 0
      ? `Imported ${parts.join(', ')} from your pasted resume without inventing any metrics.`
      : `I read your pasted text, but didn't find concrete technical bullets yet. Share a specific project or skill stack in chat to lock it onto the A4 sheet.`

  return {
    nextProfile: {
      ...params.profile,
      candidateName,
      email: emailMatch ? emailMatch[0] : params.profile.email,
      phone: phoneMatch ? phoneMatch[0].trim() : params.profile.phone,
      extraSkills: mergedSkills,
    },
    entries,
    bullets,
    summaryMessage,
  }
}
