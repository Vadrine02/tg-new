import { useEffect, useState } from 'react'
import WebApp from '@twa-dev/sdk'
import { card, gold, ghost, select, notify } from './MoreGames.jsx'
import { Duel, TicTacToe, Checkers, ChessGame } from './Duels.jsx'
import { Rps, Revolver, MathRace } from './Extra.jsx'
import { Battleship } from './Battleship.jsx'
import { Estimate, Potato } from './Trivia.jsx'
import { ClickDuel, Jenga, FastSort } from './Arcade.jsx'

const BOARDS = { tictactoe: TicTacToe, checkers: Checkers, chess: ChessGame, rps: Rps, revolver: Revolver, math: MathRace, battleship: Battleship, estimate_duel: Estimate, hot_potato: Potato, click_duel: ClickDuel, jenga_tower: Jenga, fast_sort: FastSort }
const KIND = { ttt: 'tictactoe', checkers: 'checkers', chess: 'chess', rps: 'rps', revolver: 'revolver', math: 'math', battleship: 'battleship', estimate_duel: 'estimate_duel', hot_potato: 'hot_potato', click_duel: 'click_duel', jenga_tower: 'jenga_tower', fast_sort: 'fast_sort' }

export function Online({ type, members, canEdit, active, net: { api, tableId, userId, drink } }) {
  const kind = KIND[type]
  const base = `tables/${tableId}/games`
  const [game, setGame] = useState(null)
  const [list, setList] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [loser, setLoser] = useState('')
  const [paid, setPaid] = useState(false)
  const done = game?.status === 'finished'
  // старіша відповідь не перезаписує новішу
  const put = (g) => setGame((old) => (old && old.id === g.id && old.version > g.version ? old : g))

  useEffect(() => {
    if (!active || done) return
    let alive = true
    const load = () => api(game ? `${base}/${game.id}` : base)
      .then((d) => { if (!alive) return; setError(''); game ? put(d) : setList(d.filter((g) => g.game_type === kind)) })
      .catch((e) => alive && setError(e.message))
    load()
    const timer = setInterval(load, 1500)
    return () => { alive = false; clearInterval(timer) }
  }, [active, game?.id, done])

  const mine = game?.status === 'active' && (['rps', 'math', 'estimate_duel', 'click_duel', 'fast_sort'].includes(kind) || game.turn_user_id === userId)
  useEffect(() => { if (mine) notify('success') }, [mine])

  async function post(path, body) {
    setBusy(true)
    setError('')
    try { return await api(path, 'POST', body) }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  const open = async (path, body) => {
    const g = await post(path, body)
    if (g) { setGame(g); setLoser(''); setPaid(false) }
  }
  const act = async (path, body) => { const g = await post(`${base}/${game.id}/${path}`, body); if (g) put(g) }

  if (!game) return (
    <div className={card}>
      <button className={gold} disabled={busy} onClick={() => open(base, { game_type: kind })}>Створити матч</button>
      {list.map((g) => {
        const own = [g.player1_id, g.player2_id].includes(userId)
        return (
          <button key={g.id} className={ghost} disabled={busy || (!own && g.status !== 'waiting')}
            onClick={() => (own ? setGame(g) : open(`${base}/${g.id}/join`))}>
            #{g.id} {g.names[0]}{g.player2_id ? ` – ${g.names[1]}` : ''} · {own ? 'Відкрити' : g.status === 'waiting' ? 'Приєднатися' : 'Йде гра'}
          </button>
        )
      })}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </div>
  )

  const Game = BOARDS[kind]
  const lost = done && game.winner_id ? game.names[game.winner_id === game.player1_id ? 1 : 0] : null
  const chosen = loser || members.find((m) => m.name === lost)?.id || ''
  return (
    <div className={card}>
      <p className="rounded-xl bg-white/10 p-2 font-extrabold">
        {done ? (game.winner_id ? `🏆 Переміг(ла) ${game.names[game.winner_id === game.player1_id ? 0 : 1]}` : 'Гру завершено без переможця')
          : game.state.phase === 'setup' ? (!game.state.ready[game.player1_id === userId ? 0 : 1] ? 'Розставте кораблі' : game.status === 'waiting' ? 'Очікуємо суперника…' : 'Очікуємо розстановку суперника…')
          : game.status === 'waiting' ? 'Очікуємо суперника…' : mine ? 'Твій хід!' : 'Хід суперника…'}
      </p>
      <Game key={game.id} names={game.names} over={!mine || busy} active={false} onEnd={() => {}}
        net={{ api, path: `${base}/${game.id}`, put, state: game.state, move: (body) => act('move', { ...body, expected_version: game.version }), me: game.player1_id === userId ? 0 : 1, done, play: (choice) => act('play', { choice, expected_version: game.version }), send: (state, extra) => act('move', { state, expected_version: game.version, ...extra }) }} />
      {error && <p role="alert" className="text-red-300">{error}</p>}
      {!done && <button className={ghost} disabled={busy}
        onClick={() => (WebApp.initData && WebApp.isVersionAtLeast('6.2') ? WebApp.showConfirm(game.player2_id ? 'Здатися?' : 'Скасувати матч?', (ok) => ok && act('resign')) : window.confirm('Підтвердити?') && act('resign'))}>{game.player2_id ? '🏳️ Здатися' : 'Скасувати матч'}</button>}
      {lost && canEdit && (<>
        <select aria-label="Кому +1" className={select} value={chosen} onChange={(e) => setLoser(e.target.value)}>
          <option value="">Хто за столом переможений?</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.emoji} {m.name}</option>)}
        </select>
        <button className={gold} disabled={busy || !chosen || paid || game.awarded}
          onClick={async () => (await post(`${base}/${game.id}/award`, { member_id: Number(chosen), ...drink })) && setPaid(true)}>
          {paid || game.awarded ? 'Додано ✓' : kind === 'hot_potato' ? '+1 тому, у кого вибухнуло' : '+1 переможеному'}
        </button>
      </>)}
      {done && game.player2_id && <button className={gold} disabled={busy} onClick={() => open(`${base}/${game.id}/rematch`)}>Реванш</button>}
      <button className={ghost} onClick={() => setGame(null)}>← До списку матчів</button>
    </div>
  )
}

export default function DuelTab({ net, ...props }) {
  const [online, setOnline] = useState(false)
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 text-sm">
        {[[false, 'На одному телефоні'], [true, 'Онлайн (2 телефони)']].map(([v, label]) => (
          <button key={label} aria-pressed={online === v} className={online === v ? gold : ghost} onClick={() => setOnline(v)}>{label}</button>
        ))}
      </div>
      <div hidden={online}><Duel {...props} active={props.active && !online} /></div>
      <div hidden={!online}><Online {...props} net={net} active={props.active && online} /></div>
    </div>
  )
}
