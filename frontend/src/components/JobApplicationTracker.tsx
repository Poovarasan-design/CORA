import { type FormEvent, useEffect, useMemo, useState } from 'react'
import {
  Briefcase,
  Calendar,
  ExternalLink,
  FileText,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  APPLICATION_STATUSES,
  APPLICATION_STATUS_STYLES,
  isSafeHttpUrl,
} from '../lib/jobApplications'
import type {
  JobApplication,
  JobApplicationInput,
  JobApplicationStatus,
} from '../types/cora'

interface JobApplicationTrackerProps {
  applications: JobApplication[]
  isLoading?: boolean
  error?: string | null
  isGuestMode?: boolean
  onCreateApplication: (input: JobApplicationInput) => Promise<void> | void
  onUpdateApplication: (
    appId: string,
    patch: Partial<JobApplicationInput>,
  ) => Promise<void> | void
  onDeleteApplication: (appId: string) => Promise<void> | void
  onGenerateCoverLetter: (app: JobApplication) => void
  onSwitchToSearchJobs: () => void
}

type StatusFilter = 'All' | JobApplicationStatus

interface ApplicationFormState {
  company: string
  role: string
  location: string
  job_url: string
  status: JobApplicationStatus
  applied_date: string
  salary: string
  notes: string
}

const EMPTY_FORM: ApplicationFormState = {
  company: '',
  role: '',
  location: '',
  job_url: '',
  status: 'Saved',
  applied_date: '',
  salary: '',
  notes: '',
}

const FILTER_OPTIONS: readonly StatusFilter[] = [
  'All',
  ...APPLICATION_STATUSES,
]

