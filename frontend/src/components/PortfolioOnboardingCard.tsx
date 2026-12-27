import { type FormEvent, useState } from 'react'
import { Sparkles } from 'lucide-react'
import type {
  PortfolioDesignStyle,
  PortfolioDetailsInput,
} from '../types/cora'
import { CoraLogo } from './CoraLogo'

export const PORTFOLIO_DESIGN_STYLES: readonly {
  id: PortfolioDesignStyle
  label: string
  hint: string
}[] = [
  {
    id: 'grand_animated',
    label: 'Grand Animated',
    hint: 'Monumental obsidian showcase, bento grid, glows & scroll-reveal.',
  },
  {
    id: 'minimal_clean',
    label: 'Minimal Clean',
    hint: 'Calm white studio, crisp hairlines, generous whitespace.',
  },
  {
    id: 'developer_dark',
    label: 'Developer Dark',
    hint: 'Dark slate surfaces, monospace details, subtle indigo accents.',
  },
  {
    id: 'editorial_serif',
    label: 'Editorial Serif',
    hint: 'Warm paper tone, serif display headings, magazine grid.',
  },
]

const CUSTOM_PROMPT_PLACEHOLDER =
  'Describe your custom UI/UX (e.g., bento grid, sage green, sticky sidebar nav)...'

const EMPTY_DETAILS: PortfolioDetailsInput = {
  name: '',
  targetRole: '',
  bio: '',
  skills: '',
  projects: '',
  email: '',
  github: '',
  linkedin: '',
  customDesignPrompt: '',
}

interface PortfolioOnboardingCardProps {
  hasResumeData: boolean
  designStyle?: PortfolioDesignStyle
  isGenerating: boolean
  forceForm?: boolean
  onChangeDesignStyle?: (style: PortfolioDesignStyle) => void
  onUseResume: (customDesignPrompt?: string) => void
  onSubmitDetails: (details: PortfolioDetailsInput) => void
}

