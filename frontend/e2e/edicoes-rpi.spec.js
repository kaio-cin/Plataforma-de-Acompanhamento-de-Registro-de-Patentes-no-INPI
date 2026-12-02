// Tela "Edições da RPI" (US10). O POST /api/rpi/process real acessa o INPI e grava no banco: aqui ele
// NUNCA chega à API. Antes de cada teste, o contexto inteiro passa a interceptar a rota e abortar
// qualquer POST; o teste que precisa de uma resposta a simula. As listas com edições também são
// simuladas, então nenhum teste muda os dados usados pelos outros specs.
import { expect, test } from '@playwright/test'

import { AUTORA, login, NIT } from './helpers'

const CORS = { 'Access-Control-Allow-Origin': '*' }
const PREFLIGHT = {
  status: 204,
  headers: {
    ...CORS,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept',
  },
}

function json(status, body) {
  return { status, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
}

const LONG_ERROR =
  'Não foi possível baixar o arquivo de patentes da RPI 2916 após 3 tentativas. ' +
  '/data/rpi/2916/arquivo_muito_longo_sem_espacos_patentes_xml_temporario_corrompido_de_proposito.zip'

// Datas em UTC sem fuso, como a API devolve. A "Processando" é antiga e fixa: sempre está presa.
const EDITIONS = [
  {
    id: 3,
    number: 2917,
    publication_date: '2026-12-01',
    status: 'Processando',
    dispatch_count: 0,
    error_message: null,
    processed_at: '2026-11-20T12:00:00',
  },
  {
    id: 2,
    number: 2916,
    publication_date: '2026-11-24',
    status: 'Erro',
    dispatch_count: 0,
    error_message: LONG_ERROR,
    processed_at: '2026-12-01T14:03:22.123456', // 11:03 em Brasília
  },
  {
    id: 1,
    number: 2915,
    publication_date: '2026-11-17',
    status: 'Processada',
    dispatch_count: 12,
    error_message: null,
    processed_at: '2026-11-18T01:30:00', // em Brasília ainda é 17/11, 22:30
  },
]

const PROCESSED_2917 = { ...EDITIONS[0], status: 'Processada', dispatch_count: 2, processed_at: '2026-12-01T15:00:00' }

const RESULT = {
  edition: PROCESSED_2917,
  total_in_rpi: 12345,
  skipped_by_parser: 0,
  matched: 2,
  new_dispatches: 2,
  existing_dispatches: 0,
  alerts_created: 3,
  unknown_codes: [{ asset_type: 'Patente', code: '3.1', count: 1 }],
  type_mismatches: [],
  ambiguous_processes: [],
  duplicates_in_rpi: 0,
}

// --- Trava do POST ------------------------------------------------------------------------------

/** Estado da trava de cada teste: POSTs vistos, quantos o teste esperava e quem responde. */
let rpi

test.beforeEach(async ({ context }) => {
  rpi = { posts: [], unexpected: [], expectedPosts: 0, preflights: 0, responder: null }

  await context.route('**/api/rpi/process', async (route) => {
    const request = route.request()
    if (request.method() === 'OPTIONS') {
      rpi.preflights += 1
      return route.fulfill(PREFLIGHT)
    }
    if (request.method() !== 'POST') return route.abort()

    rpi.posts.push(request.postDataJSON())
    if (!rpi.responder) {
      rpi.unexpected.push(request.postDataJSON())
      return route.abort()
    }
    return rpi.responder(route)
  })
})

test.afterEach(() => {
  expect(rpi.unexpected, 'POST sem resposta simulada pelo teste').toEqual([])
  expect(rpi.posts, 'quantidade de POSTs').toHaveLength(rpi.expectedPosts)
})

/** Segura o próximo POST: devolve uma promessa com a rota, para o teste responder quando quiser. */
function holdNextPost() {
  return new Promise((resolve) => {
    rpi.responder = (route) => resolve(route)
  })
}

/** Responde todo POST na hora, com a função dada. */
function answerPosts(answer) {
  rpi.responder = (route) => answer(route)
}

/** Simula GET /api/rpi/editions com a lista atual de `state.list` e conta os pedidos. */
async function mockEditions(context, list = EDITIONS) {
  const state = { list, gets: 0, preflights: 0 }
  await context.route('**/api/rpi/editions', (route) => {
    if (route.request().method() === 'OPTIONS') {
      state.preflights += 1
      return route.fulfill(PREFLIGHT)
    }
    state.gets += 1
    return route.fulfill(json(200, state.list))
  })
  return state
}

async function openEditions(page) {
  await page.goto('/edicoes-rpi')
  await expect(page.getByRole('heading', { level: 1, name: 'Edições da RPI' })).toBeVisible()
}

/** Linha da tabela (computador) da edição, pela célula de cabeçalho "RPI N". */
function editionRow(page, number) {
  return page.locator('tbody tr').filter({ has: page.getByRole('rowheader', { name: `RPI ${number}`, exact: true }) })
}

const processNow = (page) => page.getByRole('button', { name: 'Processar agora' })
const reprocessButtons = (page) => page.getByRole('button', { name: /^Processar de novo a RPI/ })
const progress = (page) => page.locator('[tabindex="-1"]').filter({ hasText: 'Isso pode levar alguns minutos' })
const summary = (page) => page.getByRole('region', { name: 'RPI 2917, de 01 dez 2026, processada.' })

// --- Acesso -------------------------------------------------------------------------------------

test.describe('Edições da RPI: acesso', () => {
  test('o NIT chega pelo menu e vê a lista vazia (simulada)', async ({ page, context }) => {
    await mockEditions(context, [])
    await login(page, NIT)

    await page.getByRole('navigation', { name: 'Navegação principal' }).getByRole('link', { name: 'Edições da RPI' }).click()

    await expect(page).toHaveURL(/\/edicoes-rpi$/)
    await expect(page.getByText('Nenhuma edição processada ainda')).toBeVisible()
    await expect(processNow(page)).toBeEnabled()
  })

  test('o AUTOR não vê o item no menu e a URL leva ao início', async ({ page }) => {
    await login(page, AUTORA)

    const nav = page.getByRole('navigation', { name: 'Navegação principal' })
    await expect(nav.getByRole('link', { name: 'Alertas' })).toBeVisible()
    await expect(nav.getByRole('link', { name: 'Edições da RPI' })).toHaveCount(0)

    await page.goto('/edicoes-rpi')
    await expect(page).toHaveURL('/')
  })
})

// --- Lista --------------------------------------------------------------------------------------

test.describe('Edições da RPI: lista', () => {
  test('mostra situação, erro, edição presa e datas no horário de Brasília', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)

    const presa = editionRow(page, 2917)
    await expect(presa).toContainText('Processando')
    await expect(presa).toContainText('Parece ter sido interrompido. Você pode processar de novo.')

    const comErro = editionRow(page, 2916)
    await expect(comErro).toContainText('Erro')
    await expect(comErro).toContainText('01 dez 2026, 11:03')
    await expect(page.getByText(LONG_ERROR).filter({ visible: true })).toBeVisible()

    const processada = editionRow(page, 2915)
    await expect(processada).toContainText('Processada')
    await expect(processada).toContainText('17 nov 2026')
    await expect(processada).toContainText('17 nov 2026, 22:30') // 01:30 UTC de 18/11
    await expect(processada).not.toContainText('interrompido')

    await expect(reprocessButtons(page)).toHaveCount(2)
    await expect(page.getByRole('button', { name: 'Processar de novo a RPI 2917' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Processar de novo a RPI 2916' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Processar de novo a RPI 2915' })).toHaveCount(0)
  })

  test('em 320 px a página não rola para o lado; em 1024 px a tabela não é cortada', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)

    await page.setViewportSize({ width: 320, height: 800 })
    await openEditions(page)
    await expect(page.getByText(LONG_ERROR).filter({ visible: true })).toBeVisible()
    const narrow = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    expect(narrow[0], 'largura da página em 320 px').toBeLessThanOrEqual(narrow[1])

    await page.setViewportSize({ width: 1024, height: 800 })
    await expect(page.locator('table')).toBeVisible()
    const wide = await page.locator('table').evaluate((table) => ({
      table: table.scrollWidth,
      box: table.parentElement.clientWidth,
      page: document.documentElement.scrollWidth,
      viewport: document.documentElement.clientWidth,
    }))
    expect(wide.table, 'largura da tabela em 1024 px').toBeLessThanOrEqual(wide.box)
    expect(wide.page, 'largura da página em 1024 px').toBeLessThanOrEqual(wide.viewport)
  })
})

