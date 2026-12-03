import { ASSET_TYPES } from '../utils/assets'
import { todayIso } from '../utils/format'
import { Card } from './ui/Card'
import { SelectField, TextField } from './ui/Field'

const AUTHOR_EMAIL_HINT = 'Opcional. O e-mail precisa ser de uma conta com perfil AUTOR.'

/**
 * Campos do formulário de ativo (cadastro e edição): os cards "Identificação" e
 * "Inventores / autores". `bind` vem de useAssetForm. `statusHint`, `statusPlaceholder` e
 * `authorHint` são opcionais; `statusPlaceholder` acrescenta a opção vazia ao campo de situação, e
 * `authorHint` substitui a dica padrão do campo de autor.
 */
export function AssetFormFields({ bind, statusOptions, statusHint, statusPlaceholder, authorHint }) {
  return (
    <>
      <Card title="Identificação">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <SelectField label="Natureza do ativo" required options={ASSET_TYPES} {...bind('asset_type')} />
          <TextField
            label="Número do processo"
            required
            mono
            placeholder="BR 10 2026 000000-0"
            hint="Formato do INPI, com espaços."
            maxLength={50}
            {...bind('process_number')}
          />
          <TextField
            label="Título"
            required
            placeholder="Ex.: Kit didático de robótica para o ensino médio"
            className="sm:col-span-2"
            maxLength={500}
            {...bind('title')}
          />
          <TextField label="Data de depósito" required type="date" max={todayIso()} {...bind('deposit_date')} />
          <SelectField
            label="Situação atual"
            required
            options={statusOptions}
            placeholder={statusPlaceholder}
            hint={statusHint}
            {...bind('status')}
          />
        </div>
      </Card>

      <Card title="Inventores / autores">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
          <TextField
            label="Inventores / autores"
            required
            placeholder="Nomes completos, separados por vírgula"
            className="sm:col-span-2"
            maxLength={1000}
            {...bind('authors')}
          />
          <TextField
            label="Autor com acesso de acompanhamento"
            type="email"
            icon="email"
            placeholder="nome@instituicao.edu.br"
            hint={authorHint ?? AUTHOR_EMAIL_HINT}
            className="sm:col-span-2"
            {...bind('author_email')}
          />
        </div>
      </Card>
    </>
  )
}
