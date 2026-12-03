import { describe, expect, it } from 'vitest'

import { ApiError } from '../api/client'
import {
  AUTHOR_CONFIRM_TITLE,
  assetToForm,
  authorChange,
  authorChangeHint,
  authorConfirmText,
  editAssetPath,
  EMPTY_ASSET_FORM,
  isStatusOutsideList,
  REQUIRED_FIELDS,
  saveErrorFeedback,
  STATUS_OUTSIDE_LIST_HINT,
  STATUS_PLACEHOLDER,
  statusOptions,
  toAssetPayload,
  validateAssetForm,
} from './assetForm'
import { ASSET_STATUSES } from './assets'

const TODAY = '2026-11-28'

const PAYLOAD_KEYS = ['title', 'asset_type', 'process_number', 'deposit_date', 'status', 'authors', 'author_email']

const filledForm = (overrides = {}) => ({
  title: 'Sistema de irrigação automatizada por sensores',
  asset_type: 'Patente',
  process_number: 'BR 10 2023 001234-5',
  deposit_date: '2023-03-12',
  status: 'Em exame',
  authors: 'Fernanda Lima Costa',
  author_email: 'fernanda.costa@instituicao.edu.br',
  ...overrides,
})

const AUTHOR_DETAIL = 'Nenhum usuário com perfil AUTOR encontrado com o e-mail joao@instituicao.edu.br.'

describe('EMPTY_ASSET_FORM e REQUIRED_FIELDS', () => {
  it('começa com a primeira natureza e a primeira situação, e o resto em branco', () => {
    expect(EMPTY_ASSET_FORM).toEqual({
      title: '',
      asset_type: 'Patente',
      process_number: '',
      deposit_date: '',
      status: 'Depositado',
      authors: '',
      author_email: '',
    })
  })

  it('exige número, título, data de depósito, situação e autores, na ordem dos campos na tela', () => {
    expect(Object.keys(REQUIRED_FIELDS)).toEqual(['process_number', 'title', 'deposit_date', 'status', 'authors'])
    expect(REQUIRED_FIELDS.status).toBe('Informe a situação.')
  })
})

describe('validateAssetForm', () => {
  it('aponta os 4 obrigatórios do formulário vazio do cadastro (a situação já começa preenchida)', () => {
    const { status: _status, ...expected } = REQUIRED_FIELDS
    expect(validateAssetForm(EMPTY_ASSET_FORM, TODAY)).toEqual(expected)
  })

  it('exige a situação quando ela está vazia ou só com espaços', () => {
    for (const status of ['', '  ']) {
      expect(validateAssetForm(filledForm({ status }), TODAY)).toEqual({ status: 'Informe a situação.' })
    }
  })

  it('trata campo só com espaços como vazio', () => {
    const errors = validateAssetForm(filledForm({ title: '   ', authors: '\t' }), TODAY)
    expect(errors).toEqual({ title: REQUIRED_FIELDS.title, authors: REQUIRED_FIELDS.authors })
  })

  it('recusa data de depósito no futuro', () => {
    expect(validateAssetForm(filledForm({ deposit_date: '2026-11-29' }), TODAY)).toEqual({
      deposit_date: 'A data de depósito não pode estar no futuro.',
    })
  })

  it('aceita data de depósito igual a hoje', () => {
    expect(validateAssetForm(filledForm({ deposit_date: TODAY }), TODAY)).toEqual({})
  })

  it('aceita o formulário preenchido e não exige autor com acesso', () => {
    expect(validateAssetForm(filledForm({ author_email: '' }), TODAY)).toEqual({})
  })
})

