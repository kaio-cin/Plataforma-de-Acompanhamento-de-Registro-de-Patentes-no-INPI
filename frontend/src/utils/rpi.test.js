import { describe, expect, it } from 'vitest'

import { ApiError } from '../api/client'
import {
  canReprocess,
  dispatchCountLabel,
  formatElapsed,
  isStaleProcessing,
  processErrorMessage,
  progressMessage,
  splitSummaryLines,
  statusTone,
  summaryLines,
  summaryTitle,
  technicalDetails,
} from './rpi'

describe('statusTone', () => {
  it('dá um tom para cada situação da edição', () => {
    expect(statusTone('Processada')).toBe('success')
    expect(statusTone('Processando')).toBe('info')
    expect(statusTone('Erro')).toBe('critical')
    expect(statusTone('Baixada')).toBe('neutral')
  })

  it('usa o tom neutro para valor desconhecido', () => {
    expect(statusTone('Arquivada')).toBe('neutral')
    expect(statusTone(undefined)).toBe('neutral')
  })
})

describe('dispatchCountLabel', () => {
  it('usa singular e plural, deixando claro que conta só a carteira', () => {
    expect(dispatchCountLabel(0)).toBe('0 despachos da carteira')
    expect(dispatchCountLabel(1)).toBe('1 despacho da carteira')
    expect(dispatchCountLabel(12)).toBe('12 despachos da carteira')
  })

  it('trata valor ausente como zero', () => {
    expect(dispatchCountLabel(null)).toBe('0 despachos da carteira')
  })
})

describe('isStaleProcessing', () => {
  // 01/12/2026 12:00 UTC.
  const NOW = new Date(Date.UTC(2026, 11, 1, 12, 0, 0))
  const edition = (overrides) => ({ status: 'Processando', processed_at: '2026-12-01T11:55:00', ...overrides })

  it('não marca um processamento recente', () => {
    expect(isStaleProcessing(edition(), NOW)).toBe(false)
  })

  it('exige MAIS de 10 minutos, como no back-end', () => {
    expect(isStaleProcessing(edition({ processed_at: '2026-12-01T11:50:00' }), NOW)).toBe(false)
    expect(isStaleProcessing(edition({ processed_at: '2026-12-01T11:49:59.999999' }), NOW)).toBe(true)
  })

  it('lê processed_at como UTC (sem fuso), não como hora local', () => {
    // Lida como hora de Brasília, seria 14:55 UTC: no futuro, e nunca vencida.
    expect(isStaleProcessing(edition({ processed_at: '2026-12-01T11:00:00' }), NOW)).toBe(true)
  })

  it('considera vencida a edição em "Processando" sem data', () => {
    expect(isStaleProcessing(edition({ processed_at: null }), NOW)).toBe(true)
  })

  it('só vale para "Processando"', () => {
    for (const status of ['Processada', 'Erro', 'Baixada']) {
      expect(isStaleProcessing(edition({ status, processed_at: '2026-11-01T00:00:00' }), NOW)).toBe(false)
    }
    expect(isStaleProcessing(null, NOW)).toBe(false)
  })
})

describe('canReprocess', () => {
  const NOW = new Date(Date.UTC(2026, 11, 1, 12, 0, 0))

  it('libera edição em "Erro"', () => {
    expect(canReprocess({ status: 'Erro', processed_at: '2026-12-01T11:59:00' }, NOW)).toBe(true)
  })

  it('libera edição presa em "Processando" e bloqueia a recente', () => {
    expect(canReprocess({ status: 'Processando', processed_at: '2026-12-01T11:00:00' }, NOW)).toBe(true)
    expect(canReprocess({ status: 'Processando', processed_at: '2026-12-01T11:55:00' }, NOW)).toBe(false)
  })

  it('não libera edição processada, baixada ou ausente', () => {
    expect(canReprocess({ status: 'Processada', processed_at: '2026-11-01T00:00:00' }, NOW)).toBe(false)
    expect(canReprocess({ status: 'Baixada', processed_at: null }, NOW)).toBe(false)
    expect(canReprocess(null, NOW)).toBe(false)
  })
})

