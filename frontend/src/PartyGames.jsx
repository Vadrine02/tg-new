import { useEffect, useRef, useState } from 'react'
import confetti from 'canvas-confetti'
import { PlusButton, btn, card, gold, ghost, select, rnd, haptic, notify } from './MoreGames.jsx'

const WAYS = ['Без допомоги великого пальця', 'З заплющеними очима', 'Тримаючи келих обома руками', 'Не відриваючи погляду від сусіда праворуч',
  'Лівою рукою, якщо правша', 'Сказавши «магія» перед ковтком', 'Сидячи з рівною спиною, як король', 'Відставивши мізинець', 'Стоячи на одній нозі',
  'Спершу вклонившись столу', 'З серйозним обличчям дегустатора', 'Після компліменту сусіду', 'Зобразивши оленя рогами з пальців', 'Пошепки порахувавши до трьох', 'Цокнувшись із кожним за столом']
const SONGS = [['❄️🌲🎁', 'Jingle Bells / новорічна'], ['🏠😱🎄', 'Сам удома'], ['🚗🌃💔', 'Нічне місто / поп-хіт'], ['⛄👑❄️', 'Крижане серце'], ['🥂🕛✨', 'Щедрик / новорічна ніч'],
  ['🎄💔🎁', 'Last Christmas'], ['🎅🙅🫵', 'All I Want for Christmas Is You'], ['🦌🔴👃', 'Rudolph the Red-Nosed Reindeer'], ['🌨️🔥🕯️', 'Let It Snow'], ['🟢😠🎅', 'Грінч'],
  ['🚂❄️🎫', 'Полярний експрес'], ['🥜🩰🎄', 'Лускунчик'], ['💌✈️❤️', 'Реальна любов'], ['⚡🧙🏰', 'Гаррі Поттер'], ['🚢❤️🧊', 'Титанік'], ['🦁👑🌅', 'Король Лев'],
  ['🏴‍☠️⚓🏝️', 'Пірати Карибського моря'], ['🔴🌿🌼', 'Червона рута'], ['👩🎶🍼', 'Stefania'], ['🆕😊⭐', 'Нова радість стала'], ['🥂🆕📅', 'Happy New Year (ABBA)'], ['🦈👶🎵', 'Baby Shark']]

const red = btn + 'bg-red-600'
const Options = ({ members }) => members.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.name}</option>)

// вибір одного отримувача +1
function Give({ title, members, canEdit, onPlus }) {
  const [id, setId] = useState('')
  const [done, setDone] = useState(false)
  if (!canEdit) return null
  return (<>
    <select aria-label={title} className={select} value={id} disabled={done} onChange={(e) => setId(e.target.value)}>
      <option value="">{title}</option><Options members={members} />
    </select>
    <PlusButton key={id} id={Number(id)} canEdit onPlus={onPlus} label="+1" onDone={() => setDone(true)} />
  </>)
}

// коротка анімація перебору імен
function useRoulette(members) {
  const [person, setPerson] = useState(null)
  const [busy, setBusy] = useState(false)
  const timer = useRef()
  useEffect(() => () => clearInterval(timer.current), [])
  const spin = (done) => {
    const winner = rnd(members)
    let i = 0
    setBusy(true)
    timer.current = setInterval(() => {
      if (++i < 12) return setPerson(members[i % members.length])
      clearInterval(timer.current); setPerson(winner); setBusy(false); notify('success'); done?.()
    }, 90)
  }
  return { person, busy, spin }
}

function usePlayer(members) {
  const [id, setId] = useState(members[0]?.id)
  const player = members.find((m) => m.id === id) || members[0]
  const next = () => setId(members[(members.indexOf(player) + 1) % members.length]?.id)
  const picker = player && (
    <div className="flex gap-2">
      <select aria-label="Чий хід" className={select} value={player.id} onChange={(e) => setId(Number(e.target.value))}><Options members={members} /></select>
      <button className="shrink-0 rounded-xl border border-white/20 px-3" onClick={next}>Наступний гравець</button>
    </div>
  )
  return { player, next, picker }
}

