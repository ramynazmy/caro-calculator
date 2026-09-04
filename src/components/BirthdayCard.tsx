/**
 * Caro's 40th — a popup that greets whoever opens the app, all September 2026.
 *
 * Three details worth knowing:
 *
 *   - It shows on **every** open, and dismissing it is deliberately not
 *     remembered. The point is the greeting, not a notification to be cleared;
 *     a fresh open is a fresh hello. (One line to change if that ever grates:
 *     seed `open` from storage instead of from the date.)
 *   - The quotes are Caro's own words, so they are always Arabic and always
 *     right-to-left, even when the interface is in English. The rest of the
 *     app takes its direction from <html dir>, which is `ltr` in that case, so
 *     the list carries `dir="rtl"` itself rather than inheriting it.
 *   - It is a real dialog, not a decorative div: Escape closes it, the backdrop
 *     closes it, focus lands on the close button, and the page behind is frozen
 *     while it is up. A modal you cannot dismiss from the keyboard is a trap.
 */
import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { GirlLogo } from './GirlLogo'
import { isBirthdayMonth, BIRTHDAY_QUOTES } from '../lib/birthday'

export function BirthdayCard() {
  const { t } = useI18n()
  const [open, setOpen] = useState(isBirthdayMonth)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return

    closeRef.current?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)

    // Freeze the page behind, so a scroll gesture over the backdrop does not
    // quietly move the bill around underneath.
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="bday"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bday-title"
      // Only a click on the backdrop itself — not one that bubbled up out of
      // the card — should dismiss.
      onClick={(event) => {
        if (event.target === event.currentTarget) setOpen(false)
      }}
    >
      <div className="bday__card">
        <button
          ref={closeRef}
          type="button"
          className="bday__close"
          aria-label={t('birthday.close')}
          onClick={() => setOpen(false)}
        >
          ✕
        </button>

        <p className="bday__ribbon" aria-hidden="true">
          🎉 🎈 🎂 🎈 🎉
        </p>

        {/* Her own mark, wearing the 40. */}
        <div className="bday__mark">
          <GirlLogo size={76} className="bday__logo" />
          <span className="bday__age" aria-hidden="true">
            40
          </span>
        </div>

        <p className="bday__eyebrow">{t('birthday.eyebrow')}</p>
        <h2 className="bday__title" id="bday-title">
          {t('birthday.title')}
        </h2>

        <ul className="bday__quotes" lang="ar" dir="rtl">
          {BIRTHDAY_QUOTES.map((quote) => (
            <li key={quote} className="bday__quote">
              {quote}
            </li>
          ))}
        </ul>

        <button
          type="button"
          className="btn btn--primary bday__cheer"
          onClick={() => setOpen(false)}
        >
          {t('birthday.cheer')}
        </button>
      </div>
    </div>
  )
}
