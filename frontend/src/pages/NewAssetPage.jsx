import { Link, useNavigate } from 'react-router-dom'

import { createAsset } from '../api/assets'
import { AssetFormFields } from '../components/AssetFormFields'
import { PageHeader } from '../components/PageHeader'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useAssetForm } from '../hooks/useAssetForm'
import { EMPTY_ASSET_FORM, statusOptions } from '../utils/assetForm'

// Calculadas a partir do valor inicial: a lista não muda conforme a situação escolhida.
const STATUS_OPTIONS = statusOptions(EMPTY_ASSET_FORM.status)

const HOW_IT_WORKS = [
  'Validamos os dados e se o número do processo já está na carteira.',
  'O ativo entra na carteira do NIT e, se houver autor vinculado, aparece em “Meus ativos” dele.',
  'A RPI é lida automaticamente toda semana: cada despacho do processo vira alerta para o NIT e o autor vinculado.',
]

/** Cadastro de novo ativo (US04), com vínculo opcional de autor (US07). */
export function NewAssetPage() {
  const navigate = useNavigate()
  const { bind, formError, submitting, submit } = useAssetForm({ initialValues: EMPTY_ASSET_FORM, mode: 'create' })

  function handleSubmit(event) {
    event.preventDefault()
    submit(createAsset, (created) => navigate('/', { state: { created: created.title } }))
  }

  const actions = (
    <>
      <Button as={Link} to="/">
        Cancelar
      </Button>
      <Button type="submit" variant="primary" icon="check" loading={submitting}>
        {submitting ? 'Salvando…' : 'Salvar ativo'}
      </Button>
    </>
  )

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Carteira · novo ativo"
        title="Cadastrar ativo"
        subtitle="Informe os dados do processo depositado no INPI para começar o acompanhamento."
        actions={actions}
      />

      {formError && <Alert tone="error">{formError}</Alert>}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          <AssetFormFields bind={bind} statusOptions={STATUS_OPTIONS} />
        </div>

        <div className="flex flex-col gap-5">
          <Card title="Como funciona">
            <ol className="flex flex-col">
              {HOW_IT_WORKS.map((step, index) => (
                <li key={step} className="flex items-start gap-3 border-t border-line py-3 first:border-t-0 first:pt-0">
                  <span className="flex size-7 flex-none items-center justify-center rounded-full bg-primary-soft type-caption font-bold text-primary-ink">
                    {index + 1}
                  </span>
                  <span className="type-body-sm text-ink">{step}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>

      {/* No celular, repete as ações ao fim do formulário para evitar rolar de volta ao topo. */}
      <div className="flex flex-wrap justify-end gap-2 sm:hidden">{actions}</div>
    </form>
  )
}