// --- Processar agora ----------------------------------------------------------------------------

test.describe('Edições da RPI: Processar agora', () => {
  // Limitação conhecida (aceita): no clique duplo com o mouse, o segundo clique cai no botão já
  // desligado e o foco vai para o body até o processamento terminar. Por isso o foco no aviso é
  // conferido nos testes de clique simples e de Enter, logo abaixo.
  for (const [how, activate] of [
    ['clique simples', (button) => button.click()],
    ['Enter', async (button) => {
      await button.focus()
      await button.press('Enter')
    }],
  ]) {
    test(`com ${how}, o foco vai para o aviso de andamento`, async ({ page, context }) => {
      await mockEditions(context)
      await login(page, NIT)
      await openEditions(page)

      rpi.expectedPosts = 1
      const held = holdNextPost()
      await activate(processNow(page))
      const route = await held

      await expect(progress(page)).toBeFocused()
      expect(rpi.posts).toEqual([{}])

      await route.fulfill(json(409, { detail: 'A RPI 2917 já está sendo processada. Tente de novo em alguns minutos.' }))
      await expect(page.locator('[tabindex="-1"]').filter({ hasText: 'já está sendo processada' })).toBeFocused()
    })
  }

  test('clique duplo faz um POST {}, mostra o andamento e depois o resumo com foco', async ({ page, context }) => {
    const editions = await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)
    await expect(editionRow(page, 2917)).toBeVisible()

    rpi.expectedPosts = 1
    const held = holdNextPost()
    await processNow(page).dblclick()
    const route = await held

    // Durante o processamento.
    await expect(progress(page)).toBeVisible()
    await expect(progress(page)).toContainText('Processando a RPI… Isso pode levar alguns minutos.')
    await expect(progress(page)).toContainText('Começou há')
    await expect(processNow(page)).toBeDisabled()
    await expect(processNow(page)).toHaveAttribute('aria-busy', 'true')
    for (const button of await reprocessButtons(page).all()) await expect(button).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Atualizar lista' })).toBeEnabled()
    expect(rpi.posts).toEqual([{}])

    // Resposta: a lista é pedida de novo e já traz a edição processada.
    const getsBefore = editions.gets
    editions.list = [PROCESSED_2917, ...EDITIONS.slice(1)]
    await route.fulfill(json(200, RESULT))

    await expect(summary(page)).toBeVisible()
    await expect(summary(page)).toBeFocused()
    await expect(summary(page)).toContainText('2 despachos desta edição são de processos da carteira (2 novos).')
    await expect(summary(page)).toContainText('Código fora do glossário: 3.1 (Patente, 1 despacho).')
    await expect.poll(() => editions.gets).toBeGreaterThan(getsBefore)
    await expect(editionRow(page, 2917)).toContainText('Processada')
    await expect(progress(page)).toHaveCount(0)
    await expect(processNow(page)).toBeEnabled()

    await summary(page).getByRole('button', { name: 'Fechar resumo' }).click()
    await expect(summary(page)).toHaveCount(0)
    await expect(processNow(page)).toBeFocused()
  })

  test('sair durante o processamento não faz outro POST; a resposta aparece ao voltar', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)

    rpi.expectedPosts = 1
    const held = holdNextPost()
    await processNow(page).click()
    const route = await held
    await expect(progress(page)).toBeVisible()

    const nav = page.getByRole('navigation', { name: 'Navegação principal' })
    await nav.getByRole('link', { name: 'Alertas' }).click()
    await expect(page).toHaveURL(/\/alertas$/)
    await nav.getByRole('link', { name: 'Edições da RPI' }).click()

    // Voltou: o aviso continua e o botão segue desligado, sem um segundo POST.
    await expect(progress(page)).toBeVisible()
    await expect(processNow(page)).toBeDisabled()
    expect(rpi.posts).toHaveLength(1)

    // A resposta chega com a pessoa em outra tela; ao voltar, o resumo está lá.
    await nav.getByRole('link', { name: 'Alertas' }).click()
    await expect(page).toHaveURL(/\/alertas$/)
    await route.fulfill(json(200, RESULT))
    await nav.getByRole('link', { name: 'Edições da RPI' }).click()

    await expect(summary(page)).toBeVisible()
    await expect(summary(page)).not.toBeFocused()
    await expect(progress(page)).toHaveCount(0)
    expect(rpi.posts).toHaveLength(1)
  })

  test('"Processar de novo" envia o número da linha', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)

    rpi.expectedPosts = 1
    const held = holdNextPost()
    await page.getByRole('button', { name: 'Processar de novo a RPI 2916' }).click()
    const route = await held

    expect(rpi.posts).toEqual([{ number: 2916 }])
    await expect(progress(page)).toContainText('Processando a RPI 2916…')

    await route.fulfill(json(409, { detail: 'A RPI 2916 já está sendo processada. Tente de novo em alguns minutos.' }))
    await expect(page.getByText('A RPI 2916 já está sendo processada.', { exact: false })).toBeVisible()
  })
})

