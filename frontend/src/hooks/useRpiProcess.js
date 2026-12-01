import { useSyncExternalStore } from 'react'

import { getRpiProcessState, onRpiProcessChanged } from '../api/rpi'

/**
 * Estado do "Processar agora" (status, number, startedAt, result, error), guardado no módulo
 * api/rpi.js: continua o mesmo ao sair e voltar para a tela.
 */
export function useRpiProcess() {
  return useSyncExternalStore(onRpiProcessChanged, getRpiProcessState)
}
