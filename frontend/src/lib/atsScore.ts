import type { ResumeDocument, VerifiedBullet } from '../types/cora'

export interface AtsScoreBreakdown {
  overall: number
  keywords: number
  formatting: number
  impact: number
  label: string
  hasContent: boolean
}

const ACTION_VERB_RE =
  /\b(built|engineered|developed|designed|implemented|optimized|reduced|increased|led|launched|automated|deployed|created|improved|architected|delivered|migrated|integrated|streamlined|analyzed)\b/i

const METRIC_RE = /\d+\s*(%|x|ms|s|k|m|\+|users|requests|hrs|hours|days)?/i

export function computeAtsScore(
  resume: ResumeDocument,
  bullets: VerifiedBullet[],
): AtsScoreBreakdown {
  const totalSkills = resume.skills.reduce(
    (sum, group) =>
      sum + group.items.map((item) => item.trim()).filter(Boolean).length,
    0,
  )
  const hasAnyContent = Boolean(
    resume.candidateName.trim() ||
      resume.headline.trim() ||
      resume.summary.trim() ||
      totalSkills > 0 ||
      resume.experience.length > 0 ||
      resume.projects.length > 0 ||
      resume.education.length > 0 ||
      bullets.length > 0,
  )

  if (!hasAnyContent) {
    return {
      overall: 0,
      keywords: 0,
      formatting: 0,
      impact: 0,
      label: 'Add details',
      hasContent: false,
    }
  }

  let keywords = 0
  if (resume.headline.trim()) keywords += 20
  if (resume.summary.trim().length >= 25) keywords += 20
  else if (resume.summary.trim().length > 0) keywords += 10
  keywords += Math.min(60, totalSkills * 7)
  keywords = Math.min(100, keywords)

  let formatting = 30
  if (resume.candidateName.trim()) formatting += 15
  if (resume.email.trim()) formatting += 15
  if (resume.phone.trim()) formatting += 10
  if (resume.location.trim()) formatting += 5
  if (resume.links.some((l) => l.trim())) formatting += 5
  if (resume.education.length > 0) formatting += 10
  if (resume.experience.length > 0 || resume.projects.length > 0) {
    formatting += 10
  }
  formatting = Math.min(100, formatting)

  const cleanBullets = bullets.filter((b) => b.text.trim().length > 0)
  let impact = 0
  if (cleanBullets.length > 0) {
    impact += Math.min(50, cleanBullets.length * 14)
    const verbHits = cleanBullets.filter((b) =>
      ACTION_VERB_RE.test(b.text),
    ).length
    const metricHits = cleanBullets.filter((b) => METRIC_RE.test(b.text)).length
    impact += Math.min(25, Math.round((verbHits / cleanBullets.length) * 25))
    impact += Math.min(25, Math.round((metricHits / cleanBullets.length) * 25))
  } else if (resume.experience.length > 0 || resume.projects.length > 0) {
    impact = 20
  }
  impact = Math.min(100, impact)

  const overall = Math.round(keywords * 0.4 + formatting * 0.35 + impact * 0.25)
  const label =
    overall >= 80
      ? 'Strong Match'
      : overall >= 60
        ? 'Good Fit'
        : overall >= 35
          ? 'Needs Impact'
          : 'Getting Started'

  return {
    overall,
    keywords,
    formatting,
    impact,
    label,
    hasContent: true,
  }
}
