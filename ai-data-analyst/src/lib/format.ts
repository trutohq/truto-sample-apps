import type { Row } from './api'

// Column names as words: "days_in_stage" → "Days in stage".
export const columnLabel = (name: string) => {
  const words = name.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// A cell as plain text. Record text is data: it is never read as HTML.
export function cell(value: Row[string]): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number') return value.toLocaleString('en-US', { maximumFractionDigits: 2 })
  return String(value)
}
