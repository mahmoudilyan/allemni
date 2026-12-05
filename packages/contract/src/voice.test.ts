import { describe, expect, test } from 'vitest'
import {
  INPUT_SCHEMAS,
  METHODS,
  PHONE_METHODS,
  PreviewGoogleVoiceInput,
  PreviewVoiceInput,
  RevokeDeviceInput,
  SaveGoogleKeyInput,
  SaveElevenLabsKeyInput,
  SetVoiceSettingsInput,
  SettingsInput,
  SetPhoneAccessInput,
  SpeakInput,
  STT_MAX_BYTES,
  TranscribeInput,
} from './index'

describe('SpeakInput', () => {
  test('accepts 1 to 500 characters', () => {
    expect(SpeakInput.safeParse({ text: 'M', lang: 'tr' }).success).toBe(true)
    expect(SpeakInput.safeParse({ text: 'a'.repeat(500), lang: 'tr' }).success).toBe(true)
  })

  test.each([
    ['501 characters', { text: 'a'.repeat(501), lang: 'tr' }],
    ['empty text', { text: '', lang: 'tr' }],
    ['whitespace only', { text: ' \n ', lang: 'tr' }],
    ['a one-letter lang', { text: 'Merhaba', lang: 't' }],
    ['a lang that looks like an option', { text: 'Merhaba', lang: '-v' }],
    ['a lang longer than 8', { text: 'Merhaba', lang: 'tr-TR-xyz' }],
  ])('rejects %s', (_, input) => {
    expect(SpeakInput.safeParse(input).success).toBe(false)
  })

  test('keeps text that looks like a say option as text', () => {
    expect(SpeakInput.parse({ text: '-v Alex "hi"\nثم 👋', lang: 'tr' }).text).toBe('-v Alex "hi"\nثم 👋')
  })
})

describe('TranscribeInput', () => {
  test('accepts up to 2 MB of audio', () => {
    expect(TranscribeInput.safeParse({ audio: new Uint8Array(STT_MAX_BYTES), lang: 'tr' }).success).toBe(true)
    expect(TranscribeInput.safeParse({ audio: new Uint8Array(44) }).success).toBe(true)
  })

  test('rejects 2 MB + 1 byte', () => {
    expect(STT_MAX_BYTES).toBe(2 * 1024 * 1024)
    expect(TranscribeInput.safeParse({ audio: new Uint8Array(STT_MAX_BYTES + 1), lang: 'tr' }).success).toBe(false)
  })

  test('rejects audio that is not bytes', () => {
    expect(TranscribeInput.safeParse({ audio: 'UklGRg==', lang: 'tr' }).success).toBe(false)
    expect(TranscribeInput.safeParse({ audio: [82, 73, 70, 70], lang: 'tr' }).success).toBe(false)
  })
})

describe('voice settings', () => {
  test.each([0.75, 1])('voiceRate %s is allowed', (voiceRate) => {
    expect(SettingsInput.safeParse({ voiceRate }).success).toBe(true)
  })

  test.each([0.5, 1.25])('voiceRate %s is rejected', (voiceRate) => {
    expect(SettingsInput.safeParse({ voiceRate }).success).toBe(false)
  })

  test('voiceAutoplay alone is a valid change', () => {
    expect(SettingsInput.safeParse({ voiceAutoplay: false }).success).toBe(true)
  })
})

test('phone inputs', () => {
  expect(SetPhoneAccessInput.safeParse({ enabled: true }).success).toBe(true)
  expect(SetPhoneAccessInput.safeParse({ enabled: 'yes' }).success).toBe(false)
  expect(RevokeDeviceInput.safeParse({ id: '6f1c2b0e-8a4d-4c3e-9b7a-1d2e3f4a5b6c' }).success).toBe(true)
  expect(RevokeDeviceInput.safeParse({ id: '../all' }).success).toBe(false)
})

