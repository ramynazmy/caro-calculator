import { useState } from 'react'
import { useI18n } from './i18n'
import { useBill } from './state/BillContext'
import { useRoute } from './router'
import { BillEntry } from './screens/BillEntry'
import { Participants } from './screens/Participants'
import { Assign } from './screens/Assign'
import { Summary } from './screens/Summary'
import { ParticipantClaim } from './screens/ParticipantClaim'
import { Help } from './screens/Help'
import { totalHeadcount } from './lib/calc'
import { GirlLogo } from './components/GirlLogo'
import { InstallButton } from './components/InstallButton'
import { BirthdayCard } from './components/BirthdayCard'

type Tab = 'bill' | 'people' | 'assign' | 'summary'

export default function App() {
  const route = useRoute()

  // A shared link opens a completely separate screen with its own state — a
  // participant must never see or touch the organizer's local bill.
  const screen =
    route.name === 'claim' ? (
      <ParticipantClaim billId={route.billId} />
    ) : route.name === 'help' ? (
      <Help />
    ) : (
      <OrganizerApp />
    )

  // Above every destination, not inside one: whoever opens the app, and
  // however they got here, they get the birthday popup first. It takes itself
  // down at the end of the month.
  return (
    <>
      <BirthdayCard />
      {screen}
    </>
  )
}

function OrganizerApp() {
  const { t, toggleLang } = useI18n()
  const { bill } = useBill()
  // People first: the Bill tab's "split between these people" option is
  // unusable until participants exist, so asking for them first avoids a
  // dead end.
  const [tab, setTab] = useState<Tab>('people')

  const headcount = totalHeadcount(bill)
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: 'people', label: t('nav.people'), count: headcount },
    { id: 'bill', label: t('nav.bill'), count: bill.items.length },
    { id: 'assign', label: t('nav.assign') },
    { id: 'summary', label: t('nav.summary') },
  ]

  return (
    <div className="app">
      <header className="appbar">
        <GirlLogo className="appbar__logo" />
        <div className="appbar__titles">
          <h1 className="appbar__title">{t('app.title')}</h1>
          <p className="appbar__tagline">{t('app.tagline')}</p>
        </div>
        <InstallButton />
        <a className="btn btn--ghost btn--small" href="#/help" aria-label={t('help.title')}>
          ?
        </a>
        <button type="button" className="btn btn--ghost btn--small" onClick={toggleLang}>
          {t('lang.switch')}
        </button>
      </header>

      <nav className="tabs" aria-label={t('app.title')}>
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tabs__btn ${tab === item.id ? 'is-active' : ''}`}
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => setTab(item.id)}
          >
            {item.label}
            {item.count ? <span className="tabs__count">{item.count}</span> : null}
          </button>
        ))}
      </nav>

      <main className="main">
        {tab === 'bill' && <BillEntry />}
        {tab === 'people' && <Participants />}
        {tab === 'assign' && <Assign />}
        {tab === 'summary' && <Summary />}
      </main>
    </div>
  )
}
