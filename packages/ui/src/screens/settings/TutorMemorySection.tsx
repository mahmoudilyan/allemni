import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type NoteDTO } from '@allemni/contract'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Button, Field, Stack } from '../../primitives'

const NOTES_KEY = ['notes'] as const
const PREVIEW_KEY = ['tutorContextPreview'] as const
// Same limit as NoteText in the contract and NOTE_MAX in packages/ai.
const NOTE_MAX = 240

type NoteError = 'blank' | 'tooLong' | 'absolute' | 'failed'

export function TutorMemorySection() {
  const t = useTranslations('settings.tutorMemory')
  const api = useApi()
  const notes = useQuery({ queryKey: NOTES_KEY, queryFn: () => api.listNotes() })

  return (
    <Stack gap="md">
      <p className="text-sm text-muted text-pretty">{t('intro')}</p>
      {!notes.data ? (
        <div aria-busy="true" className="min-h-12" />
      ) : notes.data.length === 0 ? (
        <p className="text-pretty">{t('empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.data.map((note) => (
            <NoteRow key={note.id} note={note} />
          ))}
        </ul>
      )}
      <ContextPreview />
    </Stack>
  )
}

function useInvalidateMemory() {
  const queryClient = useQueryClient()
  return () => Promise.all([NOTES_KEY, PREVIEW_KEY].map((queryKey) => queryClient.invalidateQueries({ queryKey })))
}

function NoteRow({ note }: { note: NoteDTO }) {
  const t = useTranslations('settings.tutorMemory')
  const api = useApi()
  const invalidate = useInvalidateMemory()
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [removeFailed, setRemoveFailed] = useState(false)
  const actions = useRef<HTMLDivElement>(null)
  const returnFocus = useRef(false)
  const textId = useId()

  useEffect(() => {
    if (!editing && returnFocus.current) actions.current?.querySelector('button')?.focus()
    returnFocus.current = false
  }, [editing])

  function close() {
    returnFocus.current = true
    setEditing(false)
  }

  async function remove() {
    setRemoving(true)
    setRemoveFailed(false)
    try {
      await api.archiveNote({ id: note.id })
      await invalidate()
    } catch {
      setRemoving(false)
      setRemoveFailed(true)
    }
  }

  if (editing) {
    return (
      <li className="rounded-md bg-sunken p-4">
        <NoteEditor note={note} onClose={close} />
      </li>
    )
  }

  return (
    <li className="flex flex-col gap-2 rounded-md bg-sunken px-4 py-3">
      <p id={textId} dir="auto" className="text-pretty break-words">
        {note.text}
      </p>
      <div ref={actions} className="flex flex-wrap gap-2">
        <Button variant="quiet" aria-describedby={textId} onClick={() => setEditing(true)}>
          {t('edit')}
        </Button>
        <Button variant="quiet" aria-describedby={textId} pending={removing} onClick={() => void remove()}>
          {t('remove')}
        </Button>
      </div>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {removeFailed ? t('removeError') : ''}
      </p>
    </li>
  )
}

function NoteEditor({ note, onClose }: { note: NoteDTO; onClose(): void }) {
  const t = useTranslations('settings.tutorMemory')
  const settings = useTranslations('settings')
  const api = useApi()
  const queryClient = useQueryClient()
  const [draft, setDraft] = useState(note.text)
  const [error, setError] = useState<NoteError | null>(null)
  const [pending, setPending] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (text === '') return setError('blank')
    if ([...text].length > NOTE_MAX) return setError('tooLong')
    setError(null)
    setPending(true)
    try {
      const saved = await api.updateNote({ id: note.id, text })
      queryClient.setQueryData<NoteDTO[]>(NOTES_KEY, (notes) => notes?.map((n) => (n.id === saved.id ? saved : n)))
      void queryClient.invalidateQueries({ queryKey: PREVIEW_KEY })
      onClose()
    } catch (err) {
      // Main applies the same note rules; an input rejection that passed the length check is an absolute claim.
      setError(err instanceof ApiError && err.code === 'invalid_input' ? 'absolute' : 'failed')
      setPending(false)
    }
  }

  const message =
    error === 'failed' ? settings('save.error') : error ? t(error, { max: NOTE_MAX }) : undefined

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3">
      <Field label={t('field')} description={t('fieldHint', { max: NOTE_MAX })} error={message}>
        {(control) => (
          <textarea
            {...control}
            // The field replaces the Edit button the user just pressed.
            autoFocus
            dir="auto"
            rows={3}
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            className="min-h-20 w-full rounded-md border border-input bg-card px-3 py-2 text-base text-fg aria-invalid:border-warn"
          />
        )}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" pending={pending}>
          {t('save')}
        </Button>
        <Button variant="secondary" onClick={onClose}>
          {t('cancel')}
        </Button>
      </div>
    </form>
  )
}

function ContextPreview() {
  const t = useTranslations('settings.tutorMemory')
  const api = useApi()
  const [open, setOpen] = useState(false)
  const preview = useQuery({ queryKey: PREVIEW_KEY, queryFn: () => api.getTutorContextPreview(), enabled: open })

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer py-2 text-sm font-medium text-accent">{t('preview')}</summary>
      <Stack gap="sm" className="pt-2">
        <p className="text-sm text-muted text-pretty">{t('previewHint')}</p>
        {preview.data === undefined ? (
          <div aria-busy="true" className="min-h-12" />
        ) : (
          <pre
            data-testid="tutor-context-preview"
            dir="auto"
            // It scrolls, so it takes focus for keyboard scrolling (WCAG 2.1.1).
            tabIndex={0}
            aria-label={t('preview')}
            className="max-h-80 overflow-auto overscroll-contain rounded-md bg-sunken p-4 font-mono text-sm whitespace-pre-wrap break-words"
          >
            {preview.data}
          </pre>
        )}
      </Stack>
    </details>
  )
}
