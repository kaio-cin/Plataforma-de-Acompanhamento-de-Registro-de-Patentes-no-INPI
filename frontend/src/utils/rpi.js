import { formatDate, parseUtcDateTime } from './format'

// --- Situação da edição -----------------------------------------------------------------------

const STATUS_TONES = {
  Processada: 'success',
  Processando: 'info',
  Erro: 'critical',
  Baixada: 'neutral',
}

/** Tom do Badge para a situação da edição. Valor desconhecido fica neutro. */
export function statusTone(status) {
  return STATUS_TONES[status] ?? 'neutral'
}

// Mesmo tempo-limite do back-end (PROCESSING_TIMEOUT em rpi_processing_service.py).
export const PROCESSING_TIMEOUT_MS = 10 * 60 * 1000

/**
 * Edição em "Processando" há MAIS de 10 minutos (ou sem data): provavelmente interrompida, e o
 * back-end já aceita processá-la de novo. `processed_at` vem em UTC sem fuso.
 */
export function isStaleProcessing(edition, now = new Date()) {
  if (edition?.status !== 'Processando') return false
  const startedAt = parseUtcDateTime(edition.processed_at)
  // Data ausente (ou ilegível): o back-end trata como reserva vencida.
  if (!startedAt) return true
  return now.getTime() - startedAt.getTime() > PROCESSING_TIMEOUT_MS
}

/** "Processar de novo" na linha: só para edição em "Erro" ou presa em "Processando". */
export function canReprocess(edition, now) {
  return edition?.status === 'Erro' || isStaleProcessing(edition, now)
}

/** "1 despacho da carteira", "12 despachos da carteira" (só os de processos cadastrados). */
export function dispatchCountLabel(n) {
  return count(n ?? 0, 'despacho da carteira', 'despachos da carteira')
}

// --- Andamento do "Processar agora" -----------------------------------------------------------

/** Aviso de andamento; com `number` (pedido de uma edição específica), diz qual é. */
export function progressMessage(number = null) {
  const edition = number == null ? 'a RPI' : `a RPI ${number}`
  return (
    `Processando ${edition}… Isso pode levar alguns minutos. ` +
    'Você pode sair desta tela: o processamento continua no servidor.'
  )
}

/** Tempo decorrido: "há 45 s", "há 1 min 20 s", "há 1 h 5 min". Valor negativo ou inválido vira 0. */
export function formatElapsed(ms) {
  const total = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  if (hours > 0) return `há ${hours} h ${minutes} min`
  if (minutes > 0) return `há ${minutes} min ${seconds} s`
  return `há ${seconds} s`
}

// --- Erros do "Processar agora" ---------------------------------------------------------------

const NO_RESPONSE =
  'Não recebemos a resposta do servidor. O processamento pode ter terminado ou ainda estar em andamento: ' +
  'atualize a lista antes de tentar de novo.'

const GENERIC_ERROR = 'Não foi possível processar a RPI. Tente de novo mais tarde.'

/** Junta a mensagem do back-end com um complemento que ela não traz. */
function withHint(detail, hint, fallback) {
  return detail ? `${detail} ${hint}` : fallback
}

/**
 * Mensagem e tom (os do Alert: error ou info) para um erro do POST /rpi/process.
 * Os complementos não repetem o que a mensagem do back-end já diz. Com `number` (pedido de uma
 * edição específica), a mensagem sempre diz qual edição foi.
 */
export function processErrorMessage(err, number = null) {
  const { tone, message } = baseErrorMessage(err)
  if (number == null || message.includes(`RPI ${number}`)) return { tone, message }
  return { tone, message: `RPI ${number}: ${message}` }
}

function baseErrorMessage(err) {
  const status = err?.status
  // Só confia no texto de um erro da API; erro inesperado do JavaScript não vai para a tela.
  const detail = typeof status === 'number' && err.message ? err.message : null

  switch (status) {
    case 0:
      // A mensagem do client.js ("Verifique se a API está em execução") enganaria: o POST é longo e
      // pode ter dado certo no servidor (queda de conexão, proxy, ou 500 sem cabeçalho CORS).
      return { tone: 'error', message: NO_RESPONSE }
    case 404:
      // Back-end: "A RPI N ainda não foi publicada pelo INPI."
      return {
        tone: 'info',
        message: withHint(detail, 'Tente de novo mais tarde.', 'Esta edição da RPI ainda não foi publicada pelo INPI.'),
      }
    case 409:
      // Back-end: "A RPI N já está sendo processada. Tente de novo em alguns minutos."
      return {
        tone: 'info',
        message: withHint(
          detail,
          'Pode ser outra pessoa da equipe ou a coleta automática.',
          'Esta edição já está sendo processada. Tente de novo em alguns minutos.',
        ),
      }
    case 422:
      // O detail do 422 é a lista do Pydantic, em inglês: o client.js já o troca por texto genérico.
      return { tone: 'error', message: 'Número de edição inválido. Use um número entre 1 e 99999.' }
    case 500:
      // Não afirma que a edição ficou em "Erro": há falhas em que nada é gravado.
      return {
        tone: 'error',
        message: withHint(detail, 'Atualize a lista para ver a situação da edição.', GENERIC_ERROR),
      }
    case 502:
      // Download, arquivo do INPI ilegível ou disco local; as mensagens não sugerem nova tentativa.
      return { tone: 'error', message: withHint(detail, 'Tente de novo mais tarde.', GENERIC_ERROR) }
    default:
      // 401 (o client.js já encerra a sessão), 403 e outros: a mensagem do back-end já basta.
      return { tone: 'error', message: detail ?? GENERIC_ERROR }
  }
}

