import { useEffect } from 'react'

import { ListState } from '../components/ListState'
import { PageHeader } from '../components/PageHeader'
import { RpiEditionTable } from '../components/RpiEditionTable'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useRpiEditions } from '../hooks/useRpiEditions'

/** Edições da RPI (US10), apenas NIT: o que o sistema já leu da revista e o resultado de cada edição. */
export function RpiEditionsPage() {
  const { editions, loading, error, refreshing, refreshError, loadedAt, reload, refresh } = useRpiEditions()

  // O BrowserRouter não volta ao topo sozinho: sem isto, a tela abriria rolada como a anterior.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  const showList = !loading && !error && editions.length > 0

  return (
    <>
      <PageHeader
        eyebrow="Coleta da RPI"
        title="Edições da RPI"
        subtitle="Edições da Revista da Propriedade Industrial lidas pelo sistema, com a situação de cada uma e quantos despachos são de processos da carteira."
        actions={
          <Button variant="secondary" icon="atualizar" loading={refreshing} disabled={loading} onClick={refresh}>
            Atualizar lista
          </Button>
        }
      />

      <Card title="Histórico de edições" icon="documento" count={showList ? editions.length : null} flush>
        {refreshError && !loading && !error && (
          <Alert tone="error" className="mx-6 mb-4">
            Não foi possível atualizar a lista; ela pode estar desatualizada. {refreshError}
          </Alert>
        )}

        {showList ? (
          <>
            <p className="px-6 pb-4 type-body-sm text-ink-muted">
              Os despachos contam só os de processos cadastrados na carteira, não o total publicado na revista.
            </p>
            <RpiEditionTable editions={editions} now={loadedAt} />
          </>
        ) : (
          <ListState
            loading={loading}
            error={error}
            onRetry={reload}
            loadingLabel="Carregando edições…"
            empty={{
              icon: 'documento',
              title: 'Nenhuma edição processada ainda',
              description: "Use 'Processar agora' para ler a RPI desta semana, ou aguarde a coleta automática.",
            }}
          />
        )}
      </Card>
    </>
  )
}
