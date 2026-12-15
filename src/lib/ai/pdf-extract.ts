import zlib from 'node:zlib'

function decodePdfLiteralString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\')
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)))
}

function decodePdfHexString(hex: string): string {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '')
  if (clean.length < 2) return ''
  const buf = Buffer.from(clean.length % 2 === 0 ? clean : `${clean}0`, 'hex')
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    let out = ''
    for (let i = 2; i + 1 < buf.length; i += 2) {
      out += String.fromCharCode((buf[i] << 8) | buf[i + 1])
    }
    return out
  }
  return buf.toString('latin1')
}

function extractTextOperators(chunk: string): string {
  const parts: string[] = []
  // Match BT ... ET text blocks
  const btBlocks = chunk.match(/BT[\s\S]*?ET/g) ?? [chunk]
  for (const block of btBlocks) {
    // Tj / ' / " literal strings: (text) Tj
    const tjRegex = /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")/g
    let m: RegExpExecArray | null
    while ((m = tjRegex.exec(block)) !== null) {
      const inner = m[0].replace(/\)\s*(?:Tj|'|")$/, '').slice(1)
      parts.push(decodePdfLiteralString(inner))
    }
    // Hex strings: <FEFF...> Tj
    const hexRegex = /<([0-9a-fA-F\s]+)>\s*Tj/g
    while ((m = hexRegex.exec(block)) !== null) {
      parts.push(decodePdfHexString(m[1]))
    }
    // TJ arrays: [(Hello) -20 (World)] TJ
    const tjArrRegex = /\[([\s\S]*?)\]\s*TJ/g
    while ((m = tjArrRegex.exec(block)) !== null) {
      const arrBody = m[1]
      const segRegex = /\((?:\\.|[^\\()])*\)|<([0-9a-fA-F\s]+)>/g
      let seg: RegExpExecArray | null
      const lineParts: string[] = []
      while ((seg = segRegex.exec(arrBody)) !== null) {
        if (seg[0].startsWith('(')) {
          lineParts.push(decodePdfLiteralString(seg[0].slice(1, -1)))
        } else if (seg[1]) {
          lineParts.push(decodePdfHexString(seg[1]))
        }
      }
      if (lineParts.length > 0) parts.push(lineParts.join(''))
    }
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * Pure-Node PDF text extractor (no native canvas/worker dependencies).
 * Decompresses FlateDecode streams and extracts BT/ET text operators.
 */
export function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString('latin1')
  const collected: string[] = []

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g
  let match: RegExpExecArray | null
  while ((match = streamRegex.exec(raw)) !== null) {
    const streamBytes = Buffer.from(match[1], 'latin1')
    let textChunk = ''
    try {
      textChunk = zlib.inflateSync(streamBytes).toString('latin1')
    } catch {
      try {
        textChunk = zlib.inflateRawSync(streamBytes).toString('latin1')
      } catch {
        textChunk = match[1]
      }
    }
    const extracted = extractTextOperators(textChunk)
    if (extracted) collected.push(extracted)
  }

  if (collected.length === 0) {
    const fallback = extractTextOperators(raw)
    if (fallback) collected.push(fallback)
  }

  return collected
    .join('\n')
    .replace(/\s+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function extractTextFromUploadedFile(
  buffer: Buffer,
  mime: string,
  filename: string,
): string {
  const lower = filename.toLowerCase()
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) {
    return extractTextFromPdfBuffer(buffer)
  }
  return buffer.toString('utf8').trim()
}
