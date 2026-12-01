import { useEffect, useRef, useState } from 'react'

import { saveErrorFeedback, toAssetPayload, validateAssetForm } from '../utils/assetForm'

/**
 * Estado e envio do formulário de ativo, compartilhados pelo cadastro (US04) e pela edição (US05).
 * `mode` é 'create' ou 'edit'; na edição, `initialAuthorEmail` é o e-mail do autor carregado,
 * usado para explicar o 422 de um vínculo antigo sem perfil AUTOR.
 */
export function useAssetForm({ initialValues, mode, initialAuthorEmail = null }) {
  const [form, setForm] = useState(initialValues)
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState(null)
  const [submitting, setSubmitting] = useState(false)

  // Trava síncrona: dois cliques antes da nova renderização não geram dois envios.
  const submittingRef = useRef(false)
  // Sem isto, uma resposta que chega depois de sair da tela navegaria ou mudaria estado.
  // O efeito marca de novo como montado: no StrictMode, ele roda, limpa e roda outra vez.
  const mountedRef = useRef(false)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  function bind(field) {
    return {
      name: field,
      value: form[field],
      error: fieldErrors[field],
      onChange: (event) => {
        setForm((current) => ({ ...current, [field]: event.target.value }))
        if (fieldErrors[field]) setFieldErrors(({ [field]: _removed, ...rest }) => rest)
      },
    }
  }

  /** Validação rápida no navegador: marca os erros e devolve true se o formulário pode ser enviado. */
  function validate() {
    setFormError(null)
    const errors = validateAssetForm(form)
    setFieldErrors(errors)
    if (Object.keys(errors).length > 0) {
      setFormError('Revise os campos destacados.')
      return false
    }
    return true
  }

  /**
   * Valida e envia com `save(payload)`. No sucesso chama `onSaved(resultado)` e mantém o botão em
   * "Salvando…" (a tela vai navegar); no erro, mostra as mensagens e libera o botão.
   */
  async function submit(save, onSaved) {
    if (submittingRef.current) return
    if (!validate()) return

    submittingRef.current = true
    setSubmitting(true)
    const payload = toAssetPayload(form)

    let result
    try {
      result = await save(payload)
    } catch (err) {
      if (!mountedRef.current) return
      const feedback = saveErrorFeedback(err, { mode, initialAuthorEmail, sentAuthorEmail: payload.author_email })
      setFieldErrors(feedback.fieldErrors)
      setFormError(feedback.formError)
      submittingRef.current = false
      setSubmitting(false)
      return
    }

    if (mountedRef.current) onSaved(result)
  }

  return { form, bind, fieldErrors, formError, submitting, validate, submit }
}
