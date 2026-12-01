import { useCallback, useEffect, useState } from 'react'

import { getAsset, getAssetTimeline } from '../api/assets'

/**
 * Carrega um recurso do ativo, com estado próprio e nova tentativa.
 * Guarda o ApiError inteiro (não só a mensagem), porque a tela decide pelo status.
 */
function useAssetResource(load, id) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    load(id)
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch((err) => {
        if (!cancelled) setError(err)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [load, id, reloadKey])

  const reload = useCallback(() => {
    setLoading(true)
    setError(null)
    setReloadKey((key) => key + 1)
  }, [])

  return { data, loading, error, reload }
}

/**
 * Só os dados do ativo (GET /assets/{id}), para a tela de edição (US05).
 * Mesmo comportamento do lado `asset` de useAssetDetail: { data, loading, error, reload }.
 * Recebe o id já validado (parseAssetId); a tela usa key={id}.
 */
export function useAsset(id) {
  return useAssetResource(getAsset, id)
}

/**
 * Dados do ativo e linha do tempo (US05, US14), carregados em paralelo.
 * Cada lado tem dado, carregamento, erro e nova tentativa próprios; `reloadAll` refaz os dois.
 * Recebe o id já validado (parseAssetId). A tela usa key={id}, então cada ativo começa do zero.
 */
export function useAssetDetail(id) {
  const asset = useAssetResource(getAsset, id)
  const timeline = useAssetResource(getAssetTimeline, id)
  const { reload: reloadAsset } = asset
  const { reload: reloadTimeline } = timeline

  const reloadAll = useCallback(() => {
    reloadAsset()
    reloadTimeline()
  }, [reloadAsset, reloadTimeline])

  return { asset, timeline, reloadAll }
}
