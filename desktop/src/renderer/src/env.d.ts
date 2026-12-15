/// <reference types="vite/client" />
import type { VaultaAPI } from '../../shared/types'

declare global {
  interface Window {
    api: VaultaAPI
  }
}
