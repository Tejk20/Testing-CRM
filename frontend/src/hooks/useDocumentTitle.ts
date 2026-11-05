import { useEffect } from 'react'
import { env } from '@/config/env.ts'

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · ${env.appName}`
  }, [title])
}