// --- Erros --------------------------------------------------------------------------------------

test.describe('Edições da RPI: erros do processamento', () => {
  test('409 mostra a mensagem da API', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)

    rpi.expectedPosts = 1
    answerPosts((route) =>
      route.fulfill(json(409, { detail: 'A RPI 2917 já está sendo processada. Tente de novo em alguns minutos.' })),
    )
    await processNow(page).click()

    const message = page.getByRole('status').filter({ hasText: 'A RPI 2917 já está sendo processada.' })
    await expect(message).toContainText('Pode ser outra pessoa da equipe ou a coleta automática.')
    await expect(processNow(page)).toBeEnabled()
  })

  test('502 mostra a mensagem da API', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)

    rpi.expectedPosts = 1
    answerPosts((route) =>
      route.fulfill(json(502, { detail: 'Não foi possível baixar o arquivo de patentes da RPI 2917 após 3 tentativas.' })),
    )
    await processNow(page).click()

    await expect(page.getByRole('alert')).toHaveText(
      'Não foi possível baixar o arquivo de patentes da RPI 2917 após 3 tentativas. Tente de novo mais tarde.',
    )
    await expect(page.locator('[tabindex="-1"]').filter({ has: page.getByRole('alert') })).toBeFocused()
  })

  test('POST sem resposta avisa que o processamento pode ter continuado', async ({ page, context }) => {
    await mockEditions(context)
    await login(page, NIT)
    await openEditions(page)

    rpi.expectedPosts = 1
    answerPosts((route) => route.abort('connectionreset'))
    await processNow(page).click()

    await expect(page.getByRole('alert')).toContainText('Não recebemos a resposta do servidor')
    await expect(page.getByRole('alert')).toContainText('atualize a lista antes de tentar de novo')
  })
})
