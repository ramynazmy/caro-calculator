/**
 * Caro's 40th, September 2026.
 *
 * The app is named and drawn after Caro, so for the whole of her birthday
 * month everyone who opens it gets a card at the top — organizer, guests
 * following a share link, everyone.
 *
 * Kept here rather than inside the component, and free of any React import,
 * for the same reason as `calc.ts` and `shares.ts`: the date window is the
 * only part with a decision in it, and a pure function can be tested. See the
 * `birthday` suite.
 *
 * It expires by itself. On 1 October 2026 the card stops rendering with no
 * code change and no redeploy — this is not dead code that someone forgot to
 * remove, it is a switch that has already been set.
 */

/** 1 September 2026, local time. */
const FIRST_DAY = new Date(2026, 8, 1)
/** 1 October 2026 — the first moment the card is gone. */
const AFTER_LAST_DAY = new Date(2026, 9, 1)

export function isBirthdayMonth(now: Date = new Date()): boolean {
  return now >= FIRST_DAY && now < AFTER_LAST_DAY
}

/**
 * Caro's own catchphrases, spelled the way she says them. **This is the one
 * place to edit them** — the card renders whatever is in this array.
 */
export const BIRTHDAY_QUOTES = [
  'نهارك طين',
  'ستك و تاج راسك',
  'انت نسيت نفسك؟',
  'اخرس',
  'بضهر ايدي على وشك',
] as const
