import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { DeviceDTO, PairingCodeDTO, PhoneStatusDTO } from '@allemni/contract'
import { useEffect, useId, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'use-intl'
import { useApi } from '../../app/ApiProvider'
import { Button, Stack, SWITCH_INPUT } from '../../primitives'

const PHONE_STATUS_KEY = ['phoneStatus'] as const
// While a code is on screen, poll so the newly paired phone shows up.
const PAIRING_POLL_MS = 3000

type Pairing = { code: PairingCodeDTO; knownIds: string[] }

export function PhoneSection() {
  const t = useTranslations('settings')
  const api = useApi()
  const queryClient = useQueryClient()
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [paired, setPaired] = useState('')
  const status = useQuery({
    queryKey: PHONE_STATUS_KEY,
    queryFn: () => api.getPhoneStatus(),
    refetchInterval: pairing ? PAIRING_POLL_MS : false,
  })

  const data = status.data
  const newDevice = pairing && data?.devices.find((d) => !pairing.knownIds.includes(d.id))
  if (newDevice) {
    setPairing(null)
    setPaired(t('phone.paired', { name: newDevice.name }))
  }
  if (pairing && data && !data.enabled) setPairing(null)

  if (!data) return <div aria-busy="true" className="min-h-24" />

  const update = (next: PhoneStatusDTO) => queryClient.setQueryData(PHONE_STATUS_KEY, next)
  const checkAgain = () => void status.refetch()

  return (
    <Stack gap="md">
      <AccessSwitch enabled={data.enabled} onChange={update} />
      {data.tailscale !== 'ok' && (
        <div className="flex flex-col items-start gap-2">
          <p className="font-medium text-pretty">{t(`phone.tailscale.${data.tailscale}`)}</p>
          <Button variant="secondary" onClick={checkAgain}>
            {t('checkAgain')}
          </Button>
        </div>
      )}
      {data.enabled && data.url && (
        <Stack gap="sm">
          <p className="text-sm font-medium">{t('phone.address')}</p>
          <p dir="ltr" className="self-start font-mono text-sm break-all select-all">
            {data.url}
          </p>
        </Stack>
      )}
      {data.enabled &&
        (pairing ? (
          <PairingPanel
            code={pairing.code}
            onNewCode={(code) => setPairing({ ...pairing, code })}
            onCheckAgain={checkAgain}
            onDone={() => setPairing(null)}
          />
        ) : (
          <PairButton
            onCode={(code) => {
              setPaired('')
              setPairing({ code, knownIds: data.devices.map((d) => d.id) })
            }}
          />
        ))}
      <p role="status" className="font-medium empty:hidden">
        {paired}
      </p>
      {(data.enabled || data.devices.length > 0) && <Devices devices={data.devices} onChange={update} />}
    </Stack>
  )
}

function AccessSwitch(p: { enabled: boolean; onChange(next: PhoneStatusDTO): void }) {
  const t = useTranslations('settings.phone')
  const api = useApi()
  const id = useId()
  const [pending, setPending] = useState<boolean | null>(null)
  const [failed, setFailed] = useState(false)

  async function toggle(enabled: boolean) {
    setPending(enabled)
    setFailed(false)
    try {
      p.onChange(await api.setPhoneAccess({ enabled }))
    } catch {
      setFailed(true)
    } finally {
      setPending(null)
    }
  }

  return (
    <Stack gap="sm">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          role="switch"
          id={id}
          checked={pending ?? p.enabled}
          aria-describedby={`${id}-hint`}
          aria-busy={pending !== null || undefined}
          disabled={pending !== null}
          onChange={(e) => void toggle(e.currentTarget.checked)}
          className={SWITCH_INPUT}
        />
        <div className="flex flex-col">
          <label htmlFor={id} className="cursor-pointer font-medium">
            {t('toggle')}
          </label>
          <p id={`${id}-hint`} className="text-sm text-muted text-pretty">
            {t('toggleHint')}
          </p>
        </div>
      </div>
      <p role="alert" className="text-sm font-medium text-warn empty:hidden">
        {failed ? t('toggleError') : ''}
      </p>
    </Stack>
  )
}

function useNewCode(onCode: (code: PairingCodeDTO) => void) {
  const api = useApi()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  async function create() {
    setPending(true)
    setFailed(false)
    try {
      onCode(await api.createPairingCode())
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }

  return { create, pending, failed }
}

function PairError({ failed }: { failed: boolean }) {
  const t = useTranslations('settings.phone')
  return (
    <p role="alert" className="text-sm font-medium text-warn empty:hidden">
      {failed ? t('pairError') : ''}
    </p>
  )
}

function PairButton({ onCode }: { onCode(code: PairingCodeDTO): void }) {
  const t = useTranslations('settings.phone')
  const { create, pending, failed } = useNewCode(onCode)
  return (
    <Stack gap="sm">
      <Button variant="primary" pending={pending} onClick={() => void create()} className="self-start">
        {t('pair')}
      </Button>
      <PairError failed={failed} />
    </Stack>
  )
}

function useSecondsLeft(expiresAt: string): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return Math.max(0, Math.ceil((Date.parse(expiresAt) - now) / 1000))
}

function PairingPanel(p: {
  code: PairingCodeDTO
  onNewCode(code: PairingCodeDTO): void
  onCheckAgain(): void
  onDone(): void
}) {
  const t = useTranslations('settings')
  const left = useSecondsLeft(p.code.expiresAt)
  const { create, pending, failed } = useNewCode(p.onNewCode)
  const time = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`

  return (
    <div className="flex flex-col gap-4 rounded-md bg-sunken p-4">
      {left > 0 ? (
        <div className="flex flex-wrap items-center gap-4">
          <img
            src={`data:image/svg+xml,${encodeURIComponent(p.code.qrSvg)}`}
            alt={t('phone.qrAlt')}
            className="size-44 rounded-sm bg-qr-paper p-2"
          />
          <Stack gap="sm">
            <p className="text-sm font-medium">{t('phone.codeLabel')}</p>
            <p dir="ltr" className="font-mono text-3xl font-semibold tracking-widest tabular-nums">
              {p.code.code}
            </p>
            <p className="text-sm text-muted tabular-nums">{t('phone.expiresIn', { time })}</p>
          </Stack>
        </div>
      ) : (
        <p className="font-medium">{t('phone.expired')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {left > 0 ? (
          <Button variant="secondary" onClick={p.onCheckAgain}>
            {t('checkAgain')}
          </Button>
        ) : (
          <Button variant="primary" pending={pending} onClick={() => void create()}>
            {t('phone.newCode')}
          </Button>
        )}
        <Button variant="quiet" onClick={p.onDone}>
          {t('phone.pairDone')}
        </Button>
      </div>
      <PairError failed={failed} />
    </div>
  )
}

function Devices(p: { devices: DeviceDTO[]; onChange(next: PhoneStatusDTO): void }) {
  const t = useTranslations('settings.phone')
  const format = useFormatter()
  const headingId = useId()
  const [removing, setRemoving] = useState<DeviceDTO | null>(null)
  const now = new Date()

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h3 id={headingId} className="font-semibold">
        {t('devices')}
      </h3>
      {p.devices.length === 0 ? (
        <p className="text-muted text-pretty">{t('noDevices')}</p>
      ) : (
        <ul aria-labelledby={headingId} className="flex flex-col divide-y divide-border">
          {p.devices.map((device) => (
            <li key={device.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <div className="flex min-w-0 flex-col">
                <span dir="auto" className="font-medium break-words">
                  {device.name}
                </span>
                <span className="text-sm text-muted">
                  {t('lastUsed', { when: format.relativeTime(new Date(device.lastSeenAt), now) })}
                </span>
              </div>
              <Button variant="quiet" aria-label={t('removeNamed', { name: device.name })} onClick={() => setRemoving(device)}>
                {t('remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {removing && <RemoveDialog device={removing} onRemoved={p.onChange} onClose={() => setRemoving(null)} />}
    </section>
  )
}

// Removing locks that phone out until it pairs again, so it is confirmed first.
function RemoveDialog(p: { device: DeviceDTO; onRemoved(next: PhoneStatusDTO): void; onClose(): void }) {
  const t = useTranslations('settings.phone.confirm')
  const tPhone = useTranslations('settings.phone')
  const api = useApi()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<Element | null>(null)
  const titleId = useId()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    trigger.current = document.activeElement
    dialog.current?.showModal()
  }, [])

  async function remove() {
    setPending(true)
    setFailed(false)
    try {
      p.onRemoved(await api.revokeDevice({ id: p.device.id }))
      dialog.current?.close()
    } catch {
      setFailed(true)
      setPending(false)
    }
  }

  // Escape and close() both land here.
  function onClosed() {
    if (trigger.current instanceof HTMLElement && trigger.current.isConnected) trigger.current.focus()
    p.onClose()
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClosed}
      className="m-auto w-full max-w-md overflow-y-auto overscroll-contain rounded-lg border border-transparent bg-card p-6 text-fg shadow-overlay backdrop:bg-scrim"
    >
      <Stack gap="md">
        <h2 id={titleId} className="text-xl font-semibold text-balance">
          {t('title', { name: p.device.name })}
        </h2>
        <p className="text-pretty">{t('body', { name: p.device.name })}</p>
        <p role="alert" className="text-sm font-medium text-warn empty:hidden">
          {failed ? tPhone('removeError') : ''}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => dialog.current?.close()}>
            {t('cancel')}
          </Button>
          <Button variant="primary" pending={pending} onClick={() => void remove()}>
            {t('remove')}
          </Button>
        </div>
      </Stack>
    </dialog>
  )
}
