/**
 * The model's output is the only input to this app we do not control. It can
 * be the right shape with nonsense in it, the wrong shape entirely, or a
 * plausible string where a number belongs. Everything here treats it as
 * hostile — the bar is "never corrupts the bill", not "always extracts".
 */
import { applyScan, currencyAfterScan, mapScannedReceipt } from '../src/lib/receipt'
import { computeTotals } from '../src/lib/calc'
import { computeShares } from '../src/lib/shares'
import { createEmptyBill } from '../src/state/BillContext'
import type { Bill } from '../src/types'

let failed = 0
function eq(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}: got ${JSON.stringify(got)}${ok ? '' : `, want ${JSON.stringify(want)}`}`)
}
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) failed++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  ' + detail}`)
}

const map = (raw: unknown, currency = 'EGP') => mapScannedReceipt(raw, currency)

// ============================ the happy path ==============================
console.log('--- a clean read ---')
const good = map({
  items: [
    { name: 'Chicken shawarma', price: 120.5, quantity: 2, confidence: 0.97 },
    { name: 'شاي', price: 15, quantity: 3, confidence: 0.9 },
  ],
  servicePercent: 12,
  taxPercent: 14,
  // 286.00 + 12% service (34.32) + 14% VAT on both (44.84)
  printedTotal: 365.16,
  currencyCode: 'EGP',
})
eq('two items kept', good.items.length, 2)
eq('price -> integer piastres', good.items[0].priceMinor, 12050)
eq('quantity preserved', good.items[0].quantity, 2)
eq('Arabic name kept verbatim', good.items[1].name, 'شاي')
eq('nothing dropped', good.droppedItems, 0)
eq('items are never auto-shared', good.items.every((i) => !i.shared), true)
eq('service read as a percentage', [good.service?.mode, good.service?.percent], ['percent', 12])
eq('tax read as a percentage', [good.tax?.mode, good.tax?.percent], ['percent', 14])
eq('printed total -> minor units', good.actualTotalMinor, 36516)
eq('currency accepted', good.currency, 'EGP')
ok('every item gets a unique id', new Set(good.items.map((i) => i.id)).size === 2)

// ============================ malformed input =============================
console.log('\n--- when the model returns rubbish ---')
for (const [label, input] of [
  ['null', null],
  ['undefined', undefined],
  ['a string', 'sorry, I could not read that'],
  ['a number', 42],
  ['an array', [1, 2]],
  ['an empty object', {}],
  ['items is not an array', { items: 'Chicken' }],
  ['items is null', { items: null }],
] as const) {
  const r = map(input)
  ok(`${label} -> empty draft, no crash`, r.items.length === 0 && r.actualTotalMinor === null)
}

// ============================ bad rows are dropped ========================
console.log('\n--- individual bad rows ---')
const messy = map({
  items: [
    { name: 'Good', price: 10, quantity: 1, confidence: 1 },
    { name: '', price: 10 }, // no name
    { name: '   ', price: 10 }, // whitespace name
    { name: 'No price' }, // no price
    { name: 'Null price', price: null },
    { name: 'Text price', price: 'free' },
    { name: 'Negative', price: -50 },
    { name: 'Absurd', price: 99_999_999 }, // misread barcode/phone
    { name: 'NaN', price: Number.NaN },
    { name: 'Infinite', price: Number.POSITIVE_INFINITY },
    null,
    'not an object',
  ],
})
eq('only the good row survives', messy.items.length, 1)
eq('and the rest are counted', messy.droppedItems, 11)
eq('survivor is intact', [messy.items[0].name, messy.items[0].priceMinor], ['Good', 1000])

