import { AuthForm } from './AuthForm'
import { CoraLogo } from './CoraLogo'

interface AuthGateProps {
  onContinueAsGuest: () => void
}

export function AuthGate({ onContinueAsGuest }: AuthGateProps) {
  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center bg-cora-paper px-4 py-8 text-cora-slate">
      <div className="w-full max-w-sm">
        <div className="mb-3 flex justify-center">
          <CoraLogo size={40} />
        </div>
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <span className="text-xl font-semibold tracking-tight text-[#0F172A]">
            CORA
          </span>
          <span aria-hidden="true" className="h-4 w-px bg-slate-200" />
          <span className="text-xs font-medium text-slate-500">
            Resume Architect
          </span>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <AuthForm titleId="cora-entry-auth-title" />
        </div>

        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={onContinueAsGuest}
            className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            Continue as Guest
          </button>
        </div>
      </div>
    </div>
  )
}
