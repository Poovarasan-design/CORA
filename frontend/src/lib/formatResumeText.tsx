import type { ReactNode } from 'react'

export interface FormattedSegment {
  text: string
  bold: boolean
}

const BOLD_MD_RE = /\*\*([^\n]+?)\*\*/g

export function parseBoldSegments(text: string): FormattedSegment[] {
  if (!text) return []

  const segments: FormattedSegment[] = []
  let lastIndex = 0
  BOLD_MD_RE.lastIndex = 0

  let match: RegExpExecArray | null = BOLD_MD_RE.exec(text)
  while (match !== null) {
    if (match.index > lastIndex) {
      const plain = text.slice(lastIndex, match.index).replaceAll('**', '')
      if (plain) segments.push({ text: plain, bold: false })
    }

    const inner = match[1].replaceAll('**', '')
    if (inner.trim()) {
      segments.push({ text: inner, bold: true })
    } else if (inner) {
      segments.push({ text: inner, bold: false })
    }

    lastIndex = match.index + match[0].length
    match = BOLD_MD_RE.exec(text)
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex).replaceAll('**', '')
    if (tail) segments.push({ text: tail, bold: false })
  }

  return segments
}

export function renderFormattedText(text: string): ReactNode {
  const segments = parseBoldSegments(text)
  if (segments.length === 0) return null

  return segments.map((segment, index) => {
    if (segment.bold) {
      return (
        <strong key={index} className="font-semibold text-neutral-900">
          {segment.text}
        </strong>
      )
    }
    return segment.text
  })
}
