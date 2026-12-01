import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { SubPage } from './parts'
import { TextInput } from '../../ui/components'
import { toast } from '../../ui/toast'
import { useTxCats, type CatGroup } from '../../lib/categories'

export default function CategoriesPage() {
  const { t } = useTranslation()
  const { cats, addCat, removeCat } = useTxCats()
  const [group, setGroup] = useState<CatGroup>('expense')
  const [name, setName] = useState('')

  function submit(e: FormEvent) {
    e.preventDefault()
    const n = name.trim()
    if (!n) return
    if (cats[group].includes(n)) {
      toast(t('settings.categoryExists'))
      return
    }
    addCat(group, n)
    setName('')
    toast(t('settings.categoryAdded'))
  }

  function remove(g: CatGroup, c: string) {
    if (!window.confirm(t('settings.removeCategoryConfirm', { name: c }))) return
    removeCat(g, c)
  }

  const list = (g: CatGroup) => (
    <div className="card p-4">
      <b className="text-[13.5px] block mb-2.5">
        {g === 'income' ? t('settings.incomeCats') : t('settings.expenseCats')}
      </b>
      {cats[g].length === 0 ? (
        <span className="text-[12px] text-faint">—</span>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {cats[g].map((c) => (
            <span key={c} className="chip inline-flex min-h-[34px] items-center gap-1">
              {c}
              <button
                type="button"
                className="grid h-6 w-6 place-items-center rounded-full text-[13px] text-faint hover:text-[color:var(--b-red)]"
                title={t('settings.removeCategory')}
                aria-label={t('settings.removeCategory')}
                onClick={() => remove(g, c)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )

  return (
    <SubPage title={t('settings.categoriesTitle')} hint={t('settings.categoriesHint')}>
      {list('expense')}
      {list('income')}

      <form onSubmit={submit} className="card p-4 flex flex-col gap-2">
        <b className="text-[13.5px]">{t('settings.addCategory')}</b>
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="flex-1">
            <TextInput
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('settings.categoryName')}
              maxLength={40}
            />
          </div>
          <select
            className="field sm:w-36"
            value={group}
            onChange={(e) => setGroup(e.target.value as CatGroup)}
          >
            <option value="expense">{t('settings.expenseCats')}</option>
            <option value="income">{t('settings.incomeCats')}</option>
          </select>
          <button type="submit" className="btn btn-primary min-h-[48px]">
            + {t('common.add')}
          </button>
        </div>
      </form>
    </SubPage>
  )
}
