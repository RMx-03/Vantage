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

// jsdom has no layout, so everything counts as in view.
globalThis.IntersectionObserver = class {
  private readonly report: IntersectionObserverCallback
  constructor(report: IntersectionObserverCallback) {
    this.report = report
  }
  observe(target: Element) {
    this.report([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
  }
  unobserve() {}
  disconnect() {}
} as unknown as typeof IntersectionObserver
