import type { KeyboardEvent } from 'react'

/** APG radiogroup keyboard: roving tabindex is set on each radio;
 *  arrows move+select (direction-aware for RTL), Home/End jump. */
export function radioGroupKeyDown(e: KeyboardEvent<HTMLDivElement>) {
  const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End']
  if (!keys.includes(e.key)) return
  const radios = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not([disabled])'))
  const idx = radios.indexOf(document.activeElement as HTMLButtonElement)
  if (idx < 0 || radios.length === 0) return
  e.preventDefault()
  const rtl = document.documentElement.dir === 'rtl'
  let next = idx
  if (e.key === 'Home') next = 0
  else if (e.key === 'End') next = radios.length - 1
  else {
    const forward = e.key === 'ArrowDown' || (e.key === (rtl ? 'ArrowLeft' : 'ArrowRight'))
    next = (idx + (forward ? 1 : -1) + radios.length) % radios.length
  }
  radios[next].focus()
  radios[next].click()
}
