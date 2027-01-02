/** Phase 1 — the organizer types the receipt in here. */
import { useMemo } from 'react'
import { useBill } from '../state/BillContext'
import { computeTotals } from '../lib/calc'
import { CURRENCIES } from '../lib/currencies'
import { useI18n } from '../i18n'
import { newId } from '../lib/id'
import { isFirebaseConfigured, saveClaims } from '../lib/firebase'
import { addItemFor, addItemPerUnit, nextItemName } from '../lib/items'
import type { Who } from '../lib/items'
import { ItemForm } from '../components/ItemForm'
import type { ItemDraft } from '../components/ItemForm'
import { normaliseName } from '../components/ParticipantForm'
import { ItemList } from '../components/ItemList'
import { ChargeEditor } from '../components/ChargeEditor'
import { TotalsPanel } from '../components/TotalsPanel'
import { ScanReceipt } from '../components/ScanReceipt'

export function BillEntry() {
  const { bill, dispatch } = useBill()
  const { t, lang } = useI18n()

  // Recomputed on every keystroke — the whole point is that totals are live.
  const totals = useMemo(() => computeTotals(bill), [bill])

  /**
   * A typed item goes on the bill together with the answer to "who had it?".
   * A scanned item never comes through here: it is reviewed first and then
   * divided on the Assign tab, as before.
   */
  function addItem(draft: ItemDraft, who: Who, perUnit?: Who[]) {
    // The ids are made here, so the claims that come with the item can be
    // worked out before the bill itself has changed.
    const ids = Array.from({ length: perUnit ? Math.max(1, draft.quantity) : 1 }, () => newId())
    const after = perUnit
      ? addItemPerUnit(bill, ids, draft, perUnit)
      : addItemFor(bill, ids[0], draft, who)

    if (perUnit) dispatch({ type: 'addItemPerUnit', item: draft, ids, whos: perUnit })
    else dispatch({ type: 'addItem', item: draft, id: ids[0], who })

    // One name is a claim, and on a live bill claims belong to Firestore: say
    // it there too, or the next update from the link would wipe it out.
    if (!bill.published || !isFirebaseConfigured()) return
    for (const [owner, claims] of Object.entries(after.claims)) {
      if (claims === bill.claims[owner]) continue
      saveClaims(bill.id, owner, claims).catch(() => {
        // Offline is normal here; the local copy is still correct.
      })
    }
  }

  /** The `+` pill: a new payer with a party of one, or the one already there. */
  function addPerson(name: string): string | null {
    const trimmed = name.trim()
    if (trimmed.length === 0) return null
    const existing = bill.participants.find(
      (p) => normaliseName(p.name) === normaliseName(trimmed),
    )
    if (existing) return existing.id
    const id = newId()
    dispatch({
      type: 'addParticipant',
      id,
      participant: { name: trimmed, partySize: 1, treated: false },
    })
    return id
  }

  return (
    <div className="screen">
      {/* ---- Bill identity ------------------------------------------------ */}
      <section className="card">
        <div className="field">
          <label className="field__label" htmlFor="bill-title">
            {t('bill.title')}
          </label>
          <input
            id="bill-title"
            className="input"
            type="text"
            placeholder={t('bill.titlePlaceholder')}
            value={bill.title}
            onChange={(e) => dispatch({ type: 'setTitle', title: e.target.value })}
          />
        </div>

        <div className="field">
          <label className="field__label" htmlFor="bill-currency">
            {t('bill.currency')}
          </label>
          <select
            id="bill-currency"
            className="input"
            value={bill.currency}
            onChange={(e) => dispatch({ type: 'setCurrency', currency: e.target.value })}
          >
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {lang === 'ar' ? c.labelAr : c.labelEn}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* ---- Items -------------------------------------------------------- */}
      <section className="card">
        <div className="card__header">
          <h2 className="card__title">{t('items.heading')}</h2>
          <span className="card__count">{t('items.count', { n: bill.items.length })}</span>
        </div>

        {/* Scanning is a shortcut, not a dependency — the manual form below
            stays the primary path and works with no signal. */}
        <ScanReceipt />

        <ItemForm
          currency={bill.currency}
          fallbackName={nextItemName(bill.items, t('items.autoName'))}
          people={bill.participants}
          onAddPerson={addPerson}
          onSubmit={addItem}
        />

        <ItemList
          items={bill.items}
          currency={bill.currency}
          participants={bill.participants}
          claims={bill.claims}
          onUpdate={(id, patch) => dispatch({ type: 'updateItem', id, patch })}
          onDelete={(id) => dispatch({ type: 'deleteItem', id })}
        />
      </section>

      {/* ---- Discount / service / tax ------------------------------------- */}
      <section className="card">
        <h2 className="card__title">{t('charges.heading')}</h2>

        <ChargeEditor
          label={t('charges.discount')}
          charge={bill.discount}
          currency={bill.currency}
          resultMinor={totals.discountMinor}
          onChange={(patch) => dispatch({ type: 'setCharge', key: 'discount', patch })}
        />

        <ChargeEditor
          label={t('charges.service')}
          charge={bill.service}
          currency={bill.currency}
          resultMinor={totals.serviceMinor}
          onChange={(patch) => dispatch({ type: 'setCharge', key: 'service', patch })}
        />

        <ChargeEditor
          label={t('charges.tax')}
          charge={bill.tax}
          currency={bill.currency}
          resultMinor={totals.taxMinor}
          onChange={(patch) => dispatch({ type: 'setCharge', key: 'tax', patch })}
          // Which base the tax percentage applies to only matters when there
          // is a service charge and the tax is a percentage.
          extra={
            bill.service.enabled && bill.tax.mode === 'percent' ? (
              <label className="check check--nested">
                <input
                  type="checkbox"
                  checked={bill.taxAppliesToService}
                  onChange={(e) =>
                    dispatch({ type: 'setTaxAppliesToService', value: e.target.checked })
                  }
                />
                <span>
                  <span className="check__title">{t('charges.taxOnService')}</span>
                  <span className="check__hint">{t('charges.taxOnServiceHint')}</span>
                </span>
              </label>
            ) : null
          }
        />

        {/* A tip sits above the printed bill rather than inside it, so it is
            never part of the receipt cross-check. */}
        <ChargeEditor
          label={t('charges.tips')}
          charge={bill.tips}
          currency={bill.currency}
          resultMinor={totals.tipsMinor}
          onChange={(patch) => dispatch({ type: 'setCharge', key: 'tips', patch })}
          extra={<p className="check__hint">{t('charges.tipsHint')}</p>}
        />
      </section>

      {/* ---- Totals & receipt cross-check --------------------------------- */}
      <TotalsPanel
        bill={bill}
        totals={totals}
        onSetActual={(minor) => dispatch({ type: 'setActualTotal', minor })}
        onFixService={(fixedMinor) =>
          dispatch({
            type: 'setCharge',
            key: 'service',
            patch: { enabled: true, mode: 'fixed', fixedMinor },
          })
        }
      />

      <div className="screen__footer">
        <p className="muted">{t('phase.savedLocally')}</p>
        {/* Clears the receipt but keeps the table — the people, their party
            sizes, the organizer and anyone being treated all survive. */}
        <button
          type="button"
          className="btn btn--ghost"
          onClick={() => {
            if (confirm(t('actions.newBillConfirm'))) dispatch({ type: 'resetBill' })
          }}
        >
          {t('actions.newBill')}
        </button>
        <p className="muted">{t('actions.newBillHint')}</p>
      </div>
    </div>
  )
}