// ============================ coercion ====================================
console.log('\n--- values that need cleaning up ---')
const coerced = map({
  items: [
    { name: '  Spaced  ', price: '12.50', quantity: '3' },
    { name: 'Symbols', price: '1,234.50 EGP', quantity: 1 },
    { name: 'Zero qty', price: 10, quantity: 0 },
    { name: 'Negative qty', price: 10, quantity: -5 },
    { name: 'Fractional qty', price: 10, quantity: 2.6 },
    { name: 'Silly qty', price: 10, quantity: 100000 },
    { name: 'Free item', price: 0, quantity: 1 },
    { name: 'Arabic digits', price: '١٢٫٥٠', quantity: '٣' },
    { name: 'Symbol with a dot', price: 'ج.م ١٢' },
  ],
})
eq('name trimmed', coerced.items[0].name, 'Spaced')
eq('numeric string price', coerced.items[0].priceMinor, 1250)
eq('numeric string quantity', coerced.items[0].quantity, 3)
eq('price with symbols and separators', coerced.items[1].priceMinor, 123450)
eq('quantity 0 -> 1', coerced.items[2].quantity, 1)
eq('negative quantity -> 1', coerced.items[3].quantity, 1)
eq('fractional quantity rounded', coerced.items[4].quantity, 3)
eq('absurd quantity -> 1', coerced.items[5].quantity, 1)
eq('a genuinely free item is kept', coerced.items[6].priceMinor, 0)
eq('Arabic-Indic price and quantity', [coerced.items[7].priceMinor, coerced.items[7].quantity], [1250, 3])
// The dot in ج.م must not turn 12 into 0.12.
eq('the pound symbol is not a decimal point', coerced.items[8].priceMinor, 1200)

const conf = map({
  items: [
    { name: 'A', price: 1, confidence: 0.3 },
    { name: 'B', price: 1, confidence: 5 },
    { name: 'C', price: 1, confidence: -2 },
    { name: 'D', price: 1 },
    { name: 'E', price: 1, confidence: 'high' },
  ],
})
eq('confidence clamped to 0..1', conf.items.map((i) => i.confidence), [0.3, 1, 0, 0.5, 0.5])

// A very long name would break the layout; it is capped, not dropped.
const long = map({ items: [{ name: 'x'.repeat(500), price: 1 }] })
ok('absurdly long name capped', long.items[0].name.length <= 80)

// ============================ charges =====================================
console.log('\n--- service, tax, discount ---')
const both = map({ serviceAmount: 24, servicePercent: 10 })
eq('a printed amount beats a percentage', both.service?.mode, 'fixed')
eq('...converted to minor units', both.service?.fixedMinor, 2400)
eq('...and the printed rate is kept for the toggle', both.service?.percent, 10)
eq('no rate printed -> the Egyptian default', map({ serviceAmount: 24 }).service?.percent, 12)

eq('zero amount is not a charge', map({ serviceAmount: 0 }).service, null)
eq('zero percent is not a charge', map({ servicePercent: 0 }).service, null)
eq('negative percent rejected', map({ taxPercent: -5 }).tax, null)
eq('percent over 100 rejected', map({ taxPercent: 150 }).tax, null)
eq('missing charges stay null', [map({}).service, map({}).tax], [null, null])
eq('discount amount', map({ discountAmount: 30 }).discount?.fixedMinor, 3000)
eq('a total of 0 means none was printed', map({ printedTotal: 0 }).actualTotalMinor, null)

const inclusive = map({ taxAmount: 14, taxIncludedInPrices: true })
eq('tax inside the prices is not added again', [inclusive.tax, inclusive.taxIncluded], [null, true])
eq('no tax at all is not "included"', map({ taxIncludedInPrices: true }).taxIncluded, false)

