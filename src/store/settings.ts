import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Lang } from '../i18n'
import { setLang } from '../i18n'

export type Theme = 'light' | 'dark'
export type DateSystem = 'jalali' | 'gregorian'
export type SmsUnit = 'rial' | 'toman'

/** رنگ‌های تاکیدی قابل انتخاب توسط کاربر */
export const ACCENTS = [
  { id: 'emerald', label: 'زمردی', value: '#059669', soft: '#ecfdf5' },
  { id: 'indigo', label: 'آبی‌بنفش', value: '#4f46e5', soft: '#eef2ff' },
  { id: 'orange', label: 'نارنجی', value: '#ea580c', soft: '#fff7ed' },
  { id: 'red', label: 'قرمز', value: '#dc2626', soft: '#fef2f2' },
  { id: 'slate', label: 'خنثی', value: '#52525b', soft: '#f4f4f5' },
  { id: 'sky', label: 'آسمانی', value: '#0284c7', soft: '#f0f9ff' },
  { id: 'gold', label: 'طلایی', value: '#C9A96E', soft: '#F5EDE0' },
  { id: 'rose', label: 'رز', value: '#e11d48', soft: '#fff1f2' },
] as const

export type AccentId = (typeof ACCENTS)[number]['id']

/** فونت‌های قابل انتخاب */
export const FONT_FAMILIES = [
  { id: 'vazirmatn', label: 'وزیرمتن (پیش‌فرض)', value: "'Vazirmatn', 'Inter', system-ui, sans-serif" },
  { id: 'inter', label: 'اینتر', value: "'Inter', 'Vazirmatn', system-ui, sans-serif" },
  { id: 'system', label: 'سیستمی', value: "system-ui, -apple-system, sans-serif" },
] as const

export type FontFamilyId = (typeof FONT_FAMILIES)[number]['id']

/** اندازه‌های فونت قابل انتخاب — درصد نسبت به اندازهٔ پیش‌فرض */
export const FONT_SIZES = [
  { id: 'sm', label: 'کوچک', value: 90 },
  { id: 'md', label: 'متوسط (پیش‌فرض)', value: 100 },
  { id: 'lg', label: 'بزرگ', value: 110 },
  { id: 'xl', label: 'خیلی بزرگ', value: 120 },
] as const

export type FontSizeId = (typeof FONT_SIZES)[number]['id']

interface Settings {
  lang: Lang
  theme: Theme
  accent: AccentId
  dateSystem: DateSystem
  userName: string
  fontFamily: FontFamilyId
  fontSize: FontSizeId
  autoUpdate: boolean
  /** بکاپ خودکار روزانه (نسخه‌های داخلی) */
  autoBackup: boolean
  /** پوشهٔ مخصوص ذخیرهٔ بکاپ (خالی = پوشهٔ دانلود پیش‌فرض) */
  backupDir: string
  /** پوشهٔ مخصوص ذخیرهٔ فایل‌های آپدیت */
  updateDir: string
  /** فرستنده‌های مجاز پیامک بانکی (شماره یا عنوان) */
  smsSenders: string[]
  /** واحد مبلغ پیامک‌های بانکی */
  smsUnit: SmsUnit
  /** ثبت خودکار بدون بازبینی — فقط با انتخاب صریح کاربر */
  smsAutoPost: boolean
  setLang: (l: Lang) => void
  toggleTheme: () => void
  setTheme: (t: Theme) => void
  setAccent: (a: AccentId) => void
  setDateSystem: (d: DateSystem) => void
  setUserName: (n: string) => void
  setFontFamily: (f: FontFamilyId) => void
  setFontSize: (s: FontSizeId) => void
  setAutoUpdate: (v: boolean) => void
  setAutoBackup: (v: boolean) => void
  setBackupDir: (p: string) => void
  setUpdateDir: (p: string) => void
  setSmsSenders: (s: string[]) => void
  setSmsUnit: (u: SmsUnit) => void
  setSmsAutoPost: (v: boolean) => void
}

