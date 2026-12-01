const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/**
 * Formata uma data ISO "AAAA-MM-DD" como "12 mar 2023", no padrão do protótipo.
 * Não usa `new Date()`: ele interpretaria a string em UTC e, no fuso do Brasil,
 * mostraria o dia anterior.
 */
export function formatDate(isoDate) {
  if (!isoDate) return '—'
  const [year, month, day] = isoDate.split('-')
  return `${day} ${MONTHS[Number(month) - 1]} ${year}`
}

// Data e hora em UTC sem fuso, como a API grava ("2026-12-01T14:03:22.123456"); aceita também com "Z".
const UTC_DATE_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?Z?$/

/**
 * Converte data e hora em UTC sem fuso num Date, ou null se for inválida.
 * Sem o "Z", `new Date()` leria a string no fuso local e erraria a hora.
 */
export function parseUtcDateTime(value) {
  if (typeof value !== 'string') return null
  const match = UTC_DATE_TIME.exec(value)
  if (!match) return null
  const normalized = `${match[1]}:${match[2] ?? '00'}`
  const date = new Date(`${normalized}Z`)
  // Confere a volta: datas como 31/02 não podem virar 03/03.
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 19) !== normalized) return null
  return date
}

const BRASILIA_PARTS = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: 'numeric',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/**
 * Formata data e hora em UTC sem fuso como "30 nov 2026, 22:30", no horário de Brasília.
 * Monta o texto com formatToParts: o formato padrão do pt-BR sairia "30 de nov. de 2026".
 */
export function formatDateTime(utcDateTime) {
  const date = parseUtcDateTime(utcDateTime)
  if (!date) return '—'
  const parts = Object.fromEntries(BRASILIA_PARTS.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.day} ${MONTHS[Number(parts.month) - 1]} ${parts.year}, ${parts.hour}:${parts.minute}`
}

/** Data de hoje no formato "AAAA-MM-DD", no fuso local (para o atributo max do input date). */
export function todayIso() {
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export const ROLE_LABELS = {
  NIT: 'Equipe do NIT',
  AUTOR: 'Inventor(a)',
}

/**
 * Nome de exibição derivado do e-mail ("fernanda.costa@..." → "Fernanda Costa").
 * Quando não há separador no endereço, mostra o próprio e-mail.
 */
export function displayName(email = '') {
  const local = email.split('@')[0]
  if (!/[._-]/.test(local)) return email
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

/** Iniciais para o avatar: "Fernanda Costa" → "FC"; "nit@instituicao.edu.br" → "NI". */
export function initials(name = '') {
  const words = name.split('@')[0].split(/[\s._-]+/).filter(Boolean)
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase()
  return (words[0] ?? '?').slice(0, 2).toUpperCase()
}

/** Primeiro nome para saudações ("Fernanda Costa" → "Fernanda"). */
export function firstName(email = '') {
  const name = displayName(email)
  return name.includes('@') ? '' : name.split(' ')[0]
}
