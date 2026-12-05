import { useQueryClient } from '@tanstack/react-query'
import type { PlanDTO } from '@allemni/contract'
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { useAppState, useNav, useSurface } from '../../app/useAppState'
import { SPEAK_KEY } from '../../audio/useAudio'
import { cn, Icon } from '../../primitives'
import { DeletePlanDialog } from './DeletePlanDialog'
import { EditPlanDialog } from './EditPlanDialog'

/**
 * After a plan changes, every screen reads the active plan again, and Today every plan; a running session keeps its content.
 * With no plan left the roadmap has nothing to show, so it hands over to Today's "Create your first plan".
 */
export function usePlansChanged(): (plans: PlanDTO[]) => Promise<void> {
  const queryClient = useQueryClient()
  const { screen, go } = useNav()
  return async (plans) => {
    // Archiving or deleting the active plan makes another one active, maybe with another Guru's voice.
    queryClient.removeQueries({ queryKey: SPEAK_KEY })
    await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' || q.queryKey[1] === 'preview' })
    if (plans.length === 0 && screen === 'plan') go('today')
  }
}

type Item = 'rename' | 'edit' | 'moveUp' | 'moveDown' | 'archive' | 'unarchive' | 'delete'

const ITEM = cn(
  'flex w-full items-center rounded-sm px-2 py-1.5 text-start font-medium text-fg max-desk:min-h-11',
  'transition-[background-color] duration-150 ease-out hover:bg-hover focus-visible:bg-hover focus-visible:outline-none',
)

export type PlanMenuProps = {
  plan: PlanDTO
  /** The name shown for the plan, which the menu's label repeats. */
  name: string
  /** The sidebar renames in place; elsewhere Rename opens the Edit window. */
  onRename?(): void
  /** The row the menu belongs to; right-click or Shift+F10 on it opens the menu too. */
  children: ReactNode
  className?: string
  triggerClassName?: string
}

export function PlanMenu({ plan, name, onRename, children, className, triggerClassName }: PlanMenuProps) {
  const t = useTranslations('learning.manage')
  const api = useApi()
  const changed = usePlansChanged()
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null)
  const [failed, setFailed] = useState(false)

  // The learner's order is changed on the Mac; an archived plan has no place in it.
  const onMac = useSurface() === 'desktop'
  const order = useAppState().data?.plans ?? []
  const at = order.findIndex((p) => p.id === plan.id)
  const moves: Item[] = !onMac || at === -1 ? [] : [...(at > 0 ? ['moveUp' as const] : []), ...(at < order.length - 1 ? ['moveDown' as const] : [])]
  const items: Item[] = ['rename', 'edit', ...moves, plan.archived ? 'unarchive' : 'archive', 'delete']
  const label = t('actions', { plan: name })

  useLayoutEffect(() => {
    if (open) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
  }, [open])

  // A press anywhere outside closes the menu without stealing that press.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  async function run(action: () => Promise<PlanDTO[]>) {
    setFailed(false)
    try {
      await changed(await action())
    } catch {
      setFailed(true)
    }
  }

  function choose(item: Item) {
    setOpen(false)
    if (item === 'rename' && onRename) onRename()
    else if (item === 'rename' || item === 'edit') setDialog('edit')
    else if (item === 'delete') setDialog('delete')
    else {
      trigger.current?.focus()
      const action = {
        moveUp: () => api.movePlan({ id: plan.id, direction: 'up' }),
        moveDown: () => api.movePlan({ id: plan.id, direction: 'down' }),
        archive: () => api.archivePlan({ id: plan.id }),
        unarchive: () => api.unarchivePlan({ id: plan.id }),
      }[item]
      void run(action)
    }
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const all = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
    const at = all.indexOf(document.activeElement as HTMLElement)
    const move: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }
    if (event.key in move) {
      event.preventDefault()
      all.at((move[event.key] ?? 0) % all.length)?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  // React bubbles events out of the dialogs' portals; only the row's own events open the menu.
  const fromRow = (target: EventTarget) => root.current?.contains(target as Node) === true

  function onRowKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!fromRow(event.target)) return
    if ((event.shiftKey && event.key === 'F10') || event.key === 'ContextMenu') {
      event.preventDefault()
      setOpen(true)
    }
  }

  return (
    <div
      ref={root}
      className={cn('group/plan relative', className)}
      onKeyDown={onRowKeyDown}
      onContextMenu={(event) => {
        if (!fromRow(event.target)) return
        event.preventDefault()
        setOpen(true)
      }}
    >
      {children}
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          'grid size-6 shrink-0 place-items-center rounded-sm text-muted max-desk:size-11',
          'transition-[background-color,color,opacity] duration-150 ease-out hover:bg-press hover:text-fg aria-expanded:bg-press aria-expanded:text-fg',
          triggerClassName,
        )}
      >
        <Icon name="more" />
      </button>
      {open && (
        <div
          ref={menu}
          id={menuId}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          className="absolute end-1 top-full z-30 mt-1 flex min-w-44 flex-col gap-px rounded-lg border border-transparent bg-card p-1 shadow-overlay motion-safe:animate-fade"
        >
          {items.map((item) => (
            <button
              key={item}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => choose(item)}
              className={cn(ITEM, item === 'delete' && 'text-warn')}
            >
              {t(item)}
            </button>
          ))}
        </div>
      )}
      {failed && (
        <p role="alert" className="m-0 px-2 pt-1 text-xs font-medium text-warn">
          {t('error')}
        </p>
      )}
      {dialog === 'edit' && <EditPlanDialog plan={plan} onClose={() => setDialog(null)} onSaved={changed} />}
      {dialog === 'delete' && <DeletePlanDialog plan={plan} name={name} onClose={() => setDialog(null)} onDeleted={changed} />}
    </div>
  )
}
