import { Download, Upload } from 'lucide-react'
import { chooseFile, download } from './files'
import { blank, notify, put, uid, iso, type Item } from './data'
import { eventsToTasks, exportPlansIcs, importPlansIcs } from './icsCalendar'

export function PlanCalendarBar({ items }: { items: Item[] }) {
  async function exportIcs() {
    const text = exportPlansIcs(items)
    download('CloudNotes计划-' + iso() + '.ics', text, 'text/calendar;charset=utf-8')
    notify('已导出日历文件')
  }
  async function importIcs() {
    try {
      const file = await chooseFile('.ics,text/calendar')
      const events = importPlansIcs(await file.text())
      if (!events.length) throw Error('这个日历文件里没有可导入的事项')
      for (const row of eventsToTasks(events, uid))
        await put(blank('task', { title: row.title, tasks: [row.task] }))
      notify('已导入 ' + events.length + ' 项计划')
    } catch (e) {
      if ((e as Error).message) notify((e as Error).message)
    }
  }
  return (
    <div className="plan-calendar-bar">
      <button type="button" className="soft" onClick={() => void exportIcs()}>
        <Download />
        导出日历
      </button>
      <button type="button" className="soft" onClick={() => void importIcs()}>
        <Upload />
        导入日历
      </button>
    </div>
  )
}
