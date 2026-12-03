// Tela de alertas (US12): sino com o contador de não lidos, abas e "Marcar como lido". O nome acessível de cada
// botão traz o ativo e o despacho ("Marcar como lido: <título do ativo>, despacho <código>").
// Os alertas vêm de backend/app/seed_e2e.py, gravado ao subir a API (ver playwright.config.js): o NIT tem
// 5 alertas (3 exigem ação) e a autora, 2 (1 exige ação). Só o NIT marca alertas como lidos. Por isso os
// não lidos do NIT são sempre conferidos em relação ao que a tela mostra (retries e --repeat-each rodam
// sobre o banco já alterado), e os da autora, que nunca mudam, têm valor fixo.
import { expect, test } from '@playwright/test'

import { AUTORA, login, NIT } from './helpers'

const PURIFICACAO = 'Processo de purificação de água por membranas'
const AGROTRACK = 'Aplicativo de monitoramento de safra — AgroTrack'
const SIGA = 'Software de gestão acadêmica — SIGA'

// O selo do prazo depende do dia no navegador: todos os testes rodam em 01/12/2026, meio-dia em Brasília.
test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00-03:00'))
})

/** Sininho da barra superior; o nome acessível traz a contagem ("Alertas: 2 não lidos"). */
const bell = (page) => page.getByRole('banner').getByRole('link', { name: /^Alertas: / })

/** Nome acessível do sino com `n` alertas não lidos. */
const bellName = (n) => (n === 0 ? 'Alertas: nenhum não lido' : `Alertas: ${n} não ${n === 1 ? 'lido' : 'lidos'}`)

const tab = (page, label) =>
  page.getByRole('tablist', { name: 'Filtrar alertas' }).getByRole('tab', { name: new RegExp(`^${label}`) })

/** Alertas da lista visível (aba atual). */
const items = (page) => page.getByRole('main').getByRole('listitem')

/** Alerta de um ativo com um código de despacho (o texto do item começa pelo código). */
const alertItem = (page, title, code) =>
  items(page)
    .filter({ hasText: title })
    .filter({ hasText: new RegExp(`^${code.replaceAll('.', '\\.')}\\D`) })

const unreadMarks = (page) => items(page).getByText('Não lido', { exact: true })

/** Número mostrado na aba ("Não lidos5" → 5). */
async function tabCount(page, label) {
  const text = await tab(page, label).textContent()
  return Number(text.match(/(\d+)$/)[1])
}

/** Abre a tela de alertas e espera a lista carregar. */
async function openAlerts(page, total) {
  await page.goto('/alertas')
  await expect(page.getByRole('heading', { level: 1, name: 'Alertas' })).toBeVisible()
  await expect(page.getByText(`Mostrando ${total} de ${total}`)).toBeVisible()
}

test.describe('Alertas: sino', () => {
  test('o sino do NIT leva aos alertas e conta os não lidos', async ({ page }) => {
    await login(page, NIT)

    await bell(page).click()
    await expect(page).toHaveURL(/\/alertas$/)
    await expect(page.getByRole('heading', { level: 1, name: 'Alertas' })).toBeVisible()
    await expect(page.getByText('Mostrando 5 de 5')).toBeVisible()
    await expect(bell(page)).toHaveAttribute('aria-current', 'page')

    const unread = await tabCount(page, 'Não lidos')
    expect(unread, 'o NIT precisa ter algum alerta não lido').toBeGreaterThan(0)
    await expect(bell(page)).toHaveAccessibleName(bellName(unread))
    await expect(unreadMarks(page)).toHaveCount(unread)
  })

  test('o sino da autora mostra 2 não lidos', async ({ page }) => {
    await login(page, AUTORA)

    await expect(bell(page)).toHaveAccessibleName('Alertas: 2 não lidos')
    await expect(bell(page)).toHaveText('2')
  })
})

test.describe('Alertas: abas', () => {
  test('as abas filtram os alertas do NIT', async ({ page }) => {
    await login(page, NIT)
    await openAlerts(page, 5)

    await expect(tab(page, 'Todos')).toHaveAttribute('aria-selected', 'true')
    await expect(tab(page, 'Todos')).toHaveText(/^Todos\s*5$/)
    await expect(tab(page, 'Exigem ação')).toHaveText(/^Exigem ação\s*3$/)
    await expect(items(page)).toHaveCount(5)

    await tab(page, 'Exigem ação').click()
    await expect(tab(page, 'Exigem ação')).toHaveAttribute('aria-selected', 'true')
    await expect(tab(page, 'Todos')).toHaveAttribute('aria-selected', 'false')
    await expect(page.getByText('Mostrando 3 de 5')).toBeVisible()
    await expect(items(page)).toHaveCount(3)
    await expect(items(page).filter({ hasText: PURIFICACAO })).toHaveCount(2)
    await expect(alertItem(page, AGROTRACK, '082')).toBeVisible()
    await expect(items(page).getByText('Informativo', { exact: true })).toHaveCount(0)

    await tab(page, 'Não lidos').click()
    await expect(tab(page, 'Não lidos')).toHaveAttribute('aria-selected', 'true')
    const unread = await tabCount(page, 'Não lidos')
    await expect(page.getByText(`Mostrando ${unread} de 5`)).toBeVisible()
    await expect(items(page)).toHaveCount(unread)
    await expect(unreadMarks(page)).toHaveCount(unread)
  })

  test('em 01/12/2026, cada alerta do NIT mostra o seu prazo', async ({ page }) => {
    await login(page, NIT)
    await openAlerts(page, 5)

    await expect(alertItem(page, PURIFICACAO, '2.5')).toContainText('Prazo vencido há 19 dias')
    await expect(alertItem(page, PURIFICACAO, '3.1')).toContainText('Exige ação · prazo no despacho')
    await expect(alertItem(page, AGROTRACK, '082')).toContainText('Prazo: 16 jan 2027')
    await expect(alertItem(page, AGROTRACK, '090')).toContainText('Informativo')
    await expect(alertItem(page, SIGA, '730')).toContainText('Informativo')
  })
})

