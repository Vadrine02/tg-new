import { useEffect, useState } from 'react'
import WebApp from '@twa-dev/sdk'
import confetti from 'canvas-confetti'
import { X } from 'lucide-react'
import { Backwards, HiLo, Photo } from './MoreGames.jsx'
import { Melody, NoHands, Sapper, Stopwatch, Swap, Taste } from './PartyGames.jsx'
import DuelTab, { Online } from './Online.jsx'
import { Myth } from './Trivia.jsx'
import { Coin, Party, Safe } from './Extra.jsx'

const WORDS = ['Олів’є', 'Ялинка', 'Салют', 'Мандарини', 'Вогник', 'Шампанське', 'Куранти', 'Сніговик']
const QUESTIONS = ['Хто першим засне?', 'Чи впаде келих?', 'Чи буде салют за вікном?', 'Хто першим напише колишнім?', 'Чи доживе олів’є до ранку?']
const BETS = QUESTIONS.slice(0, 3).map((q, i) => ({ q, type: i ? 'yesno' : 'names', picks: {}, answer: '', penalized: [], given: 0 }))
const ROUND = 120
const haptic = (fn) => { try { fn(WebApp.HapticFeedback) } catch {} }
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {} } catch { return {} } }
const btn = 'h-12 w-full rounded-xl px-3 font-extrabold disabled:opacity-40 '
const gold = btn + 'bg-amber-400 text-[#0b192c]'
const red = btn + 'bg-red-600'
const ghost = btn + 'border border-white/20'
const card = 'space-y-3 rounded-2xl bg-[#10243d] p-4'
const field = 'h-11 min-w-0 rounded-lg bg-[#0b192c] px-2'

