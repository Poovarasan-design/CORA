import { type FormEvent, type RefObject, useState } from 'react'
import { supabase } from '../lib/supabase'

export type AuthMode = 'signin' | 'signup'

interface AuthFormProps {
  titleId?: string
  firstInputRef?: RefObject<HTMLInputElement | null>
  onSuccess?: () => void
}

export function AuthForm({
  titleId = 'cora-auth-title',
  firstInputRef,
  onSuccess,
}: AuthFormProps) {
  const [authMode, setAuthMode] = useState<AuthMode>('signin')
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState<string | null>(null)
  const [authNotice, setAuthNotice] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  function switchAuthMode(nextMode: AuthMode) {
    setAuthMode(nextMode)
    setAuthError(null)
    setAuthNotice(null)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isSubmitting) return

    setAuthError(null)
    setAuthNotice(null)

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim()

    if (authMode === 'signup' && !trimmedName) {
      setAuthError('Please enter your full name.')
      return
    }
    if (!trimmedEmail) {
      setAuthError('Please enter your email address.')
      return
    }
    if (authMode === 'signup' && password.length < 6) {
      setAuthError('Password must be at least 6 characters.')
      return
    }
    if (!supabase) {
      setAuthError(
        'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to frontend/.env.',
      )
      return
    }

    setIsSubmitting(true)
    try {
      if (authMode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        })
        if (error) {
          setAuthError(error.message)
          return
        }
        setPassword('')
        onSuccess?.()
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: trimmedName,
            },
          },
        })
        if (error) {
          setAuthError(error.message)
          return
        }
        setPassword('')
        if (data.session) {
          onSuccess?.()
        } else {
          setAuthNotice('Check your email to confirm your account.')
        }
      }
    } catch {
      setAuthError('Unable to reach authentication service. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div>
      <div>
        <h2
          id={titleId}
          className="text-sm font-semibold tracking-tight text-slate-900"
        >
          {authMode === 'signin'
            ? 'Sign in to CORA'
            : 'Create your CORA account'}
        </h2>
        <p className="mt-0.5 text-xs text-slate-500">
          {authMode === 'signin'
            ? 'Sync your chat history and saved resumes.'
            : 'Save your sessions and A4 drafts across devices.'}
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Authentication mode"
        className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={authMode === 'signin'}
          onClick={() => switchAuthMode('signin')}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            authMode === 'signin'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={authMode === 'signup'}
          onClick={() => switchAuthMode('signup')}
          className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
            authMode === 'signup'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          Sign Up
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
        {authMode === 'signup' && (
          <div>
            <label
              htmlFor={`${titleId}-full-name`}
              className="block text-xs font-medium text-slate-700"
            >
              Full Name
            </label>
            <input
              ref={authMode === 'signup' ? firstInputRef : undefined}
              id={`${titleId}-full-name`}
              type="text"
              required
              autoComplete="name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Aravind S."
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
            />
          </div>
        )}

        <div>
          <label
            htmlFor={`${titleId}-email`}
            className="block text-xs font-medium text-slate-700"
          >
            Email
          </label>
          <input
            ref={authMode === 'signin' ? firstInputRef : undefined}
            id={`${titleId}-email`}
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor={`${titleId}-password`}
            className="block text-xs font-medium text-slate-700"
          >
            Password
          </label>
          <input
            id={`${titleId}-password`}
            type="password"
            required
            minLength={authMode === 'signup' ? 6 : undefined}
            autoComplete={
              authMode === 'signin' ? 'current-password' : 'new-password'
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={
              authMode === 'signup' ? 'At least 6 characters' : 'Enter password'
            }
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none"
          />
        </div>

        {authError && (
          <p
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700"
          >
            {authError}
          </p>
        )}

        {authNotice && (
          <p
            role="status"
            className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-xs text-emerald-700"
          >
            {authNotice}
          </p>
        )}

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting
            ? authMode === 'signin'
              ? 'Signing in...'
              : 'Creating account...'
            : authMode === 'signin'
              ? 'Sign In'
              : 'Create Account'}
        </button>
      </form>
    </div>
  )
}
