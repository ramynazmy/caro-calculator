/**
 * The birthday card's date window.
 *
 * Worth testing because it is the one thing nobody will notice going wrong:
 * an off-by-one here means the card either misses the start of the month or
 * outstays its welcome into October, and by then it is too late to fix.
 */
import { isBirthdayMonth, BIRTHDAY_QUOTES } from '../src/lib/birthday'

let failed = 0
function ok(label: string, cond: boolean, detail = '') {
  if (!cond) failed++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${cond ? '' : '  ' + detail}`)
}

/** Local time, matching how the card itself compares dates. */
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h)

console.log('--- the September 2026 window ---')

ok('31 August 2026, last minute: hidden', !isBirthdayMonth(at(2026, 8, 31, 23)))
ok('1 September 2026, first minute: showing', isBirthdayMonth(new Date(2026, 8, 1, 0, 0, 0)))
ok('4 September 2026, the day itself: showing', isBirthdayMonth(at(2026, 9, 4)))
ok('mid-month: showing', isBirthdayMonth(at(2026, 9, 17)))
ok('30 September 2026, last minute: showing', isBirthdayMonth(at(2026, 9, 30, 23)))
ok('1 October 2026, first minute: hidden', !isBirthdayMonth(new Date(2026, 9, 1, 0, 0, 0)))
ok('September 2027 does not bring it back', !isBirthdayMonth(at(2027, 9, 15)))
ok('September 2025 did not show it early', !isBirthdayMonth(at(2025, 9, 15)))

console.log('--- the quotes ---')

ok('there are quotes to show', BIRTHDAY_QUOTES.length > 0)
ok(
  'none is blank',
  BIRTHDAY_QUOTES.every((q) => q.trim().length > 0),
)
// They are used as React keys, so a duplicate would be a warning at best and
// a dropped line at worst.
ok('no duplicates', new Set(BIRTHDAY_QUOTES).size === BIRTHDAY_QUOTES.length)

console.log(failed === 0 ? '\nALL PASS' : `\n${failed} FAILURES`)
