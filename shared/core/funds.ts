/* ============================================================
   صندوق/حساب مالی — منطق مشترک موبایل و ویندوز
   ------------------------------------------------------------
   «صندوق» محل نگهداری پول است (نقد، بانک، تنخواه، تنخواه پروژه).
   شارژ و انتقال بین صندوق‌ها درآمد/هزینه نیست و در سود شمرده نمی‌شود؛
   فقط ماندهٔ صندوق‌ها را جابه‌جا می‌کند.
   ============================================================ */

export type FundKind = 'cash' | 'bank' | 'petty' | 'project' | 'other'

export interface FundLike {
  id?: number
  name: string
  kind?: FundKind | string
  openingBalance?: number
}

export interface FundTxLike {
  type: string
  amount: number
  fundId?: number | null
  toFundId?: number | null
}

export interface FundStat {
  id: number
  name: string
  kind: FundKind
  opening: number
  /** دریافت و برداشت از سرمایه‌گذاری */
  inSum: number
  /** پرداخت و سرمایه‌گذاری */
  outSum: number
  transferIn: number
  transferOut: number
  balance: number
}

export const FUND_KINDS: { key: FundKind; label: string; icon: string }[] = [
  { key: 'cash', label: 'نقد', icon: '💵' },
  { key: 'bank', label: 'بانک', icon: '🏦' },
  { key: 'petty', label: 'تنخواه', icon: '👛' },
  { key: 'project', label: 'صندوق پروژه', icon: '🏗️' },
  { key: 'other', label: 'سایر', icon: '📦' },
]

export function fundKindMeta(kind?: string) {
  return FUND_KINDS.find((k) => k.key === kind) ?? FUND_KINDS[0]!
}

/** پول وارد صندوق می‌شود؟ (دریافت / برداشت از سرمایه‌گذاری) */
export function isFundInflow(type: string): boolean {
  return type === 'income' || type === 'withdraw'
}

/** پول از صندوق خارج می‌شود؟ (پرداخت / سرمایه‌گذاری) */
export function isFundOutflow(type: string): boolean {
  return type === 'expense' || type === 'invest'
}

/** ماندهٔ هر صندوق: موجودی اولیه + ورودی‌ها + انتقال ورودی − خروجی‌ها − انتقال خروجی */
export function fundStats(funds: FundLike[], txs: FundTxLike[]): FundStat[] {
  const map = new Map<number, FundStat>()
  for (const f of funds) {
    if (f.id == null) continue
    map.set(f.id, {
      id: f.id,
      name: f.name,
      kind: (f.kind ?? 'cash') as FundKind,
      opening: f.openingBalance ?? 0,
      inSum: 0,
      outSum: 0,
      transferIn: 0,
      transferOut: 0,
      balance: 0,
    })
  }
  for (const t of txs) {
    if (t.type === 'transfer') {
      const from = t.fundId != null ? map.get(t.fundId) : undefined
      const to = t.toFundId != null ? map.get(t.toFundId) : undefined
      if (from) from.transferOut += t.amount
      if (to) to.transferIn += t.amount
      continue
    }
    const f = t.fundId != null ? map.get(t.fundId) : undefined
    if (!f) continue
    if (isFundInflow(t.type)) f.inSum += t.amount
    else if (isFundOutflow(t.type)) f.outSum += t.amount
  }
  const rows = [...map.values()]
  for (const f of rows) {
    f.balance = f.opening + f.inSum + f.transferIn - f.outSum - f.transferOut
  }
  return rows.sort((a, b) => a.id - b.id)
}

/** ماندهٔ یک صندوق مشخص */
export function fundBalance(fund: FundLike, txs: FundTxLike[]): number {
  if (fund.id == null) return fund.openingBalance ?? 0
  const st = fundStats([fund], txs)[0]
  return st ? st.balance : (fund.openingBalance ?? 0)
}