describe('toAssetPayload', () => {
  it('envia exatamente as 7 chaves', () => {
    const payload = toAssetPayload({ ...filledForm(), id: 7, author_user_id: 3 })
    expect(Object.keys(payload)).toEqual(PAYLOAD_KEYS)
  })

  it('apara o e-mail do autor', () => {
    expect(toAssetPayload(filledForm({ author_email: '  fernanda.costa@instituicao.edu.br ' })).author_email).toBe(
      'fernanda.costa@instituicao.edu.br',
    )
  })

  it.each(['', '   '])('e-mail em branco ("%s") vira null, mas a chave continua no corpo', (email) => {
    const payload = toAssetPayload(filledForm({ author_email: email }))
    expect(payload).toHaveProperty('author_email', null)
  })

  it('não altera os outros campos (a API limpa e normaliza)', () => {
    const form = filledForm({ title: '  Título  ', process_number: 'br 10 2023 001234-5' })
    const payload = toAssetPayload(form)
    expect(payload.title).toBe('  Título  ')
    expect(payload.process_number).toBe('br 10 2023 001234-5')
  })
})

describe('assetToForm', () => {
  const asset = {
    id: 7,
    title: 'Ativo',
    asset_type: 'Programa de Computador',
    process_number: 'BR 51 2024 000871-2',
    deposit_date: '2024-02-01',
    status: 'Deferida',
    authors: 'João Pedro Silva',
    author_user_id: 3,
    author_email: 'joao.silva@instituicao.edu.br',
  }

  it('guarda só as 7 chaves do formulário', () => {
    const form = assetToForm(asset)
    expect(Object.keys(form)).toEqual(PAYLOAD_KEYS)
    expect(form).toEqual({
      title: 'Ativo',
      asset_type: 'Programa de Computador',
      process_number: 'BR 51 2024 000871-2',
      deposit_date: '2024-02-01',
      status: 'Deferida',
      authors: 'João Pedro Silva',
      author_email: 'joao.silva@instituicao.edu.br',
    })
  })

  it('ativo sem autor vinculado deixa o e-mail em branco', () => {
    expect(assetToForm({ ...asset, author_user_id: null, author_email: null }).author_email).toBe('')
  })

  it('situação vazia ou só com espaços vira vazio', () => {
    for (const status of ['', '  ', '\t']) {
      expect(assetToForm({ ...asset, status }).status).toBe('')
    }
  })

  it('situação com texto fica como gravada, mesmo com espaços nas pontas', () => {
    expect(assetToForm({ ...asset, status: 'Em exame' }).status).toBe('Em exame')
    expect(assetToForm({ ...asset, status: ' Deferida ' }).status).toBe(' Deferida ')
  })

  it('ida e volta mantém o autor vinculado', () => {
    expect(toAssetPayload(assetToForm(asset)).author_email).toBe('joao.silva@instituicao.edu.br')
    expect(toAssetPayload(assetToForm({ ...asset, author_email: null })).author_email).toBeNull()
  })
})

describe('statusOptions e isStatusOutsideList', () => {
  it('situação da lista devolve a lista sugerida', () => {
    expect(statusOptions('Em exame')).toEqual(ASSET_STATUSES)
    expect(isStatusOutsideList('Em exame')).toBe(false)
  })

  it('situação fora da lista vem no topo, sem duplicar', () => {
    const options = statusOptions('Deferida')
    expect(options).toEqual(['Deferida', ...ASSET_STATUSES])
    expect(new Set(options).size).toBe(options.length)
    expect(isStatusOutsideList('Deferida')).toBe(true)
  })

  it('compara de forma exata: diferença de maiúscula conta como fora da lista', () => {
    expect(isStatusOutsideList('em exame')).toBe(true)
    expect(statusOptions('em exame')[0]).toBe('em exame')
  })

  it('sem valor, devolve a lista sugerida', () => {
    for (const value of [undefined, null, '', '  ']) {
      expect(statusOptions(value)).toEqual(ASSET_STATUSES)
      expect(isStatusOutsideList(value)).toBe(false)
    }
  })

  it('devolve um array novo e não altera ASSET_STATUSES', () => {
    const before = [...ASSET_STATUSES]
    const options = statusOptions('Em exame')
    expect(options).not.toBe(ASSET_STATUSES)
    options.push('Outra')
    statusOptions('Deferida')
    expect(ASSET_STATUSES).toEqual(before)
  })

  it('tem a dica do valor fora da lista', () => {
    expect(STATUS_OUTSIDE_LIST_HINT).toBe('Situação registrada fora da lista padrão; mantida até você escolher outra.')
  })

  it('tem o texto da opção vazia da edição', () => {
    expect(STATUS_PLACEHOLDER).toBe('Selecione a situação')
  })
})