export function PortfolioOnboardingCard({
  hasResumeData,
  designStyle = 'grand_animated',
  isGenerating,
  forceForm = false,
  onChangeDesignStyle,
  onUseResume,
  onSubmitDetails,
}: PortfolioOnboardingCardProps) {
  const [showForm, setShowForm] = useState(forceForm || !hasResumeData)
  const [details, setDetails] = useState<PortfolioDetailsInput>(EMPTY_DETAILS)
  const [resumeCustomPrompt, setResumeCustomPrompt] = useState('')

  const effectiveShowForm = !hasResumeData || showForm

  function updateField<K extends keyof PortfolioDetailsInput>(
    key: K,
    value: PortfolioDetailsInput[K],
  ) {
    setDetails((prev) => ({ ...prev, [key]: value }))
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isGenerating) return
    onSubmitDetails(details)
  }

  const inputClass =
    'w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] leading-snug text-slate-900 placeholder:text-slate-400 transition-colors duration-150 focus:border-slate-900 focus:outline-none'

  const renderPresetHelpers = () =>
    onChangeDesignStyle ? (
      <div className="space-y-1">
        <span className="block text-[10px] font-medium text-slate-400">
          Base preset (optional)
        </span>
        <div className="grid grid-cols-2 gap-1">
          {PORTFOLIO_DESIGN_STYLES.map((preset) => {
            const isSelected = designStyle === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onChangeDesignStyle(preset.id)}
                title={preset.hint}
                className={`rounded-md border px-2 py-1 text-left text-[10px] font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none ${
                  isSelected
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-[#FAF9F6] text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            )
          })}
        </div>
      </div>
    ) : null

  return (
    <div className="cora-fade-in flex flex-col gap-2.5 py-0.5">
      <div className="flex items-start gap-2">
        <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white">
          <CoraLogo size={16} />
        </div>
        <div className="min-w-0">
          <h3 className="text-xs font-semibold tracking-tight text-slate-900">
            Portfolio Setup
          </h3>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
            {hasResumeData && !effectiveShowForm
              ? 'Use your loaded resume, and optionally describe any custom UI/UX direction.'
              : 'Describe any custom UI/UX design or pick an optional preset below.'}
          </p>
        </div>
      </div>

      {/* Branch A: Loaded Resume Confirmation */}
      {hasResumeData && !effectiveShowForm ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
          {renderPresetHelpers()}

          <div className="space-y-1">
            <label
              htmlFor="portfolio-resume-custom-prompt"
              className="block text-[10px] font-medium text-slate-400"
            >
              Custom UI/UX prompt (optional)
            </label>
            <textarea
              id="portfolio-resume-custom-prompt"
              rows={2}
              value={resumeCustomPrompt}
              onChange={(e) => setResumeCustomPrompt(e.target.value)}
              placeholder={CUSTOM_PROMPT_PLACEHOLDER}
              className={`${inputClass} resize-none`}
            />
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => onUseResume(resumeCustomPrompt.trim() || undefined)}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#4F46E5] px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              <span>Yes, use my resume</span>
            </button>

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => setShowForm(true)}
              className="inline-flex w-full items-center justify-center rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors duration-150 hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
            >
              Let me enter details
            </button>
          </div>
        </div>
      ) : (
        /* Branch B: Compact Inline Portfolio Details Form Card */
        <form
          onSubmit={handleFormSubmit}
          className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2.5"
        >
          <div className="flex items-center justify-between gap-2 pb-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
              Portfolio Details
            </span>
            {hasResumeData && (
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="text-[10px] font-medium text-indigo-600 transition-colors hover:text-indigo-800"
              >
                Use resume instead
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={details.name}
              onChange={(e) => updateField('name', e.target.value)}
              placeholder="Full name"
              aria-label="Full name"
              className={inputClass}
            />
            <input
              type="text"
              value={details.targetRole}
              onChange={(e) => updateField('targetRole', e.target.value)}
              placeholder="Target role"
              aria-label="Target role"
              className={inputClass}
            />
          </div>

          <textarea
            rows={2}
            value={details.bio}
            onChange={(e) => updateField('bio', e.target.value)}
            placeholder="Short bio (1–2 sentences)"
            aria-label="Short bio"
            className={`${inputClass} resize-none`}
          />

          <input
            type="text"
            value={details.skills}
            onChange={(e) => updateField('skills', e.target.value)}
            placeholder="Skills (e.g., React, Python)"
            aria-label="Skills"
            className={inputClass}
          />

          <textarea
            rows={2}
            value={details.projects}
            onChange={(e) => updateField('projects', e.target.value)}
            placeholder="Projects (Title — detail, one/line)"
            aria-label="Projects"
            className={`${inputClass} resize-none`}
          />

          <input
            type="email"
            value={details.email}
            onChange={(e) => updateField('email', e.target.value)}
            placeholder="Email"
            aria-label="Email"
            className={inputClass}
          />

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={details.github}
              onChange={(e) => updateField('github', e.target.value)}
              placeholder="GitHub URL"
              aria-label="GitHub URL"
              className={inputClass}
            />
            <input
              type="text"
              value={details.linkedin}
              onChange={(e) => updateField('linkedin', e.target.value)}
              placeholder="LinkedIn URL"
              aria-label="LinkedIn URL"
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5 pt-1">
            {renderPresetHelpers()}

            <textarea
              rows={2}
              value={details.customDesignPrompt ?? ''}
              onChange={(e) => updateField('customDesignPrompt', e.target.value)}
              placeholder={CUSTOM_PROMPT_PLACEHOLDER}
              aria-label="Custom UI/UX prompt"
              className={`${inputClass} resize-none`}
            />
          </div>

          <button
            type="submit"
            disabled={isGenerating}
            className="mt-1 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#4F46E5] px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{isGenerating ? 'Generating…' : 'Build Portfolio'}</span>
          </button>
        </form>
      )}
    </div>
  )
}
