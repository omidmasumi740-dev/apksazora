import { useTranslation } from 'react-i18next'
import {
  useSettings,
  ACCENTS,
  FONT_FAMILIES,
  FONT_SIZES,
  type AccentId,
  type FontFamilyId,
  type FontSizeId,
} from '../../store/settings'
import { Panel, Field } from '../../ui/components'
import { faDigits } from '../../lib/format'
import { SubPage } from './parts'

export default function AppearancePage() {
  const { t } = useTranslation()
  const s = useSettings()

  return (
    <SubPage title={t('settings.appearanceRow')} hint={t('settings.appearanceSub')}>
      <Panel>
        <Field label={t('settings.language')} hint={t('settings.languageHint')}>
          <div className="flex gap-2">
            <button
              type="button"
              className={`btn flex-1 ${s.lang === 'fa' ? 'btn-primary' : ''}`}
              onClick={() => s.setLang('fa')}
            >
              فارسی
            </button>
            <button
              type="button"
              className={`btn flex-1 ${s.lang === 'en' ? 'btn-primary' : ''}`}
              onClick={() => s.setLang('en')}
            >
              English
            </button>
          </div>
        </Field>
      </Panel>

      <Panel>
        <Field label={t('settings.theme')}>
          <div className="flex gap-2">
            <button
              type="button"
              className={`btn flex-1 ${s.theme === 'light' ? 'btn-primary' : ''}`}
              onClick={() => s.setTheme('light')}
            >
              ☀️ {t('settings.light')}
            </button>
            <button
              type="button"
              className={`btn flex-1 ${s.theme === 'dark' ? 'btn-primary' : ''}`}
              onClick={() => s.setTheme('dark')}
            >
              🌙 {t('settings.dark')}
            </button>
          </div>
        </Field>

        <div className="mt-4">
          <Field label={t('settings.accent')} hint={t('settings.accentHint')}>
            <div className="grid grid-cols-4 gap-3 justify-items-center">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => s.setAccent(a.id as AccentId)}
                  title={a.label}
                  aria-label={a.label}
                  aria-pressed={s.accent === a.id}
                  className={`grid h-11 w-11 place-items-center rounded-full border-2 transition-transform ${
                    s.accent === a.id ? 'scale-105 border-ink' : 'border-transparent'
                  }`}
                  style={{ background: a.value }}
                >
                  {s.accent === a.id && <span className="text-[15px] text-white">✓</span>}
                </button>
              ))}
            </div>
          </Field>
        </div>
      </Panel>

      <Panel>
        <Field label={t('settings.dateSystem')}>
          <div className="flex gap-2">
            <button
              type="button"
              className={`btn flex-1 ${s.dateSystem === 'jalali' ? 'btn-primary' : ''}`}
              onClick={() => s.setDateSystem('jalali')}
            >
              {t('settings.jalali')}
            </button>
            <button
              type="button"
              className={`btn flex-1 ${s.dateSystem === 'gregorian' ? 'btn-primary' : ''}`}
              onClick={() => s.setDateSystem('gregorian')}
            >
              {t('settings.gregorian')}
            </button>
          </div>
        </Field>

        <div className="mt-4">
          <Field label={t('settings.fontFamily')}>
            <select
              className="field"
              value={s.fontFamily}
              onChange={(e) => s.setFontFamily(e.target.value as FontFamilyId)}
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="mt-4">
          <Field label={t('settings.fontSize')}>
            <select
              className="field"
              value={s.fontSize}
              onChange={(e) => s.setFontSize(e.target.value as FontSizeId)}
            >
              {FONT_SIZES.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label} ({faDigits(f.value)}٪)
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Panel>
    </SubPage>
  )
}