describe('progressMessage', () => {
  it('sem número fala da RPI esperada', () => {
    expect(progressMessage()).toBe(
      'Processando a RPI… Isso pode levar alguns minutos. Você pode sair desta tela: o processamento continua no servidor.',
    )
  })

  it('com número diz qual é a edição', () => {
    expect(progressMessage(2915)).toMatch(/^Processando a RPI 2915… Isso pode levar alguns minutos\./)
  })
})

describe('formatElapsed', () => {
  it('mostra segundos, minutos e horas', () => {
    expect(formatElapsed(0)).toBe('há 0 s')
    expect(formatElapsed(45_999)).toBe('há 45 s')
    expect(formatElapsed(80_000)).toBe('há 1 min 20 s')
    expect(formatElapsed(120_000)).toBe('há 2 min 0 s')
    expect(formatElapsed(3_900_000)).toBe('há 1 h 5 min')
  })

  it('trata valor negativo ou inválido como zero', () => {
    expect(formatElapsed(-5_000)).toBe('há 0 s')
    expect(formatElapsed(Number.NaN)).toBe('há 0 s')
    expect(formatElapsed(undefined)).toBe('há 0 s')
  })
})

describe('processErrorMessage com número da edição', () => {
  it('acrescenta a edição quando a mensagem não diz qual foi', () => {
    expect(processErrorMessage(new ApiError(0, 'sem conexão'), 2915).message).toMatch(
      /^RPI 2915: Não recebemos a resposta do servidor/,
    )
    expect(processErrorMessage(new ApiError(403, 'Seu perfil não tem permissão para esta ação.'), 2915)).toEqual({
      tone: 'error',
      message: 'RPI 2915: Seu perfil não tem permissão para esta ação.',
    })
  })

  it('não repete a edição quando o back-end já a cita', () => {
    const err = new ApiError(404, 'A RPI 2915 ainda não foi publicada pelo INPI.')

    expect(processErrorMessage(err, 2915)).toEqual({
      tone: 'info',
      message: 'A RPI 2915 ainda não foi publicada pelo INPI. Tente de novo mais tarde.',
    })
  })

  it('sem número (edição esperada) não acrescenta nada', () => {
    expect(processErrorMessage(new ApiError(0, 'x')).message).toMatch(/^Não recebemos/)
    expect(processErrorMessage(new ApiError(0, 'x'), null).message).toMatch(/^Não recebemos/)
  })
})

