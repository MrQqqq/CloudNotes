export type SlashItem = {
  id: string
  title: string
  hint: string
  keywords: string[]
}

export const slashItems: SlashItem[] = [
  { id: 'h1', title: '一级标题', hint: '大标题', keywords: ['h1', 'heading', 'heading1', '标题', '一级', 'biaoti'] },
  { id: 'h2', title: '二级标题', hint: '中标题', keywords: ['h2', 'heading2', '标题', '二级'] },
  { id: 'h3', title: '三级标题', hint: '小标题', keywords: ['h3', 'heading3', '标题', '三级'] },
  { id: 'bullet', title: '无序列表', hint: '项目符号', keywords: ['ul', 'bullet', 'list', '列表', '无序'] },
  { id: 'ordered', title: '有序列表', hint: '编号列表', keywords: ['ol', 'ordered', 'number', '列表', '有序', '编号'] },
  { id: 'task', title: '任务列表', hint: '可勾选清单', keywords: ['todo', 'task', 'check', '清单', '任务', '待办'] },
  { id: 'callout', title: '高亮提示块', hint: '提示、技巧、注意、重要', keywords: ['callout', 'info', 'tip', '提示', '技巧', '注意', '重要', '高亮'] },
  { id: 'code', title: '代码块', hint: '等宽代码', keywords: ['code', 'pre', '代码', '代码块'] },
  { id: 'table', title: '表格', hint: '插入 3×3 表格', keywords: ['table', '表格', 'biaoge'] },
  { id: 'quote', title: '引用', hint: '引用段落', keywords: ['quote', 'blockquote', '引用'] },
  { id: 'divider', title: '分隔线', hint: '水平分割', keywords: ['hr', 'divider', 'line', '分隔', '分割线'] },
  { id: 'wiki', title: '内部笔记链接', hint: '输入 [[ 也可搜索笔记', keywords: ['wiki', 'link', 'note', '双链', '链接', '笔记', '内部'] },
]

export function filterSlashCommands(query: string, items: SlashItem[] = slashItems) {
  const needle = query.trim().toLowerCase()
  if (!needle) return items
  return items.filter((item) => {
    const hay = [item.id, item.title, item.hint, ...item.keywords].join(' ').toLowerCase()
    return hay.includes(needle) || item.keywords.some((word) => word.toLowerCase().startsWith(needle))
  })
}
