import { useId } from 'react'

import { splitSummaryLines, summaryLines, summaryTitle, technicalDetails } from '../utils/rpi'
import { Icon } from './ui/Icon'

/**
 * Resumo do "Processar agora" (resposta 200). As linhas que pedem conferência (códigos fora do
 * glossário, natureza divergente, número em mais de um ativo) ficam num bloco de atenção próprio.
 * `ref` recebe o foco quando o processamento termina com a tela aberta.
 */
export function RpiProcessSummary({ ref, result, onClose }) {
  const titleId = useId()
  const { regular, attention } = splitSummaryLines(summaryLines(result))

  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-labelledby={titleId}
      className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <div className="flex items-start gap-3 rounded-md bg-success-soft px-4 py-3 text-success">
        <Icon name="ok" size={18} className="mt-px flex-none" />
        <div className="min-w-0 flex-1">
          <h2 id={titleId} className="type-body-sm font-bold wrap-anywhere">
            {summaryTitle(result)}
          </h2>
          <ul className="mt-1 flex flex-col gap-1 type-body-sm font-semibold wrap-anywhere">
            {regular.map((line) => (
              <li key={line.key}>{line.text}</li>
            ))}
          </ul>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="-m-1 flex-none rounded-sm p-1 opacity-70 hover:opacity-100"
          aria-label="Fechar resumo"
        >
          <Icon name="fechar" size={16} />
        </button>
      </div>

      {attention.length > 0 && (
        <div className="flex items-start gap-3 rounded-md bg-warning-soft px-4 py-3 text-warning">
          <Icon name="alerta" size={18} className="mt-px flex-none" />
          <div className="min-w-0 flex-1">
            <h3 className="type-body-sm font-bold">Precisa de conferência</h3>
            <ul className="mt-1 flex flex-col gap-1 type-body-sm font-semibold wrap-anywhere">
              {attention.map((line) => (
                <li key={line.key}>{line.text}</li>
              ))}
            </ul>
          </div>
        </div>
      )}

      <details className="px-1 type-body-sm text-ink-muted">
        <summary className="cursor-pointer font-bold text-ink">Detalhes técnicos</summary>
        <dl className="mt-2 flex flex-col gap-1.5">
          {technicalDetails(result).map((item) => (
            <div key={item.key} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <dt className="min-w-0">{item.label}</dt>
              <dd className="font-bold text-ink tabular-nums">{item.value}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  )
}
