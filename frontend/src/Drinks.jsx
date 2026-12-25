import { useState } from 'react'

export const DRINKS = {
  vodka: { label: '🥃 Міцне', def: 50, presets: [30, 40, 50, 100] },
  wine: { label: '🍷 Вино', def: 150, presets: [100, 125, 150, 200] },
  beer: { label: '🍺 Пиво', def: 500, presets: [250, 330, 500] },
  cocktail: { label: '🍹 Коктейль', def: 100, presets: [100, 200, 300] },
  water: { label: '💧 Вода', def: 0, presets: [0, 200, 250, 500] },
}
export const DEFAULTS = Object.fromEntries(Object.entries(DRINKS).map(([k, d]) => [k, d.def]))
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

export function Volumes({ volumes, onSave }) {
  const [draft, setDraft] = useState(null)
  const values = draft || volumes
  const save = async (v) => {
    const clean = Object.fromEntries(Object.keys(DRINKS).map((k) => [k, toMl(v[k])]))
    if (await onSave(clean)) setDraft(null)
  }
  return (
    <details className="relative mt-4 rounded-2xl bg-[#10243d] p-3">
      <summary className="cursor-pointer">⚙️ Базові мл столу</summary>
      {Object.entries(DRINKS).map(([k, d]) => (
        <label key={k} className="mt-2 flex items-center justify-between">
          {d.label}
          <input type="number" inputMode="numeric" min="0" max="1500" className={input} value={values[k]}
            onChange={(e) => setDraft({ ...values, [k]: e.target.value })} />
        </label>
      ))}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button className="h-11 rounded-xl bg-red-600" onClick={() => save(values)}>Зберегти</button>
        <button className="h-11 rounded-xl bg-white/10" onClick={() => save(DEFAULTS)}>Скинути дефолти</button>
      </div>
    </details>
  )
}
