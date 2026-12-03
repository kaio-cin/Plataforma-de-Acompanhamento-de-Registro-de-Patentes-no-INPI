import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { updateAsset } from '../api/assets'
import { AssetFormFields } from '../components/AssetFormFields'
import { NotFound } from '../components/AssetNotFound'
import { ListState } from '../components/ListState'
import { PageHeader } from '../components/PageHeader'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useAsset } from '../hooks/useAssetDetail'
import { useAssetForm } from '../hooks/useAssetForm'
import { assetPath } from '../utils/alerts'
import { parseAssetId } from '../utils/assetDetail'
import {
  ASSET_GONE_MESSAGE,
  AUTHOR_CONFIRM_TITLE,
  assetToForm,
  authorChange,
  authorChangeHint,
  authorConfirmText,
  isStatusOutsideList,
  STATUS_OUTSIDE_LIST_HINT,
  STATUS_PLACEHOLDER,
  statusOptions,
} from '../utils/assetForm'

const EYEBROW = 'Carteira · editar ativo'

// Status 0 é tanto a API fora do ar quanto o 500 da DT-13 (sem cabeçalho CORS): a mensagem cobre os dois.
const LOAD_OFFLINE_MESSAGE =
  'Não foi possível carregar os dados deste ativo. Verifique a conexão e tente de novo; se continuar, avise a equipe técnica.'

const WHAT_HAPPENS = [
  'Se o ativo já tiver despachos da RPI, o número do processo não pode ser trocado; corrigir só a formatação é permitido.',
  'Se você remover ou trocar o autor com acesso, a tela pede confirmação antes de salvar.',
  'A edição não altera os despachos da linha do tempo.',
]

/** Formulário de um ativo já carregado. Montado só com os dados do GET: nunca começa vazio. */
function EditAssetForm({ id, asset }) {
  const navigate = useNavigate()
  const initialAuthorEmail = asset.author_email ?? null
  const { form, bind, formError, submitting, validate, submit } = useAssetForm({
    initialValues: assetToForm(asset),
    mode: 'edit',
    initialAuthorEmail,
  })

  // Opções a partir da situação carregada: o valor salvo continua disponível mesmo depois de trocado.
  const [options] = useState(() => statusOptions(asset.status))
  // Ativo gravado sem situação: o select começa em "Selecione a situação", e não em "Depositado".
  const [statusPlaceholder] = useState(() => (asset.status?.trim() ? undefined : STATUS_PLACEHOLDER))
  const change = authorChange(initialAuthorEmail, form.author_email)

  const [confirming, setConfirming] = useState(false)
  const formRef = useRef(null)
  const panelRef = useRef(null)
  const panelTitleId = useId()

  useEffect(() => {
    if (confirming) panelRef.current?.focus()
  }, [confirming])

  // Mudar o e-mail do autor fecha o painel: a confirmação vale só para o e-mail mostrado nele.
  function bindField(field) {
    const props = bind(field)
    if (field !== 'author_email') return props
    return {
      ...props,
      onChange: (event) => {
        setConfirming(false)
        props.onChange(event)
      },
    }
  }

  function save() {
    submit(
      (payload) => updateAsset(id, payload),
      (updated) => navigate(assetPath(id), { replace: true, state: { updated: updated.title } }),
    )
  }

  function handleSubmit(event) {
    event.preventDefault()
    if (submitting) return
    if (confirming) {
      panelRef.current?.focus()
      return
    }
    if (!validate()) {
      setConfirming(false)
      return
    }
    if (change === 'removed' || change === 'replaced') {
      setConfirming(true)
      return
    }
    save()
  }

  function handleConfirm() {
    setConfirming(false)
    save()
  }

  function handleReview() {
    setConfirming(false)
    formRef.current?.elements.namedItem('author_email')?.focus()
  }

  const actions = (
    <>
      <Button as={Link} to={assetPath(id)}>
        Cancelar
      </Button>
      <Button type="submit" variant="primary" icon="check" loading={submitting}>
        {submitting ? 'Salvando…' : 'Salvar alterações'}
      </Button>
    </>
  )

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      <PageHeader eyebrow={EYEBROW} title="Editar ativo" subtitle={asset.title} actions={actions} />

      {formError && (
        <Alert tone="error">
          {formError}
          {formError === ASSET_GONE_MESSAGE && (
            <>
              {' '}
              <Link to="/" className="font-bold underline underline-offset-2">
                Voltar para a carteira
              </Link>
            </>
          )}
        </Alert>
      )}

      {confirming && (
        <div
          ref={panelRef}
          role="region"
          aria-labelledby={panelTitleId}
          tabIndex={-1}
          className="flex flex-col gap-3 rounded-md border border-warning bg-warning-soft px-4 py-4 outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <h2 id={panelTitleId} className="type-heading text-ink">
            {AUTHOR_CONFIRM_TITLE}
          </h2>
          <p className="type-body-sm text-ink">{authorConfirmText(change, initialAuthorEmail, form.author_email)}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="primary" onClick={handleConfirm}>
              Confirmar e salvar
            </Button>
            <Button type="button" onClick={handleReview}>
              Revisar
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-5">
          <AssetFormFields
            bind={bindField}
            statusOptions={options}
            statusPlaceholder={statusPlaceholder}
            statusHint={isStatusOutsideList(form.status) ? STATUS_OUTSIDE_LIST_HINT : undefined}
            authorHint={authorChangeHint(change, initialAuthorEmail)}
          />
        </div>

        <div className="flex flex-col gap-5">
          <Card title="O que acontece ao salvar">
            <ol className="flex flex-col">
              {WHAT_HAPPENS.map((step, index) => (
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

/** Carrega o ativo; enquanto carrega ou se falhar, mostra o estado em vez do formulário. */
function EditAsset({ id }) {
  const { data, loading, error, reload } = useAsset(id)

  if (error?.status === 404) return <NotFound />
  if (data && !loading && !error) return <EditAssetForm id={id} asset={data} />

  return (
    <>
      <PageHeader eyebrow={EYEBROW} title="Editar ativo" />
      <Card>
        <ListState
          loading={loading}
          error={error && (error.status === 0 ? LOAD_OFFLINE_MESSAGE : error.message)}
          onRetry={reload}
          loadingLabel="Carregando dados do ativo…"
        />
        {error && !loading && (
          <div className="flex justify-center pb-6">
            <Button as={Link} to={assetPath(id)} variant="ghost" size="sm">
              Ver detalhe do ativo
            </Button>
          </div>
        )}
      </Card>
    </>
  )
}

/** Edição de ativo (US05), apenas NIT: substitui todos os campos com PUT /assets/{id}. */
export function EditAssetPage() {
  const { id: param } = useParams()
  const id = parseAssetId(param)

  // O BrowserRouter não volta ao topo sozinho: sem isto, a tela abriria rolada como o detalhe.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [param])

  if (id === null) return <NotFound />
  return <EditAsset key={id} id={id} />
}
