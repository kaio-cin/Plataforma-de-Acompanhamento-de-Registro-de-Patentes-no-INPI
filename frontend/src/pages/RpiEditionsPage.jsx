import { useEffect, useRef, useState } from 'react'

import { clearRpiProcessOutcome, getRpiProcessState, onRpiProcessChanged, processRpi } from '../api/rpi'
import { ListState } from '../components/ListState'
import { PageHeader } from '../components/PageHeader'
import { RpiEditionTable } from '../components/RpiEditionTable'
import { RpiProcessSummary } from '../components/RpiProcessSummary'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { useRpiEditions } from '../hooks/useRpiEditions'
import { useRpiProcess } from '../hooks/useRpiProcess'
import { formatElapsed, processErrorMessage, progressMessage } from '../utils/rpi'

/** Tempo desde o início, calculado a partir de startedAt (continua certo ao voltar para a tela). */
function ElapsedTime({ startedAt }) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return formatElapsed(now - startedAt)
}

/** Edições da RPI (US10), apenas NIT: o que o sistema já leu da revista e o resultado de cada edição. */
export function RpiEditionsPage() {
  const { editions, loading, error, refreshing, refreshError, loadedAt, reload, refresh } = useRpiEditions()
  const processState = useRpiProcess()
  const running = processState.status === 'running'

  const processButtonRef = useRef(null)
  const progressRef = useRef(null)
  const outcomeRef = useRef(null)
  const renderedStatus = useRef(processState.status)

  // O BrowserRouter não volta ao topo sozinho: sem isto, a tela abriria rolada como a anterior.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [])

  // Processamento terminado com a tela aberta: atualiza a lista sem esconder as linhas. Assina o
  // módulo direto, sem depender do render. Se terminou com a pessoa em outra tela, a carga da
  // montagem já traz a lista nova.
  useEffect(() => {
    let previous = getRpiProcessState().status
    const unsubscribe = onRpiProcessChanged(() => {
      const { status } = getRpiProcessState()
      if (previous === 'running' && (status === 'success' || status === 'error')) refresh()
      previous = status
    })
    return () => {
      unsubscribe()
    }
  }, [refresh])

  // Foco: ao começar, vai para o aviso de andamento (o botão clicado fica desligado); ao terminar
  // com a tela aberta, vai para o resumo ou o erro. Ao voltar para a tela com um resultado
  // guardado, o status não muda entre renders e o foco fica onde está (vale também no StrictMode).
  useEffect(() => {
    const previous = renderedStatus.current
    renderedStatus.current = processState.status
    if (processState.status === previous) return
    if (processState.status === 'running') {
      progressRef.current?.focus()
    } else if (previous === 'running' && (processState.status === 'success' || processState.status === 'error')) {
      outcomeRef.current?.focus()
    }
  }, [processState.status])

  // Sem argumento: onClick={processRpi} mandaria o evento do clique como número da edição.
  function handleProcessNow() {
    processRpi()
  }

  function handleReprocess(number) {
    processRpi(number)
  }

  function handleCloseOutcome() {
    clearRpiProcessOutcome()
    processButtonRef.current?.focus()
  }

  const showList = !loading && !error && editions.length > 0
  const failure = processState.status === 'error' ? processErrorMessage(processState.error, processState.number) : null

  return (
    <>
      <PageHeader
        eyebrow="Coleta da RPI"
        title="Edições da RPI"
        subtitle="Edições da Revista da Propriedade Industrial lidas pelo sistema, com a situação de cada uma e quantos despachos são de processos da carteira."
        actions={
          <>
            <Button variant="secondary" icon="atualizar" loading={refreshing} disabled={loading} onClick={refresh}>
              Atualizar lista
            </Button>
            <Button ref={processButtonRef} variant="primary" loading={running} aria-busy={running} onClick={handleProcessNow}>
              Processar agora
            </Button>
          </>
        }
      />

      {running && (
        <div ref={progressRef} tabIndex={-1} className="flex flex-col gap-1.5 rounded-md">
          <Alert tone="info">{progressMessage(processState.number)}</Alert>
          {/* Fora da região role="status" do Alert: o tempo não é anunciado a cada segundo. */}
          <p className="px-1 type-caption text-ink-muted">
            Começou <ElapsedTime startedAt={processState.startedAt} />.
          </p>
        </div>
      )}

      {processState.status === 'success' && (
        <RpiProcessSummary ref={outcomeRef} result={processState.result} onClose={handleCloseOutcome} />
      )}

      {failure && (
        <div ref={outcomeRef} tabIndex={-1} className="rounded-md">
          <Alert tone={failure.tone} onClose={handleCloseOutcome} className="wrap-anywhere">
            {failure.message}
          </Alert>
        </div>
      )}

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
            <RpiEditionTable editions={editions} now={loadedAt} processing={running} onReprocess={handleReprocess} />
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