describe('authorChange', () => {
  it.each([
    [null, '', 'kept'],
    ['', '   ', 'kept'],
    ['ana@x.edu.br', 'ana@x.edu.br', 'kept'],
    ['ana@x.edu.br', '  ANA@X.edu.br ', 'kept'],
    [null, 'ana@x.edu.br', 'added'],
    ['', 'ana@x.edu.br', 'added'],
    ['ana@x.edu.br', '', 'removed'],
    ['ana@x.edu.br', '   ', 'removed'],
    ['ana@x.edu.br', null, 'removed'],
    ['ana@x.edu.br', 'bia@x.edu.br', 'replaced'],
  ])('de %j para %j: %s', (initial, current, expected) => {
    expect(authorChange(initial, current)).toBe(expected)
  })
})

describe('textos da mudança de autor', () => {
  it('dica do campo só aparece ao remover ou trocar', () => {
    const text = 'Ao salvar, ana@x.edu.br deixa de ser o autor com acesso deste ativo.'
    expect(authorChangeHint('removed', 'ana@x.edu.br')).toBe(text)
    expect(authorChangeHint('replaced', ' ana@x.edu.br ')).toBe(text)
    expect(authorChangeHint('kept', 'ana@x.edu.br')).toBeNull()
    expect(authorChangeHint('added', '')).toBeNull()
  })

  it('título do painel', () => {
    expect(AUTHOR_CONFIRM_TITLE).toBe('Confirme a mudança do autor com acesso.')
  })

  it('painel ao remover o autor', () => {
    expect(authorConfirmText('removed', 'ana@x.edu.br', '')).toBe(
      'ana@x.edu.br deixa de ser o autor com acesso. ' +
        'Se for uma conta de autor, ela perde o acesso a este ativo e os alertas que recebeu sobre ele são apagados. ' +
        'O histórico de despachos continua na linha do tempo.',
    )
  })

  it('painel ao trocar o autor menciona o novo', () => {
    expect(authorConfirmText('replaced', 'ana@x.edu.br', ' bia@x.edu.br ')).toBe(
      'ana@x.edu.br deixa de ser o autor com acesso. ' +
        'Se for uma conta de autor, ela perde o acesso a este ativo e os alertas que recebeu sobre ele são apagados. ' +
        'bia@x.edu.br passa a acompanhar o ativo, mas não recebe os alertas antigos. ' +
        'O histórico de despachos continua na linha do tempo.',
    )
  })
})

describe('saveErrorFeedback no cadastro', () => {
  const create = (err) => saveErrorFeedback(err, { mode: 'create' })

  it('409: mensagem no número e aviso de processo já na carteira', () => {
    const detail = 'Já existe um ativo cadastrado com o processo BR 10 2023 001234-5.'
    expect(create(new ApiError(409, detail))).toEqual({
      fieldErrors: { process_number: detail },
      formError: 'Este número de processo já está na carteira.',
    })
  })

  it('422 de autor: mensagem no campo do autor', () => {
    expect(create(new ApiError(422, AUTHOR_DETAIL))).toEqual({
      fieldErrors: { author_email: AUTHOR_DETAIL },
      formError: 'Não encontramos o autor informado.',
    })
  })

  it('422 de validação: erros por campo', () => {
    const fieldErrors = { deposit_date: 'A data de depósito não pode estar no futuro.' }
    expect(create(new ApiError(422, 'Revise os campos destacados.', fieldErrors))).toEqual({
      fieldErrors,
      formError: 'Revise os campos destacados.',
    })
  })

  it('erro de rede: só a mensagem', () => {
    const message = 'Não foi possível conectar ao servidor. Verifique se a API está em execução.'
    expect(create(new ApiError(0, message))).toEqual({ fieldErrors: {}, formError: message })
  })

  it('404 segue o caminho genérico (não existe no cadastro)', () => {
    expect(create(new ApiError(404, 'Not Found'))).toEqual({ fieldErrors: {}, formError: 'Not Found' })
  })
})

