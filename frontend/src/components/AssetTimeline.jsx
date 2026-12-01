import { complementDisplay, timelineDeadlineInfo } from '../utils/assetDetail'
import { formatDate, todayIso } from '../utils/format'
import { Badge } from './ui/Badge'
import { Icon } from './ui/Icon'

// O selo pode ter texto longo ("Prazo da providência encerrado em …"): aqui ele quebra linha
// em vez de estourar a largura no celular, sem mudar o Badge das outras telas.
const BADGE_WRAP = 'h-auto! min-h-[26px] max-w-full py-1 text-left whitespace-normal!'

// Cor do ícone e da borda do despacho em destaque, por tom do selo (classes completas para o Tailwind).
const HIGHLIGHT_ICON = {
  critical: 'text-critical',
  warning: 'text-warning',
  info: 'text-info',
}
const HIGHLIGHT_BORDER = {
  critical: 'border-l-4 border-critical pl-4',
  warning: 'border-l-4 border-warning pl-4',
  info: 'border-l-4 border-info pl-4',
}
// Sem destaque, a borda fica transparente para o texto não mudar de alinhamento.
const PLAIN_BORDER = 'border-l-4 border-transparent pl-4'

/** Marcador na linha vertical: só decoração; a informação está no selo. */
function Marker({ entry, info }) {
  if (info.highlight) {
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-surface">
        <Icon name="alerta" size={20} className={HIGHLIGHT_ICON[info.tone] ?? 'text-warning'} />
      </span>
    )
  }
  if (entry.requires_action) {
    // Exigiu ação, mas o prazo já encerrou: ícone discreto, sem cor forte.
    return (
      <span className="flex size-6 items-center justify-center rounded-full bg-surface">
        <Icon name="alerta" size={16} className="text-ink-subtle" />
      </span>
    )
  }
  return (
    <span className="flex size-6 items-center justify-center">
      <span className="size-2.5 rounded-full bg-line-strong" />
    </span>
  )
}

function Complement({ complement }) {
  const shown = complementDisplay(complement)
  if (!shown) return null

  if (shown.long) {
    return (
      <details className="mt-2">
        <summary className="cursor-pointer type-caption text-primary-ink">Ver complemento publicado</summary>
        <p className="mt-1 type-body-sm break-words whitespace-pre-line text-ink-muted">{shown.text}</p>
      </details>
    )
  }
  return (
    <p className="mt-2 type-body-sm break-words whitespace-pre-line text-ink-muted">
      <span className="font-semibold text-ink">Complemento: </span>
      {shown.text}
    </p>
  )
}

/**
 * Linha do tempo vertical do ativo (US14): despachos da RPI na ordem recebida da API
 * (mais novo primeiro), com os que exigem ação em destaque. Só apresentação.
 */
export function AssetTimeline({ entries, today = todayIso() }) {
  return (
    <ol className="px-6 pb-4">
      {entries.map((entry) => {
        const info = timelineDeadlineInfo(entry, today)
        return (
          <li key={entry.id} className="group flex gap-4">
            <div className="relative flex w-6 flex-none justify-center" aria-hidden>
              <span className="absolute top-6 bottom-0 left-1/2 w-px -translate-x-1/2 bg-line group-last:hidden" />
              <span className="relative">
                <Marker entry={entry} info={info} />
              </span>
            </div>

            <div className="min-w-0 flex-1 pb-6 group-last:pb-0">
              <div className={info.highlight ? (HIGHLIGHT_BORDER[info.tone] ?? HIGHLIGHT_BORDER.warning) : PLAIN_BORDER}>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 type-caption text-ink-muted">
                  <time dateTime={entry.publication_date}>{formatDate(entry.publication_date)}</time>
                  <span aria-hidden>·</span>
                  <span>RPI nº {entry.edition_number}</span>
                  <span aria-hidden>·</span>
                  <span>
                    Código <span className="font-mono font-bold text-primary-ink">{entry.dispatch_code}</span>
                  </span>
                </p>

                <div className="mt-1 flex flex-wrap items-start justify-between gap-2">
                  <h3 className="min-w-0 flex-1 basis-60 text-sm leading-5 font-bold break-words text-ink">
                    {entry.dispatch_description}
                  </h3>
                  <Badge tone={info.tone} className={BADGE_WRAP}>
                    {info.label}
                  </Badge>
                </div>

                {entry.dispatch_plain_description && (
                  <p className="mt-1 type-body-sm text-ink-muted">{entry.dispatch_plain_description}</p>
                )}

                <Complement complement={entry.complement} />
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
