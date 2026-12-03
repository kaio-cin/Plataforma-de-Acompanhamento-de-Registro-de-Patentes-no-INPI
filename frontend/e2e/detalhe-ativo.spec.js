// Tela de detalhe do ativo (/ativos/:id, US05) e linha do tempo dos despachos da RPI (US14).
// Os despachos vêm de backend/app/seed_e2e.py, gravado ao subir a API (ver playwright.config.js). Este spec
// só lê: não cadastra, não edita e não marca alertas, então não muda os dados dos outros specs.
// Os ativos são achados pelo título (carteira ou "Meus ativos"), nunca por id fixo.
import { expect, test } from '@playwright/test'

import { AUTORA, login, NIT } from './helpers'

const PURIFICACAO = 'Processo de purificação de água por membranas'
const AGROTRACK = 'Aplicativo de monitoramento de safra — AgroTrack'
const SIGA = 'Software de gestão acadêmica — SIGA'
const IRRIGACAO = 'Sistema de irrigação automatizada por sensores'

// Descrições publicadas (h3 de cada despacho), como no glossário.
const DESPACHO_2_5 = 'Exigência Formal Preliminar'
const DESPACHO_3_1 = 'Pedido de Patente ou de Certificado de Adição de Invenção Publicado'
const DESPACHO_082 = 'Pedido em exigência devido a irregularidades'
const DESPACHO_090 = 'Deferimento de pedido de registro de programa de computador'
const COMPLEMENTO = 'Complemento: Dados do teste ponta a ponta: despacho fictício, não publicado pelo INPI.'

/** Maior id aceito na URL (MAX_ASSET_ID): nunca existe no banco do e2e. */
const ID_INEXISTENTE = 2147483647

// O selo do prazo depende do dia no navegador: todos os testes rodam em 01/12/2026, meio-dia em Brasília.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00-03:00'))
})

