import { Link } from 'react-router-dom'

import { useAuth } from '../hooks/useAuth'
import { PageHeader } from './PageHeader'
import { Button } from './ui/Button'

/** Volta para a página inicial do perfil: carteira (NIT) ou "Meus ativos" (AUTOR). */
export function BackLink() {
  const { user } = useAuth()
  return (
    <Button as={Link} to="/" variant="ghost" size="sm" icon="esquerda" className="-ml-3 self-start">
      {user.role === 'NIT' ? 'Voltar para a carteira' : 'Voltar para meus ativos'}
    </Button>
  )
}

/** Ativo inexistente, não vinculado ao autor ou com id inválido na URL (detalhe e edição). */
export function NotFound() {
  return (
    <>
      <BackLink />
      <PageHeader eyebrow="Ativo" title="Ativo não encontrado" subtitle="Ele pode não existir ou não estar vinculado a você." />
    </>
  )
}
