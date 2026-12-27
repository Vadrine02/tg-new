import { useEffect, useState } from 'react'
import { gold, ghost, haptic, notify } from './MoreGames.jsx'

const FLEET = [3, 2, 2, 1, 1, 1]
const shipAt = (start, len, vertical) => {
  const r = Math.floor(start / 6), c = start % 6
  if ((vertical ? r : c) + len > 6) return null
  return Array.from({ length: len }, (_, i) => start + i * (vertical ? 6 : 1))
}
const fits = (ship, ships) => ship && ships.flat().every((b) => ship.every((a) =>
  Math.abs(Math.floor(a / 6) - Math.floor(b / 6)) > 1 || Math.abs((a % 6) - (b % 6)) > 1))
function auto() {
  for (;;) {
    const ships = []
    for (const len of FLEET) {
      const options = []
      for (let i = 0; i < 36; i++) for (const v of [false, true]) {
        const s = shipAt(i, len, v)
        if (fits(s, ships)) options.push(s)
      }
      if (!options.length) break
      ships.push(options[Math.floor(Math.random() * options.length)])
    }
    if (ships.length === FLEET.length) return ships
  }
}

function Grid({ cell, small }) {
  return (
    <div className={`mx-auto grid grid-cols-6 gap-1 ${small ? 'w-40' : 'w-full'}`}>
      {Array.from({ length: 36 }, (_, i) => {
        const { color, text, click } = cell(i)
        return <button key={i} aria-label={`${'ABCDEF'[i % 6]}${Math.floor(i / 6) + 1} ${text}`} disabled={!click} onClick={click}
          className={`aspect-square rounded ${color} ${small ? 'text-xs' : 'text-xl'}`}>{text}</button>
      })}
    </div>
  )
}

export function Battleship({ over, net: { state, me, done, move } }) {
  const [ships, setShips] = useState([])
  const [vertical, setVertical] = useState(false)
  const last = state.last
  useEffect(() => {
    if (!last) return
    if (last.result === 'sunk') notify('error')
    else haptic((h) => h.impactOccurred(last.result === 'hit' ? 'medium' : 'light'))
  }, [last?.by, last?.cell])

  if (state.phase === 'setup' && !done) {
    if (state.ready[me]) return <p>Ваш флот готовий.</p>
    const len = FLEET[ships.length]
    return (<>
      <p>{len ? `Поставте ${len}-палубний: торкніться першої клітинки` : 'Усі кораблі на місці'}</p>
      <Grid cell={(i) => {
        const ship = len && shipAt(i, len, vertical)
        const taken = ships.flat().includes(i)
        return { color: taken ? 'bg-amber-400' : 'bg-white/10', text: '', click: fits(ship, ships) ? () => setShips([...ships, ship]) : null }
      }} />
      <div className="grid grid-cols-3 gap-2 text-sm">
        <button className={ghost} onClick={() => setVertical(!vertical)}>{vertical ? '↕ Вертикально' : '↔ Горизонтально'}</button>
        <button className={ghost} onClick={() => setShips(auto())}>Авто</button>
        <button className={ghost} onClick={() => setShips([])}>Очистити</button>
      </div>
      <button className={gold} disabled={!!len} onClick={() => move({ action: 'place_ships', ships })}>Готово</button>
    </>)
  }
  if (!state.my_ships?.length) return null
  const mine = state.my_ships.flat(), sunk = state.sunk_ships.flat()
  return (<>
    <p className="text-sm">Ваш флот</p>
    <Grid small cell={(i) => {
      const shot = state.incoming.includes(i), ship = mine.includes(i)
      return { color: ship ? (shot ? 'bg-red-600' : 'bg-amber-400') : 'bg-white/10', text: shot ? (ship ? '✕' : '•') : '' }
    }} />
    <p className="text-sm">Радар суперника</p>
    <Grid cell={(i) => {
      const fired = state.shots_fired.includes(i), hit = state.hits.includes(i)
      return { color: sunk.includes(i) ? 'bg-red-900' : hit ? 'bg-red-600' : 'bg-emerald-900', text: sunk.includes(i) ? '☠' : hit ? '✕' : fired ? '•' : '',
        click: !over && !done && !fired ? () => move({ action: 'fire', row: Math.floor(i / 6), col: i % 6 }) : null }
    }} />
    {last && <p aria-live="polite">{last.by === me ? 'Ваш постріл' : 'Постріл суперника'}: {{ miss: 'промах', hit: 'влучання!', sunk: 'потоплено!' }[last.result]}</p>}
  </>)
}
