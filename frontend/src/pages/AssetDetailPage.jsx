import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'

import { AssetTimeline } from '../components/AssetTimeline'
import { ListState } from '../components/ListState'
import { PageHeader } from '../components/PageHeader'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useAssetDetail } from '../hooks/useAssetDetail'
import { useAuth } from '../hooks/useAuth'
import { assetErrorMessage, parseAssetId } from '../utils/assetDetail'
import { statusTone } from '../utils/assets'
import { formatDate } from '../utils/format'

// A situação é texto livre: o selo quebra linha em vez de estourar a largura no celular.
const STATUS_BADGE_WRAP = 'h-auto! min-h-[26px] max-w-full py-1 text-left whitespace-normal! [&>span]:flex-none'

function BackLink() {
  const { user } = useAuth()
  return (
    <Button as={Link} to="/" variant="ghost" size="sm" icon="esquerda" className="-ml-3 self-start">
      {user.role === 'NIT' ? 'Voltar para a carteira' : 'Voltar para meus ativos'}
    </Button>
  )
}

function NotFound() {
  return (
    <>
      <BackLink />
      <PageHeader eyebrow="Ativo" title="Ativo não encontrado" subtitle="Ele pode não existir ou não estar vinculado a você." />
    </>
  )
}

function AssetData({ asset, isNit }) {
  return (
    <dl className="grid grid-cols-[112px_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm leading-5 sm:grid-cols-[180px_minmax(0,1fr)]">
      <dt className="font-semibold text-ink-subtle">Natureza</dt>
      <dd className="font-semibold text-ink">{asset.asset_type}</dd>

      <dt className="font-semibold text-ink-subtle">Número do processo</dt>
      <dd className="font-mono text-[13px] font-medium break-words text-ink">{asset.process_number}</dd>

      <dt className="font-semibold text-ink-subtle">Depósito</dt>
      <dd className="font-semibold text-ink">
        <time dateTime={asset.deposit_date}>{formatDate(asset.deposit_date)}</time>
      </dd>

      <dt className="font-semibold text-ink-subtle">Situação</dt>
      <dd>
        <Badge tone={statusTone(asset.status)} dot className={STATUS_BADGE_WRAP}>
          {asset.status}
        </Badge>
      </dd>

      <dt className="font-semibold text-ink-subtle">Inventores / autores</dt>
      <dd className="font-semibold break-words text-ink">{asset.authors}</dd>

      {isNit && (
        <>
          <dt className="font-semibold text-ink-subtle">Autor com acesso</dt>
          <dd className="font-semibold break-words text-ink">{asset.author_email ?? 'Nenhum'}</dd>
        </>
      )}
    </dl>
  )
}

/** Conteúdo de um ativo já validado. Montado com key={id}: ao trocar de ativo, recomeça do zero. */
function AssetDetail({ id }) {
  const { user } = useAuth()
  const { asset, timeline, reloadAll } = useAssetDetail(id)

  const notFound = asset.error?.status === 404 || timeline.error?.status === 404
  if (notFound) return <NotFound />

  const bothOffline =
    !asset.loading && !timeline.loading && asset.error?.status === 0 && timeline.error?.status === 0
  if (bothOffline) {
    return (
      <>
        <BackLink />
        <PageHeader eyebrow="Ativo" title="Detalhe do ativo" />
        <Card>
          <ListState loading={false} error={asset.error.message} onRetry={reloadAll} />
        </Card>
      </>
    )
  }

  // Status 0 no ativo pode ser a API fora do ar ou o 500 da DT-13: só decide depois da linha do tempo.
  const assetLoading = asset.loading || (asset.error?.status === 0 && timeline.loading)
  const timelineLoaded = !timeline.loading && !timeline.error
  const data = asset.data
  const count = timelineLoaded ? timeline.data.length : null

  return (
    <>
      <BackLink />
      <PageHeader
        eyebrow={data?.asset_type ?? 'Ativo'}
        title={data?.title ?? 'Detalhe do ativo'}
        subtitle={data && <span className="font-mono">{data.process_number}</span>}
      />

      <Card title="Dados do ativo" icon="documento">
        {assetLoading || asset.error ? (
          <ListState
            loading={assetLoading}
            error={asset.error && assetErrorMessage(asset.error, { timelineLoaded })}
            onRetry={asset.reload}
            loadingLabel="Carregando dados do ativo…"
          />
        ) : (
          <AssetData asset={data} isNit={user.role === 'NIT'} />
        )}
      </Card>

      <Card
        title="Linha do tempo"
        icon="relogio"
        count={count === null ? null : `${count} ${count === 1 ? 'despacho' : 'despachos'}`}
        flush
      >
        {timeline.loading || timeline.error || count === 0 ? (
          <ListState
            loading={timeline.loading}
            error={timeline.error?.message}
            onRetry={timeline.reload}
            loadingLabel="Carregando linha do tempo…"
            empty={{
              icon: 'relogio',
              title: 'Nenhum despacho encontrado',
              description: 'Não há despachos deste processo nas edições da RPI lidas pelo sistema.',
            }}
          />
        ) : (
          <AssetTimeline entries={timeline.data} />
        )}
      </Card>
    </>
  )
}

/** Detalhe do ativo (US05) com a linha do tempo dos despachos da RPI (US14), para NIT e AUTOR. */
export function AssetDetailPage() {
  const { id: param } = useParams()
  const id = parseAssetId(param)

  // O BrowserRouter não volta ao topo sozinho: sem isto, a tela abriria rolada como a carteira.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [param])

  if (id === null) return <NotFound />
  return <AssetDetail key={id} id={id} />
}
