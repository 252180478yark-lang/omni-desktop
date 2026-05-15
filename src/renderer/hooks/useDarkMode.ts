import { useEffect, useState, useCallback } from 'react'

export function useDarkMode() {
  const [theme, setThemeState] = useState<'light' | 'dark' | 'system'>('system')
  const [resolved, setResolved] = useState<'light' | 'dark'>('light')

  useEffect(() => {
    window.api.getSettings().then((s) => setThemeState(s.theme))
  }, [])

  useEffect(() => {
    const compute = (): 'light' | 'dark' => {
      if (theme === 'dark') return 'dark'
      if (theme === 'light') return 'light'
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }
    setResolved(compute())
    if (theme !== 'system') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setResolved(compute())
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [theme])

  useEffect(() => {
    if (resolved === 'dark') document.documentElement.classList.add('dark')
    else document.documentElement.classList.remove('dark')
  }, [resolved])

  const setTheme = useCallback((t: 'light' | 'dark' | 'system') => {
    setThemeState(t)
    window.api.updateSettings({ theme: t })
  }, [])

  return { theme, resolved, setTheme }
}
