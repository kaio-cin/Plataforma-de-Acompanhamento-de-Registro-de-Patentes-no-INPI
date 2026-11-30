import { describe, expect, it } from 'vitest'

import { ApiError } from '../api/client'
import {
  ASSET_DATA_ERROR_MESSAGE,
  assetErrorMessage,
  complementDisplay,
  MAX_ASSET_ID,
  parseAssetId,
  timelineDeadlineInfo,
} from './assetDetail'

const TODAY = '2026-11-28'

const entry = (overrides = {}) => ({
  id: 1,
  edition_number: 2917,
  publication_date: '2026-11-24',
  dispatch_code: '6.1',
  dispatch_description: 'Exigência técnica',
  dispatch_plain_description: 'O INPI pediu ajustes no pedido.',
  requires_action: true,
  deadline: '2027-02-22',
  complement: null,
  ...overrides,
})

describe('parseAssetId', () => {
  it('aceita inteiros positivos', () => {
    expect(parseAssetId('7')).toBe(7)
    expect(parseAssetId('1')).toBe(1)
    expect(parseAssetId('120')).toBe(120)
  })

  it.each(['abc', '0', '-1', '1.5', '007', '', ' 7', '7 ', '1e3', '99999999999'])('recusa "%s"', (param) => {
    expect(parseAssetId(param)).toBeNull()
  })

  it('recusa parâmetro ausente', () => {
    expect(parseAssetId(undefined)).toBeNull()
    expect(parseAssetId(null)).toBeNull()
  })

  it('o limite é o maior inteiro de 32 bits', () => {
    expect(MAX_ASSET_ID).toBe(2147483647)
    expect(parseAssetId('2147483647')).toBe(2147483647)
    expect(parseAssetId('2147483648')).toBeNull()
  })
})

describe('timelineDeadlineInfo', () => {
  it('informativo é neutro e sem destaque', () => {
    expect(timelineDeadlineInfo(entry({ requires_action: false, deadline: null }), TODAY)).toEqual({
      tone: 'neutral',
      label: 'Informativo',
      highlight: false,
    })
  })

  it('informativo continua informativo mesmo com data', () => {
    expect(timelineDeadlineInfo(entry({ requires_action: false, deadline: '2026-12-01' }), TODAY)).toEqual({
      tone: 'neutral',
      label: 'Informativo',
      highlight: false,
    })
    expect(timelineDeadlineInfo(entry({ requires_action: false, deadline: '2026-11-01' }), TODAY)).toEqual({
      tone: 'neutral',
      label: 'Informativo',
      highlight: false,
    })
  })

  it('prazo vencido não afirma pendência: neutro e sem destaque', () => {
    expect(timelineDeadlineInfo(entry({ deadline: '2024-03-12' }), TODAY)).toEqual({
      tone: 'neutral',
      label: 'Prazo da providência encerrado em 12 mar 2024',
      highlight: false,
    })
  })

  it('prazo de ontem já está encerrado', () => {
    expect(timelineDeadlineInfo(entry({ deadline: '2026-11-27' }), TODAY)).toEqual({
      tone: 'neutral',
      label: 'Prazo da providência encerrado em 27 nov 2026',
      highlight: false,
    })
  })

  it('vence hoje segue os alertas, com destaque', () => {
    expect(timelineDeadlineInfo(entry({ deadline: TODAY }), TODAY)).toEqual({
      tone: 'critical',
      label: 'Vence hoje',
      highlight: true,
    })
  })

  it('vence amanhã segue os alertas, com destaque', () => {
    expect(timelineDeadlineInfo(entry({ deadline: '2026-11-29' }), TODAY)).toEqual({
      tone: 'warning',
      label: 'Vence amanhã · 29 nov 2026',
      highlight: true,
    })
  })

  it('prazo distante segue os alertas, com destaque', () => {
    expect(timelineDeadlineInfo(entry({ deadline: '2027-02-22' }), TODAY)).toEqual({
      tone: 'info',
      label: 'Prazo: 22 fev 2027',
      highlight: true,
    })
  })

  it('exige ação sem data segue os alertas, com destaque', () => {
    expect(timelineDeadlineInfo(entry({ deadline: null }), TODAY)).toEqual({
      tone: 'warning',
      label: 'Exige ação · prazo no despacho',
      highlight: true,
    })
  })
})

describe('complementDisplay', () => {
  it('não exibe complemento nulo, vazio ou só com espaços', () => {
    expect(complementDisplay(null)).toBeNull()
    expect(complementDisplay(undefined)).toBeNull()
    expect(complementDisplay('')).toBeNull()
    expect(complementDisplay('   \n ')).toBeNull()
  })

  it('complemento curto aparece direto', () => {
    expect(complementDisplay('Prazo de 60 dias.')).toEqual({ text: 'Prazo de 60 dias.', long: false })
  })

  it('até 240 caracteres é curto; 241 já é longo', () => {
    expect(complementDisplay('a'.repeat(240))).toEqual({ text: 'a'.repeat(240), long: false })
    expect(complementDisplay('a'.repeat(241))).toEqual({ text: 'a'.repeat(241), long: true })
  })
})

describe('assetErrorMessage', () => {
  const offline = new ApiError(0, 'Não foi possível conectar ao servidor. Verifique se a API está em execução.')

  it('sem erro, sem mensagem', () => {
    expect(assetErrorMessage(null, { timelineLoaded: true })).toBeNull()
  })

  it('status 0 com a linha do tempo carregada indica problema no ativo, não na conexão', () => {
    expect(assetErrorMessage(offline, { timelineLoaded: true })).toBe(ASSET_DATA_ERROR_MESSAGE)
    expect(ASSET_DATA_ERROR_MESSAGE).toBe(
      'Não foi possível carregar os dados deste ativo. Tente de novo mais tarde ou avise a equipe técnica.',
    )
  })

  it('status 0 sem a linha do tempo carregada mantém a mensagem de conexão', () => {
    expect(assetErrorMessage(offline, { timelineLoaded: false })).toBe(offline.message)
    expect(assetErrorMessage(offline)).toBe(offline.message)
  })

  it('outros erros mantêm a própria mensagem', () => {
    const notFound = new ApiError(404, 'Ativo não encontrado.')
    expect(assetErrorMessage(notFound, { timelineLoaded: true })).toBe('Ativo não encontrado.')
  })
})