function formatDisplayDate(dateStr: string | null): string | null {
  if (!dateStr) return null
  const parsed = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return dateStr
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function JobApplicationTracker({
  applications,
  isLoading = false,
  error = null,
  isGuestMode = false,
  onCreateApplication,
  onUpdateApplication,
  onDeleteApplication,
  onGenerateCoverLetter,
  onSwitchToSearchJobs,
}: JobApplicationTrackerProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [searchQuery, setSearchQuery] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingApp, setEditingApp] = useState<JobApplication | null>(null)
  const [formState, setFormState] = useState<ApplicationFormState>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!modalOpen) return
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSaving) {
        setModalOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [modalOpen, isSaving])

  const counts = useMemo(() => {
    let applied = 0
    let interview = 0
    let offer = 0
    for (const app of applications) {
      if (app.status === 'Applied') applied += 1
      else if (app.status === 'Interview') interview += 1
      else if (app.status === 'Offer') offer += 1
    }
    return {
      total: applications.length,
      applied,
      interview,
      offer,
    }
  }, [applications])

  const filteredApplications = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return applications.filter((app) => {
      if (statusFilter !== 'All' && app.status !== statusFilter) {
        return false
      }
      if (!query) return true
      return (
        app.company.toLowerCase().includes(query) ||
        app.role.toLowerCase().includes(query) ||
        app.location.toLowerCase().includes(query)
      )
    })
  }, [applications, statusFilter, searchQuery])

  function openAddModal() {
    setEditingApp(null)
    setFormState(EMPTY_FORM)
    setFormError(null)
    setModalOpen(true)
  }

  function openEditModal(app: JobApplication) {
    setEditingApp(app)
    setFormState({
      company: app.company,
      role: app.role,
      location: app.location,
      job_url: app.job_url,
      status: app.status,
      applied_date: app.applied_date ?? '',
      salary: app.salary,
      notes: app.notes,
    })
    setFormError(null)
    setModalOpen(true)
  }

  function closeModal() {
    if (isSaving) return
    setModalOpen(false)
    setEditingApp(null)
    setFormError(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSaving) return

    const company = formState.company.trim()
    const role = formState.role.trim()
    const jobUrl = formState.job_url.trim()

    if (!company || !role) {
      setFormError('Company and Role are required.')
      return
    }
    if (jobUrl && !isSafeHttpUrl(jobUrl)) {
      setFormError('Job URL must start with http:// or https://.')
      return
    }

    const payload: JobApplicationInput = {
      company,
      role,
      location: formState.location.trim(),
      job_url: jobUrl,
      status: formState.status,
      applied_date: formState.applied_date.trim() || null,
      salary: formState.salary.trim(),
      notes: formState.notes.trim(),
    }

    setIsSaving(true)
    setFormError(null)
    try {
      if (editingApp) {
        await onUpdateApplication(editingApp.id, payload)
      } else {
        await onCreateApplication(payload)
      }
      setModalOpen(false)
      setEditingApp(null)
      setFormState(EMPTY_FORM)
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save application.',
      )
    } finally {
      setIsSaving(false)
    }
  }

  const inputClass =
    'w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none'

  return (
    <div className="space-y-3.5">
      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-md border border-slate-200/90 bg-white px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Total
          </p>
          <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
            {counts.total}
          </p>
        </div>
        <div className="rounded-md border border-indigo-200/80 bg-indigo-50/50 px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wider text-indigo-600/80 uppercase">
            Applied
          </p>
          <p className="mt-0.5 text-base font-semibold tabular-nums text-indigo-700">
            {counts.applied}
          </p>
        </div>
        <div className="rounded-md border border-amber-200/80 bg-amber-50/50 px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wider text-amber-700/80 uppercase">
            Interview
          </p>
          <p className="mt-0.5 text-base font-semibold tabular-nums text-amber-800">
            {counts.interview}
          </p>
        </div>
        <div className="rounded-md border border-emerald-200/80 bg-emerald-50/50 px-3 py-2">
          <p className="text-[10px] font-semibold tracking-wider text-emerald-700/80 uppercase">
            Offer
          </p>
          <p className="mt-0.5 text-base font-semibold tabular-nums text-emerald-700">
            {counts.offer}
          </p>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="space-y-2.5 rounded-md border border-slate-200/90 bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[180px] flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Search tracked applications"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search company or role..."
              className="w-full rounded-md border border-slate-200 bg-white py-1.5 pr-8 pl-8 text-xs text-slate-900 placeholder:text-slate-400 transition-colors focus:border-slate-900 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
            />
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Add Application</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Filter applications by status"
            className="flex flex-wrap gap-1.5"
          >
            {FILTER_OPTIONS.map((option) => {
              const isSelected = statusFilter === option
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setStatusFilter(option)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                    isSelected
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:text-slate-900'
                  }`}
                >
                  {option}
                </button>
              )
            })}
          </div>

          {isGuestMode && (
            <span className="text-[10px] font-medium text-slate-400">
              Saved locally (Guest mode)
            </span>
          )}
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {error}
        </p>
      )}

      {/* List / Loading / Empty State */}
      {isLoading ? (
        <div role="status" aria-live="polite" className="space-y-2.5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              aria-hidden="true"
              className="animate-pulse rounded-md border border-slate-200/90 bg-white p-4 motion-reduce:animate-none"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2">
                  <div className="h-4 w-44 rounded bg-slate-200" />
                  <div className="h-3 w-28 rounded bg-slate-100" />
                </div>
                <div className="h-7 w-24 rounded-md bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : applications.length === 0 ? (
        <div className="flex min-h-[240px] flex-col items-center justify-center rounded-md border border-slate-200/90 bg-white px-6 py-10 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-500">
            <Briefcase className="size-4" aria-hidden="true" />
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">
            No applications tracked yet
          </h3>
          <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-500">
            Click <span className="font-medium text-slate-700">+ Track</span> on
            any job in Search Jobs to save it here, or add an application
            manually.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={onSwitchToSearchJobs}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <span>Browse Search Jobs</span>
            </button>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#4F46E5] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-700"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>Add Application</span>
            </button>
          </div>
        </div>
      ) : filteredApplications.length === 0 ? (
        <div className="flex min-h-[160px] flex-col items-center justify-center rounded-md border border-slate-200/90 bg-white px-6 py-8 text-center">
          <p className="text-xs font-semibold text-slate-800">
            No applications match the current filter
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('All')
              setSearchQuery('')
            }}
            className="mt-2.5 rounded-md border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredApplications.map((app) => {
            const safeUrl = isSafeHttpUrl(app.job_url)
            const appliedLabel = formatDisplayDate(app.applied_date)

            return (
              <article
                key={app.id}
                className="rounded-md border border-slate-200/90 bg-white p-3.5 transition-colors hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-slate-900">
                        {app.role}
                      </h3>
                      {safeUrl && (
                        <a
                          href={app.job_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open job posting for ${app.role} at ${app.company}`}
                          title="Open job posting"
                          className="inline-flex items-center rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-[#4F46E5]"
                        >
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs font-medium text-slate-700">
                      {app.company}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                      {app.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin
                            className="size-3 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                          <span>{app.location}</span>
                        </span>
                      )}
                      {appliedLabel && (
                        <span className="inline-flex items-center gap-1">
                          <Calendar
                            className="size-3 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                          <span>Applied {appliedLabel}</span>
                        </span>
                      )}
                      {app.salary && (
                        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                          {app.salary}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Inline Status Dropdown */}
                  <label className="shrink-0">
                    <span className="visually-hidden">
                      Status for {app.role} at {app.company}
                    </span>
                    <select
                      value={app.status}
                      onChange={(event) => {
                        void onUpdateApplication(app.id, {
                          status: event.target.value as JobApplicationStatus,
                        })
                      }}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${APPLICATION_STATUS_STYLES[app.status]}`}
                    >
                      {APPLICATION_STATUSES.map((statusOption) => (
                        <option key={statusOption} value={statusOption}>
                          {statusOption}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {app.notes && (
                  <p className="mt-2 rounded border border-slate-100 bg-slate-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-600 whitespace-pre-line">
                    {app.notes}
                  </p>
                )}

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => onGenerateCoverLetter(app)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50/60 px-2.5 py-1 text-[11px] font-medium text-indigo-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                  >
                    <FileText className="size-3" aria-hidden="true" />
                    <span>Cover Letter</span>
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(app)}
                      aria-label={`Edit ${app.role} at ${app.company}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none"
                    >
                      <Pencil className="size-3 text-slate-500" aria-hidden="true" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDeleteApplication(app.id)}
                      aria-label={`Delete ${app.role} at ${app.company}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:ring-2 focus-visible:ring-rose-500/20 focus-visible:outline-none"
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Manual Add / Edit Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cora-app-modal-title"
          onMouseDown={closeModal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]"
        >
          <div
            onMouseDown={(event) => event.stopPropagation()}
            className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-5 shadow-lg"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h2
                id="cora-app-modal-title"
                className="text-sm font-semibold text-slate-900"
              >
                {editingApp ? 'Edit Application' : 'Add Application'}
              </h2>
              <button
                type="button"
                onClick={closeModal}
                aria-label="Close modal"
                className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={(event) => void handleSubmit(event)} className="mt-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Company *
                  </span>
                  <input
                    type="text"
                    required
                    value={formState.company}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        company: event.target.value,
                      }))
                    }
                    placeholder="e.g. Stripe"
                    className={inputClass}
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Role *
                  </span>
                  <input
                    type="text"
                    required
                    value={formState.role}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        role: event.target.value,
                      }))
                    }
                    placeholder="e.g. Software Engineer"
                    className={inputClass}
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Location
                  </span>
                  <input
                    type="text"
                    value={formState.location}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        location: event.target.value,
                      }))
                    }
                    placeholder="e.g. Bengaluru / Remote"
                    className={inputClass}
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Status
                  </span>
                  <select
                    value={formState.status}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        status: event.target.value as JobApplicationStatus,
                      }))
                    }
                    className={inputClass}
                  >
                    {APPLICATION_STATUSES.map((statusOption) => (
                      <option key={statusOption} value={statusOption}>
                        {statusOption}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600">
                  Job URL
                </span>
                <input
                  type="url"
                  value={formState.job_url}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      job_url: event.target.value,
                    }))
                  }
                  placeholder="https://..."
                  className={inputClass}
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Applied Date
                  </span>
                  <input
                    type="date"
                    value={formState.applied_date}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        applied_date: event.target.value,
                      }))
                    }
                    className={inputClass}
                  />
                </label>

                <label className="block">
                  <span className="mb-1 block text-[11px] font-medium text-slate-600">
                    Salary / CTC
                  </span>
                  <input
                    type="text"
                    value={formState.salary}
                    onChange={(event) =>
                      setFormState((prev) => ({
                        ...prev,
                        salary: event.target.value,
                      }))
                    }
                    placeholder="e.g. 12 LPA"
                    className={inputClass}
                  />
                </label>
              </div>

              <label className="block">
                <span className="mb-1 block text-[11px] font-medium text-slate-600">
                  Notes
                </span>
                <textarea
                  rows={3}
                  value={formState.notes}
                  onChange={(event) =>
                    setFormState((prev) => ({
                      ...prev,
                      notes: event.target.value,
                    }))
                  }
                  placeholder="Referral contact, interview round dates, key JD notes..."
                  className={`${inputClass} resize-y`}
                />
              </label>

              {formError && (
                <p
                  role="alert"
                  className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700"
                >
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={closeModal}
                  className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="rounded-md bg-[#4F46E5] px-3.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSaving
                    ? 'Saving...'
                    : editingApp
                      ? 'Save Changes'
                      : 'Add Application'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