describe('processErrorMessage', () => {
  it('sem resposta (status 0) avisa que o processamento pode ter continuado', () => {
    const err = new ApiError(0, 'Não foi possível conectar ao servidor. Verifique se a API está em execução.')
    const { tone, message } = processErrorMessage(err)

    expect(tone).toBe('error')
    expect(message).toContain('Não recebemos a resposta do servidor')
    expect(message).toContain('pode ter terminado ou ainda estar em andamento')
    expect(message).toContain('atualize a lista antes de tentar de novo')
    expect(message).not.toContain('Verifique se a API')
  })

  it('404 é informativo e acrescenta só o que a mensagem não diz', () => {
    const err = new ApiError(404, 'A RPI 2917 ainda não foi publicada pelo INPI.')

    expect(processErrorMessage(err)).toEqual({
      tone: 'info',
      message: 'A RPI 2917 ainda não foi publicada pelo INPI. Tente de novo mais tarde.',
    })
  })

  it('409 é informativo e não repete o "tente de novo" do back-end', () => {
    const err = new ApiError(409, 'A RPI 2917 já está sendo processada. Tente de novo em alguns minutos.')
    const { tone, message } = processErrorMessage(err)

    expect(tone).toBe('info')
    expect(message).toBe(
      'A RPI 2917 já está sendo processada. Tente de novo em alguns minutos. ' +
        'Pode ser outra pessoa da equipe ou a coleta automática.',
    )
    expect(message.match(/Tente de novo/g)).toHaveLength(1)
  })

  it('422 troca o texto genérico de campos por uma mensagem sobre o número', () => {
    const err = new ApiError(422, 'Revise os campos destacados.', { number: 'Input should be less than or equal to 99999' })

    expect(processErrorMessage(err)).toEqual({
      tone: 'error',
      message: 'Número de edição inválido. Use um número entre 1 e 99999.',
    })
  })

  it('500 usa a mensagem do back-end sem afirmar que a edição ficou em "Erro"', () => {
    const err = new ApiError(500, 'Falha ao cruzar a RPI 2917 com os processos cadastrados. Tente processar de novo.')
    const { tone, message } = processErrorMessage(err)

    expect(tone).toBe('error')
    expect(message).toBe(
      'Falha ao cruzar a RPI 2917 com os processos cadastrados. Tente processar de novo. ' +
        'Atualize a lista para ver a situação da edição.',
    )
    expect(message).not.toMatch(/"Erro"|em erro/i)
  })

  it('502 acrescenta a sugestão de tentar mais tarde', () => {
    const err = new ApiError(502, 'Não foi possível baixar o arquivo de patentes da RPI 2917 após 3 tentativas.')

    expect(processErrorMessage(err)).toEqual({
      tone: 'error',
      message: 'Não foi possível baixar o arquivo de patentes da RPI 2917 após 3 tentativas. Tente de novo mais tarde.',
    })
  })

  it('403 e outros status usam só a mensagem do back-end', () => {
    const err = new ApiError(403, 'Seu perfil não tem permissão para esta ação.')

    expect(processErrorMessage(err)).toEqual({ tone: 'error', message: 'Seu perfil não tem permissão para esta ação.' })
  })

  it('sem mensagem, usa um texto padrão', () => {
    expect(processErrorMessage(new ApiError(500, '')).message).toBe(
      'Não foi possível processar a RPI. Tente de novo mais tarde.',
    )
    expect(processErrorMessage(new ApiError(404, '')).message).toBe(
      'Esta edição da RPI ainda não foi publicada pelo INPI.',
    )
  })

  it('não mostra o texto de um erro inesperado do JavaScript', () => {
    expect(processErrorMessage(new TypeError('x is undefined'))).toEqual({
      tone: 'error',
      message: 'Não foi possível processar a RPI. Tente de novo mais tarde.',
    })
    expect(processErrorMessage(undefined).tone).toBe('error')
  })
})

