import type {
  JobApplication,
  JobApplicationInput,
  JobApplicationStatus,
  JobOpportunity,
} from '../types/cora'

export const JOB_APPLICATIONS_STORAGE_KEY = 'cora_job_applications'

export const APPLICATION_STATUSES: readonly JobApplicationStatus[] = [
  'Saved',
  'Applied',
  'Interview',
  'Offer',
  'Rejected',
]

export const APPLICATION_STATUS_STYLES: Record<JobApplicationStatus, string> = {
  Saved: 'border-slate-200 bg-slate-50 text-slate-700',
  Applied: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  Interview: 'border-amber-200 bg-amber-50 text-amber-800',
  Offer: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  Rejected: 'border-rose-200 bg-rose-50 text-rose-700',
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false
  const trimmed = url.trim().toLowerCase()
  return trimmed.startsWith('http://') || trimmed.startsWith('https://')
}

function normalizeKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

export function isJobTracked(
  applications: readonly JobApplication[],
  job: Pick<JobOpportunity, 'company' | 'title' | 'apply_url' | 'link_type'>,
): boolean {
  const targetCompany = normalizeKey(job.company)
  const targetRole = normalizeKey(job.title)
  const targetUrl = normalizeKey(job.apply_url)
  const isDirectUrl = job.link_type === 'direct' && Boolean(targetUrl)

  return applications.some((app) => {
    const appCompany = normalizeKey(app.company)
    const appRole = normalizeKey(app.role)
    if (
      targetCompany &&
      targetRole &&
      appCompany === targetCompany &&
      appRole === targetRole
    ) {
      return true
    }
    return isDirectUrl && normalizeKey(app.job_url) === targetUrl
  })
}

export function readStoredApplications(): JobApplication[] {
  try {
    const raw = window.localStorage.getItem(JOB_APPLICATIONS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is Record<string, unknown> =>
        Boolean(item && typeof item === 'object'),
      )
      .map((item) => {
        const statusCandidate = String(item.status ?? 'Saved')
        const validStatus: JobApplicationStatus =
          APPLICATION_STATUSES.includes(statusCandidate as JobApplicationStatus)
            ? (statusCandidate as JobApplicationStatus)
            : 'Saved'
        return {
          id: String(item.id ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
          company: String(item.company ?? ''),
          role: String(item.role ?? ''),
          location: String(item.location ?? ''),
          job_url: String(item.job_url ?? ''),
          status: validStatus,
          applied_date:
            typeof item.applied_date === 'string' && item.applied_date.trim()
              ? item.applied_date.trim()
              : null,
          salary: String(item.salary ?? ''),
          notes: String(item.notes ?? ''),
          created_at:
            typeof item.created_at === 'string' && item.created_at
              ? item.created_at
              : new Date().toISOString(),
          updated_at:
            typeof item.updated_at === 'string' ? item.updated_at : null,
        }
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
  } catch {
    return []
  }
}

export function writeStoredApplications(applications: readonly JobApplication[]): void {
  try {
    window.localStorage.setItem(
      JOB_APPLICATIONS_STORAGE_KEY,
      JSON.stringify(applications),
    )
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function createLocalApplication(input: JobApplicationInput): JobApplication {
  const nowIso = new Date().toISOString()
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `app-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return {
    id: randomId,
    company: input.company.trim(),
    role: input.role.trim(),
    location: (input.location ?? '').trim(),
    job_url: (input.job_url ?? '').trim(),
    status: input.status ?? 'Saved',
    applied_date: input.applied_date?.trim() ? input.applied_date.trim() : null,
    salary: (input.salary ?? '').trim(),
    notes: (input.notes ?? '').trim(),
    created_at: nowIso,
    updated_at: nowIso,
  }
}

async function parseErrorDetail(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string }
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      return body.detail.trim()
    }
  } catch {
    // Ignore non-JSON error responses
  }
  return fallback
}

export async function apiListApplications(
  apiBaseUrl: string,
  authHeaders: Record<string, string>,
): Promise<JobApplication[]> {
  const response = await fetch(`${apiBaseUrl}/api/applications`, {
    method: 'GET',
    headers: { ...authHeaders },
  })
  if (!response.ok) {
    throw new Error(
      await parseErrorDetail(
        response,
        `Unable to load applications (HTTP ${response.status}).`,
      ),
    )
  }
  const data = (await response.json()) as unknown
  return Array.isArray(data) ? (data as JobApplication[]) : []
}

export async function apiCreateApplication(
  apiBaseUrl: string,
  authHeaders: Record<string, string>,
  input: JobApplicationInput,
): Promise<JobApplication> {
  const response = await fetch(`${apiBaseUrl}/api/applications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({
      company: input.company.trim(),
      role: input.role.trim(),
      location: (input.location ?? '').trim(),
      job_url: (input.job_url ?? '').trim(),
      status: input.status ?? 'Saved',
      applied_date: input.applied_date?.trim() ? input.applied_date.trim() : null,
      salary: (input.salary ?? '').trim(),
      notes: (input.notes ?? '').trim(),
    }),
  })
  if (!response.ok) {
    throw new Error(
      await parseErrorDetail(
        response,
        `Unable to save application (HTTP ${response.status}).`,
      ),
    )
  }
  return (await response.json()) as JobApplication
}

export async function apiUpdateApplication(
  apiBaseUrl: string,
  authHeaders: Record<string, string>,
  appId: string,
  patch: Partial<JobApplicationInput>,
): Promise<JobApplication> {
  const cleanPatch: Record<string, unknown> = {}
  if (patch.company !== undefined) cleanPatch.company = patch.company.trim()
  if (patch.role !== undefined) cleanPatch.role = patch.role.trim()
  if (patch.location !== undefined) cleanPatch.location = patch.location.trim()
  if (patch.job_url !== undefined) cleanPatch.job_url = patch.job_url.trim()
  if (patch.status !== undefined) cleanPatch.status = patch.status
  if (patch.applied_date !== undefined) {
    cleanPatch.applied_date = patch.applied_date?.trim()
      ? patch.applied_date.trim()
      : null
  }
  if (patch.salary !== undefined) cleanPatch.salary = patch.salary.trim()
  if (patch.notes !== undefined) cleanPatch.notes = patch.notes.trim()

  const response = await fetch(
    `${apiBaseUrl}/api/applications/${encodeURIComponent(appId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', ...authHeaders },
      body: JSON.stringify(cleanPatch),
    },
  )
  if (!response.ok) {
    throw new Error(
      await parseErrorDetail(
        response,
        `Unable to update application (HTTP ${response.status}).`,
      ),
    )
  }
  return (await response.json()) as JobApplication
}

export async function apiDeleteApplication(
  apiBaseUrl: string,
  authHeaders: Record<string, string>,
  appId: string,
): Promise<void> {
  const response = await fetch(
    `${apiBaseUrl}/api/applications/${encodeURIComponent(appId)}`,
    {
      method: 'DELETE',
      headers: { ...authHeaders },
    },
  )
  if (!response.ok) {
    throw new Error(
      await parseErrorDetail(
        response,
        `Unable to delete application (HTTP ${response.status}).`,
      ),
    )
  }
}
