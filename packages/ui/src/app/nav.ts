import type { ComponentType } from 'react'
import type { IconName } from '../primitives'
import type { Step } from '../screens/gurus/builder/draft'
import { GuruProfile } from '../screens/gurus/GuruProfile'
import { MakeGuruDialog } from '../screens/gurus/MakeGuruDialog'
import { Gurus } from '../screens/gurus/Gurus'
import { Library } from '../screens/library/Library'
import { Learning } from '../screens/learning/Learning'
import { NewPlanDialog, type NewPlanDialogProps } from '../screens/learning/NewPlanDialog'
import { Welcome } from '../screens/learning/Welcome'
import { Progress } from '../screens/progress/Progress'
import { Roadmap } from '../screens/roadmap/Roadmap'
import { SessionRunner } from '../screens/session/SessionRunner'
import { AiSection } from '../screens/settings/AiSection'
import { LanguageSection } from '../screens/settings/LanguageSection'
import { MemorySection } from '../screens/settings/MemorySection'
import { PhoneSection } from '../screens/settings/PhoneSection'
import { Settings } from '../screens/settings/Settings'
import { TimeSection } from '../screens/settings/TimeSection'
import { TutorMemorySection } from '../screens/settings/TutorMemorySection'
import { VoiceSection } from '../screens/settings/VoiceSection'
import { AvatarSection } from '../screens/settings/AvatarSection'
import { TalkPage } from '../screens/talk/TalkPage'
import { Today } from '../screens/today/Today'
import { Watch } from '../screens/watch/Watch'

export type Screen = 'today' | 'learning' | 'plan' | 'session' | 'watch' | 'gurus' | 'guru' | 'library' | 'talk' | 'progress' | 'settings'

// 'onboarding' is the first-run screen; it replaces the nav screens while there is no user.
export type RegisteredScreen = Screen | 'onboarding'

// The sidebar's top group and its footer; plans sit between them.
export const MAIN_NAV = ['today', 'learning', 'watch', 'gurus', 'library', 'talk'] as const satisfies readonly Screen[]
export const FOOT_NAV = ['progress', 'settings'] as const satisfies readonly Screen[]

// The icon a screen shows in the sidebar, the breadcrumb and the command palette.
export const SCREEN_ICON: Record<Screen, IconName> = {
  today: 'sun',
  learning: 'book',
  plan: 'language',
  session: 'language',
  watch: 'video',
  gurus: 'users',
  guru: 'users',
  library: 'library',
  talk: 'chat',
  progress: 'chart',
  settings: 'gear',
}

export const SCREEN_REGISTRY: Record<RegisteredScreen, ComponentType> = {
  onboarding: Welcome,
  today: Today,
  learning: Learning,
  plan: Roadmap,
  session: SessionRunner,
  watch: Watch,
  gurus: Gurus,
  guru: GuruProfile,
  library: Library,
  talk: TalkPage,
  progress: Progress,
  settings: Settings,
}

// The New plan window, opened from the sidebar, topbar, palette, Learning hub, Today and a Guru ("Plan with …").
// The Make a Guru window, opened from the Gurus page, a Guru's Edit and a preset's copy (on `step`).
export const DIALOG_REGISTRY: {
  newPlan: ComponentType<NewPlanDialogProps> | null
  makeGuru: ComponentType<{ onClose(): void; editId?: string; step?: Step }> | null
} = { newPlan: NewPlanDialog, makeGuru: MakeGuruDialog }

export type SettingsSectionId = 'language' | 'time' | 'memory' | 'voice' | 'ai' | 'tutorMemory' | 'phone' | 'avatar'

// Rendered in order on the Settings screen. Plan 6 appends 'extensions'.
// `desktopOnly` sections need the Mac itself (keys, Tailscale), so the phone leaves them out.
export const SETTINGS_SECTIONS: { id: SettingsSectionId; component: ComponentType; desktopOnly?: true }[] = [
  { id: 'language', component: LanguageSection },
  { id: 'time', component: TimeSection },
  { id: 'memory', component: MemorySection },
  { id: 'voice', component: VoiceSection },
  { id: 'avatar', component: AvatarSection, desktopOnly: true },
  { id: 'ai', component: AiSection, desktopOnly: true },
  { id: 'tutorMemory', component: TutorMemorySection },
  { id: 'phone', component: PhoneSection, desktopOnly: true },
]