// --- Resumo da resposta 200 -------------------------------------------------------------------

function count(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`
}

/** "a", "a e b", "a, b e c". */
function joinList(items) {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`
}

/** Título do resumo: "RPI 2917, de 01 dez 2026, processada." */
export function summaryTitle(result) {
  const edition = result?.edition ?? {}
  return `RPI ${edition.number}, de ${formatDate(edition.publication_date)}, processada.`
}

// Linhas do resumo que pedem ação de alguém (conferir glossário ou cadastro).
export const ATTENTION_KEYS = new Set(['codigos', 'natureza', 'duplicidade'])

/** Separa as linhas do resumo em informativas e as que pedem conferência. */
export function splitSummaryLines(lines) {
  return {
    regular: lines.filter((line) => !ATTENTION_KEYS.has(line.key)),
    attention: lines.filter((line) => ATTENTION_KEYS.has(line.key)),
  }
}

const NUMBER = new Intl.NumberFormat('pt-BR')

/** "Detalhes técnicos" do resumo, em linguagem simples: [{ key, label, value }]. */
export function technicalDetails(result) {
  return [
    {
      key: 'total',
      label: 'Despachos publicados nesta edição (de todos os processos, não só os da carteira)',
      value: NUMBER.format(result.total_in_rpi ?? 0),
    },
    {
      key: 'ignorados',
      label: 'Despachos que o sistema não conseguiu ler e deixou de fora',
      value: NUMBER.format(result.skipped_by_parser ?? 0),
    },
    {
      key: 'repetidos',
      label: 'Despachos repetidos na revista, considerados uma vez só',
      value: NUMBER.format(result.duplicates_in_rpi ?? 0),
    },
  ]
}

/**
 * Linhas do resumo do "Processar agora", em linguagem simples: [{ key, text }].
 * Os números técnicos (total da RPI, ignorados pelo leitor, repetidos) ficam fora.
 */
export function summaryLines(result) {
  const lines = []
  const matched = result.matched ?? 0

  if (matched === 0) {
    lines.push({ key: 'despachos', text: 'Nenhum despacho desta edição é de processo cadastrado na carteira.' })
  } else {
    const parts = []
    if (result.new_dispatches > 0) parts.push(count(result.new_dispatches, 'novo', 'novos'))
    if (result.existing_dispatches > 0) {
      parts.push(count(result.existing_dispatches, 'já registrado antes', 'já registrados antes'))
    }
    const detail = parts.length > 0 ? ` (${parts.join(' e ')})` : ''
    lines.push({
      key: 'despachos',
      text:
        matched === 1
          ? `1 despacho desta edição é de um processo da carteira${detail}.`
          : `${matched} despachos desta edição são de processos da carteira${detail}.`,
    })

    const alerts = result.alerts_created ?? 0
    lines.push({
      key: 'alertas',
      text:
        alerts === 0
          ? 'Nenhum alerta novo foi criado.'
          : `${count(alerts, 'alerta criado', 'alertas criados')}. Os e-mails dos alertas são enviados em seguida.`,
    })
  }

  const unknown = result.unknown_codes ?? []
  if (unknown.length > 0) {
    const codes = joinList(
      unknown.map((item) => `${item.code} (${item.asset_type}, ${count(item.count, 'despacho', 'despachos')})`),
    )
    lines.push({
      key: 'codigos',
      text:
        unknown.length === 1
          ? `Código fora do glossário: ${codes}. O sistema não calcula prazo nem marca providência para ele: ` +
            'confira na RPI se o despacho exige alguma ação.'
          : `Códigos fora do glossário: ${codes}. O sistema não calcula prazo nem marca providência para eles: ` +
            'confira na RPI se esses despachos exigem alguma ação.',
    })
  }

  const mismatches = result.type_mismatches ?? []
  if (mismatches.length > 0) {
    lines.push({
      key: 'natureza',
      text:
        mismatches.length === 1
          ? `O processo ${mismatches[0]} aparece na RPI com natureza diferente da cadastrada. Confira o cadastro.`
          : `Os processos ${joinList(mismatches)} aparecem na RPI com natureza diferente da cadastrada. Confira o cadastro.`,
    })
  }

  const ambiguous = result.ambiguous_processes ?? []
  if (ambiguous.length > 0) {
    lines.push({
      key: 'duplicidade',
      text:
        ambiguous.length === 1
          ? `O número ${ambiguous[0]} está cadastrado em mais de um ativo, e o despacho foi ligado a só um deles. ` +
            'Confira o cadastro.'
          : `Os números ${joinList(ambiguous)} estão cadastrados em mais de um ativo, e cada despacho foi ligado a ` +
            'só um deles. Confira o cadastro.',
    })
  }

  return lines
}