function Spy({ round, set, members, canEdit, onPlus, onToast }) {
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const left = round?.endsAt ? Math.max(0, Math.ceil((round.endsAt - now) / 1000)) : round?.left ?? ROUND
  const patch = (p) => set({ ...round, ...p })

  useEffect(() => {
    if (!round?.endsAt) return
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [round?.endsAt])
  useEffect(() => {
    if (!round?.endsAt) return
    if (left === 0) haptic((h) => h.notificationOccurred('warning'))
    else if (left <= 10) haptic((h) => h.impactOccurred('light'))
  }, [left])

  function start() {
    const people = [...members].sort((a, b) => a.id - b.id).map(({ id, name, emoji }) => ({ id, name, emoji }))
    setShown(false)
    set({ people, spy: people[Math.floor(Math.random() * people.length)].id,
      word: WORDS[Math.floor(Math.random() * WORDS.length)], index: 0, phase: 'deal', left: ROUND, endsAt: null })
  }

  if (!round) return (
    <div className={card}>
      <p>Один за столом не знає слова. Вирахуйте його за 2 хвилини.</p>
      {members.length < 3 && <p className="text-amber-300">Потрібно щонайменше 3 людини за столом.</p>}
      <button className={gold} disabled={members.length < 3} onClick={start}>Почати раунд</button>
    </div>
  )

  const person = round.people[round.index]
  const spy = round.people.find((p) => p.id === round.spy)
  const toggle = () => {
    setNow(Date.now())
    patch(round.endsAt ? { endsAt: null, left } : { endsAt: Date.now() + left * 1000 })
  }
  const end = (phase) => patch({ phase, endsAt: null, left })

  return (
    <div className={card + ' text-center'}>
      {round.phase === 'deal' && (<>
        <p className="text-slate-300">Передайте телефон:</p>
        <p className="text-2xl font-extrabold">{person.emoji} {person.name}</p>
        {shown ? (<>
          <p className="py-4 text-2xl text-amber-300">
            {person.id === round.spy ? '🕵️ Ви шпигун / тверезий агент. Слова ви не знаєте!' : `🥂 Свій за столом. Слово: ${round.word}`}
          </p>
          <button className={red} onClick={() => {
            setShown(false)
            patch(round.index + 1 < round.people.length ? { index: round.index + 1 } : { phase: 'play' })
          }}>Приховати й передати далі</button>
        </>) : <button className={gold} onClick={() => setShown(true)}>Показати мою роль</button>}
      </>)}
      {round.phase === 'play' && (<>
        <p className="text-6xl font-extrabold tabular-nums">{String(Math.floor(left / 60)).padStart(2, '0')}:{String(left % 60).padStart(2, '0')}</p>
        <button className={ghost} disabled={!left} onClick={toggle}>{round.endsAt ? 'Пауза' : 'Старт'}</button>
        <button className={gold} onClick={() => end('caught')}>✅ Вирахували</button>
        <button className={ghost} onClick={() => { end('missed'); confetti({ disableForReducedMotion: true }) }}>🥂 Не вгадали</button>
      </>)}
      {round.phase === 'caught' && !round.suspect && (<>
        <p>Кого підозрюєте?</p>
        {round.people.map((p) => <button key={p.id} className={ghost} onClick={() => patch({ suspect: p.id })}>{p.emoji} {p.name}</button>)}
      </>)}
      {(round.phase === 'missed' || round.suspect) && (<>
        <p className="text-xl text-amber-300">Шпигуном був {spy.emoji} {spy.name}. Слово: {round.word}</p>
        {round.suspect && <p>{round.suspect === round.spy ? 'Ви вгадали! 🎉' : 'Підозрювали не того 🙈'}</p>}
        {canEdit && (round.suspect ? (
          <button className={red} disabled={busy || round.paid || !members.some((m) => m.id === round.suspect)}
            onClick={async () => { setBusy(true); if (await onPlus(round.suspect)) patch({ paid: true }); setBusy(false) }}>
            {round.paid ? 'Додано ✓' : '+1 підозрюваному'}
          </button>
        ) : (
          <button className={red} disabled={round.paid} onClick={() => { patch({ paid: true }); onToast() }}>Тост! (+1 всім)</button>
        ))}
      </>)}
      <button className="p-2 text-sm text-slate-400" onClick={() => set(null)}>Новий раунд</button>
    </div>
  )
}

function Bets({ bets, setBets, members, canEdit, onPlus }) {
  const [results, setResults] = useState(false)
  const [giving, setGiving] = useState(null)
  const [busy, setBusy] = useState(false)
  const patch = (i, p) => setBets((all) => all.map((b, j) => (j === i ? { ...b, ...p(b) } : b)))

  async function penalize(i, ids) {
    setBusy(true)
    for (const id of ids) {
      if (!(await onPlus(id))) break
      patch(i, (b) => ({ penalized: [...b.penalized, id] }))
    }
    setBusy(false)
  }

  async function give(id) {
    setBusy(true)
    if (await onPlus(id)) patch(giving, (b) => ({ given: b.given + 1 }))
    setBusy(false)
  }

  return (
    <div className="space-y-3">
      {bets.map((b, i) => {
        const options = b.type === 'yesno' ? [['Так', 'Так'], ['Ні', 'Ні']] : members.map((m) => [`m${m.id}`, m.name])
        const locked = b.penalized.length > 0 || b.given > 0
        const voted = members.filter((m) => b.picks[m.id])
        const winners = b.answer ? voted.filter((m) => b.picks[m.id] === b.answer) : []
        const losers = b.answer ? voted.filter((m) => b.picks[m.id] !== b.answer) : []
        const due = losers.map((m) => m.id).filter((id) => !b.penalized.includes(id))
        const choices = options.map(([v, label]) => <option key={v} value={v}>{label}</option>)
        return (
          <div key={i} className={card}>
            <input aria-label={`Ставка ${i + 1}`} value={b.q} maxLength={60} disabled={results} className={field + ' w-full font-extrabold'}
              onChange={(e) => patch(i, () => ({ q: e.target.value }))} />
            {!results && (
              <div className="flex gap-2">
                <select aria-label="Готові варіанти" value="" className={field + ' flex-1'} onChange={(e) => patch(i, () => ({ q: e.target.value }))}>
                  <option value="" disabled>Готові варіанти</option>
                  {QUESTIONS.map((q) => <option key={q}>{q}</option>)}
                </select>
                <select aria-label="Тип відповіді" value={b.type} className={field}
                  onChange={(e) => patch(i, () => ({ type: e.target.value, picks: {}, answer: '' }))}>
                  <option value="names">Імена</option>
                  <option value="yesno">Так / Ні</option>
                </select>
              </div>
            )}
            {members.map((m) => {
              const hit = results && b.answer && b.picks[m.id]
              const won = b.picks[m.id] === b.answer
              return (
                <label key={m.id} className={`flex items-center gap-2 rounded-lg px-2 ${hit ? (won ? 'bg-emerald-800' : 'bg-red-900') : ''}`}>
                  <span className="min-w-0 flex-1 truncate">{m.emoji} {m.name} {hit && (won ? '✅' : '❌')}</span>
                  <select value={b.picks[m.id] || ''} disabled={results} className={field + ' w-32'}
                    onChange={(e) => patch(i, (x) => ({ picks: { ...x.picks, [m.id]: e.target.value } }))}>
                    <option value="">—</option>{choices}
                  </select>
                </label>
              )
            })}
            {results && (<>
              <select aria-label="Правильний результат" value={b.answer} disabled={locked} className={field + ' w-full border border-amber-400'}
                onChange={(e) => patch(i, () => ({ answer: e.target.value }))}>
                <option value="">Правильний результат…</option>{choices}
              </select>
              {canEdit && b.answer && (<>
                <button className={red} disabled={busy || !due.length} onClick={() => penalize(i, due)}>+1 тим, хто промазав ({due.length})</button>
                <button className={ghost} disabled={busy || b.given >= winners.length} onClick={() => setGiving(giving === i ? null : i)}>
                  Дати +1 (залишилось {Math.max(0, winners.length - b.given)})
                </button>
                {giving === i && b.given < winners.length && members.map((m) => (
                  <button key={m.id} className={ghost} disabled={busy} onClick={() => give(m.id)}>+1 → {m.emoji} {m.name}</button>
                ))}
              </>)}
            </>)}
          </div>
        )
      })}
      <button className={gold} onClick={() => setResults(!results)}>{results ? '← До прогнозів' : '🕛 Підбити підсумки'}</button>
      <button className={ghost} onClick={() => { setBets(BETS); setResults(false); setGiving(null) }}>Нові ставки</button>
    </div>
  )
}

const GAMES = {
  duel: [['ttt', '❌', 'Хрестики'], ['checkers', '⚪', 'Шашки'], ['chess', '♟️', 'Шахи'], ['rps', '✊', 'КНП'], ['revolver', '🔫', 'Револьвер'], ['math', '🧮', 'Рахунок'], ['battleship', '🚢', 'Морський бій'], ['estimate_duel', '🎯', 'Оцінки'], ['hot_potato', '🧨', 'Картопля'], ['click_duel', '⚡', 'Клік-дуель'], ['jenga_tower', '🧱', 'Вежа'], ['fast_sort', '🔢', 'Сортування']],
  table: [['spy', '🕵️', 'Шпигун'], ['bets', '🕛', 'Ставки'], ['bunker', '🛖', 'Бункер'], ['vote', '🗳️', 'Хто з нас'], ['myth', '🕵️', 'Фейк/правда'], ['words', '🗣️', 'Навпаки'], ['photo', '📸', 'Фото'], ['taste', '👅', 'Дегустація'], ['swap', '🔄', 'Рокировка']],
  quick: [['hilo', '🎲', 'Більше/Менше'], ['sapper', '💣', 'Сапер'], ['stop', '⏱️', '5.00 сек'], ['melody', '🎶', 'Емодзі'], ['hands', '🤝', 'Без рук'], ['safe', '🔐', 'Сейф'], ['coin', '🪙', 'Монета']],
}

export default function Games({ storageKey, onClose, ...props }) {
  const [tab, setTab] = useState('spy')
  const [group, setGroup] = useState('table')
  const [swap, setSwap] = useState(null)
  const [data, setData] = useState(() => ({ round: null, bets: BETS, ...read(storageKey) }))
  useEffect(() => { try { localStorage.setItem(storageKey, JSON.stringify(data)) } catch {} }, [data])
  const set = (key, value) => setData((d) => ({ ...d, [key]: typeof value === 'function' ? value(d[key]) : value }))

  return (
    <div role="dialog" aria-modal="true" aria-label="Ігри" className="fixed inset-0 z-20 overflow-y-auto bg-[#0b192c] p-4">
      <div className="mx-auto max-w-md space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-2xl font-extrabold text-amber-400">🎲 Ігри</h2>
          <button aria-label="Закрити" onClick={onClose} className="p-3"><X /></button>
        </div>
        {props.canEdit && <p className="text-sm text-slate-300">Нараховується: {props.drinkLabel}</p>}
        <div className="grid grid-cols-3 gap-2">
          {[['duel', 'Дуелі (2 тел.)'], ['table', 'Для столу'], ['quick', 'Швидкі']].map(([key, label]) => (
            <button key={key} aria-pressed={group === key} className={group === key ? gold : ghost}
              onClick={() => { setGroup(key); setTab(GAMES[key][0][0]) }}>{label}</button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          {GAMES[group].map(([key, icon, label]) => (
            <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}
              className={`rounded-xl p-2 text-xs ${tab === key ? 'bg-red-600' : 'bg-[#10243d]'}`}><span className="block text-2xl">{icon}</span>{label}</button>
          ))}
        </div>
        {swap && tab !== 'swap' && <p className="text-center text-amber-300">🔄 {swap.a} ⇄ {swap.b}</p>}
        {GAMES.duel.slice(0, 3).map(([key]) => <div key={key} hidden={tab !== key}><DuelTab {...props} type={key} active={tab === key} /></div>)}
        {['rps', 'revolver', 'math', 'battleship', 'estimate_duel', 'hot_potato', 'click_duel', 'jenga_tower', 'fast_sort'].includes(tab) && <Online key={tab} {...props} type={tab} active />}
        {['vote', 'bunker'].includes(tab) && <Party key={tab} {...props} kind={tab} />}
        {tab === 'myth' && <Myth {...props} />}
        {tab === 'safe' && <Safe {...props} />}
        {tab === 'coin' && <Coin {...props} />}
        {tab === 'taste' && <Taste {...props} />}
        {tab === 'sapper' && <Sapper {...props} />}
        {tab === 'stop' && <Stopwatch {...props} />}
        {tab === 'melody' && <Melody {...props} />}
        {tab === 'hands' && <NoHands {...props} />}
        {tab === 'swap' && <Swap {...props} swap={swap} setSwap={setSwap} />}
        {tab === 'spy' && <Spy {...props} round={data.round} set={(v) => set('round', v)} />}
        {tab === 'bets' && <Bets {...props} bets={data.bets} setBets={(v) => set('bets', v)} />}
        {tab === 'words' && <Backwards {...props} />}
        {tab === 'photo' && <Photo {...props} />}
        {tab === 'hilo' && <HiLo {...props} />}
      </div>
    </div>
  )
}