// ============================ currency ====================================
console.log('\n--- currency and decimal places ---')
eq('unsupported code ignored', map({ currencyCode: 'XYZ' }).currency, null)
eq('lowercase code accepted', map({ currencyCode: 'usd' }).currency, 'USD')
eq('missing code -> null', map({}).currency, null)
eq('non-string code -> null', map({ currencyCode: 42 }).currency, null)
eq('12.5 in EGP', map({ items: [{ name: 'x', price: 12.5 }] }, 'EGP').items[0].priceMinor, 1250)
eq('12.5 in KWD', map({ items: [{ name: 'x', price: 12.5 }] }, 'KWD').items[0].priceMinor, 12500)
eq(
  'amounts are read in the currency of the RECEIPT, not the bill',
  map({ items: [{ name: 'x', price: 1.255 }], currencyCode: 'KWD' }, 'EGP').items[0].priceMinor,
  1255,
)

// ============================ scale =======================================
console.log('\n--- absurdly long output ---')
const huge = map({
  items: Array.from({ length: 500 }, (_, i) => ({ name: `Item ${i}`, price: 10 })),
})
eq('capped at 200 rows', huge.items.length, 200)
eq('the overflow is reported, not hidden', huge.droppedItems, 300)

// ============================ putting it on the bill ======================
console.log('\n--- a reviewed scan reaches the bill ---')
const empty = createEmptyBill()
const applied = applyScan(empty, good, { mode: 'add', applyCharges: true })
eq('items keep the order of the receipt', applied.items.map((i) => i.name), ['Chicken shawarma', 'شاي'])
ok('the confidence score stays off the bill', applied.items.every((i) => !('confidence' in i)))
eq('a correct read matches the printed total', computeTotals(applied).differenceMinor, 0)
eq('the bill it started from is untouched', [empty.items.length, empty.service.enabled], [0, false])

const missing = applyScan(empty, { ...good, items: good.items.slice(0, 1) }, { mode: 'add', applyCharges: true })
ok('a missed line shows up as a shortfall', (computeTotals(missing).differenceMinor ?? 0) > 0)

const bare = applyScan(empty, good, { mode: 'add', applyCharges: false })
eq('charges can be declined', [bare.service.enabled, bare.tax.enabled, bare.actualTotalMinor], [false, false, null])

console.log('\n--- scanning when the bill already has items ---')
const second = map({ items: [{ name: 'Kunafa', price: 80 }], printedTotal: 500 })
const added = applyScan(applied, second, { mode: 'add', applyCharges: true })
eq('a second page goes after the first', added.items.map((i) => i.name), ['Chicken shawarma', 'شاي', 'Kunafa'])
eq('charges the second page lacks are kept', [added.service.enabled, added.tax.enabled], [true, true])
eq('the later total wins', added.actualTotalMinor, 50000)

const withPicks: Bill = { ...applied, claims: { p1: { [applied.items[0].id]: 1 } } }
eq('adding keeps what people picked', applyScan(withPicks, second, { mode: 'add', applyCharges: true }).claims, withPicks.claims)
const replaced = applyScan(withPicks, second, { mode: 'replace', applyCharges: true })
eq('replacing leaves only the new items', replaced.items.map((i) => i.name), ['Kunafa'])
eq('...and drops picks of the old ones', replaced.claims, {})
eq('...and charges the new receipt does not show', [replaced.service.enabled, replaced.tax.enabled], [false, false])
const twice = applyScan(applied, good, { mode: 'replace', applyCharges: true })
eq('the same bill scanned twice does not double', twice.items.length, 2)

// The removed version of this feature got every one of these wrong by 10x.
console.log('\n--- receipt and bill in currencies with different decimals ---')
const kwd = map({
  items: [{ name: 'Machboos', price: 4.25, quantity: 2 }],
  serviceAmount: 0.85,
  printedTotal: 9.35,
  currencyCode: 'KWD',
})
const intoEmpty = applyScan(createEmptyBill(), kwd, { mode: 'add', applyCharges: true })
eq('an empty EGP bill becomes KWD', intoEmpty.currency, 'KWD')
eq('item, service and total are all in fils', [intoEmpty.items[0].priceMinor, intoEmpty.service.fixedMinor, intoEmpty.actualTotalMinor], [4250, 850, 9350])
eq('and it reconciles', computeTotals(intoEmpty).differenceMinor, 0)

