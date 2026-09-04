/**
 * The birthday card that sits above everything for the whole of September 2026.
 *
 * Two details worth knowing:
 *
 *   - It renders *outside* the `.app` shell, above the sticky app bar, so it
 *     is the first thing anyone sees and then scrolls politely out of the way.
 *   - The quotes are Caro's own words, so they are always Arabic and always
 *     right-to-left — even when the interface is in English. The rest of the
 *     app takes its direction from <html dir>, which is `ltr` in that case, so
 *     the list carries `dir="rtl"` itself rather than inheriting it.
 */
import { useI18n } from '../i18n'
import { isBirthdayMonth, BIRTHDAY_QUOTES } from '../lib/birthday'

export function BirthdayCard() {
  const { t } = useI18n()

  if (!isBirthdayMonth()) return null

  return (
    <aside className="bday" role="note" aria-label={t('birthday.title')}>
      <div className="bday__inner">
        <p className="bday__eyebrow">
          <span aria-hidden="true">🎉</span>
          {t('birthday.eyebrow')}
          <span aria-hidden="true">🎉</span>
        </p>

        <div className="bday__headline">
          <span className="bday__age" aria-hidden="true">
            40
          </span>
          <h2 className="bday__title">
            {t('birthday.title')} <span aria-hidden="true">🎂</span>
          </h2>
        </div>

        <p className="bday__subtitle">{t('birthday.subtitle')}</p>

        <p className="bday__quotesLabel">{t('birthday.quotesLabel')}</p>
        <ul className="bday__quotes" lang="ar" dir="rtl">
          {BIRTHDAY_QUOTES.map((quote) => (
            <li key={quote} className="bday__quote">
              {quote}
            </li>
          ))}
        </ul>
      </div>
    </aside>
  )
}
