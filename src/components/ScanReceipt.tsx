/**
 * "Scan or upload bill": photo or PDF -> Gemini -> a review sheet -> the bill.
 *
 * The one rule this component exists to enforce: **nothing the model returns
 * ever reaches the bill unreviewed.** Extraction of a crumpled thermal receipt
 * is good, not perfect, so the organizer always sees an editable list first,
 * checked against the printed total. If the model dropped a line, that check
 * says so before any money is divided.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { useBill } from '../state/BillContext'
import { useI18n } from '../i18n'
import { MAX_FILES, PrepareError, prepareBillFiles } from '../lib/image'
import type { PrepareErrorCode } from '../lib/image'
import { isScanAvailable, scanReceipt, ScanError } from '../lib/receiptScan'
import type { ScanErrorCode } from '../lib/receiptScan'
import { applyScan, currencyAfterScan, mapScannedReceipt } from '../lib/receipt'
import type { ApplyScanOptions, DraftItem, ReceiptDraft } from '../lib/receipt'
import { computeTotals } from '../lib/calc'
import { itemTotalMinor } from '../lib/items'
import { formatMoney } from '../lib/money'
import type { Charge } from '../types'
import { MoneyInput } from './MoneyInput'
import { QuantityStepper } from './QuantityStepper'

/** Below this the model is telling us it guessed. */
const UNSURE_BELOW = 0.6

type Stage =
  | { name: 'idle' }
  | { name: 'choose' }
  | { name: 'preparing' }
  | { name: 'reading' }
  | { name: 'review'; draft: ReceiptDraft }
  | { name: 'error'; code: ScanErrorCode | PrepareErrorCode }

export function ScanReceipt() {
  const { bill, dispatch } = useBill()
  const { t } = useI18n()
  const cameraRef = useRef<HTMLInputElement>(null)
  const filesRef = useRef<HTMLInputElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const requestRef = useRef<AbortController | null>(null)
  const [stage, setStage] = useState<Stage>({ name: 'idle' })

  const open = stage.name !== 'idle'

  function close() {
    requestRef.current?.abort()
    setStage({ name: 'idle' })
  }

  // Freeze the page behind, so scrolling the list never moves the bill.
  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  useEffect(() => {
    if (stage.name === 'idle') return
    panelRef.current?.focus()
    // Not while reviewing: one stray key would throw away the corrections.
    if (stage.name === 'review') return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stage.name])

  if (!isScanAvailable()) return null

  async function handleFiles(files: File[]) {
    requestRef.current?.abort()
    const request = new AbortController()
    requestRef.current = request

    // A cancelled scan must not reopen the sheet when its answer arrives.
    const show = (next: Stage) => {
      if (!request.signal.aborted) setStage(next)
    }

    show({ name: 'preparing' })
    try {
      const prepared = await prepareBillFiles(files)
      show({ name: 'reading' })
      const raw = await scanReceipt(prepared, request.signal)
      show({ name: 'review', draft: mapScannedReceipt(raw, bill.currency) })
    } catch (error) {
      // The sheet says something friendly; this is for whoever is debugging.
      if (!request.signal.aborted) console.warn('Bill scan failed', error)
      const known = error instanceof ScanError || error instanceof PrepareError
      show({ name: 'error', code: known ? error.code : 'unknown' })
    }
  }

  function onPicked(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    // Reset, so picking the same file twice still fires a change event.
    e.target.value = ''
    if (files.length > 0) void handleFiles(files)
  }

  const chooseAgain = () => setStage({ name: 'choose' })

  return (
    <>
      <button type="button" className="btn btn--ghost scan-trigger" onClick={chooseAgain}>
        📷 {t('scan.button')}
      </button>

      {/* `capture="environment"` opens the rear camera directly on both iOS and
          Android, with no permission dance and no library. It also hides the
          photo library, which is why uploading needs an input of its own. */}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={onPicked}
      />
      <input
        ref={filesRef}
        type="file"
        accept="image/*,application/pdf"
        multiple
        hidden
        onChange={onPicked}
      />

      {open && (
        <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="scan-title">
          <div className="sheet__panel" ref={panelRef} tabIndex={-1}>
            {stage.name === 'choose' && (
              <>
                <h2 className="sheet__title" id="scan-title">
                  {t('scan.button')}
                </h2>
                <p className="sheet__body">{t('scan.tip', { n: MAX_FILES })}</p>
                {/* Said every time, above the buttons, rather than once: it is
                    what pressing them means. */}
                <div className="alert alert--info">
                  <p className="alert__text">{t('scan.privacy')}</p>
                  <p className="alert__note">
                    {t('scan.recaptcha')}{' '}
                    <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
                      {t('scan.privacyLink')}
                    </a>
                    {' · '}
                    <a href="https://policies.google.com/terms" target="_blank" rel="noreferrer">
                      {t('scan.termsLink')}
                    </a>
                  </p>
                </div>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => cameraRef.current?.click()}
                >
                  📷 {t('scan.takePhoto')}
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => filesRef.current?.click()}
                >
                  🖼️ {t('scan.chooseFiles')}
                </button>
                <button type="button" className="btn btn--ghost" onClick={close}>
                  {t('scan.cancel')}
                </button>
              </>
            )}

            {(stage.name === 'preparing' || stage.name === 'reading') && (
              <div className="sheet__busy" role="status">
                <div className="spinner" aria-hidden="true" />
                <h2 className="sheet__title" id="scan-title">
                  {stage.name === 'preparing' ? t('scan.preparing') : t('scan.reading')}
                </h2>
                <button type="button" className="btn btn--ghost" onClick={close}>
                  {t('scan.cancel')}
                </button>
              </div>
            )}

            {stage.name === 'error' && (
              <>
                <h2 className="sheet__title" id="scan-title">
                  {t('scan.failed')}
                </h2>
                <div className="alert alert--warn" role="alert">
                  <p className="alert__text">{t(`scan.err.${stage.code}`, { n: MAX_FILES })}</p>
                </div>
                <p className="sheet__body">{t('scan.byHand')}</p>
                <div className="sheet__actions">
                  <button type="button" className="btn btn--ghost" onClick={close}>
                    {t('scan.cancel')}
                  </button>
                  <button type="button" className="btn btn--primary" onClick={chooseAgain}>
                    {t('scan.retry')}
                  </button>
                </div>
              </>
            )}

            {stage.name === 'review' && (
              <ReviewPanel
                draft={stage.draft}
                onCancel={close}
                onRetry={chooseAgain}
                onApply={(draft, options) => {
                  dispatch({ type: 'applyScan', draft, options })
                  setStage({ name: 'idle' })
                }}
              />
            )}
          </div>
        </div>
      )}
    </>
  )
}

