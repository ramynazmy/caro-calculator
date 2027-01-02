/**
 * Reading a bill item's money, whichever way it was entered.
 *
 * Nothing outside this file should multiply `priceMinor` by `quantity` — that
 * is only correct in `unit` mode, and getting it wrong silently multiplies a
 * line total by its own quantity.
 */

import type { Bill, BillItem, Participant } from '../types'
import { allocate } from './allocate'

/**
 * The answer to "who had it?", given while the item is being typed.
 *
 *   []            -> nobody yet; the Assign tab decides
 *   [one id]      -> that person has all of it
 *   [two or more] -> split equally between those people
 *   'everyone'    -> split across the whole table
 */
export type Who = 'everyone' | string[]

/**
 * Put a freshly typed item on the bill together with its owner, so the two
 * never exist apart. Ids of people who are not on the bill are ignored: an
 * item must never be claimed by, or split between, somebody who is gone.
 */
export function addItemFor(
  bill: Bill,
  id: string,
  draft: Omit<BillItem, 'id'>,
  who: Who = [],
): Bill {
  const present = new Set(bill.participants.map((p) => p.id))
  const ids = who === 'everyone' ? [] : [...new Set(who)].filter((pid) => present.has(pid))

  const item: BillItem =
    who === 'everyone'
      ? { ...draft, id, shared: true, sharedWith: null }
      : ids.length >= 2
        ? { ...draft, id, shared: true, sharedWith: ids }
        : { ...draft, id }

  // Newest first: on a phone the item you just typed stays under your thumb.
  const next: Bill = { ...bill, items: [item, ...bill.items] }
  if (who === 'everyone' || ids.length !== 1) return next

  // One name: a plain claim for the full quantity, exactly what the Assign
  // tab would have written.
  const [owner] = ids
  return {
    ...next,
    claims: { ...bill.claims, [owner]: { ...(bill.claims[owner] ?? {}), [id]: draft.quantity } },
  }
}

/**
 * The name for an item typed with no name: "Item #1", "Item #2", …
 *
 * One more than the highest number already used, not one more than the count:
 * after a delete the count goes down, and two items called "Item #2" could
 * not be told apart on the Assign tab. Numbers given in the other language
 * count too, so switching language mid-bill does not start again at 1.
 */
export function nextItemName(items: Pick<BillItem, 'name'>[], word: string): string {
  let highest = 0
  for (const item of items) {
    const match = /\S #(\d+)$/.exec(item.name.trim())
    if (match) highest = Math.max(highest, Number(match[1]))
  }
  return `${word} #${highest + 1}`
}

function sameWho(a: Who, b: Who): boolean {
  if (a === 'everyone' || b === 'everyone') return a === b
  return a.length === b.length && a.every((id) => b.includes(id))
}

/**
 * The same, when each unit of the line was answered on its own: "three
 * chickens — one was Ali's, one was Sara's, the third was split between Omar
 * and Mona".
 *
 * One line cannot be both claimed and split, so units that went different
 * ways become separate lines of one — exactly what ✂ on the Assign tab
 * produces, and for the same reason: every quantity stays a whole number.
 * When every unit got the same answer there is nothing to separate, and the
 * line goes on whole.
 *
 * @param ids   one id per unit; only the first is used when the line stays whole
 * @param whos  one answer per unit; a missing one means "nobody yet"
 */
export function addItemPerUnit(
  bill: Bill,
  ids: string[],
  draft: Omit<BillItem, 'id'>,
  whos: Who[],
): Bill {
  const count = Math.max(1, draft.quantity)
  const answers = Array.from({ length: count }, (_, k) => whos[k] ?? [])
  if (answers.every((who) => sameWho(who, answers[0]))) {
    return addItemFor(bill, ids[0], draft, answers[0])
  }

  // A line total has to be divided, and 100.00 across 3 does not divide
  // evenly — `allocate` keeps the pieces adding up to the printed figure.
  const amounts =
    draft.priceMode === 'unit'
      ? new Array<number>(count).fill(draft.priceMinor)
      : allocate(draft.priceMinor, new Array<number>(count).fill(1), 0)

  // Last unit first, because each one goes on top: the list then reads 1, 2, 3.
  let next = bill
  for (let k = count - 1; k >= 0; k--) {
    next = addItemFor(next, ids[k], { ...draft, quantity: 1, priceMinor: amounts[k] }, answers[k])
  }
  return next
}

/** What this whole line costs. The one number the rest of the app should use. */
export function itemTotalMinor(item: BillItem): number {
  return item.priceMode === 'line' ? item.priceMinor : item.priceMinor * item.quantity
}

/**
 * Cost of one unit, for display only.
 *
 * In `line` mode this can be a fraction of a piastre (100.00 over 3), so it is
 * rounded — which is exactly why it must never be used for arithmetic. When a
 * line total is split between people, `allocate` divides the *total*, so the
 * parts still add up.
 */
export function unitPriceDisplayMinor(item: BillItem): number {
  if (item.priceMode === 'unit') return item.priceMinor
  return item.quantity > 0 ? Math.round(item.priceMinor / item.quantity) : item.priceMinor
}

/** True when a unit price is worth showing — i.e. there is more than one. */
export function hasMeaningfulUnitPrice(item: BillItem): boolean {
  return item.quantity > 1
}

/** Items people claim individually. */
export function isClaimable(item: BillItem): boolean {
  return !item.shared
}

/** Split across the whole table, rather than a named few. */
export function isSharedWithEveryone(item: BillItem): boolean {
  return item.shared && (item.sharedWith === null || item.sharedWith.length === 0)
}

/**
 * The participants actually splitting this item, filtered to people who still
 * exist on the bill. Returns an empty array for everything else.
 */
export function sharedGroup(item: BillItem, participants: Participant[]): string[] {
  if (!item.shared || !item.sharedWith) return []
  const present = new Set(participants.map((p) => p.id))
  return item.sharedWith.filter((id) => present.has(id))
}
