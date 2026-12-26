import { useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import type { CareerRoadmapData, RoadmapTaskType } from '../types/cora'

interface CareerRoadmapCardProps {
  roadmapId: string
  roadmap: CareerRoadmapData
  completedTaskIds: string[]
  onToggleTask?: (
    roadmapId: string,
    taskId: string,
    roadmap: CareerRoadmapData,
  ) => void
}

const TASK_TYPE_STYLES: Record<
  RoadmapTaskType,
  { label: string; className: string }
> = {
  learn: {
    label: 'Learn',
    className: 'border-indigo-200 bg-indigo-50/70 text-indigo-700',
  },
  practice: {
    label: 'Practice',
    className: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  project: {
    label: 'Project',
    className: 'border-emerald-200 bg-emerald-50/70 text-emerald-700',
  },
}

export function serializeRoadmapPlainText(
  roadmap: CareerRoadmapData,
  completedTaskIds: string[],
): string {
  const completed = new Set(completedTaskIds)
  const lines: string[] = [
    `${roadmap.target_role} — Career Roadmap (${roadmap.timeline})`,
    '',
    roadmap.summary,
  ]

  if (roadmap.existing_skills.length > 0) {
    lines.push('', `Already Have: ${roadmap.existing_skills.join(', ')}`)
  }
  if (roadmap.missing_skills.length > 0) {
    lines.push(`To Learn: ${roadmap.missing_skills.join(', ')}`)
  }

  for (const phase of roadmap.phases) {
    lines.push('', phase.phase_title, `Goal: ${phase.goal}`)
    for (const task of phase.tasks) {
      const mark = completed.has(task.id) ? '[x]' : '[ ]'
      lines.push(`${mark} [${task.type}] ${task.title} — ${task.detail}`)
    }
  }

  if (roadmap.recommended_projects.length > 0) {
    lines.push('', 'Recommended Portfolio Projects:')
    for (const proj of roadmap.recommended_projects) {
      const stack =
        proj.tech_stack.length > 0 ? ` (${proj.tech_stack.join(', ')})` : ''
      lines.push(`- ${proj.title}${stack}: ${proj.description}`)
      for (const highlight of proj.highlights) {
        lines.push(`  • ${highlight}`)
      }
    }
  }

  return lines.join('\n').trim()
}

export function CareerRoadmapCard({
  roadmapId,
  roadmap,
  completedTaskIds,
  onToggleTask,
}: CareerRoadmapCardProps) {
  const [expandedPhases, setExpandedPhases] = useState<number[]>(() =>
    roadmap.phases.length > 0 ? [0] : [],
  )

  const completedSet = new Set(completedTaskIds)
  const allTasks = roadmap.phases.flatMap((phase) => phase.tasks)
  const totalCount = allTasks.length
  const completedCount = allTasks.filter((task) => completedSet.has(task.id)).length
  const progressPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0
  const isComplete = totalCount > 0 && completedCount === totalCount

  function togglePhase(phaseIdx: number) {
    setExpandedPhases((prev) =>
      prev.includes(phaseIdx)
        ? prev.filter((idx) => idx !== phaseIdx)
        : [...prev, phaseIdx],
    )
  }

  return (
    <article className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {/* Header + Live Progress Bar */}
      <header className="space-y-3 border-b border-slate-200/80 bg-[#FAF9F6] px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Career Roadmap
          </span>
          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
            {roadmap.timeline}
          </span>
        </div>

        <div className="space-y-1">
          <h3 className="text-base leading-snug font-semibold tracking-tight text-slate-900">
            {roadmap.target_role}
          </h3>
          <p className="text-xs leading-relaxed text-slate-600">
            {roadmap.summary}
          </p>
        </div>

        <div className="space-y-1.5 pt-0.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500 tabular-nums">
              {completedCount} of {totalCount} tasks completed
            </span>
            <span
              className={`font-semibold tabular-nums ${
                isComplete ? 'text-emerald-700' : 'text-[#4F46E5]'
              }`}
            >
              {progressPct}% ready
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Career roadmap readiness"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progressPct}
            className="h-2 w-full overflow-hidden rounded-md border border-slate-200/80 bg-slate-100"
          >
            <div
              className={`h-full transition-[width,background-color] duration-200 ease-out motion-reduce:transition-none ${
                isComplete ? 'bg-[#10B981]' : 'bg-[#4F46E5]'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </header>

      {/* Skill Gap Tags */}
      <section className="space-y-2.5 border-b border-slate-200/80 px-4 py-3">
        <div>
          <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Already Have
          </p>
          {roadmap.existing_skills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {roadmap.existing_skills.map((skill) => (
                <span
                  key={`have-${skill}`}
                  className="inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                >
                  {skill}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              No verified skills listed yet — add them to your resume anytime.
            </p>
          )}
        </div>

        <div>
          <p className="mb-1.5 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            To Learn
          </p>
          {roadmap.missing_skills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {roadmap.missing_skills.map((skill) => (
                <span
                  key={`learn-${skill}`}
                  className="inline-flex items-center rounded-md border border-amber-200 bg-amber-50/70 px-2 py-0.5 text-[11px] font-medium text-amber-800"
                >
                  {skill}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-slate-400">
              Core target skills are already covered.
            </p>
          )}
        </div>
      </section>

      {/* Collapsible Phases + Interactive Checkboxes */}
      <section className="divide-y divide-slate-200/80">
        {roadmap.phases.map((phase, phaseIdx) => {
          const isExpanded = expandedPhases.includes(phaseIdx)
          const phaseDoneCount = phase.tasks.filter((task) =>
            completedSet.has(task.id),
          ).length
          const phaseAllDone =
            phase.tasks.length > 0 && phaseDoneCount === phase.tasks.length

          return (
            <div key={`phase-${phaseIdx}`}>
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() => togglePhase(phaseIdx)}
                className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors duration-150 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-xs font-semibold text-slate-900">
                    {phase.phase_title}
                  </p>
                  <p className="text-[11px] leading-snug text-slate-500">
                    {phase.goal}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2 pt-0.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                      phaseAllDone
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-slate-200 bg-slate-50 text-slate-600'
                    }`}
                  >
                    {phaseAllDone && (
                      <Check
                        className="size-3 text-[#10B981]"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {phaseDoneCount}/{phase.tasks.length}
                    </span>
                  </span>
                  <ChevronDown
                    className={`size-4 text-slate-400 transition-transform duration-150 motion-reduce:transition-none ${
                      isExpanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </div>
              </button>

              {isExpanded && (
                <ul className="space-y-1.5 bg-slate-50/40 px-4 pt-1 pb-3.5">
                  {phase.tasks.map((task) => {
                    const checked = completedSet.has(task.id)
                    const badge = TASK_TYPE_STYLES[task.type] ?? TASK_TYPE_STYLES.learn
                    const inputId = `rm-${roadmapId}-${task.id}`

                    return (
                      <li key={task.id}>
                        <label
                          htmlFor={inputId}
                          className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-2.5 py-2 transition-colors duration-150 ${
                            checked
                              ? 'border-slate-200/70 bg-white/70'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <span className="relative mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center">
                            <input
                              id={inputId}
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                onToggleTask?.(roadmapId, task.id, roadmap)
                              }
                              className="peer sr-only"
                            />
                            <span
                              aria-hidden="true"
                              className={`flex h-4 w-4 items-center justify-center rounded-[4px] border transition-colors duration-150 peer-focus-visible:ring-2 peer-focus-visible:ring-indigo-500/35 ${
                                checked
                                  ? 'border-[#10B981] bg-[#10B981] text-white'
                                  : 'border-slate-300 bg-white'
                              }`}
                            >
                              {checked && <Check className="size-3 stroke-[2.5]" />}
                            </span>
                          </span>

                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center justify-between gap-1.5">
                              <span
                                className={`text-xs font-medium ${
                                  checked
                                    ? 'text-slate-400 line-through'
                                    : 'text-slate-900'
                                }`}
                              >
                                {task.title}
                              </span>
                              <span
                                className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </span>
                            <span
                              className={`mt-0.5 block text-[11px] leading-relaxed ${
                                checked ? 'text-slate-400' : 'text-slate-500'
                              }`}
                            >
                              {task.detail}
                            </span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })}
      </section>

      {/* Recommended Portfolio Projects */}
      {roadmap.recommended_projects.length > 0 && (
        <section className="space-y-2.5 border-t border-slate-200/80 px-4 py-3.5">
          <p className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
            Recommended Portfolio Projects
          </p>

          <div className="space-y-2">
            {roadmap.recommended_projects.map((project, pIdx) => (
              <div
                key={`proj-${pIdx}-${project.title}`}
                className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50/50 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <h4 className="text-xs font-semibold text-slate-900">
                    {project.title}
                  </h4>
                  <span className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                    To build
                  </span>
                </div>

                {project.tech_stack.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {project.tech_stack.map((tech) => (
                      <span
                        key={`${project.title}-${tech}`}
                        className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-600"
                      >
                        {tech}
                      </span>
                    ))}
                  </div>
                )}

                <p className="text-[11px] leading-relaxed text-slate-600">
                  {project.description}
                </p>

                {project.highlights.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-4 text-[11px] leading-snug text-slate-500">
                    {project.highlights.map((feature, hIdx) => (
                      <li key={`hl-${pIdx}-${hIdx}`}>{feature}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </article>
  )
}
