/** The running list of entered items, with inline edit and delete. */
import { useState } from 'react'
import type { BillItem, Claims, Participant } from '../types'
import { formatMoney } from '../lib/money'
import { itemTotalMinor, unitPriceDisplayMinor } from '../lib/items'
import { useI18n } from '../i18n'
import { ItemForm } from './ItemForm'
import type { ItemDraft } from './ItemForm'

interface Props {
  items: BillItem[]
  currency: string
  participants: Participant[]
  claims: Claims
  onUpdate: (id: string, patch: ItemDraft) => void
  onDelete: (id: string) => void
}

export function ItemList({ items, currency, participants, claims, onUpdate, onDelete }: Props) {
  const { t, lang } = useI18n()
  const [editingId, setEditingId] = useState<string | null>(null)

  /** Who has this item, as one readable line; empty while nobody does. */
  function owners(item: BillItem): string {
    if (item.shared) {
      // "Everyone" already has its badge; a named group is worth spelling out.
      return participants
        .filter((p) => item.sharedWith?.includes(p.id))
        .map((p) => p.name)
        .join(' · ')
    }
    return participants
      .filter((p) => (claims[p.id]?.[item.id] ?? 0) > 0)
      .map((p) => (item.quantity > 1 ? `${p.name} ×${claims[p.id][item.id]}` : p.name))
      .join(' · ')
  }

  if (items.length === 0) {
    return <p className="empty">{t('items.empty')}</p>
  }

  return (
    <ul className="item-list">
      {items.map((item) =>
        editingId === item.id ? (
          <li key={item.id} className="item-list__editing">
            <ItemForm
              currency={currency}
              initial={item}
              // A name that is wiped while editing goes back to what it was.
              fallbackName={item.name}
              onCancel={() => setEditingId(null)}
              onSubmit={(draft) => {
                onUpdate(item.id, draft)
                setEditingId(null)
              }}
            />
          </li>
        ) : (
          <li key={item.id} className="item">
            <div className="item__main">
              <div className="item__name">
                {item.name}
                {item.shared &&
                  (item.sharedWith && item.sharedWith.length > 0 ? (
                    <span className="badge">
                      {t('items.splitBadge', { n: item.sharedWith.length })}
                    </span>
                  ) : (
                    <span className="badge">{t('items.sharedBadge')}</span>
                  ))}
              </div>
              <div className="item__meta">
                {item.quantity > 1
                  ? `${item.quantity} × ${formatMoney(unitPriceDisplayMinor(item), currency, lang)} ${t('items.each')}`
                  : formatMoney(itemTotalMinor(item), currency, lang)}
                {/* Say so when the unit price was derived from a line total,
                    since it may be a rounded figure. */}
                {item.priceMode === 'line' && item.quantity > 1 && ` · ${t('items.fromLineTotal')}`}
              </div>
              {owners(item) && <div className="item__owners">{owners(item)}</div>}
            </div>

            <div className="item__side">
              <div className="item__total">
                {formatMoney(itemTotalMinor(item), currency, lang)}
              </div>
              <div className="item__actions">
                <button
                  type="button"
                  className="btn btn--tiny"
                  onClick={() => setEditingId(item.id)}
                >
                  {t('items.edit')}
                </button>
                <button
                  type="button"
                  className="btn btn--tiny btn--danger"
                  onClick={() => {
                    if (confirm(t('items.deleteConfirm', { name: item.name }))) onDelete(item.id)
                  }}
                >
                  {t('items.delete')}
                </button>
              </div>
            </div>
          </li>
        ),
      )}
    </ul>
  )
}
