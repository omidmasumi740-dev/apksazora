import { Capacitor, registerPlugin } from '@capacitor/core'
import type { SmsUnit } from '../store/settings'
import { isValidJalali, toJalali } from './jalali'

/* ============================================================
   پیامک بانکی — خواندن بومی + تجزیهٔ متن
   همه‌چیز روی دستگاه می‌ماند؛ متن خام در بکاپ نمی‌آید.
   ============================================================ */

export interface NativeSms {
  id: string
  sender: string
  body: string
  date: number
}

export interface SmsSender {
  address: string
  count: number
  lastDate: number
}

interface BankSmsNative {
  checkPermission(): Promise<{ granted: boolean }>
  requestPermission(): Promise<{ granted: boolean }>
  openAppSettings(): Promise<void>
  listSenders(): Promise<{ senders: SmsSender[] }>
  readMessages(options: {
    senders: string[]
    since: number
    limit?: number
  }): Promise<{ messages: NativeSms[] }>
}

export const BankSms = registerPlugin<BankSmsNative>('BankSms')

export function smsNativeAvailable(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android'
}

export interface ParsedSms {
  ok: boolean
  direction: 'debit' | 'credit'
  /** مبلغ نهایی به تومان */
  amount?: number
  /** مبلغی که در متن آمده */
  rawAmount?: number
  unit: SmsUnit
  date: string
  time?: string
  bankName?: string
  card?: string
  balance?: number
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩'

const BANKS: { test: RegExp; name: string }[] = [
  { test: /bki\.?\s*ir|keshavarzi/i, name: 'بانک کشاورزی' },
  { test: /bankmellat|mellatbank/i, name: 'بانک ملت' },
  { test: /bankmelli|bmi\.ir/i, name: 'بانک ملی' },
  { test: /bsi\.ir|saderat/i, name: 'بانک صادرات' },
  { test: /tejaratbank|tejarat/i, name: 'بانک تجارت' },
  { test: /samanbank|saman/i, name: 'بانک سامان' },
  { test: /parsian/i, name: 'بانک پارسیان' },
  { test: /pasargad/i, name: 'بانک پاسارگاد' },
  { test: /banksepah|sepah/i, name: 'بانک سپه' },
  { test: /refah/i, name: 'بانک رفاه' },
  { test: /maskanbank|maskan/i, name: 'بانک مسکن' },
  { test: /shahrbank|shahr/i, name: 'بانک شهر' },
  { test: /postbank/i, name: 'پست بانک' },
]

/** یکسان‌سازی ارقام فارسی/عربی و حروف عربی */
export function normalizeSms(input: string): string {
  let out = ''
  for (const ch of input) {
    const fi = FA_DIGITS.indexOf(ch)
    if (fi >= 0) {
      out += String(fi)
      continue
    }
    const ai = AR_DIGITS.indexOf(ch)
    if (ai >= 0) {
      out += String(ai)
      continue
    }
    if (ch === 'ي' || ch === 'ى') out += 'ی'
    else if (ch === 'ك') out += 'ک'
    else if (ch === '\u200c' || ch === '\t' || ch === '\n' || ch === '\r') out += ' '
    else out += ch
  }
  return out.replace(/\s+/g, ' ').trim()
}

function toNumber(raw: string | undefined): number | undefined {
  if (!raw) return undefined
  const digits = raw.replace(/[,٬.\s]/g, '')
  if (!/^\d+$/.test(digits)) return undefined
  const n = Number(digits)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function jalaliDate(y: number, m: number, d: number): string | undefined {
  const s = `${y}-${pad2(m)}-${pad2(d)}`
  return isValidJalali(s) ? s : undefined
}

function parseDate(text: string): { date?: string; time?: string } {
  // ۱۴۰۵/۰۸/۳۰ یا 1405-08-30 و ساعت اختیاری
  let m = text.match(/(?:^|\s)(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:[\s-]+(\d{1,2}):(\d{2}))?/)
  if (m) {
    const year = Number(m[1])
    const date =
      year > 1900 && year < 2200
        ? toJalali(new Date(year, Number(m[2]) - 1, Number(m[3])))
        : jalaliDate(year, Number(m[2]), Number(m[3]))
    if (date) {
      const time = m[4] ? `${pad2(Number(m[4]))}:${m[5]}` : undefined
      return { date, time }
    }
  }
  // 050830-16:59 → ۱۴۰۵/۰۸/۳۰
  m = text.match(/(?:^|\s)(\d{2})(\d{2})(\d{2})[-/](\d{1,2}):(\d{2})/)
  if (m) {
    const yy = Number(m[1])
    const year = yy <= 50 ? 1400 + yy : 1300 + yy
    const date = jalaliDate(year, Number(m[2]), Number(m[3]))
    if (date) return { date, time: `${pad2(Number(m[4]))}:${m[5]}` }
  }
  // ۱۴۰۵-۰۸-۳۰ بدون ساعت
  m = text.match(/(?:^|\s)(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s|$)/)
  if (m) {
    const date = jalaliDate(Number(m[1]), Number(m[2]), Number(m[3]))
    if (date) return { date }
  }
  return {}
}

/** تجزیهٔ یک پیامک بانکی — مبلغ خروجی همیشه تومان است */
export function parseBankSms(body: string, receivedAt: number, unit: SmsUnit): ParsedSms {
  const text = normalizeSms(body)
  const received = new Date(receivedAt)
  const fallbackDate = toJalali(received)
  const fallbackTime = `${pad2(received.getHours())}:${pad2(received.getMinutes())}`

  let direction: 'debit' | 'credit' = 'debit'
  let rawAmount: number | undefined

  const typeMatch = text.match(
    /(?:^|\s)(خرید|برداشت|واریز|دریافت|پرداخت|انتقال)\s*[:：]?\s*(\d[\d,٬.]*)/,
  )
  if (typeMatch) {
    direction = /واریز|دریافت/.test(typeMatch[1]!) ? 'credit' : 'debit'
    rawAmount = toNumber(typeMatch[2])
  }
  if (!rawAmount) {
    const amountMatch = text.match(/(?:مبلغ|به مبلغ)\s*[:：]?\s*(\d[\d,٬.]*)/)
    rawAmount = toNumber(amountMatch?.[1])
  }
  if (!rawAmount) {
    const debit = text.match(/(?:بدهکار|برداشت|خرید)\s*[:：]?\s*(\d[\d,٬.]*)/)
    const credit = text.match(/(?:بستانکار|واریز|دریافت)\s*[:：]?\s*(\d[\d,٬.]*)/)
    if (credit) {
      direction = 'credit'
      rawAmount = toNumber(credit[1])
    } else if (debit) {
      rawAmount = toNumber(debit[1])
    }
  }

  let usedUnit: SmsUnit = unit
  if (/ریال/.test(text)) usedUnit = 'rial'
  else if (/تومان/.test(text)) usedUnit = 'toman'

  const amount = rawAmount
    ? usedUnit === 'rial'
      ? Math.round(rawAmount / 10)
      : Math.round(rawAmount)
    : undefined

  const parsedDate = parseDate(text)
  const balance = toNumber(text.match(/(?:مانده|موجودی)\s*[:：]?\s*(\d[\d,٬.]*)/)?.[1])

  let card: string | undefined
  const cardMatch = text.match(/(?:کارت|حساب)\s*[:：]?\s*(\d{4,})/)
  if (cardMatch) card = cardMatch[1]!.slice(-4)
  if (!card) {
    const amountDigits = rawAmount ? String(rawAmount) : ''
    const balanceDigits = balance ? String(balance) : ''
    for (const token of text.split(/\s+/)) {
      if (/^\d{10,}$/.test(token) && token !== amountDigits && token !== balanceDigits) {
        card = token.slice(-4)
        break
      }
    }
  }

  const bankName = BANKS.find((b) => b.test.test(text))?.name

  return {
    ok: amount !== undefined && amount > 0,
    direction,
    amount,
    rawAmount,
    unit: usedUnit,
    date: parsedDate.date ?? fallbackDate,
    time: parsedDate.time ?? fallbackTime,
    bankName,
    card,
    balance,
  }
}

/** هش پایدار برای تشخیص پیامک تکراری (بدون نیاز به crypto) */
export function hashSms(sender: string, body: string, receivedAt: number): string {
  const str = `${sender}|${receivedAt}|${body}`
  let a = 2166136261
  let b = 5381
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    a ^= c
    a = Math.imul(a, 16777619)
    b = (Math.imul(b, 33) + c) | 0
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0')
}
