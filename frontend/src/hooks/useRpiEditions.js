import { useCallback, useEffect, useRef, useState } from 'react'

import { listRpiEditions } from '../api/rpi'

/**
 * Carrega as edições da RPI (US10, só NIT).
 *
 * - reload(): carga com "carregando" (primeira carga e "Tentar novamente").
 * - refresh(): atualização silenciosa. Mantém as linhas na tela; se falhar, não apaga a lista e
 *   guarda o erro em `refreshError`. Roda também quando a aba volta a ficar visível. Se chamado
 *   durante uma carga com "carregando", refaz a carga (ver o comentário em refresh).
 * - loadedAt: quando os dados chegaram. Serve de "agora" para isStaleProcessing, sem ler o
 *   relógio durante o render.
 *
 * Só a resposta do pedido mais recente é aplicada (e só ela encerra o "carregando" ou o
 * "atualizando"), e nada é gravado depois de desmontar.
 */
export function useRpiEditions() {
  const [editions, setEditions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [refreshError, setRefreshError] = useState(null)
  const [loadedAt, setLoadedAt] = useState(null)

  const latestRequest = useRef(0)
  const mounted = useRef(false)
  const loadingRef = useRef(true)

  // Só grava estado depois da resposta; quem chama prepara o "carregando" ou o "atualizando".
  const fetchEditions = useCallback((silent) => {
    const requestId = ++latestRequest.current
    const isCurrent = () => mounted.current && requestId === latestRequest.current

    listRpiEditions()
      .then((data) => {
        if (!isCurrent()) return
        setEditions(data)
        setLoadedAt(new Date())
        setError(null)
        setRefreshError(null)
      })
      .catch((err) => {
        if (!isCurrent()) return
        if (silent) setRefreshError(err.message)
        else setError(err.message)
      })
      .finally(() => {
        if (!isCurrent()) return
        loadingRef.current = false
        setLoading(false)
        setRefreshing(false)
      })
  }, [])

  const reload = useCallback(() => {
    loadingRef.current = true
    setLoading(true)
    setError(null)
    fetchEditions(false)
  }, [fetchEditions])

  const refresh = useCallback(() => {
    // Durante a carga com "carregando", a resposta a caminho pode ser anterior a uma mudança (ex.: o
    // POST terminou logo depois de o GET da montagem sair). Um novo pedido substitui o anterior,
    // continua como carga (com "carregando", e falha mostrada como erro de carga) e só ele encerra.
    if (loadingRef.current) {
      fetchEditions(false)
      return
    }
    setRefreshing(true)
    fetchEditions(true)
  }, [fetchEditions])

  useEffect(() => {
    // Primeira carga: o estado inicial já é "carregando". No StrictMode o efeito roda duas vezes,
    // e a resposta da primeira chamada é descartada.
    mounted.current = true
    fetchEditions(false)

    function handleVisibility() {
      if (!document.hidden) refresh()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      mounted.current = false
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [fetchEditions, refresh])

  return { editions, loading, error, refreshing, refreshError, loadedAt, reload, refresh }
}