export function Taste(props) {
  const { members } = props
  const r = useRoulette(members)
  const [result, setResult] = useState(null)
  const [n, setN] = useState(0)
  return (
    <div className={card}>
      <p>Заплющ очі, решта дають спробувати ложку закуски або ковток.</p>
      <p className="text-sm text-slate-400">Спершу спитайте про алергії.</p>
      {r.person && <p className="text-3xl font-extrabold">{r.person.emoji} {r.person.name}</p>}
      {r.person && !r.busy && (<>
        <button className={ghost} onClick={() => setResult('yes')}>✅ Вгадав (роздати +1)</button>
        <button className={ghost} onClick={() => setResult('no')}>❌ Не вгадав (+1 собі)</button>
        {result === 'yes' && <Give key={n} {...props} title="Кому віддати +1?" members={members.filter((m) => m.id !== r.person.id)} />}
        {result === 'no' && <PlusButton key={n} {...props} id={r.person.id} label="+1 дегустатору" />}
      </>)}
      <button className={gold} disabled={r.busy || !members.length} onClick={() => { setResult(null); setN(n + 1); r.spin() }}>Вибрати дегустатора</button>
    </div>
  )
}

export function Sapper(props) {
  const { player, next, picker } = usePlayer(props.members)
  const [field, setField] = useState(() => ({ n: 0, mine: Math.floor(Math.random() * 9), open: [], loser: null }))
  const fresh = () => { setField({ n: field.n + 1, mine: Math.floor(Math.random() * 9), open: [], loser: null }); if (field.loser) next() }
  if (!player) return <p className={card}>Додайте учасників за стіл.</p>
  function tap(i) {
    if (i === field.mine) {
      setField({ ...field, open: [...field.open, i], loser: player })
      notify('error'); confetti({ colors: ['#dc2626', '#fbbf24'], particleCount: 120, disableForReducedMotion: true })
    } else {
      setField({ ...field, open: [...field.open, i] }); haptic((h) => h.impactOccurred('light')); next()
    }
  }
  return (
    <div className={`${card} ${field.loser ? '!bg-red-900' : ''}`}>
      {!field.loser && picker}
      <div className="grid grid-cols-3 gap-2">
        {Array.from({ length: 9 }, (_, i) => (
          <button key={i} aria-label={`Клітинка ${i + 1}`} disabled={!!field.loser || field.open.includes(i)} onClick={() => tap(i)}
            className={`h-20 rounded-xl text-sm font-extrabold ${field.open.includes(i) ? (i === field.mine ? 'bg-red-600' : 'bg-emerald-800') : 'bg-white/10'}`}>
            {field.open.includes(i) ? (i === field.mine ? '💥 БУМ!' : 'Пронесло! ✅') : '🎁'}
          </button>
        ))}
      </div>
      {field.loser && <PlusButton key={field.n} {...props} id={field.loser.id} label={`+1 цьому учаснику (${field.loser.name})`} />}
      <button className={ghost} onClick={fresh}>Нове поле</button>
    </div>
  )
}

export function Stopwatch(props) {
  const { player, picker } = usePlayer(props.members)
  const [start, setStart] = useState(null)
  const [hidden, setHidden] = useState(false)
  const [now, setNow] = useState(0)
  const [result, setResult] = useState(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!start) return
    const t = setInterval(() => {
      const s = (performance.now() - start) / 1000
      setNow(s)
      if (s >= 1) { setHidden(true); clearInterval(t) }
    }, 50)
    return () => clearInterval(t)
  }, [start])
  if (!player) return <p className={card}>Додайте учасників за стіл.</p>
  function toggle() {
    if (!start) { setResult(null); setHidden(false); setNow(0); setStart(performance.now()); return }
    const time = Math.round((performance.now() - start) / 10) / 100
    const diff = Math.round((time - 5) * 100) / 100
    const hit = Math.abs(diff) <= 0.5
    setStart(null); setN(n + 1); setResult({ time, diff, hit, who: player })
    notify(hit ? 'success' : 'error')
  }
  return (
    <div className={card}>
      {!start && picker}
      {start && <p className="text-4xl font-extrabold tabular-nums">{hidden ? '?.??' : now.toFixed(2)} сек</p>}
      {result && (<div className={`rounded-xl p-3 ${result.hit ? 'bg-emerald-800' : 'bg-red-900'}`}>
        <p className="text-3xl font-extrabold">{result.time.toFixed(2)} сек</p>
        <p>{result.who.name}: {result.diff > 0 ? '+' : ''}{result.diff.toFixed(2)} сек. {result.hit ? 'Влучив!' : 'Мимо!'}</p>
      </div>)}
      {result && !result.hit && <PlusButton key={n} {...props} id={result.who.id} label="+1 цьому учаснику" />}
      <button className={gold} onClick={toggle}>{start ? 'Стоп' : 'Старт'}</button>
    </div>
  )
}

