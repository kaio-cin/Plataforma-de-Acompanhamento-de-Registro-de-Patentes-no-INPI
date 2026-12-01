import { Fragment } from 'react'

import { formatDate, formatDateTime } from '../utils/format'
import { dispatchCountLabel, isStaleProcessing, statusTone } from '../utils/rpi'
import { Badge } from './ui/Badge'

// Recuo menor abaixo de xl: em 1024 px, com o menu lateral, a tabela precisa caber sem cortar colunas.
const TH = 'bg-surface-muted px-3 py-3 text-left text-xs font-bold tracking-[0.02em] text-ink-muted xl:px-4 xl:whitespace-nowrap'
const TD = 'px-3 py-4 align-middle text-[13px] leading-5 font-medium text-ink xl:px-4'
// A linha da edição só ganha borda embaixo quando não há linha de erro logo depois dela.
const ROW_BORDER = 'border-b border-line group-last:border-b-0'
// Mensagem longa e sem espaços (ex.: caminho de arquivo) quebra em qualquer ponto.
const ERROR_TEXT = 'type-body-sm text-critical wrap-anywhere'

const STALE_TEXT = 'Parece ter sido interrompido.'

function StatusBadge({ edition, now }) {
  return (
    <>
      <Badge tone={statusTone(edition.status)} dot>
        {edition.status}
      </Badge>
      {isStaleProcessing(edition, now) && <p className="mt-1 type-caption text-warning">{STALE_TEXT}</p>}
    </>
  )
}

/**
 * Edições da RPI (US10): tabela a partir de telas médias e cartões no celular.
 * `now` é o horário em que a lista foi carregada (para marcar edição presa em "Processando").
 */
export function RpiEditionTable({ editions, now }) {
  return (
    <>
      <ul className="divide-y divide-line px-5 md:hidden">
        {editions.map((edition) => (
          <li key={edition.id} className="py-4">
            <div className="flex items-start justify-between gap-3">
              <p className="font-mono text-sm leading-5 font-bold text-ink">RPI {edition.number}</p>
              <div className="flex flex-col items-end text-right">
                <StatusBadge edition={edition} now={now} />
              </div>
            </div>
            <p className="mt-2 type-caption text-ink-muted">
              Publicada em {formatDate(edition.publication_date)} · {dispatchCountLabel(edition.dispatch_count)}
            </p>
            <p className="mt-0.5 type-caption text-ink-subtle">Última atualização: {formatDateTime(edition.processed_at)}</p>
            {edition.error_message && (
              <p className={`mt-2 ${ERROR_TEXT}`}>
                <strong className="font-bold">Erro:</strong> {edition.error_message}
              </p>
            )}
          </li>
        ))}
      </ul>

      <div className="mx-3 hidden overflow-x-auto md:block">
        <table className="w-full border-separate border-spacing-0">
          <caption className="sr-only">
            Edições da RPI lidas pelo sistema, da mais nova para a mais antiga. A coluna de despachos conta só os
            despachos de processos da carteira.
          </caption>
          <thead>
            <tr>
              <th scope="col" className={`${TH} rounded-l-sm pl-6`}>
                Edição
              </th>
              <th scope="col" className={TH}>
                Publicação
              </th>
              <th scope="col" className={TH}>
                Situação
              </th>
              <th scope="col" className={`${TH} text-right`}>
                Despachos da carteira
              </th>
              <th scope="col" className={`${TH} rounded-r-sm pr-6`}>
                Última atualização
              </th>
            </tr>
          </thead>
          <tbody>
            {editions.map((edition) => {
              const border = edition.error_message ? '' : ROW_BORDER
              return (
                <Fragment key={edition.id}>
                  <tr className="group">
                    <th scope="row" className={`${TD} ${border} pl-6 text-left font-mono text-sm font-bold whitespace-nowrap`}>
                      RPI {edition.number}
                    </th>
                    <td className={`${TD} ${border} whitespace-nowrap`}>{formatDate(edition.publication_date)}</td>
                    <td className={`${TD} ${border}`}>
                      <StatusBadge edition={edition} now={now} />
                    </td>
                    <td className={`${TD} ${border} text-right tabular-nums`}>{edition.dispatch_count}</td>
                    <td className={`${TD} ${border} pr-6 whitespace-nowrap`}>{formatDateTime(edition.processed_at)}</td>
                  </tr>
                  {edition.error_message && (
                    <tr className="group">
                      <td colSpan={5} className={`${ROW_BORDER} px-6 pt-0 pb-4`}>
                        <p className={ERROR_TEXT}>
                          <strong className="font-bold">Erro:</strong> {edition.error_message}
                        </p>
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