describe('saveErrorFeedback na edição', () => {
  const edit = (err, emails = {}) =>
    saveErrorFeedback(err, { mode: 'edit', initialAuthorEmail: null, sentAuthorEmail: null, ...emails })

  it('404: ativo não existe mais', () => {
    expect(edit(new ApiError(404, 'Ativo não encontrado.'))).toEqual({
      fieldErrors: {},
      formError: 'Este ativo não existe mais.',
    })
  })

  it.each([
    'Já existe um ativo cadastrado com o processo BR 10 2023 001234-5.',
    'Este ativo já tem despachos da RPI ligados ao processo BR 10 2023 001234-5; o número não pode ser trocado.',
  ])('409: mensagem do back-end no número ("%s")', (detail) => {
    expect(edit(new ApiError(409, detail))).toEqual({
      fieldErrors: { process_number: detail },
      formError: 'Revise o número do processo.',
    })
  })

  it('422 de autor com o mesmo e-mail carregado: vínculo antigo sem perfil AUTOR', () => {
    const result = edit(new ApiError(422, AUTHOR_DETAIL), {
      initialAuthorEmail: 'joao@instituicao.edu.br',
      sentAuthorEmail: ' JOAO@instituicao.edu.br ',
    })
    expect(result).toEqual({
      fieldErrors: {
        author_email:
          'O e-mail vinculado hoje não é de uma conta com perfil AUTOR. Remova-o ou informe outro autor para salvar.',
      },
      formError: 'Revise o autor com acesso.',
    })
  })

  it('422 de autor com e-mail diferente: igual ao cadastro', () => {
    const result = edit(new ApiError(422, AUTHOR_DETAIL), {
      initialAuthorEmail: 'ana@instituicao.edu.br',
      sentAuthorEmail: 'joao@instituicao.edu.br',
    })
    expect(result).toEqual({
      fieldErrors: { author_email: AUTHOR_DETAIL },
      formError: 'Não encontramos o autor informado.',
    })
  })

  it('422 de autor em ativo que não tinha autor: igual ao cadastro', () => {
    const result = edit(new ApiError(422, AUTHOR_DETAIL), { sentAuthorEmail: 'joao@instituicao.edu.br' })
    expect(result.formError).toBe('Não encontramos o autor informado.')
  })

  it('422 de validação: erros por campo', () => {
    const fieldErrors = { title: 'String should have at least 3 characters' }
    expect(edit(new ApiError(422, 'Revise os campos destacados.', fieldErrors))).toEqual({
      fieldErrors,
      formError: 'Revise os campos destacados.',
    })
  })

  it.each([
    [403, 'Seu perfil não tem permissão para esta ação.'],
    [0, 'Não foi possível conectar ao servidor. Verifique se a API está em execução.'],
    [500, 'Não foi possível concluir a operação. Tente novamente.'],
  ])('%i: só a mensagem do erro', (status, message) => {
    expect(edit(new ApiError(status, message))).toEqual({ fieldErrors: {}, formError: message })
  })
})

describe('editAssetPath', () => {
  it('monta o caminho da tela de edição', () => {
    expect(editAssetPath(7)).toBe('/ativos/7/editar')
  })
})
