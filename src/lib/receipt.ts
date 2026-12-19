/**
 * Turning what the model said into something the bill can use.
 *
 * Kept deliberately free of any network or Firebase code so it can be tested
 * against recorded fixtures — which matters more here than anywhere else in
 * the app, because this is the one input we do not control. A language model
 * can return the right shape with nonsense in it, the wrong shape entirely, or
 * a plausible-looking string where a number belongs. Everything below assumes
 * the input is hostile and keeps only what it can verify.
 */

import type { Bill, BillItem, Charge } from '../types'
import { rescaleAmounts, rescaleMinor } from './calc'
import { getCurrency, CURRENCIES } from './currencies'
import { newId } from './id'
import { normaliseDigits } from './money'

/** The shape we ask the model for. Every field is optional in practice. */
export interface ScannedReceipt {
  items?: Array<{
    name?: unknown
    /** The figure printed against this line, verbatim. */
    price?: unknown
    /** True when that figure is the total for the line, not the price of one. */
    priceIsLineTotal?: unknown
    quantity?: unknown
    confidence?: unknown
  }>
  serviceAmount?: unknown
  servicePercent?: unknown
  taxAmount?: unknown
  taxPercent?: unknown
  /** True when the item prices already contain the tax shown at the bottom. */
  taxIncludedInPrices?: unknown
  discountAmount?: unknown
  printedTotal?: unknown
  currencyCode?: unknown
}

export interface DraftItem extends BillItem {
  /** The model's own confidence, 0–1. Used to flag rows worth checking. */
  confidence: number
}

export interface ReceiptDraft {
  items: DraftItem[]
  service: Charge | null
  tax: Charge | null
  /** The receipt shows a tax, but it is already inside the item prices. */
  taxIncluded: boolean
  discount: Charge | null
  /** The total printed on the receipt, which drives the existing cross-check. */
  actualTotalMinor: number | null
  /** Only set when the model named a currency we actually support. */
  currency: string | null
  /**
   * The currency whose minor units every amount in this draft is expressed in.
   *
   * Not the same thing as the bill's currency: a Kuwaiti receipt scanned into
   * an EGP bill is read in fils, and has to be rescaled on the way in. Mixing
   * the two up is a silent factor-of-ten error.
   */
  amountCurrency: string
  /** Rows that were thrown away, so the UI can admit something was dropped. */
  droppedItems: number
}

/**
 * Sanity ceiling. A single line on a restaurant bill is not a million pounds;
 * a number that large is a misread (a phone number, a date, a barcode) rather
 * than a price, and letting it through would wreck the totals silently.
 */
const MAX_REASONABLE_MAJOR = 1_000_000
/** Matches the cap in firestore.rules, so a scanned bill can still be shared. */
const MAX_ITEMS = 200

/**
 * Pull the number out of a string such as "1,234.50 EGP" or "ج.م ١٢".
 *
 * Returns null rather than a number when nothing numeric is left. This matters:
 * `Number('')` is `0`, so a model answering "free" or "N/A" for a price would
 * otherwise sail through as a legitimate zero-cost item instead of being
 * flagged as unreadable.
 *
 * It matches the number rather than stripping everything else, because the
 * Egyptian pound symbol contains a dot: stripping "ج.م ١٢" leaves ".12".
 */
function numberInString(value: string): number | null {
  const match = normaliseDigits(value).match(/-?(?:\d+(?:\.\d+)?|\.\d+)/)
  if (!match) return null
  const n = Number(match[0])
  return Number.isFinite(n) ? n : null
}

