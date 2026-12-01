import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../../auth/AuthProvider'
import { compressImage } from '../../lib/photos'
import { getProfilePhoto, setProfilePhoto } from '../../lib/profile'
import { Panel, Field, TextInput } from '../../ui/components'
import { toast } from '../../ui/toast'
import { SubPage } from './parts'

function readAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result ?? ''))
    r.onerror = () => reject(new Error('read-failed'))
    r.readAsDataURL(file)
  })
}

export default function ProfilePage() {
  const { t } = useTranslation()
  const auth = useAuth()
  const photoRef = useRef<HTMLInputElement>(null)
  const [photo, setPhoto] = useState<string | null>(() => getProfilePhoto())
  const [name, setName] = useState(auth.account?.name ?? '')

  useEffect(() => {
    setName(auth.account?.name ?? '')
  }, [auth.account])

  async function pick(file: File) {
    let dataUrl = ''
    try {
      dataUrl = await compressImage(file)
    } catch {
      try {
        dataUrl = await readAsDataURL(file)
      } catch {
        toast(t('settings.photoFail'))
        return
      }
    }
    if (!dataUrl) {
      toast(t('settings.photoFail'))
      return
    }
    setProfilePhoto(dataUrl)
    setPhoto(dataUrl)
    toast(t('settings.photoSaved'))
  }

  function removePhoto() {
    setProfilePhoto(null)
    setPhoto(null)
  }

  function saveName() {
    if (!name.trim()) {
      toast(t('settings.nameRequired'))
      return
    }
    auth.saveAccount(name, auth.account?.email)
    toast(t('settings.profileSaved'))
  }

  const initial = name.trim().charAt(0)

  return (
    <SubPage title={t('settings.profileRow')} hint={t('settings.profileHint')}>
      <Panel>
        <div className="flex items-center gap-4">
          {photo ? (
            <img
              src={photo}
              alt=""
              className="h-20 w-20 shrink-0 rounded-full border border-line object-cover"
            />
          ) : initial ? (
            <div
              className="grid h-20 w-20 shrink-0 place-items-center rounded-full text-2xl font-bold text-white"
              style={{ background: 'linear-gradient(135deg, var(--b-accent), #0ea5e9)' }}
            >
              {initial}
            </div>
          ) : (
            <img
              src="./logo.svg"
              alt=""
              className="h-20 w-20 shrink-0 rounded-full border border-line object-cover"
            />
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <button type="button" className="btn w-full" onClick={() => photoRef.current?.click()}>
              {t('settings.choosePhoto')}
            </button>
            {photo && (
              <button type="button" className="btn btn-danger w-full" onClick={removePhoto}>
                {t('settings.removePhoto')}
              </button>
            )}
          </div>
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void pick(f)
              e.target.value = ''
            }}
          />
        </div>

        <div className="mt-4">
          <Field label={t('settings.displayName')}>
            <TextInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('settings.displayNamePh')}
            />
          </Field>
          <button
            type="button"
            className="btn btn-primary mt-3 w-full"
            onClick={saveName}
            disabled={!name.trim()}
          >
            {t('settings.saveName')}
          </button>
        </div>
      </Panel>
    </SubPage>
  )
}
