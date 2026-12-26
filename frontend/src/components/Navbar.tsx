import {
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { LogOut, Menu, Plus, X } from 'lucide-react'
import type { AtsScoreBreakdown } from '../lib/atsScore'
import { AuthForm } from './AuthForm'
import { CoraLogo } from './CoraLogo'

interface NavbarProps {
  isSignedIn: boolean
  userInitial?: string
  userDisplayName?: string | null
  isMenuOpen?: boolean
  atsScore?: AtsScoreBreakdown
  hideAtsScore?: boolean
  onOpenMenu?: () => void
  onSignOut: () => void
  onNewSession: () => void
}

export function Navbar({
  isSignedIn,
  userInitial = 'C',
  userDisplayName = null,
  isMenuOpen = false,
  atsScore,
  hideAtsScore = false,
  onOpenMenu,
  onSignOut,
  onNewSession,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [atsOpen, setAtsOpen] = useState(false)
  const [authModalOpen, setAuthModalOpen] = useState(false)
  const [modalKey, setModalKey] = useState(0)

  const menuContainerRef = useRef<HTMLDivElement>(null)
  const atsContainerRef = useRef<HTMLDivElement>(null)
  const atsTriggerRef = useRef<HTMLButtonElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const signInButtonRef = useRef<HTMLButtonElement>(null)
  const firstInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!menuOpen) return

    function handleClickOutside(event: MouseEvent) {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false)
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        triggerRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!atsOpen) return

    function handleClickOutside(event: MouseEvent) {
      if (
        atsContainerRef.current &&
        !atsContainerRef.current.contains(event.target as Node)
      ) {
        setAtsOpen(false)
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setAtsOpen(false)
        atsTriggerRef.current?.focus()
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [atsOpen])

  useEffect(() => {
    if (!authModalOpen) return

    const frame = requestAnimationFrame(() => {
      firstInputRef.current?.focus()
    })

    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setAuthModalOpen(false)
        requestAnimationFrame(() => signInButtonRef.current?.focus())
      }
    }

    document.addEventListener('keydown', handleEscape)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [authModalOpen])

  function focusMenuItem(index: number) {
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')
    if (!items || items.length === 0) return
    const wrapped = (index + items.length) % items.length
    items[wrapped]?.focus()
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setMenuOpen(true)
      requestAnimationFrame(() => focusMenuItem(0))
    }
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    )
    if (items.length === 0) return
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement)

    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusMenuItem(currentIndex < 0 ? 0 : currentIndex + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusMenuItem(currentIndex < 0 ? items.length - 1 : currentIndex - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusMenuItem(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusMenuItem(items.length - 1)
    } else if (event.key === 'Tab') {
      setMenuOpen(false)
    }
  }

  function openAuthModal() {
    setModalKey((prev) => prev + 1)
    setAuthModalOpen(true)
  }

  function closeAuthModal() {
    setAuthModalOpen(false)
    requestAnimationFrame(() => signInButtonRef.current?.focus())
  }

  return (
    <>
      <header className="no-print relative z-30 h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 border-b border-[#E2E8F0] bg-[#FAF9F6] pt-[env(safe-area-inset-top)] lg:h-14 lg:pt-0">
        <div className="relative mx-auto flex h-full w-full max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-6">
          {/* Left: Hamburger on mobile/tablet, CORA wordmark on desktop */}
          <div className="flex items-center">
            {onOpenMenu && (
              <button
                type="button"
                onClick={onOpenMenu}
                aria-label="Open menu"
                aria-expanded={isMenuOpen}
                aria-controls="cora-menu-drawer"
                title="Open menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-700 transition-[color,background-color,transform] duration-150 hover:bg-slate-100 hover:text-slate-900 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none lg:hidden"
              >
                <Menu className="size-5" aria-hidden="true" />
              </button>
            )}

            <a
              href="/"
              aria-current="page"
              className="hidden items-center gap-2 rounded-md text-[#0F172A] no-underline transition-opacity hover:opacity-85 lg:inline-flex"
            >
              <CoraLogo size={24} />
              <span className="text-lg font-semibold tracking-tight text-[#0F172A]">
                CORA
              </span>
              <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
              <span className="text-xs font-medium text-slate-500">
                Resume Architect
              </span>
            </a>
          </div>

          {/* Center: CORA brand centered cleanly on mobile/tablet */}
          <a
            href="/"
            aria-current="page"
            className="absolute left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-md text-[#0F172A] no-underline transition-opacity hover:opacity-85 lg:hidden"
          >
            <CoraLogo size={22} />
            <span className="text-base font-semibold tracking-tight text-[#0F172A]">
              CORA
            </span>
          </a>

          <div className="flex items-center gap-2.5">
            {atsScore && !hideAtsScore && (
              <div
                ref={atsContainerRef}
                onMouseEnter={() => setAtsOpen(true)}
                onMouseLeave={() => setAtsOpen(false)}
                className="relative hidden sm:block"
              >
                <button
                  ref={atsTriggerRef}
                  type="button"
                  aria-expanded={atsOpen}
                  aria-controls="cora-ats-score-popover"
                  onClick={() => setAtsOpen((prev) => !prev)}
                  title="Hover or click for ATS score breakdown"
                  className="inline-flex items-center rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs font-medium tracking-wide text-slate-700 uppercase tabular-nums transition-[color,background-color,border-color,transform] duration-100 hover:border-slate-300 hover:bg-white active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  <span>
                    ATS SCORE:{' '}
                    <span
                      className={
                        atsScore.hasContent && atsScore.overall >= 75
                          ? 'font-semibold text-emerald-700'
                          : atsScore.hasContent
                            ? 'font-semibold text-slate-900'
                            : 'text-slate-400'
                      }
                    >
                      {atsScore.hasContent ? `${atsScore.overall}%` : '--'}
                    </span>
                  </span>
                </button>

                {atsOpen && (
                  <div
                    id="cora-ats-score-popover"
                    role="dialog"
                    aria-label="ATS score breakdown"
                    className="cora-menu-in origin-top-right absolute top-full right-0 pt-1.5"
                  >
                    <div className="w-60 rounded-md border border-slate-200 bg-white p-3 shadow-sm">
                    <div className="flex items-baseline justify-between gap-2 border-b border-slate-100 pb-2">
                      <span className="font-mono text-[11px] font-semibold tracking-wide text-slate-800 uppercase">
                        ATS Breakdown
                      </span>
                      <span className="font-mono text-[11px] font-medium text-slate-500 tabular-nums">
                        {atsScore.hasContent
                          ? `${atsScore.overall}/100`
                          : 'No data'}
                      </span>
                    </div>

                    <div className="mt-2.5 space-y-2">
                      {[
                        { label: 'Keywords', value: atsScore.keywords },
                        { label: 'Formatting', value: atsScore.formatting },
                        { label: 'Impact', value: atsScore.impact },
                      ].map((metric) => (
                        <div key={metric.label}>
                          <div className="flex items-center justify-between font-mono text-[11px]">
                            <span className="text-slate-600">{metric.label}</span>
                            <span className="font-medium text-slate-900 tabular-nums">
                              {atsScore.hasContent ? `${metric.value}%` : '--'}
                            </span>
                          </div>
                          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              style={{
                                width: `${atsScore.hasContent ? metric.value : 0}%`,
                              }}
                              className={`h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none ${
                                metric.value >= 75
                                  ? 'bg-[#10B981]'
                                  : 'bg-slate-900'
                              }`}
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <p className="mt-2.5 border-t border-slate-100 pt-2 text-[11px] text-slate-500">
                      {atsScore.hasContent
                        ? `${atsScore.label} · Single-column safe`
                        : 'Add skills, role, or upload a PDF to compute your live score.'}
                    </p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!isSignedIn ? (
              <button
                ref={signInButtonRef}
                type="button"
                onClick={openAuthModal}
                className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-800 transition-[color,background-color,border-color,transform] duration-100 hover:bg-slate-50 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
              >
                <span>Sign in</span>
              </button>
            ) : (
              <div ref={menuContainerRef} className="relative">
                <button
                  ref={triggerRef}
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Account menu"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  onKeyDown={handleTriggerKeyDown}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white transition-[color,background-color,transform] duration-150 hover:bg-slate-800 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-indigo-500/30 focus-visible:outline-none motion-reduce:transition-none"
                >
                  <span>{userInitial}</span>
                </button>

                {menuOpen && (
                  <div
                    ref={menuRef}
                    role="menu"
                    aria-label="Account actions"
                    onKeyDown={handleMenuKeyDown}
                    className="cora-menu-in origin-top-right absolute top-full right-0 mt-1.5 w-48 rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
                  >
                    {userDisplayName && (
                      <div className="border-b border-slate-100 px-2.5 py-1.5">
                        <p className="truncate text-xs font-medium text-slate-800">
                          {userDisplayName}
                        </p>
                      </div>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false)
                        onNewSession()
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    >
                      <Plus className="size-3.5 text-slate-400" aria-hidden="true" />
                      <span>New Session</span>
                    </button>

                    <hr aria-hidden="true" className="my-1 border-slate-100" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false)
                        onSignOut()
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    >
                      <LogOut className="size-3.5 text-slate-400" aria-hidden="true" />
                      <span>Sign out</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Email + Password Auth Modal */}
      <div
        aria-hidden={!authModalOpen}
        onClick={closeAuthModal}
        className={`no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/20 p-4 backdrop-blur-sm transition-[opacity,visibility] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
          authModalOpen
            ? 'visible opacity-100'
            : 'invisible pointer-events-none opacity-0'
        }`}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cora-modal-auth-title"
          onClick={(event) => event.stopPropagation()}
          className={`relative w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-xl transition-[transform,opacity,visibility] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            authModalOpen
              ? 'visible translate-y-0 scale-100 opacity-100'
              : 'invisible translate-y-1 scale-[0.98] opacity-0'
          }`}
        >
          <button
            type="button"
            onClick={closeAuthModal}
            aria-label="Close sign in dialog"
            className="absolute top-4 right-4 rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="size-4" aria-hidden="true" />
          </button>

          <AuthForm
            key={modalKey}
            titleId="cora-modal-auth-title"
            firstInputRef={firstInputRef}
            onSuccess={() => setAuthModalOpen(false)}
          />
        </div>
      </div>
    </>
  )
}
