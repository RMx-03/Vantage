import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import App from '../App'

describe('application shell', () => {
  it('renders the Vantage landing page', () => {
    render(<App />)
    expect(screen.getByRole('heading', { level: 1, name: /stock research you can check/i })).toBeInTheDocument()
  })
})