eq('a bill whose items stay keeps its currency', currencyAfterScan(applied, kwd, 'add'), 'EGP')
eq('a bill being replaced takes the new one', currencyAfterScan(applied, kwd, 'replace'), 'KWD')
const mixed = applyScan(applied, kwd, { mode: 'add', applyCharges: true })
eq('figures arrive as printed', [mixed.items[2].priceMinor, mixed.service.fixedMinor, mixed.actualTotalMinor], [425, 85, 935])
eq('and the items already there do not move', mixed.items[0].priceMinor, 12050)

const kwdBill: Bill = { ...createEmptyBill(), currency: 'KWD' }
const egpIntoKwd = applyScan(kwdBill, map({ items: [{ name: 'x', price: 100 }], serviceAmount: 12, printedTotal: 112, currencyCode: 'EGP' }, 'KWD'), { mode: 'add', applyCharges: true })
eq('the other way round reconciles too', [egpIntoKwd.currency, egpIntoKwd.items[0].priceMinor, computeTotals(egpIntoKwd).differenceMinor], ['EGP', 10000, 0])

// ============================ the safety property =========================
// Whatever comes back, the bill must stay structurally usable and the shares
// must still sum to it exactly.
console.log('\n--- fuzz: never corrupt a bill ---')
let seed = 2468
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff
  return seed / 0x7fffffff
}
const pool: unknown[] = [
  undefined, null, '', '  ', 'abc', '12.5', '-3', 'NaN', 0, -1, 1e12, Number.NaN,
  Number.POSITIVE_INFINITY, 3.7, 42.999, true, false, {}, [], { name: 1 }, 'ج.م ١٢', 'KWD', 'EGP', 'Tea',
]
const junk = () => pool[Math.floor(rnd() * pool.length)]
const whole = (n: number) => Number.isInteger(n) && n >= 0

let corrupt = 0
let unbalanced = 0
let bill: Bill = {
  ...createEmptyBill(),
  participants: [
    { id: 'a', name: 'A', partySize: 1, treated: false },
    { id: 'b', name: 'B', partySize: 3, treated: false },
  ],
  organizerId: 'a',
}
for (let i = 0; i < 3000; i++) {
  const draft = map(
    {
      items: Array.from({ length: Math.floor(rnd() * 6) }, () => ({
        name: junk(), price: junk(), priceIsLineTotal: junk(), quantity: junk(), confidence: junk(),
      })),
      serviceAmount: junk(), servicePercent: junk(),
      taxAmount: junk(), taxPercent: junk(), taxIncludedInPrices: junk(),
      discountAmount: junk(), printedTotal: junk(), currencyCode: junk(),
    },
    bill.currency,
  )
  if (draft.items.some((item) => !(item.confidence >= 0 && item.confidence <= 1))) corrupt++

  bill = applyScan(bill, draft, {
    mode: bill.items.length > 30 || rnd() < 0.3 ? 'replace' : 'add',
    applyCharges: rnd() < 0.7,
  })
  const itemsOk = bill.items.every(
    (item) => item.name.length > 0 && whole(item.priceMinor) && whole(item.quantity) && item.quantity >= 1,
  )
  const chargesOk = [bill.service, bill.tax, bill.discount].every((c) => whole(c.fixedMinor))
  const totalOk = bill.actualTotalMinor === null || whole(bill.actualTotalMinor)
  if (!itemsOk || !chargesOk || !totalOk) corrupt++

  const paid = computeShares(bill).shares.reduce((sum, s) => sum + s.totalMinor, 0)
  if (paid !== computeTotals(bill).payableTotalMinor) unbalanced++
}
ok('3,000 garbage scans never corrupt the bill', corrupt === 0, `${corrupt} bad`)
ok('and the shares still sum to it exactly', unbalanced === 0, `${unbalanced} bad`)

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILURES`)