/* ------------------------------------------------------------------------- */

interface ReviewProps {
  draft: ReceiptDraft
  onCancel: () => void
  onRetry: () => void
  onApply: (draft: ReceiptDraft, options: ApplyScanOptions) => void
}

function ReviewPanel({ draft, onCancel, onRetry, onApply }: ReviewProps) {
  const { bill } = useBill()
  const { t, lang } = useI18n()
  const [items, setItems] = useState<DraftItem[]>(draft.items)
  const [applyCharges, setApplyCharges] = useState(true)
  const [mode, setMode] = useState<ApplyScanOptions['mode']>('add')

  const reviewed = useMemo(() => ({ ...draft, items }), [draft, items])
  const options = { mode, applyCharges }

  // Run the real thing and look at the result, so what is promised here is
  // exactly what the Bill tab will say afterwards.
  const totals = useMemo(
    () => computeTotals(applyScan(bill, reviewed, { mode, applyCharges })),
    [bill, reviewed, mode, applyCharges],
  )

  const target = currencyAfterScan(bill, draft, mode)
  const scanned = (minor: number) => formatMoney(minor, draft.amountCurrency, lang)
  const onBill = (minor: number) => formatMoney(minor, target, lang)
  const chargeText = (charge: Charge) =>
    charge.mode === 'percent' ? `${charge.percent}%` : scanned(charge.fixedMinor)

  function update(id: string, patch: Partial<DraftItem>) {
    setItems(items.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  if (draft.items.length === 0) {
    return (
      <>
        <h2 className="sheet__title" id="scan-title">
          {t('scan.failed')}
        </h2>
        <p className="empty">{t('scan.err.unreadable')}</p>
        <p className="sheet__body">{t('scan.byHand')}</p>
        <div className="sheet__actions">
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            {t('scan.cancel')}
          </button>
          <button type="button" className="btn btn--primary" onClick={onRetry}>
            {t('scan.retry')}
          </button>
        </div>
      </>
    )
  }

  const printed = draft.actualTotalMinor
  const difference = totals.differenceMinor
  const hasBlankName = items.some((item) => item.name.trim() === '')

  return (
    <>
      <h2 className="sheet__title" id="scan-title">
        {t('scan.reviewTitle')}
      </h2>
      <p className="sheet__body">{t('scan.reviewHint')}</p>
      {draft.droppedItems > 0 && (
        <p className="note note--bad">{t('scan.dropped', { n: draft.droppedItems })}</p>
      )}

      {bill.items.length > 0 && (
        <div className="field">
          <span className="field__label">{t('scan.existing', { n: bill.items.length })}</span>
          <div className="segmented segmented--full" role="group">
            {(['add', 'replace'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={`segmented__btn ${mode === value ? 'is-active' : ''}`}
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
              >
                {t(`scan.mode.${value}`)}
              </button>
            ))}
          </div>
          <p className="field__hint">{t(`scan.modeHint.${mode}`)}</p>
        </div>
      )}

      {draft.amountCurrency !== target && (
        <p className="note note--bad">
          {t('scan.currencyKept', { receipt: draft.amountCurrency, bill: target })}
        </p>
      )}

      <ul className="scan-list">
        {items.map((item) => {
          const unsure = item.confidence < UNSURE_BELOW
          return (
            <li key={item.id} className={`scan-row ${unsure ? 'scan-row--unsure' : ''}`}>
              <div className="scan-row__line">
                <input
                  className="input scan-row__name"
                  value={item.name}
                  aria-label={t('items.name')}
                  onChange={(e) => update(item.id, { name: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn--tiny btn--danger"
                  aria-label={t('items.delete')}
                  onClick={() => setItems(items.filter((row) => row.id !== item.id))}
                >
                  ✕
                </button>
              </div>
              <div className="scan-row__line">
                <MoneyInput
                  currency={draft.amountCurrency}
                  valueMinor={item.priceMinor}
                  ariaLabel={
                    item.priceMode === 'line' ? t('items.lineTotal') : t('items.unitPrice')
                  }
                  // An emptied field keeps the last good price, and shows it
                  // again as soon as the field is left.
                  onChange={(minor) => {
                    if (minor !== null && minor >= 0) update(item.id, { priceMinor: minor })
                  }}
                />
                <QuantityStepper
                  value={item.quantity}
                  onChange={(quantity) => update(item.id, { quantity })}
                  ariaLabel={t('items.qty')}
                />
              </div>
              <div className="scan-row__line scan-row__line--foot">
                {/* With a quantity of one, both readings cost the same. */}
                {item.quantity > 1 && (
                  <button
                    type="button"
                    className="btn btn--tiny"
                    aria-label={t('items.priceMode')}
                    onClick={() =>
                      update(item.id, { priceMode: item.priceMode === 'line' ? 'unit' : 'line' })
                    }
                  >
                    ⇄ {item.priceMode === 'line' ? t('items.priceLine') : t('items.priceUnit')}
                  </button>
                )}
                {unsure && <span className="chip chip--bad">{t('scan.unsure')}</span>}
                <span className="scan-row__total">{scanned(itemTotalMinor(item))}</span>
              </div>
            </li>
          )
        })}
      </ul>

      {(draft.service || draft.tax || draft.discount || printed !== null) && (
        <div className="scan-charges">
          <span className="field__label">{t('scan.foundCharges')}</span>
          <ul className="scan-charges__list">
            {draft.discount && (
              <li>
                <span>{t('charges.discount')}</span>
                <span>{chargeText(draft.discount)}</span>
              </li>
            )}
            {draft.service && (
              <li>
                <span>{t('charges.service')}</span>
                <span>{chargeText(draft.service)}</span>
              </li>
            )}
            {draft.tax && (
              <li>
                <span>{t('charges.tax')}</span>
                <span>{chargeText(draft.tax)}</span>
              </li>
            )}
            {printed !== null && (
              <li className="is-strong">
                <span>{t('scan.printedTotal')}</span>
                <span>{scanned(printed)}</span>
              </li>
            )}
          </ul>
          <label className="check">
            <input
              type="checkbox"
              checked={applyCharges}
              onChange={(e) => setApplyCharges(e.target.checked)}
            />
            <span className="check__title">{t('scan.applyCharges')}</span>
          </label>
        </div>
      )}
      {draft.taxIncluded && <p className="sheet__body">{t('scan.taxIncluded')}</p>}

      <p className="field__hint">
        {t('scan.addsUpTo', { amount: onBill(totals.calculatedTotalMinor) })}
      </p>
      {difference === 0 && <p className="note note--ok">✓ {t('scan.matches')}</p>}
      {difference !== null && difference > 0 && (
        <p className="note note--bad">{t('scan.short', { amount: onBill(difference) })}</p>
      )}
      {difference !== null && difference < 0 && (
        <p className="note note--bad">{t('scan.over', { amount: onBill(-difference) })}</p>
      )}

      <div className="sheet__actions">
        <button type="button" className="btn btn--ghost" onClick={onCancel}>
          {t('scan.cancel')}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={items.length === 0 || hasBlankName}
          onClick={() => onApply(reviewed, options)}
        >
          {t('scan.apply', { n: items.length })}
        </button>
      </div>
    </>
  )
}
