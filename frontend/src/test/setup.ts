import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// findBy/waitFor default to 1 s, which a loaded runner can miss by itself.
configure({ asyncUtilTimeout: 5_000 })

afterEach(() => {
  cleanup()
  // Per-tab UI state (lib/sessionState) must not leak from one test into the next.
  sessionStorage.clear()
})
