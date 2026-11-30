/** Regras de apresentação da tela de detalhe do ativo (US05) e da linha do tempo (US14). */

import { daysBetween, deadlineInfo } from './alerts'
import { formatDate, todayIso } from './format'

/** Maior id aceito na URL: limite de um inteiro de 32 bits, para não estourar a coluna no banco. */
export const MAX_ASSET_ID = 2147483647

/** Complemento com mais caracteres que isto é longo e fica recolhido. */
export const COMPLEMENT_LONG_LENGTH = 240

/** Mensagem do card de dados quando o ativo falha mas a linha do tempo mostra que a API está no ar. */
export const ASSET_DATA_ERROR_MESSAGE =
  'Não foi possível carregar os dados deste ativo. Tente de novo mais tarde ou avise a equipe técnica.'

/**
 * Id do ativo a partir do parâmetro da URL. Devolve o número ou null quando o texto não é um
 * inteiro positivo sem zeros à esquerda (até MAX_ASSET_ID); com null, a tela nem chama a API.
 */
export function parseAssetId(param) {
  if (typeof param !== 'string' || !/^[1-9]\d{0,9}$/.test(param)) return null
  const id = Number(param)
  return id <= MAX_ASSET_ID ? id : null
}

/**
 * Selo de prazo de um despacho da linha do tempo: { tone, label, highlight }.
 * Segue os alertas (deadlineInfo), com uma diferença: prazo vencido fica neutro e sem destaque,
 * porque o sistema não sabe se a providência foi tomada e não pode afirmar que está pendente.
 * Despacho informativo continua informativo mesmo que venha com data.
 */
export function timelineDeadlineInfo(entry, today = todayIso()) {
  if (!entry.requires_action) return { ...deadlineInfo(entry, today), highlight: false }
  if (entry.deadline && daysBetween(today, entry.deadline) < 0) {
    return {
      tone: 'neutral',
      label: `Prazo da providência encerrado em ${formatDate(entry.deadline)}`,
      highlight: false,
    }
  }
  return { ...deadlineInfo(entry, today), highlight: true }
}

/**
 * Como mostrar o complemento publicado: null quando não há texto (nulo, vazio ou só espaços);
 * senão { text, long }, com long = true acima de COMPLEMENT_LONG_LENGTH caracteres.
 */
export function complementDisplay(complement) {
  const text = complement?.trim()
  if (!text) return null
  return { text, long: text.length > COMPLEMENT_LONG_LENGTH }
}

/**
 * Mensagem do card de dados quando o GET do ativo falha.
 * Status 0 é o que o navegador entrega tanto com a API fora do ar quanto com um 500 sem
 * cabeçalho CORS (DT-13). Se a linha do tempo carregou, a API está no ar: o problema é o ativo.
 */
export function assetErrorMessage(error, { timelineLoaded = false } = {}) {
  if (!error) return null
  if (error.status === 0 && timelineLoaded) return ASSET_DATA_ERROR_MESSAGE
  return error.message
}
