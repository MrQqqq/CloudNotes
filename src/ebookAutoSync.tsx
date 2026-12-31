import { useEffect, useRef, useState } from 'react'
import {
  setShelfAutoSyncEnabled,
  shelfAutoSyncEnabled,
  syncShelf,
} from './ebookAutoSync.ts'

export type ShelfSyncStatus = {
  enabled: boolean
  label: string
  busy: boolean
  setEnabled: (value: boolean) => void
}

export function useShelfAutoSync(space: string, active: boolean, refresh: () => void): ShelfSyncStatus {
  const [enabled, setEnabled] = useState(shelfAutoSyncEnabled)
  const [label, setLabel] = useState(enabled ? '书架待同步' : '已关闭自动同步')
  const [busy, setBusy] = useState(false)
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh
  useEffect(() => {
    if (space === 'guest' || !enabled || !active) return
    let live = true
    async function run() {
      if (!navigator.onLine) {
        if (live) setLabel('离线，联网后继续同步书架')
        return
      }
      setBusy(true)
      setLabel('正在同步书架')
      try {
        const result = await syncShelf(space)
        if (!live) return
        refreshRef.current()
        setLabel(result.downloaded ? '已同步书架，新下载 ' + result.downloaded + ' 本' : '书架已同步')
      } catch (error) {
        if (live) setLabel((error as Error).message || '书架同步稍后重试')
      } finally {
        if (live) setBusy(false)
      }
    }
    void run()
    const timer = window.setInterval(() => void run(), 45000)
    const online = () => void run()
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', online)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('online', online)
      document.removeEventListener('visibilitychange', online)
    }
  }, [space, enabled, active])
  return {
    enabled,
    label,
    busy,
    setEnabled(value) {
      setShelfAutoSyncEnabled(value)
      setEnabled(value)
      setLabel(value ? '书架待同步' : '已关闭自动同步')
    },
  }
}

export function ShelfSyncBar({ status }: { space: string; status: ShelfSyncStatus }) {
  return (
    <p className="shelf-sync" role="status">
      <span>{status.busy ? '正在同步书架…' : status.label}</span>
      <label>
        <input
          type="checkbox"
          checked={status.enabled}
          onChange={(e) => status.setEnabled(e.target.checked)}
        />
        登录后自动同步私人书库
      </label>
    </p>
  )
}
