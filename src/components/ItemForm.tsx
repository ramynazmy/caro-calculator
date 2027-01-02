/** Add-or-edit form for a single bill item. Used inline in the item list. */
import { useState } from 'react'
import type { FormEvent } from 'react'
import type { BillItem, Participant, PriceMode } from '../types'
import type { Who } from '../lib/items'
import { MoneyInput } from './MoneyInput'
import { QuantityStepper } from './QuantityStepper'
import { useI18n } from '../i18n'

export type ItemDraft = Omit<BillItem, 'id'>

interface Props {
  currency: string
  /** When present the form is editing that item instead of adding a new one. */
  initial?: BillItem
  /** The name an item gets when none is typed, e.g. "Item #3". */
  fallbackName: string
  /**
   * The people at the table. When given (adding only), the form also asks
   * "who had it?", so a typed item can get its owner in the same step.
   */
  people?: Participant[]
  /** Add a person by name from inside the form; returns their id. */
  onAddPerson?: (name: string) => string | null
  /**
   * `perUnit` is present only when each unit was answered on its own, and
   * then holds one answer per unit.
   */
  onSubmit: (draft: ItemDraft, who: Who, perUnit?: Who[]) => void
  onCancel?: () => void
}

/**
 * What the receipt says: what it is, what it cost, how many.
 *
 * When adding, it can also take the answer to "who had it?" — optional, and
 * only a shortcut. The Assign tab stays the place where an owner is changed,
 * and where anything left unanswered here gets decided.
 */
export function ItemForm({
  currency,
  initial,
  fallbackName,
  people,
  onAddPerson,
  onSubmit,
  onCancel,
}: Props) {
  const { t } = useI18n()
  const [name, setName] = useState(initial?.name ?? '')
  const [priceMinor, setPriceMinor] = useState<number | null>(initial?.priceMinor ?? null)
  const [priceMode, setPriceMode] = useState<PriceMode>(initial?.priceMode ?? 'unit')
  const [quantity, setQuantity] = useState(initial?.quantity ?? 1)
  const [who, setWho] = useState<Who>([])
  // "Two chickens, one was Ali's and the other was split": one answer per unit.
  const [perUnit, setPerUnit] = useState(false)
  const [unitWho, setUnitWho] = useState<Who[]>([])

  // Only the price is necessary; an item with no name gets `fallbackName`.
  const isValid = priceMinor !== null && priceMinor >= 0
  const asksWho = !initial && people !== undefined
  const asksPerUnit = asksWho && perUnit && quantity > 1

  // Somebody picked here can be deleted on the People tab before `Add` is
  // pressed; only people still at the table count.
  const present = (answer: Who): Who =>
    answer === 'everyone'
      ? 'everyone'
      : (people ?? []).filter((person) => answer.includes(person.id)).map((person) => person.id)

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!isValid) return
    onSubmit(
      {
        name: name.trim() || fallbackName,
        priceMinor: priceMinor!,
        priceMode,
        quantity,
        // Editing must not silently undo a division set on the Assign tab.
        shared: initial?.shared ?? false,
        sharedWith: initial?.sharedWith ?? null,
      },
      present(who),
      asksPerUnit
        ? Array.from({ length: quantity }, (_, k) => present(unitWho[k] ?? []))
        : undefined,
    )
    if (!initial) {
      // Adding: clear the form so the next receipt line can be typed straight
      // away. The price mode is kept — receipts are consistent within
      // themselves, so the next line almost certainly reads the same way.
      setName('')
      setPriceMinor(null)
      setQuantity(1)
      // The owner is not kept: the next line is usually somebody else's, and
      // a pick carried over by accident charges the wrong person.
      setWho([])
      setPerUnit(false)
      setUnitWho([])
    }
  }

  return (
    <form className="item-form" onSubmit={handleSubmit}>
      {/* Receipts print either the price of one, or the total for the line.
          We store whichever was typed rather than converting — dividing
          100.00 by 3 loses a piastre and would break the receipt check. */}
      <div className="segmented segmented--full" role="group" aria-label={t('items.priceMode')}>
        <button
          type="button"
          className={`segmented__btn ${priceMode === 'unit' ? 'is-active' : ''}`}
          aria-pressed={priceMode === 'unit'}
          onClick={() => setPriceMode('unit')}
        >
          {t('items.priceUnit')}
        </button>
        <button
          type="button"
          className={`segmented__btn ${priceMode === 'line' ? 'is-active' : ''}`}
          aria-pressed={priceMode === 'line'}
          onClick={() => setPriceMode('line')}
        >
          {t('items.priceLine')}
        </button>
      </div>

      <div className="item-form__row">
        <div className="field">
          <label className="field__label" htmlFor="item-price">
            {priceMode === 'unit' ? t('items.unitPrice') : t('items.lineTotal')}
          </label>
          <MoneyInput
            id="item-price"
            currency={currency}
            valueMinor={priceMinor}
            onChange={setPriceMinor}
          />
        </div>

        <div className="field">
          <span className="field__label">{t('items.qty')}</span>
          <QuantityStepper value={quantity} onChange={setQuantity} ariaLabel={t('items.qty')} />
        </div>
      </div>

      {/* After the price, and optional: at the table the figure is what is
          read out first, and many lines never need a name of their own. The
          placeholder is the name the item gets when this is left empty. */}
      <div className="field">
        <label className="field__label" htmlFor="item-name">
          {t('items.nameOptional')}
        </label>
        <input
          id="item-name"
          className="input"
          type="text"
          autoComplete="off"
          placeholder={fallbackName}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      {asksWho && (
        <div className="field">
          <span className="field__label">{t('items.who')}</span>

          {/* Only offered when it can help: one line of several, where
              different units went to different people. */}
          {quantity > 1 && (
            <label className="check">
              <input
                type="checkbox"
                checked={perUnit}
                onChange={(e) => setPerUnit(e.target.checked)}
              />
              <span>
                <span className="check__title">{t('items.whoPerUnit')}</span>
                <span className="check__hint">{t('items.whoPerUnitHint')}</span>
              </span>
            </label>
          )}

          {asksPerUnit ? (
            Array.from({ length: quantity }, (_, k) => (
              <WhoPicker
                key={k}
                label={t('items.whoUnit', { k: k + 1, n: quantity })}
                people={people}
                who={unitWho[k] ?? []}
                onChange={(answer) =>
                  setUnitWho(
                    Array.from({ length: quantity }, (_, i) => (i === k ? answer : (unitWho[i] ?? []))),
                  )
                }
                onAddPerson={onAddPerson}
              />
            ))
          ) : (
            <WhoPicker
              label={t('items.who')}
              hideLabel
              people={people}
              who={who}
              onChange={setWho}
              onAddPerson={onAddPerson}
            />
          )}
        </div>
      )}

      <div className="item-form__actions">
        {onCancel && (
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            {t('items.cancel')}
          </button>
        )}
        <button type="submit" className="btn btn--primary" disabled={!isValid}>
          {initial ? t('items.save') : t('items.add')}
        </button>
      </div>
    </form>
  )
}

