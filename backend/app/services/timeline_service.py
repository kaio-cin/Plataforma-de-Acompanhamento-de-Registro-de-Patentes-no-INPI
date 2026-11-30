"""Linha do tempo de um ativo (US14): despachos da RPI ligados a ele, independente da camada HTTP."""

from dataclasses import dataclass
from datetime import date

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Alert, Dispatch, User
from app.services import asset_service
from app.services.alert_service import action_and_deadline
from app.services.dispatch_code_service import code_order


@dataclass(frozen=True)
class TimelineEntry:
    """Um despacho na linha do tempo, como a regra de negócio o entrega à rota."""

    id: int  # id do despacho
    edition_number: int
    publication_date: date
    dispatch_code: str
    dispatch_description: str  # texto publicado na RPI (o mesmo dos alertas)
    dispatch_plain_description: str | None  # explicação do glossário; None fora dele
    requires_action: bool
    deadline: date | None
    complement: str | None


def _sort_key(entry: TimelineEntry) -> tuple:
    """Mais novo primeiro (data, depois número da edição); na mesma edição, ordem natural de código."""
    return (-entry.publication_date.toordinal(), -entry.edition_number, code_order(entry.dispatch_code), entry.id)


def _saved_requirements(db: Session, asset_id: int) -> dict[int, tuple[bool, date | None]]:
    """Valores de "exige ação" e prazo gravados nos alertas, por despacho do ativo (uma consulta só).

    Os alertas de todos os usuários contam, não só os de quem consulta. Com vários alertas no mesmo
    despacho, vale o de menor id, para o resultado não depender da ordem do banco.
    """
    rows = db.execute(
        select(Alert.dispatch_id, Alert.requires_action, Alert.deadline)
        .where(Alert.dispatch_id.in_(select(Dispatch.id).where(Dispatch.asset_id == asset_id)))
        .order_by(Alert.dispatch_id, Alert.id)
    )
    saved: dict[int, tuple[bool, date | None]] = {}
    for dispatch_id, requires_action, deadline in rows:
        saved.setdefault(dispatch_id, (requires_action, deadline))
    return saved


def timeline_for(db: Session, user: User, asset_id: int) -> list[TimelineEntry]:
    """Despachos da RPI do ativo, do mais novo para o mais antigo (US14).

    - Mesmo acesso do detalhe: NIT vê qualquer ativo; AUTOR, só os vinculados a ele. A linha do tempo
      é do ativo, não do usuário: um autor recém-vinculado vê o histórico inteiro.
    - "Exige ação" e prazo são os gravados nos alertas do despacho, para a linha do tempo mostrar o
      mesmo que os alertas. Despacho sem nenhum alerta usa o glossário atual, com a mesma regra.
    - A explicação em linguagem simples vem sempre do glossário atual.
    - Não filtra pelo status da edição: só um cruzamento concluído grava despachos.

    Levanta AssetNotFoundError se o ativo não existe ou não é visível ao usuário.
    """
    asset_service.get_asset_for(db, user, asset_id)

    dispatches = db.scalars(
        select(Dispatch)
        .where(Dispatch.asset_id == asset_id)
        .options(selectinload(Dispatch.edition), selectinload(Dispatch.dispatch_code))
    ).all()
    saved = _saved_requirements(db, asset_id) if dispatches else {}

    entries = []
    for dispatch in dispatches:
        code = dispatch.dispatch_code
        requires_action, deadline = saved.get(dispatch.id) or action_and_deadline(code, dispatch.publication_date)
        entries.append(
            TimelineEntry(
                id=dispatch.id,
                edition_number=dispatch.edition.number,
                publication_date=dispatch.publication_date,
                dispatch_code=dispatch.code,
                dispatch_description=dispatch.description,
                dispatch_plain_description=code.plain_description if code is not None else None,
                requires_action=requires_action,
                deadline=deadline,
                complement=dispatch.complement,
            )
        )
    return sorted(entries, key=_sort_key)
