import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { onAlertsChanged } from './alerts'
import { ApiError, tokenStorage } from './client'
import {
  clearRpiProcessOutcome,
  getRpiProcessState,
  listRpiEditions,
  onRpiProcessChanged,
  processRpi,
  resetRpiProcess,
} from './rpi'

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Resposta controlada pelo teste, para simular um POST que demora. */
function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const RESULT = { edition: { id: 1, number: 2917 }, matched: 2 }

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
  resetRpiProcess()
})

afterEach(() => {
  resetRpiProcess()
  vi.unstubAllGlobals()
})

describe('listRpiEditions', () => {
  it('lista as edições com GET /rpi/editions e o token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, [{ id: 1 }]))

    expect(await listRpiEditions()).toEqual([{ id: 1 }])
    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/rpi\/editions$/)
    expect(options.method).toBe('GET')
    expect(options.headers.Authorization).toBe('Bearer abc.def.ghi')
  })
})

describe('processRpi', () => {
  it('sem número envia corpo {} para POST /rpi/process', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, RESULT))

    await processRpi()

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/rpi\/process$/)
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({})
  })

  it('com número envia { number }', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, RESULT))

    await processRpi(2915)

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ number: 2915 })
  })

  it('começa em idle', () => {
    expect(getRpiProcessState()).toEqual({ status: 'idle', number: null, startedAt: null, result: null, error: null })
  })

  it('fica em running durante o pedido e termina em success com o resultado', async () => {
    const response = deferred()
    fetchMock.mockReturnValue(response.promise)

    const promise = processRpi(2917)
    const running = getRpiProcessState()
    expect(running).toMatchObject({ status: 'running', number: 2917, result: null, error: null })
    expect(typeof running.startedAt).toBe('number')

    response.resolve(jsonResponse(200, RESULT))
    const final = await promise

    expect(final).toEqual({ ...running, status: 'success', result: RESULT })
    expect(getRpiProcessState()).toBe(final)
  })

  it('não faz outro POST enquanto um pedido está em andamento', async () => {
    const response = deferred()
    fetchMock.mockReturnValue(response.promise)

    const first = processRpi()
    const second = processRpi(2915)

    expect(second).toBe(first)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    response.resolve(jsonResponse(200, RESULT))
    await first
  })

  it('libera um novo pedido depois que o anterior termina', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, RESULT))

    await processRpi()
    await processRpi()

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('em erro da API resolve (sem rejeitar) com o ApiError no estado', async () => {
    fetchMock.mockResolvedValue(jsonResponse(409, { detail: 'A RPI 2917 já está sendo processada.' }))

    const final = await processRpi(2917)

    expect(final.status).toBe('error')
    expect(final.result).toBeNull()
    expect(final.error).toBeInstanceOf(ApiError)
    expect(final.error.status).toBe(409)
    expect(final.error.message).toBe('A RPI 2917 já está sendo processada.')
    expect(getRpiProcessState()).toBe(final)
  })

  it('sem conexão resolve com erro de status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    const final = await processRpi()

    expect(final.status).toBe('error')
    expect(final.error.status).toBe(0)
  })

  it('avisa o sininho ao terminar, com sucesso ou com erro', async () => {
    const bell = vi.fn()
    const unsubscribe = onAlertsChanged(bell)

    fetchMock.mockResolvedValueOnce(jsonResponse(200, RESULT))
    await processRpi()
    expect(bell).toHaveBeenCalledTimes(1)

    fetchMock.mockResolvedValueOnce(jsonResponse(502, { detail: 'Falha no download.' }))
    await processRpi()
    expect(bell).toHaveBeenCalledTimes(2)

    unsubscribe()
  })

  it('avisa os ouvintes a cada mudança e para de avisar depois de cancelar', async () => {
    const listener = vi.fn()
    const unsubscribe = onRpiProcessChanged(listener)
    fetchMock.mockResolvedValue(jsonResponse(200, RESULT))

    await processRpi()
    expect(listener).toHaveBeenCalledTimes(2) // running e success

    unsubscribe()
    clearRpiProcessOutcome()
    expect(listener).toHaveBeenCalledTimes(2)
  })
})

describe('clearRpiProcessOutcome', () => {
  it('apaga o resultado e volta para idle', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, RESULT))
    await processRpi()

    clearRpiProcessOutcome()

    expect(getRpiProcessState().status).toBe('idle')
  })

  it('apaga também um erro', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { detail: 'Falha ao cruzar.' }))
    await processRpi()

    clearRpiProcessOutcome()

    expect(getRpiProcessState().status).toBe('idle')
  })

  it('não faz nada durante o processamento', async () => {
    const response = deferred()
    fetchMock.mockReturnValue(response.promise)
    const promise = processRpi()
    const running = getRpiProcessState()

    clearRpiProcessOutcome()

    expect(getRpiProcessState()).toBe(running)
    response.resolve(jsonResponse(200, RESULT))
    await promise
  })

  it('em idle não troca a referência do estado nem avisa os ouvintes', () => {
    const before = getRpiProcessState()
    const listener = vi.fn()
    const unsubscribe = onRpiProcessChanged(listener)

    clearRpiProcessOutcome()
    resetRpiProcess()

    expect(getRpiProcessState()).toBe(before)
    expect(listener).not.toHaveBeenCalled()
    unsubscribe()
  })
})

describe('resetRpiProcess', () => {
  it('volta para idle durante o processamento e ignora a resposta atrasada', async () => {
    const response = deferred()
    fetchMock.mockReturnValue(response.promise)
    const promise = processRpi()

    resetRpiProcess()
    expect(getRpiProcessState().status).toBe('idle')

    response.resolve(jsonResponse(200, RESULT))
    const final = await promise

    expect(final.status).toBe('success') // quem esperava a promessa recebe o próprio desfecho
    expect(getRpiProcessState().status).toBe('idle')
  })

  it('a resposta atrasada de um pedido anterior não sobrescreve o pedido novo', async () => {
    const old = deferred()
    const fresh = deferred()
    fetchMock.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)

    const oldPromise = processRpi(2915)
    resetRpiProcess()
    const freshPromise = processRpi(2917)
    expect(freshPromise).not.toBe(oldPromise)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    old.resolve(jsonResponse(200, { ...RESULT, edition: { id: 9, number: 2915 } }))
    await oldPromise
    expect(getRpiProcessState()).toMatchObject({ status: 'running', number: 2917 })

    fresh.resolve(jsonResponse(200, RESULT))
    await freshPromise
    expect(getRpiProcessState()).toMatchObject({ status: 'success', number: 2917, result: RESULT })
  })

  it('libera um novo POST mesmo com o pedido anterior ainda sem resposta', async () => {
    const old = deferred()
    fetchMock.mockReturnValueOnce(old.promise).mockResolvedValueOnce(jsonResponse(200, RESULT))

    const oldPromise = processRpi()
    resetRpiProcess()
    await processRpi()

    expect(fetchMock).toHaveBeenCalledTimes(2)
    old.resolve(jsonResponse(200, RESULT))
    await oldPromise
  })
})