test.describe('Alertas: marcar como lido', () => {
  test('marcar como lido tira o alerta da aba Não lidos e atualiza o sino', async ({ page }) => {
    await login(page, NIT)
    await openAlerts(page, 5)

    const unread = await tabCount(page, 'Não lidos')
    expect(unread, 'o NIT precisa ter algum alerta não lido').toBeGreaterThan(0)
    await expect(bell(page)).toHaveAccessibleName(bellName(unread))

    await tab(page, 'Não lidos').click()
    await expect(items(page)).toHaveCount(unread)

    // O primeiro alerta ainda não lido: ao repetir o teste sobre o mesmo banco, é outro alerta.
    const first = items(page).first()
    const title = await first.getByRole('link').textContent()
    const code = (await first.textContent()).match(/^\d+(?:\.\d+)*/)[0]
    const markButton = first.getByRole('button', { name: /^Marcar como lido/ })
    await expect(markButton).toHaveAccessibleName(`Marcar como lido: ${title}, despacho ${code}`)
    await markButton.click()

    // Sem recarregar: o item sai da aba e o sino desconta.
    await expect(items(page)).toHaveCount(unread - 1)
    await expect(page.getByText(`Mostrando ${unread - 1} de 5`)).toBeVisible()
    await expect(tab(page, 'Não lidos')).toHaveText(new RegExp(`^Não lidos\\s*${unread - 1}$`))
    await expect(bell(page)).toHaveAccessibleName(bellName(unread - 1))
    await expect(tab(page, 'Todos')).toHaveText(/^Todos\s*5$/)

    // Na aba Todos, o alerta continua, agora como lido.
    await tab(page, 'Todos').click()
    const marked = alertItem(page, title, code)
    await expect(marked.getByText('Lido', { exact: true })).toBeVisible()
    await expect(marked.getByRole('button', { name: /^Marcar como lido/ })).toHaveCount(0)
    await expect(marked.getByText('Não lido', { exact: true })).toHaveCount(0)

    // A leitura foi gravada: depois de recarregar, continua lido.
    await page.reload()
    await expect(page.getByText('Mostrando 5 de 5')).toBeVisible()
    await expect(bell(page)).toHaveAccessibleName(bellName(unread - 1))
    await expect(marked.getByText('Lido', { exact: true })).toBeVisible()
  })

  // Os dois alertas da autora são do mesmo ativo (AgroTrack): só o código do despacho diferencia os botões.
  test('cada botão Marcar como lido diz de qual alerta se trata', async ({ page }) => {
    await login(page, AUTORA)
    await openAlerts(page, 2)

    const marks = page.getByRole('main').getByRole('button', { name: /^Marcar como lido/ })
    await expect(marks).toHaveCount(2)
    const names = await marks.evaluateAll((buttons) =>
      buttons.map((button) => button.getAttribute('aria-label') ?? button.textContent.trim()),
    )
    expect(new Set(names).size, `nomes dos botões: ${names.join(' | ')}`).toBe(2)
    await expect(alertItem(page, AGROTRACK, '082').getByRole('button')).toHaveAccessibleName(
      /^Marcar como lido: .*despacho 082$/,
    )
  })
})

test.describe('Alertas: autora e detalhe do ativo', () => {
  test('a autora vê só os alertas dos ativos dela', async ({ page }) => {
    await login(page, AUTORA)
    await openAlerts(page, 2)

    await expect(tab(page, 'Todos')).toHaveText(/^Todos\s*2$/)
    await expect(tab(page, 'Exigem ação')).toHaveText(/^Exigem ação\s*1$/)
    await expect(items(page)).toHaveCount(2)
    await expect(items(page).filter({ hasText: AGROTRACK })).toHaveCount(2)
    await expect(page.getByRole('main')).not.toContainText(PURIFICACAO)
    await expect(page.getByRole('main')).not.toContainText(SIGA)
    await expect(alertItem(page, AGROTRACK, '082')).toContainText('Prazo: 16 jan 2027')
    await expect(alertItem(page, AGROTRACK, '090')).toContainText('Informativo')

    await tab(page, 'Exigem ação').click()
    await expect(page.getByText('Mostrando 1 de 2')).toBeVisible()
    await expect(alertItem(page, AGROTRACK, '082')).toBeVisible()
  })

  test('a autora abre o detalhe do ativo pelo alerta', async ({ page }) => {
    await login(page, AUTORA)
    await openAlerts(page, 2)

    await alertItem(page, AGROTRACK, '082').getByRole('link', { name: AGROTRACK }).click()

    await expect(page).toHaveURL(/\/ativos\/\d+$/)
    await expect(page.getByRole('heading', { level: 1, name: AGROTRACK })).toBeVisible()
  })

  test('o NIT abre o detalhe do ativo pelo alerta', async ({ page }) => {
    await login(page, NIT)
    await openAlerts(page, 5)

    await alertItem(page, PURIFICACAO, '3.1').getByRole('link', { name: PURIFICACAO }).click()

    await expect(page).toHaveURL(/\/ativos\/\d+$/)
    await expect(page.getByRole('heading', { level: 1, name: PURIFICACAO })).toBeVisible()
  })
})
