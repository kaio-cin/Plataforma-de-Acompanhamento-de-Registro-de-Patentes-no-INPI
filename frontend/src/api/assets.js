import { request } from './client'

/** GET /assets/ — NIT recebe a carteira completa; AUTOR, só os próprios ativos */
export function listAssets() {
  return request('/assets/')
}

/** GET /assets/{id} — detalhe do ativo; AUTOR só recebe os vinculados a ele (os outros dão 404) */
export function getAsset(id) {
  return request(`/assets/${id}`)
}

/** GET /assets/{id}/timeline — despachos da RPI do ativo, do mais novo para o mais antigo (US14) */
export function getAssetTimeline(id) {
  return request(`/assets/${id}/timeline`)
}

/** POST /assets/ — cadastra um ativo (apenas NIT) */
export function createAsset(asset) {
  return request('/assets/', { method: 'POST', body: asset })
}

/** PUT /assets/{id} — edita um ativo, substituindo todos os campos (apenas NIT, US05) */
export function updateAsset(id, asset) {
  return request(`/assets/${id}`, { method: 'PUT', body: asset })
}