export function Melody(props) {
  const [round, setRound] = useState({ n: 0, i: Math.floor(Math.random() * SONGS.length) })
  const [left, setLeft] = useState(10)
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState(null)
  useEffect(() => {
    if (!left) return
    const t = setTimeout(() => { setLeft(left - 1); if (left <= 4) haptic((h) => h.selectionChanged()) }, 1000)
    return () => clearTimeout(t)
  }, [left])
  const next = () => {
    setRound({ n: round.n + 1, i: (round.i + 1 + Math.floor(Math.random() * (SONGS.length - 1))) % SONGS.length })
    setLeft(10); setOpen(false); setResult(null)
  }
  const [emoji, answer] = SONGS[round.i]
  return (
    <div className={card}>
      <p className="text-5xl">{emoji}</p>
      <p>{left ? `⏱️ ${left} с` : '⏰ Час вийшов!'}</p>
      {open ? <p className="text-xl font-extrabold text-amber-300">{answer}</p> : <button className={ghost} onClick={() => setOpen(true)}>Показати відповідь</button>}
      <button className={ghost} onClick={() => setResult('yes')}>✅ Вгадав (роздати +1)</button>
      <button className={ghost} onClick={() => setResult('no')}>❌ Не вгадав (+1)</button>
      {result && <Give key={`${round.n}${result}`} {...props} title={result === 'yes' ? 'Кому віддати +1?' : 'Хто програв?'} />}
      <button className={gold} onClick={next}>Наступна загадка</button>
    </div>
  )
}

export function NoHands(props) {
  const r = useRoulette(props.members)
  const [way, setWay] = useState('')
  const [n, setN] = useState(0)
  const clear = () => setWay('')
  return (
    <div className={card}>
      {r.person && <p className="text-3xl font-extrabold">{r.person.emoji} {r.person.name}</p>}
      {way && (<>
        <p className="text-xl text-amber-300">{way}</p>
        <button className={ghost} onClick={clear}>✅ Виконав</button>
        <PlusButton key={n} {...props} id={r.person.id} label="❌ Збився / засміявся (+1)" />
      </>)}
      <button className={gold} disabled={r.busy || !props.members.length} onClick={() => { clear(); setN(n + 1); r.spin(() => setWay(rnd(WAYS))) }}>Крутити</button>
    </div>
  )
}

export function Swap({ swap, setSwap, ...props }) {
  const { members } = props
  const [timed, setTimed] = useState(true)
  const [now, setNow] = useState(Date.now())
  const [n, setN] = useState(0)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  const left = swap?.endsAt ? Math.max(0, Math.ceil((swap.endsAt - now) / 1000)) : null
  function start() {
    const a = rnd(members)
    const b = rnd(members.filter((m) => m.id !== a.id))
    setNow(Date.now()); setSwap({ a: a.name, b: b.name, endsAt: timed ? Date.now() + 300000 : null }); notify('success')
  }
  if (members.length < 2) return <p className={card}>Для рокировки потрібно щонайменше двоє за столом.</p>
  return (
    <div className={card}>
      {swap ? (<>
        <p className="rounded-xl border border-amber-400 bg-emerald-900 p-4 text-2xl font-extrabold">{swap.a} ⇄ {swap.b}<br /><span className="text-base">тепер ви помінялись іменами на цей раунд!</span></p>
        {left !== null && <p>{left ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '⏰ Раунд завершено'}</p>}
        <button className={red} onClick={() => setN(n + 1)}>Хтось переплутав ім’я (+1)</button>
        {n > 0 && <Give key={n} {...props} title="Хто переплутав?" />}
        <button className={ghost} onClick={() => { setSwap(null); setN(0) }}>Зняти рокировку</button>
      </>) : (<>
        <label className="flex items-center justify-center gap-2"><input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} /> Таймер 5 хвилин</label>
        <button className={gold} onClick={start}>Запустити рокировку</button>
      </>)}
    </div>
  )
}
