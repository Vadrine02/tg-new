import { useState } from 'react'

export const DRINKS = {
  vodka: { label: '🥃 Міцне', def: 50, presets: [30, 40, 50, 100] },
  wine: { label: '🍷 Вино', def: 150, presets: [100, 125, 150, 200] },
  beer: { label: '🍺 Пиво', def: 500, presets: [250, 330, 500] },
  cocktail: { label: '🍹 Коктейль', def: 100, presets: [100, 200, 300] },
  water: { label: '💧 Вода', def: 0, presets: [0, 200, 250, 500] },
}
export const DEFAULTS = Object.fromEntries(Object.entries(DRINKS).map(([k, d]) => [k, d.def]))
export const DEFAULT_ABV = { vodka: 40, wine: 12, beer: 5, cocktail: 14, water: 0 }
export const toMl = (v) => Math.min(1500, Math.max(0, Math.round(Number(v) || 0)))
const input = 'h-11 w-24 rounded-lg bg-[#0b192c] px-3'

export function Picker({ pick, setPick, ml }) {
  const chip = (on) => `rounded-lg px-3 py-2 ${on ? 'bg-amber-400 text-[#0b192c]' : 'bg-white/10'}`
  return (
    <section className="relative mt-4 space-y-2 rounded-2xl bg-[#10243d] p-3">
      <div className="flex flex-wrap gap-2">
        {Object.entries(DRINKS).map(([k, d]) => (
          <button key={k} aria-pressed={k === pick.drink} className={chip(k === pick.drink)} onClick={() => setPick({ drink: k, ml: null })}>{d.label}</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {DRINKS[pick.drink].presets.map((v) => (
          <button key={v} aria-pressed={v === ml} className={chip(v === ml)} onClick={() => setPick({ ...pick, ml: v })}>{v}</button>
        ))}
        <input type="number" inputMode="numeric" min="0" max="1500" aria-label="Об’єм, мл" className={input}
          value={pick.ml ?? ml} onChange={(e) => setPick({ ...pick, ml: e.target.value === '' ? null : toMl(e.target.value) })} /> мл
      </div>
    </section>
  )
}

export function Volumes({ volumes, abv, canEdit, onSave }) {
  const [draft, setDraft] = useState(null)
  const values = draft || { volumes, abv }
  const save = async (v) => {
    const clean = (o, max, round) => Object.fromEntries(Object.keys(DRINKS).map((k) => [k, round(Math.min(max, Math.max(0, Number(o[k]) || 0)))]))
    if (await onSave({ volumes: clean(v.volumes, 1500, Math.round), abv: clean(v.abv, 100, (x) => x) })) setDraft(null)
  }
  const field = (k, group, max, label) => (
    <input type="number" inputMode="decimal" min="0" max={max} step="any" disabled={!canEdit} aria-label={`${DRINKS[k].label}, ${label}`} className={input}
      value={values[group][k]} onChange={(e) => setDraft({ ...values, [group]: { ...values[group], [k]: e.target.value } })} />
  )
  return (
    <details className="relative mt-4 rounded-2xl bg-[#10243d] p-3">
      <summary className="cursor-pointer">⚙️ Базові мл і міцність</summary>
      <p className="mt-2 flex justify-end gap-2 text-sm text-slate-300"><span className="w-24">мл</span><span className="w-24">ABV %</span></p>
      {Object.entries(DRINKS).map(([k, d]) => (
        <div key={k} className="mt-2 flex items-center gap-2">
          <span className="flex-1">{d.label}</span>{field(k, 'volumes', 1500, 'мл')}{field(k, 'abv', 100, 'міцність %')}
        </div>
      ))}
      {canEdit && <div className="mt-3 grid grid-cols-2 gap-2">
        <button className="h-11 rounded-xl bg-red-600" onClick={() => save(values)}>Зберегти</button>
        <button className="h-11 rounded-xl bg-white/10" onClick={() => save({ volumes: DEFAULTS, abv: DEFAULT_ABV })}>Скинути дефолти</button>
      </div>}
    </details>
  )
}
