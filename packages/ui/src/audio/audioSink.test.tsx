import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { ApiProvider } from '../app/ApiProvider'
import { createFakeApi } from '../test/fakeApi'
import { type AudioSink, setAudioSink, useAudio } from './useAudio'

const played: HTMLMediaElement[] = []
const element = () => played.at(-1)

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
    played.push(this)
    return Promise.resolve()
  })
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined)
})

afterEach(() => {
  setAudioSink(null)
  vi.restoreAllMocks()
})

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <ApiProvider api={createFakeApi()}>{children}</ApiProvider>
    </QueryClientProvider>
  )
}

function fakeSink() {
  let finish: () => void = () => undefined
  const sink = {
    play: vi.fn<(url: string) => void>(),
    stop: vi.fn<() => void>(),
    drain: () => new Promise<void>((resolve) => (finish = resolve)),
  } satisfies AudioSink
  return { sink, finish: () => finish() }
}

describe('the Video Guru’s audio sink', () => {
  test('a clip goes to the face, plays muted at 1×, and the app stays busy until the face is done', async () => {
    const { sink, finish } = fakeSink()
    setAudioSink(sink)
    const { result } = renderHook(() => useAudio(), { wrapper })
    await act(() => result.current.playSrc('allemni-audio://clip/a.m4a'))

    expect(sink.play).toHaveBeenCalledWith('allemni-audio://clip/a.m4a')
    expect(element()?.muted).toBe(true)
    expect(element()?.playbackRate).toBe(1)
    expect(result.current.playing).toBe('allemni-audio://clip/a.m4a')

    act(() => void element()?.dispatchEvent(new Event('ended')))
    expect(result.current.playing).toBe('allemni-audio://clip/a.m4a')
    await act(async () => finish())
    await waitFor(() => expect(result.current.playing).toBeNull())
  })

  test('stop clears what the face was sent', async () => {
    const { sink } = fakeSink()
    setAudioSink(sink)
    const { result } = renderHook(() => useAudio(), { wrapper })
    await act(() => result.current.playSrc('allemni-audio://clip/b.m4a'))
    sink.stop.mockClear()
    act(() => result.current.stop())
    expect(sink.stop).toHaveBeenCalled()
  })

  test('without a sink clips play aloud as before', async () => {
    const { result } = renderHook(() => useAudio(), { wrapper })
    await act(() => result.current.playSrc('allemni-audio://clip/c.m4a'))
    expect(element()?.muted).toBe(false)
    act(() => void element()?.dispatchEvent(new Event('ended')))
    expect(result.current.playing).toBeNull()
  })
})
