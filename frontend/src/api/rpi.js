import { notifyAlertsChanged } from './alerts'
import { request } from './client'

/** GET /rpi/editions — edições da RPI registradas, da mais nova para a mais antiga (US10, só NIT) */
export function listRpiEditions() {
  return request('/rpi/editions')
}

// --- "Processar agora" ------------------------------------------------------------------------
//
// O POST é síncrono e pode levar minutos. O estado fica no módulo, e não no componente, para
// o processamento sobreviver à troca de tela: ao voltar, a tela mostra o andamento ou o resultado.
// O objeto de estado é imutável e só troca de referência quando algo muda (useSyncExternalStore).

const IDLE = Object.freeze({ status: 'idle', number: null, startedAt: null, result: null, error: null })

let state = IDLE
let pending = null // promessa do pedido em andamento
let generation = 0 // muda a cada pedido e a cada reset; resposta de geração antiga é ignorada
const changeListeners = new Set()

function setState(next) {
  if (next === state) return
  state = next
  changeListeners.forEach((listener) => listener())
}

/** Estado atual: status (idle | running | success | error), number, startedAt, result e error. */
export function getRpiProcessState() {
  return state
}

export function onRpiProcessChanged(listener) {
  changeListeners.add(listener)
  return () => changeListeners.delete(listener)
}

/**
 * POST /rpi/process — processa a edição `number` ou, sem número, a esperada pela data.
 *
 * Se já houver um pedido em andamento, devolve a mesma promessa, sem outro POST. A promessa nunca
 * rejeita: resolve com o estado final (o erro fica em `error`), para não haver rejeição sem
 * tratamento quando ninguém estiver na tela.
 */
export function processRpi(number = null) {
  if (pending) return pending

  const current = ++generation
  const started = Object.freeze({
    status: 'running',
    number: number ?? null,
    startedAt: Date.now(),
    result: null,
    error: null,
  })
  setState(started)

  pending = request('/rpi/process', { method: 'POST', body: number == null ? {} : { number } })
    .then(
      (result) => ({ status: 'success', result, error: null }),
      (error) => ({ status: 'error', result: null, error }),
    )
    .then((outcome) => {
      const finished = Object.freeze({ ...started, ...outcome })
      // Um reset (ex.: logout) no meio do caminho descarta esta resposta sem tocar no estado novo.
      if (current === generation) {
        pending = null
        setState(finished)
      }
      // O processamento pode ter criado alertas: o sininho atualiza mesmo fora desta tela.
      notifyAlertsChanged()
      return finished
    })
    // Falha de um ouvinte não pode virar rejeição sem tratamento.
    .catch(() => getRpiProcessState())

  return pending
}

/** Apaga o resultado (sucesso ou erro) já mostrado. Não faz nada durante o processamento. */
export function clearRpiProcessOutcome() {
  if (state.status === 'success' || state.status === 'error') setState(IDLE)
}

/**
 * Volta ao estado inicial (usado no logout). A resposta atrasada de um pedido anterior passa a ser
 * ignorada, sem sobrescrever o estado de um pedido feito depois.
 */
export function resetRpiProcess() {
  generation += 1
  pending = null
  setState(IDLE)
}