describe('PHONE_METHODS', () => {
  test.each([
    'configureAi',
    'testAi',
    'setPhoneAccess',
    'createPairingCode',
    'revokeDevice',
    'downloadSttModel',
    'cancelSttDownload',
    'getPhoneStatus',
    'setVoiceSettings',
    'saveElevenLabsKey',
    'clearElevenLabsKey',
    'listElevenLabsVoices',
    'previewVoice',
    'saveGoogleKey',
    'clearGoogleKey',
    'listGoogleVoices',
    'previewGoogleVoice',
  ] as const)('excludes %s', (method) => {
    expect(PHONE_METHODS).not.toContain(method)
  })

  test.each(['speak', 'getVoiceStatus', 'getVoiceSettings', 'transcribe', 'submitReview', 'getAppState'] as const)('includes %s', (method) => {
    expect(PHONE_METHODS).toContain(method)
  })

  test('is a subset of METHODS with a schema for each', () => {
    for (const method of PHONE_METHODS) {
      expect(METHODS).toContain(method)
      expect(INPUT_SCHEMAS[method]).toBeDefined()
    }
  })
})

describe('voice provider inputs', () => {
  test('a provider change takes either provider, a voice id or null', () => {
    expect(SetVoiceSettingsInput.safeParse({ tts: 'elevenlabs', ttsVoiceId: 'EXAVITQu4vr4xnSDxMaL', stt: 'whisper' }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ ttsVoiceId: null }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ tts: 'polly' }).success).toBe(false)
    expect(SetVoiceSettingsInput.safeParse({ ttsVoiceId: '../voices' }).success).toBe(false)
  })

  test('hands-free takes on/off switches and one of the three pauses between turns', () => {
    expect(SetVoiceSettingsInput.safeParse({ handsFree: false, speakReplies: true, endSilenceMs: 1500 }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ endSilenceMs: 800 }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ endSilenceMs: 1200 }).success).toBe(false)
    expect(SetVoiceSettingsInput.safeParse({ handsFree: 'yes' }).success).toBe(false)
  })

  test('a key is a trimmed, non-empty line', () => {
    expect(SaveElevenLabsKeyInput.parse({ key: '  sk_abc  ' }).key).toBe('sk_abc')
    expect(SaveElevenLabsKeyInput.safeParse({ key: ' ' }).success).toBe(false)
    expect(SaveElevenLabsKeyInput.safeParse({ key: 'sk\nX-Other: 1' }).success).toBe(false)
  })

  test('a preview names a voice id', () => {
    expect(PreviewVoiceInput.safeParse({ voiceId: 'EXAVITQu4vr4xnSDxMaL' }).success).toBe(true)
    expect(PreviewVoiceInput.safeParse({ voiceId: '' }).success).toBe(false)
  })
})

describe('Google voice inputs', () => {
  test('the four Google methods are methods with a schema', () => {
    for (const method of ['saveGoogleKey', 'clearGoogleKey', 'listGoogleVoices', 'previewGoogleVoice'] as const) {
      expect(METHODS).toContain(method)
      expect(INPUT_SCHEMAS[method]).toBeDefined()
    }
  })

  test('a provider change takes google and a full Google voice name', () => {
    expect(SetVoiceSettingsInput.safeParse({ tts: 'google', googleVoice: 'tr-TR-Chirp3-HD-Achernar' }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ googleVoice: 'tr-TR-Wavenet-B' }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ googleVoice: null }).success).toBe(true)
    expect(SetVoiceSettingsInput.safeParse({ googleVoice: '../x' }).success).toBe(false)
    expect(SetVoiceSettingsInput.safeParse({ googleVoice: 'tr-TR-' }).success).toBe(false)
  })

  test('a Google key is a trimmed, non-empty line', () => {
    expect(SaveGoogleKeyInput.parse({ key: '  AIza-e2e  ' }).key).toBe('AIza-e2e')
    expect(SaveGoogleKeyInput.safeParse({ key: '' }).success).toBe(false)
    expect(SaveGoogleKeyInput.safeParse({ key: 'AIza\nX-Other: 1' }).success).toBe(false)
  })

  test('a Google preview names a voice', () => {
    expect(PreviewGoogleVoiceInput.safeParse({ voiceName: 'tr-TR-Wavenet-A' }).success).toBe(true)
    expect(PreviewGoogleVoiceInput.safeParse({ voiceName: 'tr-TR-Wavenet-A/../x' }).success).toBe(false)
  })
})
