import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { MIN_PASSWORD_LENGTH, useAuth } from '../../auth/AuthProvider'
import { ApiError } from '../../lib/supabase'
import { Panel, Field, TextInput } from '../../ui/components'
import { toast } from '../../ui/toast'
import { SubPage } from './parts'

type Busy = 'signin' | 'signup' | 'reset' | 'password' | null

export default function AccountPage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const recovery = searchParams.get('recovery') === '1'
  const [name, setName] = useState(auth.account?.name ?? '')
  const [email, setEmail] = useState(auth.account?.email ?? '')
  const [pwEmail, setPwEmail] = useState(auth.account?.email ?? '')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState<Busy>(null)

  useEffect(() => {
    setName(auth.account?.name ?? '')
    setEmail(auth.account?.email ?? '')
    setPwEmail((prev) => prev || auth.account?.email || '')
  }, [auth.account])

  function errText(e: unknown): string {
    const code = e instanceof ApiError ? e.code : ''
    switch (code) {
      case 'invalid_credentials':
        return t('settings.cloudErrInvalid')
      case 'email_unconfirmed':
        return t('settings.cloudErrUnconfirmed')
      case 'email_exists':
        return t('settings.cloudErrExists')
      case 'weak_password':
        return t('settings.cloudErrWeak')
      case 'rate_limit':
        return t('settings.cloudErrRate')
      case 'offline':
        return t('settings.cloudErrOffline')
      case 'unauthorized':
      case 'session_expired':
        return t('settings.cloudInvalidLink')
      default:
        return t('settings.cloudErrGeneric')
    }
  }

  function save() {
    if (!name.trim()) {
      toast(t('settings.nameRequired'))
      return
    }
    auth.saveAccount(name, email)
    toast(auth.status === 'guest' ? t('settings.accountCreated') : t('settings.accountSaved'))
  }

  function signOutLocal() {
    if (!window.confirm(t('settings.signOutConfirm'))) return
    auth.signOut()
    setName('')
    setEmail('')
    toast(t('settings.accountSignedOut'))
  }

  async function cloudAuth(mode: 'signin' | 'signup') {
    const mail = pwEmail.trim()
    if (!mail || !password) {
      toast(t('settings.cloudFillFields'))
      return
    }
    if (mode === 'signup' && password.length < MIN_PASSWORD_LENGTH) {
      toast(t('settings.cloudMinPassword'))
      return
    }
    setBusy(mode)
    try {
      if (mode === 'signin') {
        await auth.signInCloud(mail, password)
        toast(t('settings.cloudSignedIn'))
      } else {
        const res = await auth.signUpCloud(mail, password, name.trim() || undefined)
        toast(res === 'session' ? t('settings.cloudSignedIn') : t('settings.cloudConfirmSent'))
      }
      setPassword('')
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function resetPassword() {
    const mail = pwEmail.trim()
    if (!mail) {
      toast(t('settings.cloudFillFields'))
      return
    }
    setBusy('reset')
    try {
      await auth.sendReset(mail)
      toast(t('settings.cloudResetSent'))
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function changePassword() {
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      toast(t('settings.cloudMinPassword'))
      return
    }
    setBusy('password')
    try {
      await auth.changePassword(newPassword)
      setNewPassword('')
      toast(t('settings.cloudPasswordChanged'))
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function submitRecovery(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      toast(t('settings.cloudMinPassword'))
      return
    }
    if (newPassword !== confirmPassword) {
      toast(t('settings.cloudPasswordMismatch'))
      return
    }
    setBusy('password')
    try {
      await auth.changePassword(newPassword)
      setNewPassword('')
      setConfirmPassword('')
      navigate('/settings/account', { replace: true })
      toast(t('settings.cloudPasswordChanged'))
    } catch (e) {
      toast(errText(e))
    } finally {
      setBusy(null)
    }
  }

  async function signOutCloud() {
    if (!window.confirm(t('settings.cloudSignOutConfirm'))) return
    await auth.signOutCloud()
    toast(t('settings.cloudSignedOutMsg'))
  }

  const isCloud = auth.status === 'cloud'

  if (recovery && !isCloud) {
    return (
      <SubPage title={t('settings.cloudRecoveryTitle')} hint={t('settings.cloudRecoveryHint')}>
        <Panel>
          <p className="text-[13px] leading-relaxed text-muted">{t('settings.cloudInvalidLink')}</p>
          <button
            type="button"
            className="btn btn-primary mt-4 w-full"
            onClick={() => navigate('/settings/account', { replace: true })}
          >
            {t('settings.cloudSignIn')}
          </button>
        </Panel>
      </SubPage>
    )
  }

  if (recovery) {
    return (
      <SubPage title={t('settings.cloudRecoveryTitle')} hint={t('settings.cloudRecoveryHint')}>
        <Panel>
          <form className="flex flex-col gap-3" onSubmit={(e) => void submitRecovery(e)}>
            <Field label={t('settings.cloudNewPassword')} hint={t('settings.cloudPasswordHint')}>
              <TextInput
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••"
                dir="ltr"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
                autoFocus
              />
            </Field>
            <Field label={t('settings.cloudConfirmPassword')}>
              <TextInput
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••"
                dir="ltr"
                autoComplete="new-password"
                minLength={MIN_PASSWORD_LENGTH}
                required
              />
            </Field>
            <button
              type="submit"
              className="btn btn-primary mt-1 w-full"
              disabled={busy !== null || !newPassword || !confirmPassword}
            >
              {busy === 'password' ? t('settings.cloudChecking') : t('settings.cloudSavePassword')}
            </button>
          </form>
        </Panel>
      </SubPage>
    )
  }

  return (
    <SubPage title={t('settings.accountRow')} hint={t('settings.accountHint')}>
      <Panel>
        <div className="mb-4 flex items-center justify-between gap-3">
          <b className="text-[14.5px]">{t('settings.accountRow')}</b>
          <span className={`chip ${auth.status !== 'guest' ? 'chip-accent' : ''}`}>
            {isCloud
              ? t('settings.cloudAccount')
              : auth.status === 'local'
                ? t('settings.accountStatusLocal')
                : t('settings.accountStatusGuest')}
          </span>
        </div>

        {isCloud ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 px-3 py-3">
            <span className="text-[13px] text-muted">{t('settings.cloudEmail')}</span>
            <b className="truncate text-[12.5px]" dir="ltr">
              {auth.cloud?.email ?? '—'}
            </b>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-3">
              <Field label={t('settings.displayName')}>
                <TextInput
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('settings.displayNamePh')}
                />
              </Field>
              <Field label={t('settings.emailOptional')}>
                <TextInput
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('settings.emailPh')}
                  dir="ltr"
                />
              </Field>
            </div>

            <div className="mt-4 flex flex-col gap-2">
              <button type="button" className="btn btn-primary w-full" onClick={save} disabled={!name.trim()}>
                {auth.status === 'local' ? t('settings.saveChanges') : t('settings.createAccount')}
              </button>
              {auth.status === 'local' && (
                <button type="button" className="btn btn-danger w-full" onClick={signOutLocal}>
                  {t('settings.signOut')}
                </button>
              )}
            </div>
          </>
        )}
      </Panel>

      {isCloud ? (
        <Panel>
          <b className="mb-1 block text-[14.5px]">☁️ {t('settings.cloudAccount')}</b>
          <p className="mb-3 text-[12.5px] leading-relaxed text-muted">{t('settings.cloudSignInHint')}</p>

          <Field label={t('settings.cloudNewPassword')}>
            <TextInput
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="••••••"
              dir="ltr"
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
            />
          </Field>
          <button
            type="button"
            className="btn mt-3 w-full"
            disabled={busy !== null || !newPassword}
            onClick={() => void changePassword()}
          >
            {busy === 'password' ? t('settings.cloudChecking') : t('settings.cloudPasswordChange')}
          </button>
          <button type="button" className="btn btn-danger mt-2 w-full" disabled={busy !== null} onClick={() => void signOutCloud()}>
            {t('settings.cloudSignOut')}
          </button>
        </Panel>
      ) : (
        <Panel>
          <b className="mb-1 block text-[14.5px]">✉️ {t('settings.cloudSignInTitle')}</b>
          <p className="mb-3 text-[12.5px] leading-relaxed text-muted">{t('settings.cloudSignInHint')}</p>

          <div className="flex flex-col gap-3">
            <Field label={t('settings.cloudEmail')}>
              <TextInput
                type="email"
                value={pwEmail}
                onChange={(e) => setPwEmail(e.target.value)}
                placeholder={t('settings.emailPh')}
                dir="ltr"
                autoComplete="email"
              />
            </Field>
            <Field label={t('settings.cloudPassword')}>
              <TextInput
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                dir="ltr"
                autoComplete="current-password"
              />
            </Field>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              className="btn btn-primary w-full"
              disabled={busy !== null}
              onClick={() => void cloudAuth('signin')}
            >
              {busy === 'signin' ? t('settings.cloudChecking') : t('settings.cloudSignIn')}
            </button>
            <button type="button" className="btn w-full" disabled={busy !== null} onClick={() => void cloudAuth('signup')}>
              {busy === 'signup' ? t('settings.cloudChecking') : t('settings.cloudSignUp')}
            </button>
            <button
              type="button"
              className="py-2 text-center text-[12.5px] text-accent"
              disabled={busy !== null}
              onClick={() => void resetPassword()}
            >
              {busy === 'reset' ? t('settings.cloudChecking') : t('settings.cloudForgot')}
            </button>
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-faint">{t('settings.cloudLocalNote')}</p>
        </Panel>
      )}
    </SubPage>
  )
}
