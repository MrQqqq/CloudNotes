import { useState, useEffect } from 'react'
import {
  Sun,
  Moon,
  Monitor,
  Check,
  Palette,
  ArrowUpRight,
  ChevronRight,
  CalendarDays,
  Sunset,
  CloudSun,
  ChartNoAxesColumn,
  ChevronLeft,
} from 'lucide-react'
import { iso, shift, monday, type Item } from './data'
import { Modal, Preview } from './ui'
import { plannedForWeek } from './calendar'
import { pairs } from './plans'

type Theme = 'light' | 'dark' | 'auto'
type Scene = 'coast' | 'harbor' | 'forest' | 'plain'
type Preferences = { theme: Theme; scene: Scene; name: string }
const images = { coast: '/coast.svg', harbor: '/harbor.png', forest: '/landscape.svg', plain: '' }
const covers = [
  ['coast', '灯塔海岸'],
  ['harbor', '晴日海湾'],
  ['forest', '山林晨光'],
  ['plain', '简洁留白'],
] as const
const modes = [
  ['light', '浅色', Sun],
  ['dark', '深色', Moon],
  ['auto', '跟随系统', Monitor],
] as const
export function useDesign(space: string) {
  const nameKey = 'cn-name-' + space
  const [settings, change] = useState<Preferences>(() => ({
    theme: (localStorage.getItem('cn-theme') as Theme) || 'light',
    scene: (localStorage.getItem('cn-scene') as Scene) || 'coast',
    name: localStorage.getItem(nameKey) || '',
  }))
  function save(delta: Partial<Preferences>) {
    const next = { ...settings, ...delta }
    localStorage.setItem('cn-theme', next.theme)
    localStorage.setItem('cn-scene', next.scene)
    localStorage.setItem(nameKey, next.name)
    change(next)
  }
  useEffect(() => {
    const scheme = matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'auto' && scheme.matches)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.documentElement.dataset.scene = settings.scene
      const color = document.querySelector('meta[name=theme-color]')
      if (color) color.setAttribute('content', dark ? '#122027' : '#f4f7f8')
    }
    apply()
    scheme.addEventListener('change', apply)
    return () => scheme.removeEventListener('change', apply)
  }, [settings.theme, settings.scene])
  return { settings, save }
}
type Design = ReturnType<typeof useDesign>
export function DesignPanel({ design, close }: { design: Design; close: () => void }) {
  const { settings, save } = design
  return (
    <Modal title="个性化" onClose={close}>
      <div className="stack design-panel">
        <div>
          <h3>外观</h3>
          <div className="theme-choices">
            {modes.map(([value, label, Icon]) => (
              <button
                key={value}
                aria-pressed={value === settings.theme}
                onClick={() => save({ theme: value })}
              >
                <Icon />
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <h3>首页封面与配色</h3>
          <div className="theme-choices cover-choices">
            {covers.map(([value, label]) => (
              <button
                key={value}
                className="cover-choice"
                aria-pressed={value === settings.scene}
                onClick={() => save({ scene: value })}
              >
                <span>
                  {images[value] && <img src={images[value]} alt="" loading="lazy" />}
                  {value === settings.scene && <Check />}
                </span>
                {label}
              </button>
            ))}
          </div>
        </div>
        <label>
          首页称呼
          <input
            maxLength={12}
            value={settings.name}
            onChange={(e) => save({ name: e.target.value })}
            placeholder="选填，例如 小林"
          />
        </label>
        <small>更改会自动保存在这台设备上。</small>
        <button className="primary" onClick={close}>
          完成
        </button>
      </div>
    </Modal>
  )
}
export function Welcome({
  day,
  design,
  customize,
  count,
  agenda,
}: {
  day: string
  design: Design
  customize: () => void
  count: number
  agenda: () => void
}) {
  const [hour, H] = useState(new Date().getHours())
  useEffect(() => {
    const ticker = setInterval(() => H(new Date().getHours()), 30000)
    return () => clearInterval(ticker)
  }, [])
  const greeting =
    hour < 5 ? '夜深了' : hour < 11 ? '早上好' : hour < 14 ? '中午好' : hour < 18 ? '下午好' : '晚上好'
  const Icon = hour >= 18 || hour < 5 ? Moon : hour >= 16 ? Sunset : hour < 11 ? CloudSun : Sun
  const date = new Date(day + 'T12:00:00')
  const { scene, name } = design.settings
  return (
    <div className={'welcome ' + scene}>
      {images[scene] && <img className="welcome-art" src={images[scene]} alt="" />}
      <div className="greeting">
        <h1>
          <span>
            {greeting}
            {name.trim() ? '，' + name.trim() : ''}
          </span>
          <Icon aria-hidden="true" />
        </h1>
        <div className="today-line">
          <p>
            <CalendarDays />
            {date.getFullYear()} 年 {date.getMonth() + 1} 月 {date.getDate()} 日 <i />
            {date.toLocaleDateString('zh-CN', { weekday: 'long' })}
          </p>
          {count > 0 && (
            <button className="today-link" onClick={agenda}>
              今日待办 {count} <ChevronRight />
            </button>
          )}
        </div>
      </div>
      <button aria-label="自定义首页" title="切换封面和外观" onClick={customize}>
        <Palette />
      </button>
    </div>
  )
}
export function Artwork({ n }: { n: number }) {
  return <span className={'art art-' + n} aria-hidden="true" />
}
const catalog = [
  {
    title: '会议纪要',
    type: '工作',
    desc: '记录讨论与决策',
    art: 0,
    body: '## 会议主题\n\n时间 · {date}\n\n参与人 · \n\n## 讨论要点\n\n- 需要解决的问题\n- 当前的选择\n\n## 会议结论\n\n把最重要的决定写在这里。\n\n## 待跟进\n\n- [ ] 整理本次会议结论\n- [ ] 确认下次会议时间',
  },
  {
    title: '读书笔记',
    type: '学习',
    desc: '摘录和思考',
    art: 1,
    body: '## 阅读信息\n\n书名 · \n\n作者 · \n\n阅读日期 · {date}\n\n## 一句话概括\n\n这本书想回答什么问题？\n\n## 原文摘录\n\n> 记下打动你的文字和页码。\n\n## 我的思考\n\n有什么观点改变了我的看法？\n\n## 可以试试\n\n- [ ] 把一个想法用到生活里',
  },
  {
    title: '每周回顾',
    type: '生活',
    desc: '整理收获与计划',
    art: 2,
    body: '## 这周完成了什么\n\n- 最有成就感的一件事\n\n## 新的收获\n\n这周我学到了……\n\n## 下周计划\n\n- [ ] 第一个目标\n- [ ] 第二个目标',
  },
  {
    title: '项目计划',
    type: '工作',
    desc: '目标、分工和里程碑',
    art: 5,
    body: '## 目标与范围\n\n希望解决的问题和判断完成的标准。\n\n## 里程碑\n\n| 阶段 | 负责人 | 时间 |\n| --- | --- | --- |\n| 方案 |  |  |\n| 实施 |  |  |\n| 验收 |  |  |\n\n## 下一步\n\n- [ ] 确认项目范围\n- [ ] 同步时间表',
  },
  {
    title: '课堂笔记',
    type: '学习',
    desc: '抓住重点和疑问',
    art: 0,
    body: '## 课程 · {date}\n\n主题 · \n\n## 关键概念\n\n| 概念 | 用自己的话解释 |\n| --- | --- |\n|  |  |\n\n## 课堂案例\n\n## 还没弄懂的问题\n\n- [ ] 查阅延伸阅读\n- [ ] 完成课后练习',
  },
  {
    title: '旅行清单',
    type: '生活',
    desc: '行程和随身物品',
    art: 4,
    body: '## 出发之前\n\n目的地 · \n\n- [ ] 确认交通与住宿\n- [ ] 下载离线地图\n\n## 打包\n\n- [ ] 证件与钱包\n- [ ] 充电器与耳机\n- [ ] 衣物与洗漱用品\n\n## 想去的地方\n\n| 地点 | 交通 | 备注 |\n| --- | --- | --- |\n|  |  |  |',
  },
  {
    title: '工作日报',
    type: '工作',
    desc: '总结进度和下一步',
    art: 3,
    body: '## 今日进展 · {date}\n\n- 关键成果\n- 协作进度\n\n## 遇到的问题\n\n需要哪些帮助？\n\n## 明日安排\n\n- [ ] 最重要的任务',
  },
  {
    title: '城市里的鸟',
    type: '学习',
    desc: '从观察到分享',
    art: 1,
    body: '## 开场\n\n用窗外的鸟鸣开场，让大家先猜一猜。再放一张白头鹎的照片，看看谁认得它。\n\n## 分享前准备\n\n- [ ] 剪出 15 秒鸟鸣\n- [ ] 补一张辨认图\n- [x] 选好三种常见的鸟\n\n## 观察记录\n\n| 鸟类 | 地点 | 特征 |\n| --- | --- | --- |\n| 白头鹎 | 小区花园 | 后枕白色 |\n| 麻雀 | 屋檐 | 脸颊有黑斑 |',
  },
  {
    title: '日记',
    type: '生活',
    desc: '收藏今天的片刻',
    art: 2,
    body: '## {date}\n\n天气 · \n\n心情 · \n\n## 今天值得记住的事\n\n## 想对自己说的话\n\n## 明天的小期待',
  },
]
type Template = (typeof catalog)[number]
type Add = (data: Partial<Item>) => void
const preset = (t: Template) => ({ title: t.title, body: t.body.replaceAll('{date}', iso()) })
export function Templates({ add, more }: { add: Add; more: () => void }) {
  return (
    <section className="starter">
      <div className="section-title">
        <h2>从模板开始</h2>
        <button className="text-btn" onClick={more}>
          全部模板
          <ChevronRight />
        </button>
      </div>
      <div className="starters">
        {catalog.slice(0, 3).map((t) => (
          <button className={'starter-tile tile-' + t.art} key={t.title} onClick={() => add(preset(t))}>
            <Artwork n={t.art} />
            <strong>{t.title}</strong>
            <small>{t.desc}</small>
            <ArrowUpRight />
          </button>
        ))}
      </div>
    </section>
  )
}
export function Gallery({ add, close }: { add: Add; close: () => void }) {
  const [filter, F] = useState('全部'),
    [chosen, C] = useState<Template>()
  return (
    <Modal title={chosen ? chosen.title : '模板中心'} onClose={close} wide>
      {chosen ? (
        <>
          <div className="row between">
            <button className="text-btn" onClick={() => C(undefined)}>
              <ChevronLeft />
              返回模板
            </button>
            <button className="primary" onClick={() => add(preset(chosen))}>
              使用此模板
            </button>
          </div>
          <div className="snapshot">
            <Preview {...preset(chosen)} assets={{}} />
          </div>
        </>
      ) : (
        <>
          <div className="tabs">
            {['全部', '工作', '学习', '生活'].map((f) => (
              <button key={f} aria-pressed={filter === f} onClick={() => F(f)}>
                {f}
              </button>
            ))}
          </div>
          <div className="gallery">
            {catalog
              .filter((t) => filter === '全部' || t.type === filter)
              .map((t) => (
                <button key={t.title} onClick={() => C(t)}>
                  <Artwork n={t.art} />
                  <strong>{t.title}</strong>
                  <small>{t.desc}</small>
                </button>
              ))}
          </div>
        </>
      )}
    </Modal>
  )
}
export function Overview({ items, day, view }: { items: Item[]; day: string; view: () => void }) {
  const start = monday(day),
    end = shift(start, 6)
  const docs = items.filter((i) => !i.deleted && ['doc', 'memo'].includes(i.kind))
  const weekly = pairs(items).filter(({ t }) => plannedForWeek(t, start, end))
  const edited = docs.filter((x) => {
    const updated = iso(new Date(x.time))
    return updated >= start && updated <= end
  })
  const written = docs.filter((x) => {
    const created = iso(new Date(x.created))
    return created >= start && created <= end
  })
  return (
    <section className="overview surface">
      <div className="section-title">
        <h3>
          <ChartNoAxesColumn />
          本周概览
        </h3>
        <button className="text-btn" onClick={view}>
          周计划
          <ChevronRight />
        </button>
      </div>
      <div className="week-facts">
        <div>
          <b>{written.length}</b>
          <small>新建笔记</small>
        </div>
        <div>
          <b>{edited.length}</b>
          <small>编辑文档</small>
        </div>
        <div>
          <b>
            {weekly.filter((p) => p.t.done).length}
            {weekly.length > 0 && <em> / {weekly.length}</em>}
          </b>
          <small>计划完成</small>
        </div>
      </div>
    </section>
  )
}
