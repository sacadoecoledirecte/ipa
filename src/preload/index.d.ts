import type { EdApi } from '../shared/types'

declare global {
  interface Window {
    ed: EdApi
  }
}

export {}