describe('summaryLines', () => {
  const result = (overrides = {}) => ({
    total_in_rpi: 12000,
    skipped_by_parser: 0,
    matched: 5,
    new_dispatches: 3,
    existing_dispatches: 2,
    alerts_created: 4,
    unknown_codes: [],
    type_mismatches: [],
    ambiguous_processes: [],
    duplicates_in_rpi: 0,
    ...overrides,
  })
  const texts = (r) => summaryLines(r).map((line) => line.text)

  it('resume despachos e alertas no plural', () => {
    expect(texts(result())).toEqual([
      '5 despachos desta edição são de processos da carteira (3 novos e 2 já registrados antes).',
      '4 alertas criados. Os e-mails dos alertas são enviados em seguida.',
    ])
  })

  it('usa o singular com 1', () => {
    expect(
      texts(result({ matched: 1, new_dispatches: 1, existing_dispatches: 0, alerts_created: 1 })),
    ).toEqual([
      '1 despacho desta edição é de um processo da carteira (1 novo).',
      '1 alerta criado. Os e-mails dos alertas são enviados em seguida.',
    ])
  })

  it('no reprocessamento mostra só os já registrados e nenhum alerta novo', () => {
    expect(texts(result({ matched: 2, new_dispatches: 0, existing_dispatches: 2, alerts_created: 0 }))).toEqual([
      '2 despachos desta edição são de processos da carteira (2 já registrados antes).',
      'Nenhum alerta novo foi criado.',
    ])
  })

  it('sem cruzamento, diz que nada é da carteira e não fala de alertas', () => {
    expect(texts(result({ matched: 0, new_dispatches: 0, existing_dispatches: 0, alerts_created: 0 }))).toEqual([
      'Nenhum despacho desta edição é de processo cadastrado na carteira.',
    ])
  })

  it('avisa sobre código fora do glossário (singular)', () => {
    const [, , line] = summaryLines(result({ unknown_codes: [{ asset_type: 'Patente', code: '3.1', count: 1 }] }))

    expect(line).toEqual({
      key: 'codigos',
      text:
        'Código fora do glossário: 3.1 (Patente, 1 despacho). O sistema não calcula prazo nem marca providência ' +
        'para ele: confira na RPI se o despacho exige alguma ação.',
    })
  })

  it('avisa sobre códigos fora do glossário (plural)', () => {
    const lines = texts(
      result({
        unknown_codes: [
          { asset_type: 'Patente', code: '3.1', count: 2 },
          { asset_type: 'Programa de Computador', code: '720', count: 1 },
        ],
      }),
    )

    expect(lines[2]).toBe(
      'Códigos fora do glossário: 3.1 (Patente, 2 despachos) e 720 (Programa de Computador, 1 despacho). ' +
        'O sistema não calcula prazo nem marca providência para eles: confira na RPI se esses despachos exigem alguma ação.',
    )
  })

  it('aponta natureza divergente e números em mais de um ativo', () => {
    const lines = summaryLines(
      result({
        type_mismatches: ['BR 10 2023 000001-1'],
        ambiguous_processes: ['BR 51 2022 000002-2', 'BR 51 2022 000003-3', 'BR 51 2022 000004-4'],
      }),
    )

    expect(lines.map((line) => line.key)).toEqual(['despachos', 'alertas', 'natureza', 'duplicidade'])
    expect(lines[2].text).toBe(
      'O processo BR 10 2023 000001-1 aparece na RPI com natureza diferente da cadastrada. Confira o cadastro.',
    )
    expect(lines[3].text).toBe(
      'Os números BR 51 2022 000002-2, BR 51 2022 000003-3 e BR 51 2022 000004-4 estão cadastrados em mais de ' +
        'um ativo, e cada despacho foi ligado a só um deles. Confira o cadastro.',
    )
  })

  it('plural da natureza divergente e singular do número repetido', () => {
    const lines = texts(result({ type_mismatches: ['A', 'B'], ambiguous_processes: ['C'] }))

    expect(lines[2]).toBe('Os processos A e B aparecem na RPI com natureza diferente da cadastrada. Confira o cadastro.')
    expect(lines[3]).toBe(
      'O número C está cadastrado em mais de um ativo, e o despacho foi ligado a só um deles. Confira o cadastro.',
    )
  })

  it('monta o título com o número e a data da edição', () => {
    expect(summaryTitle({ edition: { number: 2917, publication_date: '2026-12-01' } })).toBe(
      'RPI 2917, de 01 dez 2026, processada.',
    )
  })

  it('separa as linhas que pedem conferência', () => {
    const lines = summaryLines(
      result({
        unknown_codes: [{ asset_type: 'Patente', code: '3.1', count: 1 }],
        type_mismatches: ['A'],
        ambiguous_processes: ['B'],
      }),
    )
    const { regular, attention } = splitSummaryLines(lines)

    expect(regular.map((line) => line.key)).toEqual(['despachos', 'alertas'])
    expect(attention.map((line) => line.key)).toEqual(['codigos', 'natureza', 'duplicidade'])
  })

  it('sem pendências, o bloco de conferência fica vazio', () => {
    expect(splitSummaryLines(summaryLines(result())).attention).toEqual([])
  })

  it('descreve os detalhes técnicos em linguagem simples, com milhar em pt-BR', () => {
    expect(technicalDetails(result({ total_in_rpi: 12345, skipped_by_parser: 2, duplicates_in_rpi: 0 }))).toEqual([
      {
        key: 'total',
        label: 'Despachos publicados nesta edição (de todos os processos, não só os da carteira)',
        value: '12.345',
      },
      { key: 'ignorados', label: 'Despachos que o sistema não conseguiu ler e deixou de fora', value: '2' },
      { key: 'repetidos', label: 'Despachos repetidos na revista, considerados uma vez só', value: '0' },
    ])
  })

  it('gera chaves únicas para usar como key no React', () => {
    const lines = summaryLines(
      result({
        unknown_codes: [{ asset_type: 'Patente', code: '3.1', count: 1 }],
        type_mismatches: ['A'],
        ambiguous_processes: ['B'],
      }),
    )
    const keys = lines.map((line) => line.key)

    expect(new Set(keys).size).toBe(keys.length)
  })
})
