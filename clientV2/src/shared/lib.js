export function formatAge(dateString) {
  if (!dateString) {
    return '0 d'
  }
  const date = new Date(dateString)
  const now = new Date()
  const diffTime = Math.abs(now - date)
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24))
  return `${diffDays} d`
}

export function formatPercent(val, total) {
  if (!total) {
    return '0%'
  }
  const pct = (val / total) * 100
  if (pct > 0 && pct < 1) {
    return '<1%'
  }
  if (pct > 99 && pct < 100) {
    return '>99%'
  }
  return `${pct.toFixed(1)}%`
}

export function formatDateTimeString(date) {
  if (!date) { return '' }
  const d = new Date(date)
  if (isNaN(d)) { return '' }

  const isoLike = d.toLocaleString('sv-SE', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).replace(',', '')

  const tz = Intl.DateTimeFormat('en-US', { timeZoneName: 'short' })
    .formatToParts(d)
    .find(part => part.type === 'timeZoneName')
    ?.value || ''

  return `${isoLike} ${tz}`
}

export function calculateCora(metrics) {
  if (!metrics) {
    return null
  }

  const m = metrics.metrics || metrics

  const weights = {
    catI: 10,
    catII: 4,
    catIII: 1,
  }

  const assessments = m.assessmentsBySeverity
  const assessed = m.assessedBySeverity
  const findings = m.findings

  // CAT I (High)
  const assignedHigh = assessments.high
  const assessedHigh = assessed.high
  const findingsHigh = findings.high
  const rawCatI = assignedHigh > 0 ? ((assignedHigh - assessedHigh) + findingsHigh) / assignedHigh : 0

  // CAT II (Medium)
  const assignedMed = assessments.medium
  const assessedMed = assessed.medium
  const findingsMed = findings.medium
  const rawCatII = assignedMed > 0 ? ((assignedMed - assessedMed) + findingsMed) / assignedMed : 0

  // CAT III (Low)
  const assignedLow = assessments.low
  const assessedLow = assessed.low
  const findingsLow = findings.low
  const rawCatIII = assignedLow > 0 ? ((assignedLow - assessedLow) + findingsLow) / assignedLow : 0

  let totalWeight = 0
  let totalWeightedRisk = 0

  if (assignedHigh > 0) {
    totalWeightedRisk += rawCatI * weights.catI
    totalWeight += weights.catI
  }

  if (assignedMed > 0) {
    totalWeightedRisk += rawCatII * weights.catII
    totalWeight += weights.catII
  }

  if (assignedLow > 0) {
    totalWeightedRisk += rawCatIII * weights.catIII
    totalWeight += weights.catIII
  }

  const weightedAvg = totalWeight > 0 ? totalWeightedRisk / totalWeight : 0

  const weightedCatI = totalWeight > 0 && assignedHigh > 0 ? (rawCatI * weights.catI) / totalWeight : 0
  const weightedCatII = totalWeight > 0 && assignedMed > 0 ? (rawCatII * weights.catII) / totalWeight : 0
  const weightedCatIII = totalWeight > 0 && assignedLow > 0 ? (rawCatIII * weights.catIII) / totalWeight : 0

  let riskRating = ''
  const isVeryLowRisk = rawCatI === 0 && rawCatII === 0 && rawCatIII === 0
  const isLowRisk = rawCatI === 0 && rawCatII < 0.05 && rawCatIII < 0.05

  if (isVeryLowRisk) {
    riskRating = 'Very Low'
  }
  else if (isLowRisk) {
    riskRating = 'Low'
  }
  else if (weightedAvg >= 0.2) {
    riskRating = 'Very High'
  }
  else if (weightedAvg >= 0.1) {
    riskRating = 'High'
  }
  else if (weightedAvg > 0) {
    riskRating = 'Moderate'
  }

  return {
    weightedAvg: weightedAvg * 100,
    riskRating,
    catI: (assignedHigh - assessedHigh) + findingsHigh,
    catII: (assignedMed - assessedMed) + findingsMed,
    catIII: (assignedLow - assessedLow) + findingsLow,
    percentages: {
      catI: rawCatI,
      catII: rawCatII,
      catIII: rawCatIII,
    },
    weightedContributions: {
      catI: weightedCatI,
      catII: weightedCatII,
      catIII: weightedCatIII,
    },
  }
}

