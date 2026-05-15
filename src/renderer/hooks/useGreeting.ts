import { useEffect, useState } from 'react'

export function useGreeting(): string {
  const [greeting, setGreeting] = useState('你好')
  useEffect(() => {
    const compute = () => {
      const h = new Date().getHours()
      if (h < 6) return '熬夜呢'
      if (h < 11) return '早上好'
      if (h < 14) return '中午好'
      if (h < 18) return '下午好'
      return '晚上好'
    }
    setGreeting(compute())
    const timer = setInterval(() => setGreeting(compute()), 60_000)
    return () => clearInterval(timer)
  }, [])
  return greeting
}
