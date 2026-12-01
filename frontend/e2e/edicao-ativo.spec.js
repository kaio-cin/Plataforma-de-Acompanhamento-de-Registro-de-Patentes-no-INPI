// Edição de ativo (US05). Roda antes de fluxo-principal.spec.js e usa o mesmo banco: só muda os
// inventores de um ativo sem autor vinculado, que nenhum outro teste usa para contar, buscar ou filtrar.
import { expect, test } from '@playwright/test'

import { AUTORA, login, NIT } from './helpers'

const DISPOSITIVO = 'Dispositivo de baixo custo para diagnóstico laboratorial'
const IRRIGACAO = 'Sistema de irrigação automatizada por sensores'
const IRRIGACAO_PROCESSO = 'BR 10 2023 001234-5'
// Valor fixo: repetir o teste (retries) salva o mesmo valor e continua passando.
const NOVOS_INVENTORES = 'Ana Beatriz Moura, Paulo Sérgio Lima, Lucas Andrade'

/** Abre o detalhe pelo título (carteira ou "Meus ativos") e confere que carregou. */
async function openDetail(page, title) {
  await page.getByRole('link', { name: title }).click()
  await expect(page).toHaveURL(/\/ativos\/\d+$/)
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
}

/** Do painel do NIT até a tela de edição do ativo, descobrindo o id pela interface. */
async function openEdit(page, title) {
  await openDetail(page, title)
  await page.getByRole('link', { name: 'Editar ativo' }).click()
  await expect(page).toHaveURL(/\/ativos\/\d+\/editar$/)
  await expect(page.getByRole('heading', { level: 1, name: 'Editar ativo' })).toBeVisible()
}

test.describe('Edição de ativo', () => {
  test('mostra a situação salva fora da lista padrão', async ({ page }) => {
    await login(page, NIT)
    await openEdit(page, DISPOSITIVO)

    await expect(page.getByLabel('Situação atual')).toHaveValue('Deferida')
    await expect(page.getByText('Situação registrada fora da lista padrão; mantida até você escolher outra.')).toBeVisible()
  })

  test('salvar volta ao detalhe com aviso e mantém a situação', async ({ page }) => {
    await login(page, NIT)
    await openEdit(page, DISPOSITIVO)

    await page.getByLabel(/^Inventores \/ autores/).fill(NOVOS_INVENTORES)
    await page.getByRole('button', { name: 'Salvar alterações' }).first().click()

    await expect(page).toHaveURL(/\/ativos\/\d+$/)
    await expect(page.getByText(`Ativo ${DISPOSITIVO} atualizado com sucesso.`)).toBeVisible()
    await expect(page.getByText(NOVOS_INVENTORES)).toBeVisible()
    await expect(page.getByText('Deferida', { exact: true })).toBeVisible()
  })

  test('cancelar volta ao detalhe', async ({ page }) => {
    await login(page, NIT)
    await openEdit(page, DISPOSITIVO)

    await page.getByRole('link', { name: 'Cancelar' }).first().click()

    await expect(page).toHaveURL(/\/ativos\/\d+$/)
    await expect(page.getByRole('heading', { level: 1, name: DISPOSITIVO })).toBeVisible()
  })

  test('número de outro ativo mostra o duplicado e continua na edição', async ({ page }) => {
    await login(page, NIT)
    await openEdit(page, DISPOSITIVO)

    await page.getByLabel('Número do processo').fill(IRRIGACAO_PROCESSO)
    await page.getByRole('button', { name: 'Salvar alterações' }).first().click()

    await expect(page.getByText(`Já existe um ativo cadastrado com o processo ${IRRIGACAO_PROCESSO}.`)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveText('Revise o número do processo.')
    await expect(page).toHaveURL(/\/ativos\/\d+\/editar$/)
  })

  test('remover o autor pede confirmação antes de salvar', async ({ page }) => {
    await login(page, NIT)
    await openEdit(page, IRRIGACAO)

    const author = page.getByLabel('Autor com acesso de acompanhamento')
    await expect(author).toHaveValue(AUTORA.email)
    await author.fill('')
    await page.getByRole('button', { name: 'Salvar alterações' }).first().click()

    const panel = page.getByRole('region', { name: 'Confirme a mudança do autor com acesso.' })
    await expect(panel).toBeVisible()
    await expect(panel).toBeFocused()
    await expect(panel).toContainText(`${AUTORA.email} deixa de ser o autor com acesso.`)

    // Com o painel aberto, salvar de novo não envia: só devolve o foco ao painel.
    await page.getByRole('button', { name: 'Salvar alterações' }).first().click()
    await expect(panel).toBeFocused()
    await expect(page).toHaveURL(/\/ativos\/\d+\/editar$/)

    await panel.getByRole('button', { name: 'Revisar' }).click()
    await expect(panel).toHaveCount(0)
    await expect(author).toBeFocused()

    // Sai sem salvar: a autora continua vinculada.
    await page.getByRole('link', { name: 'Cancelar' }).first().click()
    await expect(page).toHaveURL(/\/ativos\/\d+$/)
    await expect(page.getByText(AUTORA.email)).toBeVisible()
  })
})

test.describe('Edição de ativo para o AUTOR', () => {
  test('não vê o botão Editar e a URL de edição leva ao início', async ({ page }) => {
    await login(page, AUTORA)
    await openDetail(page, IRRIGACAO)

    await expect(page.getByRole('link', { name: 'Editar ativo' })).toHaveCount(0)

    await page.goto(`${new URL(page.url()).pathname}/editar`)
    await expect(page).toHaveURL('/')
  })
})
