import type { AllemniBridge } from '@allemni/contract'

declare global {
  interface Window {
    allemni: AllemniBridge
  }
}

export {}