// Global fill class (style.css) for a riskRating string minted by calculateCora.
export function coraRiskClass(riskRating) {
  switch (riskRating) {
    case 'Very High': return 'sm-cora-risk-very-high'
    case 'High': return 'sm-cora-risk-high'
    case 'Moderate': return 'sm-cora-risk-moderate'
    case 'Low': return 'sm-cora-risk-low'
    case 'Very Low': return 'sm-cora-risk-very-low'
    default: return ''
  }
}

export function filenameComponentFromDate(date = new Date()) {
  let d = new Date(date)
  // Caller-supplied dates can come from user-loaded files; fall back to now
  if (Number.isNaN(d.getTime())) {
    d = new Date()
  }
  return d.toISOString().replace(/:|\d{2}\.\d{3}/g, '')
}

const localeNumberFormat = new Intl.NumberFormat()

/** Locale-formatted number; nullish/non-numbers render as '0'. */
export function formatNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? localeNumberFormat.format(n) : '0'
}

/** Lowercase extension of a filename or path ('' when there is no dot). */
export function fileExtension(name) {
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
}

/** ['ckl', 'xml'] -> '.ckl and .xml' (or '.ckl, .cklb or .xml' with conjunction 'or'). */
export function formatExtensionList(extensions, conjunction = 'and') {
  const list = extensions.map(ext => `.${ext}`)
  return list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} ${conjunction} ${list.at(-1)}`
}

export function filenameEscaped(value) {
  /**
   * Regexes match characters that need to be escaped in filenames.
   * @type {RegExp}
   */
  const osReserved = /[/\\:*"?<>|]/g
  const controlChars = /[\x00-\x1F]/g

  /**
   * Map of characters to their corresponding named HTML entities.
   * @type {Object.<string, string>}
   */
  const osReserveReplace = {
    '/': '&sol;',
    '\\': '&bsol;',
    ':': '&colon;',
    '*': '&ast;',
    '"': '&quot;',
    '?': '&quest;',
    '<': '&lt;',
    '>': '&gt;',
    '|': '&vert;',
  }

  return value.toString()
    .replace(osReserved, match => osReserveReplace[match])
    .replace(controlChars, match => `&#x${match.charCodeAt(0).toString().padStart(2, '0')};`)
    .substring(0, 255)
}

export function formatBytes(bytes) {
  if (bytes == null) { return '—' }
  if (bytes < 1024) { return `${bytes} B` }
  const kb = bytes / 1024
  if (kb < 1024) { return `${kb.toFixed(2)} KB` }
  return `${(kb / 1024).toFixed(2)} MB`
}

export function durationToNow(date) {
  if (!date) { return '' }
  if (!(date instanceof Date)) {
    date = new Date(date)
  }
  let d = Math.abs(date - new Date()) / 1000 // delta
  if (Number.isNaN(d)) { return '' } // Safety check

  const r = {} // result
  const s = { // structure
    day: 86400,
    hour: 3600,
    minute: 60,
    second: 1,
  }

  Object.keys(s).forEach((key) => {
    r[key] = Math.floor(d / s[key])
    d -= r[key] * s[key]
  })

  return r.day > 0 ? `${r.day} d` : r.hour > 0 ? `${r.hour} h` : r.minute > 0 ? `${r.minute} m` : `now`
}

export function formatSize(bytes) {
  if (!bytes) {
    return ''
  }
  if (bytes < 1024) {
    return `${bytes} B`
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
