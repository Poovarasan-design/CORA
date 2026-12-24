import type {
  ResumeDocument,
  ResumeTemplateId,
  VerifiedBullet,
} from '../types/cora'
import { type FormattedSegment, parseBoldSegments } from './formatResumeText'

const A4_WIDTH = 1588 // ~2x A4 @ 96dpi (794 x 1123)
const A4_MIN_HEIGHT = 2246

const COLORS = {
  white: '#FFFFFF',
  slateDark: '#0F172A',
  slateBody: '#334155',
  slateMuted: '#475569',
  slateSoft: '#64748B',
  slateLight: '#94A3B8',
  rule: '#CBD5E1',
  ruleLight: '#E2E8F0',
  indigo: '#4F46E5',
  indigoBorder: '#C7D2FE',
  indigoBg: '#EEF2FF',
  indigoRule: '#E0E7FF',
}

export function buildExportBaseName(candidateName?: string): string {
  const cleaned = (candidateName ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return cleaned ? `${cleaned}-resume` : 'cora-resume'
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split('\n')
  const lines: string[] = []

  for (const para of paragraphs) {
    const trimmed = para.trim()
    if (!trimmed) {
      lines.push('')
      continue
    }
    const words = trimmed.split(/\s+/)
    let current = ''

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth || !current) {
        current = candidate
      } else {
        lines.push(current)
        current = word
      }
    }
    if (current) lines.push(current)
  }

  return lines
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function renderResumePass(
  ctx: CanvasRenderingContext2D,
  resume: ResumeDocument,
  bullets: VerifiedBullet[],
  template: ResumeTemplateId,
  dryRun: boolean,
): number {
  const isModern = template === 'modern'
  const isMinimal = template === 'minimal'
  const isExecutive = template === 'executive'

  const marginX = isMinimal ? 136 : isExecutive ? 120 : 106
  const startY = isMinimal ? 120 : isModern ? 104 : 96
  const contentWidth = A4_WIDTH - marginX * 2

  const bodyFontFamily = isExecutive
    ? 'Georgia, Cambria, "Times New Roman", Times, serif'
    : '"Inter", ui-sans-serif, system-ui, -apple-system, sans-serif'
  const nameFontFamily = isExecutive
    ? '"Instrument Serif", Georgia, Cambria, "Times New Roman", serif'
    : isModern
      ? '"Inter", ui-sans-serif, system-ui, sans-serif'
      : '"Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, sans-serif'

  const nameColor = COLORS.slateDark
  const headlineColor = isModern
    ? COLORS.indigo
    : isMinimal
      ? COLORS.slateSoft
      : COLORS.slateBody
  const contactColor = isMinimal ? COLORS.slateSoft : COLORS.slateMuted
  const sectionColor = isModern
    ? COLORS.indigo
    : isMinimal
      ? COLORS.slateLight
      : isExecutive
        ? COLORS.slateDark
        : COLORS.slateMuted
  const ruleColor = isModern
    ? COLORS.indigoRule
    : isMinimal
      ? COLORS.ruleLight
      : isExecutive
        ? COLORS.slateLight
        : COLORS.rule

  const sectionGap = isMinimal ? 56 : isExecutive ? 42 : isModern ? 38 : 34
  const bodySize = isExecutive ? 26 : isMinimal ? 24 : 25
  const bodyLineHeight = isMinimal ? 42 : 36

  let y = startY

  if (isModern && !dryRun) {
    ctx.fillStyle = COLORS.indigo
    ctx.fillRect(0, 0, A4_WIDTH, 14)
  }

  // 1. Header
  const nameText = resume.candidateName.trim()
  if (nameText) {
    ctx.font = isExecutive
      ? `400 72px ${nameFontFamily}`
      : isMinimal
        ? `400 54px ${nameFontFamily}`
        : `700 54px ${nameFontFamily}`
    ctx.fillStyle = nameColor
    ctx.textAlign = isExecutive ? 'center' : 'left'
    ctx.textBaseline = 'top'
    if (!dryRun) {
      ctx.fillText(nameText, isExecutive ? A4_WIDTH / 2 : marginX, y)
    }
    y += isExecutive ? 82 : 64
  }

  const headlineText = resume.headline.trim()
  if (headlineText) {
    const renderedHeadline = isExecutive
      ? headlineText.toUpperCase()
      : headlineText
    ctx.font = isMinimal
      ? `400 28px ${bodyFontFamily}`
      : isExecutive
        ? `500 24px ${bodyFontFamily}`
        : `600 28px ${bodyFontFamily}`
    ctx.fillStyle = headlineColor
    ctx.textAlign = isExecutive ? 'center' : 'left'
    if (!dryRun) {
      ctx.fillText(renderedHeadline, isExecutive ? A4_WIDTH / 2 : marginX, y)
    }
    y += 38
  }

  const contactParts = [
    resume.email.trim(),
    resume.phone.trim(),
    resume.location.trim(),
    ...resume.links.map((l) => l.trim()).filter(Boolean),
  ].filter(Boolean)

  if (contactParts.length > 0) {
    const contactLine = contactParts.join('  ·  ')
    ctx.font = `400 22px ${bodyFontFamily}`
    ctx.fillStyle = contactColor
    ctx.textAlign = isExecutive ? 'center' : 'left'
    const lines = wrapTextLines(ctx, contactLine, contentWidth)
    for (const line of lines) {
      if (!dryRun) {
        ctx.fillText(line, isExecutive ? A4_WIDTH / 2 : marginX, y)
      }
      y += 30
    }
  }

  y += isMinimal ? 24 : 18
  if (!dryRun) {
    if (isExecutive) {
      ctx.fillStyle = COLORS.slateDark
      ctx.fillRect(marginX, y, contentWidth, 3)
      ctx.fillStyle = COLORS.slateMuted
      ctx.fillRect(marginX, y + 6, contentWidth, 1)
    } else if (isMinimal) {
      ctx.fillStyle = COLORS.ruleLight
      ctx.fillRect(marginX, y, contentWidth, 1.5)
    } else if (isModern) {
      ctx.fillStyle = COLORS.ruleLight
      ctx.fillRect(marginX, y, contentWidth, 2)
    } else {
      ctx.fillStyle = COLORS.rule
      ctx.fillRect(marginX, y, contentWidth, 2)
    }
  }
  y += isExecutive ? 14 : 6

  ctx.textAlign = 'left'

  function drawSectionHeading(title: string) {
    y += sectionGap
    const label = isMinimal
      ? title.toUpperCase().split('').join(' ')
      : title.toUpperCase()
    ctx.font = isMinimal
      ? `500 20px ${bodyFontFamily}`
      : isExecutive
        ? `600 22px ${bodyFontFamily}`
        : `700 21px ${bodyFontFamily}`
    ctx.fillStyle = sectionColor
    if (!dryRun) {
      ctx.fillText(label, marginX, y)
    }
    y += 30
    if (!isMinimal && !dryRun) {
      ctx.fillStyle = ruleColor
      ctx.fillRect(marginX, y, contentWidth, isExecutive ? 1.8 : 1.5)
    }
    y += isMinimal ? 10 : 18
  }

  function drawEntryHeader(
    leftBold: string,
    leftSuffix: string,
    rightMeta: string,
  ) {
    ctx.font = `400 22px ${bodyFontFamily}`
    const metaWidth = rightMeta ? ctx.measureText(rightMeta).width + 24 : 0
    const maxLeft = contentWidth - metaWidth

    ctx.font = `700 ${bodySize + 1}px ${bodyFontFamily}`
    ctx.fillStyle = COLORS.slateDark
    if (!dryRun) {
      ctx.fillText(leftBold, marginX, y, maxLeft)
    }
    const boldW = Math.min(ctx.measureText(leftBold).width, maxLeft)

    if (leftSuffix && boldW < maxLeft) {
      ctx.font = `400 ${bodySize}px ${bodyFontFamily}`
      ctx.fillStyle = COLORS.slateBody
      if (!dryRun) {
        ctx.fillText(leftSuffix, marginX + boldW, y, maxLeft - boldW)
      }
    }

    if (rightMeta) {
      ctx.font = `400 22px ${bodyFontFamily}`
      ctx.fillStyle = COLORS.slateSoft
      ctx.textAlign = 'right'
      if (!dryRun) {
        ctx.fillText(rightMeta, marginX + contentWidth, y + 2)
      }
      ctx.textAlign = 'left'
    }
    y += bodyLineHeight + 2
  }

  function wrapFormattedLines(
    text: string,
    maxWidth: number,
    regularFont: string,
    boldFont: string,
  ): FormattedSegment[][] {
    const paragraphs = text.split('\n')
    const allLines: FormattedSegment[][] = []

    for (const para of paragraphs) {
      const trimmed = para.trim()
      if (!trimmed) {
        allLines.push([])
        continue
      }

      const rawSegments = parseBoldSegments(trimmed)
      const tokens: FormattedSegment[] = []
      for (const seg of rawSegments) {
        const parts = seg.text.split(/(\s+)/)
        for (const part of parts) {
          if (part) tokens.push({ text: part, bold: seg.bold })
        }
      }

      let currentLine: FormattedSegment[] = []
      let currentWidth = 0

      for (const token of tokens) {
        const isSpace = /^\s+$/.test(token.text)
        if (isSpace && currentLine.length === 0) continue

        ctx.font = token.bold ? boldFont : regularFont
        const tokenWidth = ctx.measureText(token.text).width

        if (
          !isSpace &&
          currentLine.length > 0 &&
          currentWidth + tokenWidth > maxWidth
        ) {
          while (
            currentLine.length > 0 &&
            /^\s+$/.test(currentLine[currentLine.length - 1].text)
          ) {
            currentLine.pop()
          }
          if (currentLine.length > 0) allLines.push(currentLine)
          currentLine = [token]
          currentWidth = tokenWidth
        } else {
          currentLine.push(token)
          currentWidth += tokenWidth
        }
      }

      while (
        currentLine.length > 0 &&
        /^\s+$/.test(currentLine[currentLine.length - 1].text)
      ) {
        currentLine.pop()
      }
      if (currentLine.length > 0) allLines.push(currentLine)
    }

    return allLines
  }

  function drawFormattedLine(
    tokens: FormattedSegment[],
    startX: number,
    lineY: number,
    regularFont: string,
    boldFont: string,
  ) {
    let cursorX = startX
    for (const token of tokens) {
      ctx.font = token.bold ? boldFont : regularFont
      ctx.fillStyle = token.bold ? COLORS.slateDark : COLORS.slateBody
      ctx.fillText(token.text, cursorX, lineY)
      cursorX += ctx.measureText(token.text).width
    }
  }

  function drawBullet(text: string) {
    const regularFont = `400 ${bodySize}px ${bodyFontFamily}`
    const boldFont = `600 ${bodySize}px ${bodyFontFamily}`
    const indent = 30
    const lines = wrapFormattedLines(
      text,
      contentWidth - indent,
      regularFont,
      boldFont,
    )
    for (let i = 0; i < lines.length; i += 1) {
      if (!dryRun) {
        if (i === 0) {
          ctx.font = regularFont
          ctx.fillStyle = isModern ? COLORS.indigo : COLORS.slateBody
          ctx.fillText('•', marginX + 6, y)
        }
        drawFormattedLine(lines[i], marginX + indent, y, regularFont, boldFont)
      }
      y += bodyLineHeight - 2
    }
    y += 6
  }

  // 2. Summary
  if (resume.summary.trim()) {
    drawSectionHeading('Summary')
    const regularFont = `400 ${bodySize}px ${bodyFontFamily}`
    const boldFont = `600 ${bodySize}px ${bodyFontFamily}`
    const lines = wrapFormattedLines(
      resume.summary.trim(),
      contentWidth,
      regularFont,
      boldFont,
    )
    for (const line of lines) {
      if (!dryRun) {
        drawFormattedLine(line, marginX, y, regularFont, boldFont)
      }
      y += bodyLineHeight
    }
  }

  // 3. Technical Skills
  const nonEmptySkills = resume.skills.filter((g) => g.items.length > 0)
  if (nonEmptySkills.length > 0) {
    drawSectionHeading('Technical Skills')
    for (const group of nonEmptySkills) {
      if (isModern) {
        let x = marginX
        const rowH = 38
        ctx.font = `600 23px ${bodyFontFamily}`
        const catText = group.category.trim()
        if (!dryRun) {
          ctx.fillStyle = COLORS.slateDark
          ctx.fillText(catText, x, y + 6)
        }
        x += ctx.measureText(catText).width + 18

        ctx.font = `500 21px ${bodyFontFamily}`
        for (const item of group.items) {
          const label = item.trim()
          if (!label) continue
          const chipW = ctx.measureText(label).width + 24
          if (x + chipW > marginX + contentWidth && x > marginX) {
            x = marginX
            y += rowH + 10
          }
          if (!dryRun) {
            drawRoundedRect(ctx, x, y, chipW, rowH, 8)
            ctx.fillStyle = COLORS.indigoBg
            ctx.fill()
            ctx.strokeStyle = COLORS.indigoBorder
            ctx.lineWidth = 1.5
            ctx.stroke()
            ctx.fillStyle = COLORS.slateDark
            ctx.fillText(label, x + 12, y + 7)
          }
          x += chipW + 10
        }
        y += rowH + 16
      } else {
        const catLabel = `${group.category}: `
        const fullText = `${catLabel}${group.items.join(', ')}`
        ctx.font = `400 ${bodySize}px ${bodyFontFamily}`
        const lines = wrapTextLines(ctx, fullText, contentWidth)
        for (let i = 0; i < lines.length; i += 1) {
          if (!dryRun) {
            if (i === 0 && lines[i].startsWith(catLabel)) {
              ctx.font = `${isMinimal ? 500 : 600} ${bodySize}px ${bodyFontFamily}`
              ctx.fillStyle = isMinimal ? COLORS.slateSoft : COLORS.slateDark
              ctx.fillText(catLabel, marginX, y)
              const offset = ctx.measureText(catLabel).width
              ctx.font = `400 ${bodySize}px ${bodyFontFamily}`
              ctx.fillStyle = COLORS.slateBody
              ctx.fillText(lines[i].slice(catLabel.length), marginX + offset, y)
            } else {
              ctx.font = `400 ${bodySize}px ${bodyFontFamily}`
              ctx.fillStyle = COLORS.slateBody
              ctx.fillText(lines[i], marginX, y)
            }
          }
          y += bodyLineHeight - 2
        }
        y += 6
      }
    }
  }

  // 4. Experience
  if (resume.experience.length > 0) {
    drawSectionHeading('Experience')
    for (const exp of resume.experience) {
      const meta = [exp.period, exp.location].filter(Boolean).join(' · ')
      drawEntryHeader(
        exp.title || 'Role',
        exp.organization ? ` — ${exp.organization}` : '',
        meta,
      )
      const entryBullets = bullets.filter((b) => b.entryId === exp.id)
      for (const b of entryBullets) {
        if (b.text.trim()) drawBullet(b.text.trim())
      }
      y += 12
    }
  }

  // 5. Projects
  if (resume.projects.length > 0) {
    drawSectionHeading('Projects')
    for (const proj of resume.projects) {
      drawEntryHeader(
        proj.title || 'Project',
        proj.organization ? ` · ${proj.organization}` : '',
        proj.period || '',
      )
      const entryBullets = bullets.filter((b) => b.entryId === proj.id)
      for (const b of entryBullets) {
        if (b.text.trim()) drawBullet(b.text.trim())
      }
      y += 12
    }
  }

  // 6. Education
  if (resume.education.length > 0) {
    drawSectionHeading('Education')
    for (const edu of resume.education) {
      const suffixParts = [
        edu.institution ? ` — ${edu.institution}` : '',
        edu.detail ? ` (${edu.detail})` : '',
      ].join('')
      drawEntryHeader(edu.degree || 'Degree', suffixParts, edu.period || '')
      y += 6
    }
  }

  return y + (isMinimal ? 110 : 90)
}

export async function exportResumeAsPng(
  resume: ResumeDocument,
  bullets: VerifiedBullet[],
  template: ResumeTemplateId,
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready
    } catch {
      // Proceed with fallback system fonts
    }
  }

  const measureCanvas = document.createElement('canvas')
  measureCanvas.width = A4_WIDTH
  measureCanvas.height = A4_MIN_HEIGHT
  const measureCtx = measureCanvas.getContext('2d')
  if (!measureCtx) {
    throw new Error('Canvas 2D context is unavailable.')
  }

  const neededHeight = Math.max(
    A4_MIN_HEIGHT,
    Math.ceil(renderResumePass(measureCtx, resume, bullets, template, true)),
  )

  const canvas = document.createElement('canvas')
  canvas.width = A4_WIDTH
  canvas.height = neededHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.')
  }

  ctx.fillStyle = COLORS.white
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  renderResumePass(ctx, resume, bullets, template, false)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result)
        else reject(new Error('Failed to encode resume image.'))
      },
      'image/png',
      1,
    )
  })

  const filename = `${buildExportBaseName(resume.candidateName)}.png`
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
}
