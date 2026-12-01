import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { getAsset, getAssetTimeline, updateAsset } from './assets'
import { ApiError, tokenStorage } from './client'

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let fetchMock

beforeEach(() => {
  // localStorage em memória (os testes rodam em Node, sem navegador).
  const store = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  })
  tokenStorage.set('abc.def.ghi')
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api de detalhe do ativo', () => {
  it('busca o ativo com GET /assets/{id} e o token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: 7, title: 'Ativo' }))

    expect(await getAsset(7)).toEqual({ id: 7, title: 'Ativo' })
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/assets\/7$/)
    expect(options.method).toBe('GET')
    expect(options.headers.Authorization).toBe('Bearer abc.def.ghi')
  })

  it('busca a linha do tempo com GET /assets/{id}/timeline e o token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [{ id: 1 }]))

    expect(await getAssetTimeline(7)).toEqual([{ id: 1 }])
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/assets\/7\/timeline$/)
    expect(options.method).toBe('GET')
    expect(options.headers.Authorization).toBe('Bearer abc.def.ghi')
  })

  it.each([
    ['detalhe', getAsset],
    ['linha do tempo', getAssetTimeline],
  ])('repassa o status e a mensagem do 404 (%s)', async (_name, fn) => {
    fetchMock.mockResolvedValue(jsonResponse(404, { detail: 'Ativo não encontrado.' }))

    const error = await fn(99).catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(404)
    expect(error.message).toBe('Ativo não encontrado.')
  })
})

describe('api de edição do ativo', () => {
  const asset = {
    title: 'Ativo editado',
    asset_type: 'Patente',
    process_number: 'BR 10 2023 001234-5',
    deposit_date: '2023-03-12',
    status: 'Em exame',
    authors: 'Fernanda Lima Costa',
    author_email: null,
  }

  it('envia PUT /assets/{id} com o corpo em JSON e o token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { id: 7, ...asset }))

    expect(await updateAsset(7, asset)).toEqual({ id: 7, ...asset })
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/assets\/7$/)
    expect(options.method).toBe('PUT')
    expect(options.headers['Content-Type']).toBe('application/json')
    expect(options.headers.Authorization).toBe('Bearer abc.def.ghi')
    expect(JSON.parse(options.body)).toEqual(asset)
  })

  it('repassa o status e a mensagem do 409', async () => {
    const detail = 'Já existe um ativo cadastrado com o processo BR 10 2023 001234-5.'
    fetchMock.mockResolvedValue(jsonResponse(409, { detail }))

    const error = await updateAsset(7, asset).catch((err) => err)

    expect(error).toBeInstanceOf(ApiError)
    expect(error.status).toBe(409)
    expect(error.message).toBe(detail)
  })
})
