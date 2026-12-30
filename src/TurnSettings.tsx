import { useState } from 'react'
import { Pointer, MoveHorizontal, MoveVertical, ChevronsUpDown, Check } from 'lucide-react'
import { preference, turnModes, turnEffects, type TurnMode, type TurnEffect } from './pageTurn'

const modes = {
  tap: { label: '点击翻页', icon: Pointer, hint: '轻点正文左侧回到上一页，轻点右侧前进一页。' },
  horizontal: { label: '左右滑动', icon: MoveHorizontal, hint: '向左滑看下一页，向右滑回上一页。' },
  vertical: { label: '上下滑动', icon: MoveVertical, hint: '向上滑看下一页，向下滑回上一页。' },
  scroll: { label: '连续滚动', icon: ChevronsUpDown, hint: '上下自由滚动，滑到章末可点下一章。' },
}
const effects = { cover: '覆盖', slide: '平移', fade: '淡入淡出', none: '无动画' }
export function useTurnSettings() {
  const [mode, setMode] = useState<TurnMode>(() =>
    preference(turnModes, localStorage.getItem('cn-turn-mode'), 'horizontal'),
  )
  const [effect, setEffect] = useState<TurnEffect>(() =>
    preference(turnEffects, localStorage.getItem('cn-turn-effect'), 'cover'),
  )
  const [alsoTap, setAlsoTap] = useState(() => localStorage.getItem('cn-turn-tap') !== 'off')
  return {
    mode,
    effect,
    alsoTap,
    changeMode: (value: TurnMode) => {
      setMode(value)
      localStorage.setItem('cn-turn-mode', value)
    },
    changeEffect: (value: TurnEffect) => {
      setEffect(value)
      localStorage.setItem('cn-turn-effect', value)
    },
    changeTap: (value: boolean) => {
      setAlsoTap(value)
      localStorage.setItem('cn-turn-tap', value ? 'on' : 'off')
    },
  }
}
export function TurnSettings({ settings: s }: { settings: ReturnType<typeof useTurnSettings> }) {
  return (
    <>
      <section className="turn-method">
        <h3>翻页方式</h3>
        <div role="group" aria-label="翻页方式" className="turn-choices">
          {turnModes.map((id) => {
            const { label, icon: Icon } = modes[id]
            return (
              <button type="button" key={id} aria-pressed={s.mode === id} onClick={() => s.changeMode(id)}>
                <Icon />
                {label}
                {s.mode === id && <Check className="turn-selected" />}
              </button>
            )
          })}
        </div>
        <small>{modes[s.mode].hint}轻点正文中央显示或收起工具栏。</small>
        {(s.mode === 'horizontal' || s.mode === 'vertical') && (
          <label className="turn-tap">
            <input type="checkbox" checked={s.alsoTap} onChange={(e) => s.changeTap(e.target.checked)} />
            同时允许点击左右两侧翻页
          </label>
        )}
      </section>
      <section className="turn-motion">
        <h3>{s.mode === 'scroll' ? '跨章过渡' : '翻页效果'}</h3>
        <div role="group" aria-label="翻页效果" className="turn-effects">
          {turnEffects.map((id) => (
            <button key={id} aria-pressed={s.effect === id} onClick={() => s.changeEffect(id)}>
              {effects[id]}
            </button>
          ))}
        </div>
        <small className="turn-reduced">系统已开启减少动态效果，翻页时会跳过动画。</small>
      </section>
    </>
  )
}