export const useSettings = create<Settings>()(
  persist(
    (set, get) => ({
      lang: 'fa',
      theme: 'light',
      accent: 'gold',
      dateSystem: 'jalali',
      userName: '',
      fontFamily: 'vazirmatn',
      fontSize: 'md',
      autoUpdate: true,
      autoBackup: true,
      backupDir: '',
      updateDir: '',
      smsSenders: [],
      smsUnit: 'rial',
      smsAutoPost: false,

      setLang: (lang) => {
        set({ lang })
        setLang_(lang)
      },
      toggleTheme: () => {
        const next: Theme = get().theme === 'light' ? 'dark' : 'light'
        set({ theme: next })
        applyTheme(next)
      },
      setTheme: (theme) => {
        set({ theme })
        applyTheme(theme)
      },
      setAccent: (accent) => {
        set({ accent })
        applyAccent(accent)
      },
      setDateSystem: (dateSystem) => set({ dateSystem }),
      setUserName: (userName) => set({ userName }),
      setFontFamily: (fontFamily) => {
        set({ fontFamily })
        applyFontFamily(fontFamily)
      },
      setFontSize: (fontSize) => {
        set({ fontSize })
        applyFontSize(fontSize)
      },
      setAutoUpdate: (autoUpdate) => set({ autoUpdate }),
      setAutoBackup: (autoBackup) => set({ autoBackup }),
      setBackupDir: (backupDir) => set({ backupDir }),
      setUpdateDir: (updateDir) => set({ updateDir }),
      setSmsSenders: (smsSenders) => set({ smsSenders }),
      setSmsUnit: (smsUnit) => set({ smsUnit }),
      setSmsAutoPost: (smsAutoPost) => set({ smsAutoPost }),
    }),
    {
      name: 'sazora-settings',
      version: 3,
    },
  ),
)

/** نام‌گذاری مجدد برای جلوگیری از تداخل با متد استور */
function setLang_(lang: Lang) {
  setLang(lang)
}

/** اعمال تم روی <html data-theme> */
export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme
  const a = ACCENTS.find((x) => x.id === useSettings.getState().accent) ?? ACCENTS[0]
  document.documentElement.style.setProperty('--b-accent-soft', softFor(a.value))
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0F0F12' : accentColor())
}

/** اعمال رنگ تاکیدی روی متغیرهای CSS سراسری */
export function applyAccent(id: AccentId) {
  const a = ACCENTS.find((x) => x.id === id) ?? ACCENTS[0]
  const root = document.documentElement
  root.style.setProperty('--b-accent', a.value)
  root.style.setProperty('--b-accent-soft', softFor(a.value))
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta && document.documentElement.dataset.theme !== 'dark') meta.setAttribute('content', a.value)
}

function softFor(hex: string): string {
  if (document.documentElement.dataset.theme === 'dark') {
    return `color-mix(in srgb, ${hex} 16%, #1A1A1F)`
  }
  return `color-mix(in srgb, ${hex} 9%, white)`
}

function accentColor(): string {
  const a = ACCENTS.find((x) => x.id === useSettings.getState().accent) ?? ACCENTS[0]
  return a.value
}

/** اعمال فونت روی body */
export function applyFontFamily(id: FontFamilyId) {
  const f = FONT_FAMILIES.find((x) => x.id === id) ?? FONT_FAMILIES[0]!
  document.body.style.fontFamily = f.value
  document.documentElement.style.setProperty('--font-sans', f.value)
}

interface TextZoomPlugin {
  set(options: { percent: number }): Promise<void>
}

const TextZoom = registerPlugin<TextZoomPlugin>('TextZoom')

/**
 * اندازهٔ متن: در اندروید با textZoom بومی WebView (متناسب با اندازهٔ سیستم)،
 * در مرورگر با مقیاس rem به‌عنوان پیش‌نمایش.
 */
export function applyFontSize(id: FontSizeId) {
  const s = FONT_SIZES.find((x) => x.id === id) ?? FONT_SIZES[1]!
  if (Capacitor.isNativePlatform()) {
    document.documentElement.style.fontSize = '14px'
    void TextZoom.set({ percent: s.value }).catch(() => {})
  } else {
    document.documentElement.style.fontSize = `${(14 * s.value) / 100}px`
  }
}

/** راه‌اندازی اولیه — از localStorage خونده شده، اعمال روی DOM */
export function initSettings() {
  const s = useSettings.getState()
  applyTheme(s.theme)
  applyAccent(s.accent)
  setLang_(s.lang)
  applyFontFamily(s.fontFamily)
  applyFontSize(s.fontSize)
  document.title = 'SAZORA'
}