/** A finite, non-negative, believable number — or null. */
function money(value: unknown): number | null {
  const n = typeof value === 'string' ? numberInString(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  if (n < 0 || n > MAX_REASONABLE_MAJOR) return null
  return n
}

function toMinor(major: number, currency: string): number {
  return Math.round(major * 10 ** getCurrency(currency).decimals)
}

function percent(value: unknown): number | null {
  const n = typeof value === 'string' ? numberInString(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return null
  // A "percentage" outside this range is a misread, not a tax rate.
  if (n <= 0 || n > 100) return null
  return n
}

function quantity(value: unknown): number {
  const n = typeof value === 'string' ? numberInString(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) return 1
  const rounded = Math.round(n)
  // Quantities are whole and small. Anything else is a misread column.
  return rounded >= 1 && rounded <= 999 ? rounded : 1
}

function confidence(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return 0.5
  return Math.min(1, Math.max(0, n))
}

/**
 * Build a charge from whichever of amount-or-percentage the model found.
 * A concrete amount is preferred: it is copied straight off the receipt,
 * whereas a percentage has usually been inferred.
 */
function charge(
  amount: unknown,
  pct: unknown,
  currency: string,
  fallbackPercent: number,
): Charge | null {
  const fixed = money(amount)
  const rate = percent(pct)
  if (fixed !== null && fixed > 0) {
    return {
      enabled: true,
      mode: 'fixed',
      percent: rate ?? fallbackPercent,
      fixedMinor: toMinor(fixed, currency),
    }
  }
  if (rate !== null) {
    return { enabled: true, mode: 'percent', percent: rate, fixedMinor: 0 }
  }
  return null
}

/**
 * @param fallbackCurrency the bill's currency, assumed when the receipt does
 *   not say which one it is in.
 */
export function mapScannedReceipt(raw: unknown, fallbackCurrency: string): ReceiptDraft {
  const data: ScannedReceipt = raw && typeof raw === 'object' ? raw : {}

  const code = typeof data.currencyCode === 'string' ? data.currencyCode.trim().toUpperCase() : null
  const detected = code && CURRENCIES.some((c) => c.code === code) ? code : null
  const currency = detected ?? fallbackCurrency

  const allRows = Array.isArray(data.items) ? data.items : []
  let droppedItems = Math.max(0, allRows.length - MAX_ITEMS)

  const items: DraftItem[] = []
  for (const row of allRows.slice(0, MAX_ITEMS)) {
    const name = typeof row?.name === 'string' ? row.name.trim() : ''
    const price = money(row?.price)
    // A line with no name, or no readable price, is not recoverable — better
    // to drop it and say so than to add a blank row the organizer must hunt for.
    if (!name || price === null) {
      droppedItems++
      continue
    }
    items.push({
      id: newId(),
      name: name.slice(0, 80),
      priceMinor: toMinor(price, currency),
      // Reading the printed figure as-is, rather than asking the model to
      // divide, is both more reliable and lossless: 100.00 across 3 teas stays
      // exactly 100.00 instead of becoming 3 x 33.33.
      priceMode: row?.priceIsLineTotal === true ? 'line' : 'unit',
      quantity: quantity(row?.quantity),
      shared: false,
      sharedWith: null,
      confidence: confidence(row?.confidence),
    })
  }

  // Egyptian defaults (12% / 14%) are only carried as the fallback for the
  // percent field, so flipping the mode toggle later shows something sensible
  // rather than 0.
  const tax = charge(data.taxAmount, data.taxPercent, currency, 14)
  const taxIncluded = tax !== null && data.taxIncludedInPrices === true

  const printedTotal = money(data.printedTotal)

  return {
    items,
    service: charge(data.serviceAmount, data.servicePercent, currency, 12),
    // Adding a tax that is already inside the prices would charge it twice.
    tax: taxIncluded ? null : tax,
    taxIncluded,
    discount: charge(data.discountAmount, undefined, currency, 0),
    // The prompt asks for 0 when no total is printed, so 0 means "not found".
    actualTotalMinor:
      printedTotal === null || printedTotal === 0 ? null : toMinor(printedTotal, currency),
    currency: detected,
    amountCurrency: currency,
    droppedItems,
  }
}

export interface ApplyScanOptions {
  /** `replace` clears the items already on the bill; `add` keeps them. */
  mode: 'add' | 'replace'
  /** Also take the service, tax, discount and printed total. */
  applyCharges: boolean
}

/**
 * Which currency the bill ends up in.
 *
 * A bill with items that are staying keeps its own: relabelling them would
 * turn 120 EGP into 120 USD. Otherwise the receipt decides.
 */
export function currencyAfterScan(
  bill: Bill,
  draft: ReceiptDraft,
  mode: ApplyScanOptions['mode'],
): string {
  const keepsItems = mode === 'add' && bill.items.length > 0
  return keepsItems ? bill.currency : (draft.currency ?? bill.currency)
}

/**
 * Put a reviewed draft onto the bill, as one step.
 *
 * One step rather than a string of separate updates because the order matters:
 * the currency has to be settled before any amount is written, or fixed charges
 * land in the wrong minor units. It is also what the review sheet runs to show
 * the result beforehand, so the preview cannot disagree with the outcome.
 */
export function applyScan(bill: Bill, draft: ReceiptDraft, options: ApplyScanOptions): Bill {
  const { mode, applyCharges } = options
  const target = currencyAfterScan(bill, draft, mode)
  const base = rescaleAmounts(bill, target)
  const conv = (minor: number) => rescaleMinor(minor, draft.amountCurrency, target)

  const scanned: BillItem[] = draft.items.map(({ confidence: _confidence, ...item }) => ({
    ...item,
    name: item.name.trim(),
    priceMinor: conv(item.priceMinor),
  }))

  const next: Bill = {
    ...base,
    // Appended in receipt order, so the list can be read down the paper.
    items: mode === 'replace' ? scanned : [...base.items, ...scanned],
    // Picks point at items by id; with the items gone they mean nothing.
    claims: mode === 'replace' ? {} : base.claims,
  }
  if (!applyCharges) return next

  const pick = (found: Charge | null, current: Charge): Charge => {
    if (found) return { ...found, fixedMinor: conv(found.fixedMinor) }
    // Replacing the receipt: a charge it does not show is not on this bill.
    return mode === 'replace' ? { ...current, enabled: false } : current
  }

  return {
    ...next,
    discount: pick(draft.discount, base.discount),
    service: pick(draft.service, base.service),
    tax: pick(draft.tax, base.tax),
    actualTotalMinor:
      draft.actualTotalMinor !== null
        ? conv(draft.actualTotalMinor)
        : mode === 'replace'
          ? null
          : base.actualTotalMinor,
  }
}
