import { lazy, Suspense, type ReactNode } from 'react'

export const Writer = lazy(() => import('./editor').then((m) => ({ default: m.Writer })))
export const Planner = lazy(() => import('./plans').then((m) => ({ default: m.Planner })))
export const Books = lazy(() => import('./books').then((m) => ({ default: m.Books })))
export const TeamHub = lazy(() => import('./teamHub').then((m) => ({ default: m.TeamHub })))
export const TeamRoom = lazy(() => import('./teamRoom').then((m) => ({ default: m.TeamRoom })))
export const GlobalSearch = lazy(() => import('./globalSearch').then((m) => ({ default: m.GlobalSearch })))
export const KnowledgeGraph = lazy(() => import('./knowledgeGraph').then((m) => ({ default: m.KnowledgeGraph })))
export const ReviewDeck = lazy(() => import('./reviewCards').then((m) => ({ default: m.ReviewDeck })))
export const DeleteDialog = lazy(() => import('./editor').then((m) => ({ default: m.DeleteDialog })))
export const Organize = lazy(() => import('./editor').then((m) => ({ default: m.Organize })))

export function LazyPane({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="splash" role="status">
          <strong>CloudNotes</strong>
          <small>正在打开…</small>
        </div>
      }
    >
      {children}
    </Suspense>
  )
}