/** Abre o detalhe pelo título (carteira ou "Meus ativos") e confere que carregou. */
async function openDetail(page, title) {
  await page.getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(/\/ativos\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

/** Cartão da tela com o título (h2) dado. */
const card = (page, title) =>
  page.locator('section').filter({ has: page.getByRole('heading', { level: 2, name: title }) })

/** Cartão "Linha do tempo": a busca de itens não pega outras listas do <main>. */
const timeline = (page) => card(page, 'Linha do tempo')

/** Despachos da linha do tempo, na ordem da tela. */
const entries = (page) => timeline(page).getByRole('listitem')

/** Despacho pela descrição publicada (o h3 do item). */
const entry = (page, description) =>
  entries(page).filter({ has: page.getByRole('heading', { level: 3, name: description, exact: true }) })

/** Confere a tela de ativo inexistente ou não vinculado. */
async function expectNotFound(page, backLabel) {
  await expect(page.getByRole('heading', { level: 1, name: 'Ativo não encontrado' })).toBeVisible()
  await expect(page.getByRole('link', { name: backLabel })).toBeVisible()
}

test.describe('Detalhe do ativo', () => {
  // CA05-1: o NIT vê qualquer ativo, inclusive o sem autor vinculado.
  test('o NIT vê todos os dados de um ativo sem autor vinculado', async ({ page }) => {
    await login(page, NIT)
    await openDetail(page, PURIFICACAO)

    const dados = card(page, 'Dados do ativo')
    await expect(dados.getByRole('term')).toHaveText([
      'Natureza',
      'Número do processo',
      'Depósito',
      'Situação',
      'Inventores / autores',
      'Autor com acesso',
    ])
    await expect(dados.getByRole('definition')).toHaveText([
      'Patente',
      'BR 10 2022 009981-0',
      '28 set 2022',
      'Exigência técnica',
      'Marina Alves, Carlos Henrique Rocha',
      'Nenhum',
    ])
    await expect(page.getByRole('link', { name: 'Editar ativo' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Voltar para a carteira' })).toBeVisible()
  })

  // CA05-1: a autora vê o próprio ativo, sem o autor com acesso e sem editar.
  test('a autora vê o próprio ativo, sem "Autor com acesso" e sem "Editar ativo"', async ({ page }) => {
    await login(page, AUTORA)
    await openDetail(page, AGROTRACK)

    const dados = card(page, 'Dados do ativo')
    await expect(dados.getByRole('term')).toHaveText([
      'Natureza',
      'Número do processo',
      'Depósito',
      'Situação',
      'Inventores / autores',
    ])
    await expect(dados.getByRole('definition').first()).toHaveText('Programa de Computador')
    await expect(page.getByRole('link', { name: 'Editar ativo' })).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Voltar para meus ativos' })).toBeVisible()
  })

  // CA05-1 e CA14-1: ativo de outro autor ou sem autor responde 404 para a autora, na tela e na linha do tempo.
  test('a autora vê "Ativo não encontrado" em ativo de outra pessoa e no ativo sem autor', async ({ page, browser }) => {
    // O NIT descobre os caminhos pela carteira; a autora usa outro contexto, com sessão própria.
    await login(page, NIT)
    const paths = []
    for (const title of [SIGA, PURIFICACAO]) {
      await openDetail(page, title)
      paths.push(new URL(page.url()).pathname)
      await page.getByRole('link', { name: 'Voltar para a carteira' }).click()
    }

    const autoraContext = await browser.newContext()
    try {
      const autoraPage = await autoraContext.newPage()
      await login(autoraPage, AUTORA)
      for (const [i, title] of [SIGA, PURIFICACAO].entries()) {
        await autoraPage.goto(paths[i])
        await expectNotFound(autoraPage, 'Voltar para meus ativos')
        await expect(autoraPage.getByRole('main')).not.toContainText(title)
        await expect(autoraPage.getByRole('heading', { level: 2, name: 'Linha do tempo' })).toHaveCount(0)
      }
    } finally {
      await autoraContext.close()
    }
  })

  // CA05-1: id inexistente (a API responde 404) e id inválido (a tela nem chama a API).
  test('id inexistente ou inválido mostra "Ativo não encontrado"', async ({ page }) => {
    await login(page, NIT)

    await page.goto(`/ativos/${ID_INEXISTENTE}`)
    await expectNotFound(page, 'Voltar para a carteira')

    await page.goto('/ativos/abc')
    await expectNotFound(page, 'Voltar para a carteira')
  })
})

test.describe('Linha do tempo do ativo', () => {
  // CA14-2: do mais novo para o mais antigo (data de publicação, depois número da edição).
  test('mostra os despachos do mais novo para o mais antigo', async ({ page }) => {
    await login(page, NIT)
    await openDetail(page, PURIFICACAO)

    await expect(timeline(page).getByText('2 despachos', { exact: true })).toBeVisible()
    await expect(entries(page)).toHaveCount(2)
    await expect(timeline(page).getByRole('heading', { level: 3 })).toHaveText([DESPACHO_3_1, DESPACHO_2_5])

    for (const text of ['17 nov 2026', 'RPI nº 9902', 'Código 3.1']) {
      await expect(entries(page).nth(0)).toContainText(text)
    }
    for (const text of ['13 out 2026', 'RPI nº 9901', 'Código 2.5']) {
      await expect(entries(page).nth(1)).toContainText(text)
    }
  })

  // CA14-3: explicação do glossário (conferida pela primeira frase) e complemento publicado.
  test('cada despacho traz a explicação do glossário e o complemento', async ({ page }) => {
    await login(page, NIT)
    await openDetail(page, PURIFICACAO)

    await expect(entry(page, DESPACHO_3_1)).toContainText('Acabou o sigilo e o INPI publicou o pedido.')
    await expect(entry(page, DESPACHO_2_5)).toContainText('Na conferência inicial, o INPI encontrou problemas no pedido.')
    await expect(entry(page, DESPACHO_3_1)).toContainText(COMPLEMENTO)
    await expect(entry(page, DESPACHO_2_5)).toContainText(COMPLEMENTO)
  })

  // CA14-5 (e CA14-4: o prazo é o gravado no alerta, 13/10 + 30 dias): prazo vencido não afirma pendência.
  test('em 01/12/2026, o prazo vencido aparece como "Prazo da providência encerrado em 12 nov 2026"', async ({
    page,
  }) => {
    await login(page, NIT)
    await openDetail(page, PURIFICACAO)

    await expect(entry(page, DESPACHO_2_5)).toContainText('Prazo da providência encerrado em 12 nov 2026')
    await expect(entry(page, DESPACHO_3_1)).toContainText('Exige ação · prazo no despacho')
    await expect(timeline(page)).not.toContainText('Prazo vencido')
  })

  // CA14-1 e CA14-2: a autora vê a linha do tempo do próprio ativo, na mesma ordem.
  test('a autora vê a linha do tempo do próprio ativo', async ({ page }) => {
    await login(page, AUTORA)
    await openDetail(page, AGROTRACK)

    await expect(timeline(page).getByText('2 despachos', { exact: true })).toBeVisible()
    await expect(timeline(page).getByRole('heading', { level: 3 })).toHaveText([DESPACHO_082, DESPACHO_090])
    await expect(entry(page, DESPACHO_082)).toContainText('Prazo: 16 jan 2027')
    await expect(entry(page, DESPACHO_090)).toContainText('Informativo')
  })

  // CA14-2: ativo sem despachos (a API devolve []) mostra o estado vazio.
  test('ativo sem despachos mostra o estado vazio', async ({ page }) => {
    await login(page, NIT)
    await openDetail(page, IRRIGACAO)

    await expect(timeline(page).getByText('0 despachos', { exact: true })).toBeVisible()
    await expect(timeline(page).getByText('Nenhum despacho encontrado')).toBeVisible()
    await expect(
      timeline(page).getByText('Não há despachos deste processo nas edições da RPI lidas pelo sistema.'),
    ).toBeVisible()
    await expect(entries(page)).toHaveCount(0)
  })
})
