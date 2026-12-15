import { useCallback, useEffect, useState } from 'react'

type Choice = 'system' | 'light' | 'dark'
const KEY = 'theme'

const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches

/** Light/dark mode that follows the system until the visitor picks one. */
export function useTheme() {
  const [choice, setChoice] = useState<Choice>(() => (localStorage.getItem(KEY) as Choice) || 'system')
  const [sysDark, setSysDark] = useState(systemDark)

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => setSysDark(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])

  const theme: 'light' | 'dark' = choice === 'system' ? (sysDark ? 'dark' : 'light') : choice

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark')
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0c0a09' : '#f5f5f4')
  }, [theme])

  const toggle = useCallback(() => {
    const next = theme === 'dark' ? 'light' : 'dark'
    // Going back to what the system wants clears the override.
    const value: Choice = (next === 'dark') === systemDark() ? 'system' : next
    if (value === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, value)
    setChoice(value)
  }, [theme])

  return { theme, toggle }
}
