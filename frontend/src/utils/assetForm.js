/** Regras do formulário de ativo, compartilhadas pelo cadastro (US04) e pela edição (US05). */

import { ASSET_STATUSES, ASSET_TYPES } from './assets'
import { todayIso } from './format'

export const EMPTY_ASSET_FORM = {
  title: '',
  asset_type: ASSET_TYPES[0],
  process_number: '',
  deposit_date: '',
  status: ASSET_STATUSES[0],
  authors: '',
  author_email: '',
}

// Na ordem dos campos na tela.
export const REQUIRED_FIELDS = {
  process_number: 'Informe o número do processo.',
  title: 'Informe o título do ativo.',
  deposit_date: 'Informe a data de depósito.',
  status: 'Informe a situação.',
  authors: 'Informe ao menos um inventor/autor.',
}

/** Dica do campo de situação quando o valor salvo não está na lista sugerida. */
export const STATUS_OUTSIDE_LIST_HINT = 'Situação registrada fora da lista padrão; mantida até você escolher outra.'

/** Primeira opção do campo de situação na edição de um ativo gravado sem situação. */
export const STATUS_PLACEHOLDER = 'Selecione a situação'

/** Aviso da edição quando o PUT responde 404: a tela usa a constante para oferecer o link da carteira. */
export const ASSET_GONE_MESSAGE = 'Este ativo não existe mais.'

/** Título do painel que confirma a remoção ou a troca do autor com acesso. */
export const AUTHOR_CONFIRM_TITLE = 'Confirme a mudança do autor com acesso.'

/** Validação rápida no navegador; as regras definitivas ficam na API. */
export function validateAssetForm(form, today = todayIso()) {
  const errors = {}
  for (const [field, message] of Object.entries(REQUIRED_FIELDS)) {
    if (!form[field].trim()) errors[field] = message
  }
  if (form.deposit_date && form.deposit_date > today) {
    errors.deposit_date = 'A data de depósito não pode estar no futuro.'
  }
  return errors
}

/**
 * Corpo enviado ao POST e ao PUT. Sempre com as 7 chaves: o PUT substitui todos os campos e
 * recusa o pedido sem author_email. E-mail em branco vira null (sem autor vinculado).
 */
export function toAssetPayload(form) {
  return {
    title: form.title,
    asset_type: form.asset_type,
    process_number: form.process_number,
    deposit_date: form.deposit_date,
    status: form.status,
    authors: form.authors,
    author_email: form.author_email.trim() || null,
  }
}

/**
 * Valores do formulário a partir do ativo vindo da API (sem id e sem author_user_id).
 * Situação vazia ou só com espaços vira '': assim o select mostra o placeholder, e não a
 * primeira situação da lista.
 */
export function assetToForm(asset) {
  return {
    title: asset.title,
    asset_type: asset.asset_type,
    process_number: asset.process_number,
    deposit_date: asset.deposit_date,
    status: asset.status?.trim() ? asset.status : '',
    authors: asset.authors,
    author_email: asset.author_email ?? '',
  }
}

/**
 * Indica se a situação salva está fora da lista sugerida (a API aceita texto livre).
 * Vazia ou só com espaços não conta: é situação não informada.
 */
export function isStatusOutsideList(current) {
  return Boolean(current?.trim()) && !ASSET_STATUSES.includes(current)
}

/**
 * Opções do campo de situação. Um valor salvo fora da lista vem no topo, para o select mostrar
 * o valor real e não trocá-lo em silêncio. Sempre devolve um array novo.
 */
export function statusOptions(current) {
  return isStatusOutsideList(current) ? [current, ...ASSET_STATUSES] : [...ASSET_STATUSES]
}

/** E-mail comparável: a API busca o autor sem espaços e em minúsculas. */
function normalizeEmail(email) {
  return (email ?? '').trim().toLowerCase()
}

/** O que acontece com o autor vinculado ao salvar: 'kept', 'added', 'removed' ou 'replaced'. */
export function authorChange(initial, current) {
  const before = normalizeEmail(initial)
  const after = normalizeEmail(current)
  if (before === after) return 'kept'
  if (!before) return 'added'
  if (!after) return 'removed'
  return 'replaced'
}

/** Dica do campo de autor quando o autor atual vai deixar de ter acesso; senão, null. */
export function authorChangeHint(change, initialEmail) {
  if (change !== 'removed' && change !== 'replaced') return null
  return `Ao salvar, ${initialEmail.trim()} deixa de ser o autor com acesso deste ativo.`
}

/**
 * Texto do painel de confirmação. O sistema não sabe o perfil do e-mail antigo (uma conta NIT
 * continua vendo tudo), por isso a perda de acesso e de alertas vem condicionada.
 */
export function authorConfirmText(change, initialEmail, currentEmail) {
  const parts = [
    `${initialEmail.trim()} deixa de ser o autor com acesso.`,
    'Se for uma conta de autor, ela perde o acesso a este ativo e os alertas que recebeu sobre ele são apagados.',
  ]
  if (change === 'replaced') {
    parts.push(`${currentEmail.trim()} passa a acompanhar o ativo, mas não recebe os alertas antigos.`)
  }
  parts.push('O histórico de despachos continua na linha do tempo.')
  return parts.join(' ')
}

/** 422 de regra de negócio sobre o autor (mensagem única), e não de validação por campo. */
function isAuthorError(err) {
  return err.status === 422 && err.message.includes('AUTOR')
}

/**
 * Converte o erro do salvamento em { fieldErrors, formError }.
 * mode 'create' (cadastro) ou 'edit' (edição). Na edição, o 409 serve tanto para número
 * duplicado quanto para número bloqueado por despachos: o detalhe do back-end vai no campo.
 */
export function saveErrorFeedback(err, { mode, initialAuthorEmail = null, sentAuthorEmail = null } = {}) {
  if (mode === 'edit') {
    if (err.status === 404) {
      return { fieldErrors: {}, formError: ASSET_GONE_MESSAGE }
    }
    if (err.status === 409) {
      return { fieldErrors: { process_number: err.message }, formError: 'Revise o número do processo.' }
    }
    if (isAuthorError(err) && normalizeEmail(sentAuthorEmail) === normalizeEmail(initialAuthorEmail)) {
      // Dado antigo: o vínculo atual aponta para uma conta que não tem perfil AUTOR.
      return {
        fieldErrors: {
          author_email:
            'O e-mail vinculado hoje não é de uma conta com perfil AUTOR. Remova-o ou informe outro autor para salvar.',
        },
        formError: 'Revise o autor com acesso.',
      }
    }
  } else if (err.status === 409) {
    return { fieldErrors: { process_number: err.message }, formError: 'Este número de processo já está na carteira.' }
  }

  if (isAuthorError(err)) {
    return { fieldErrors: { author_email: err.message }, formError: 'Não encontramos o autor informado.' }
  }
  return { fieldErrors: err.fieldErrors ?? {}, formError: err.message }
}

/** Caminho da tela de edição do ativo. */
export function editAssetPath(id) {
  return `/ativos/${id}/editar`
}