/* ------------------------------------------------------------------------- */

interface WhoPickerProps {
  label: string
  /** The field already has this label above it; keep it for screen readers only. */
  hideLabel?: boolean
  people: Participant[]
  who: Who
  onChange: (who: Who) => void
  onAddPerson?: (name: string) => string | null
}

/**
 * One row of name pills and the sentence that says what the pick will do:
 * one name pays for it, several split it, `Everyone` shares it.
 */
function WhoPicker({ label, hideLabel, people, who, onChange, onAddPerson }: WhoPickerProps) {
  const { t } = useI18n()
  const [adding, setAdding] = useState(false)
  const [personName, setPersonName] = useState('')

  const picked = who === 'everyone' ? [] : people.filter((person) => who.includes(person.id))

  function toggle(id: string) {
    const current = who === 'everyone' ? [] : who
    onChange(current.includes(id) ? current.filter((pid) => pid !== id) : [...current, id])
  }

  function addPerson() {
    const id = onAddPerson?.(personName)
    if (!id) return
    // Whoever was just added is who this is for.
    onChange(who === 'everyone' ? [id] : who.includes(id) ? who : [...who, id])
    setPersonName('')
    setAdding(false)
  }

  return (
    <div className="who">
      {!hideLabel && <span className="who__label">{label}</span>}
      <div className="pill-picker" role="group" aria-label={label}>
        {people.map((person) => {
          const on = who !== 'everyone' && who.includes(person.id)
          return (
            <button
              key={person.id}
              type="button"
              className={`pill ${on ? 'is-on' : ''}`}
              aria-pressed={on}
              onClick={() => toggle(person.id)}
            >
              {person.name}
            </button>
          )
        })}
        {people.length > 1 && (
          <button
            type="button"
            className={`pill ${who === 'everyone' ? 'is-on' : ''}`}
            aria-pressed={who === 'everyone'}
            onClick={() => onChange(who === 'everyone' ? [] : 'everyone')}
          >
            {t('items.sharingEveryone')}
          </button>
        )}
        {onAddPerson && (
          <button
            type="button"
            className="pill pill--add"
            aria-expanded={adding}
            aria-label={t('people.add')}
            onClick={() => setAdding(!adding)}
          >
            +
          </button>
        )}
      </div>

      {adding && (
        <div className="who-add">
          <input
            className="input"
            type="text"
            autoComplete="off"
            autoFocus
            aria-label={t('people.name')}
            placeholder={t('people.namePlaceholder')}
            value={personName}
            onChange={(e) => setPersonName(e.target.value)}
            // Enter here means "add this person", not "add the item".
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              addPerson()
            }}
          />
          <button
            type="button"
            className="btn btn--ghost"
            disabled={personName.trim().length === 0}
            onClick={addPerson}
          >
            {t('people.add')}
          </button>
        </div>
      )}

      <p className="field__hint">
        {who === 'everyone'
          ? t('items.sharingEveryoneHint')
          : picked.length === 0
            ? t('items.whoNone')
            : picked.length === 1
              ? t(hideLabel ? 'items.whoOne' : 'items.whoOneUnit', { name: picked[0].name })
              : t('items.whoGroup', { n: picked.length })}
      </p>
    </div>
  )
}
