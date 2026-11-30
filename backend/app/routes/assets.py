from collections.abc import Sequence

from fastapi import APIRouter, HTTPException, status

from app.models import Asset
from app.routes.deps import CurrentUser, DbSession, NitUser
from app.schemas.asset import AssetCreate, AssetRead, AssetUpdate
from app.schemas.timeline import TimelineEntryRead
from app.services import asset_service, timeline_service

router = APIRouter(prefix="/assets", tags=["Ativos"])


@router.get("/", response_model=list[AssetRead], summary="Lista os ativos visíveis ao usuário (US06, US03)")
def list_assets(db: DbSession, user: CurrentUser) -> Sequence[Asset]:
    """Perfil NIT recebe a carteira completa; perfil AUTOR recebe só os ativos vinculados a ele."""
    return asset_service.list_assets_for(db, user)


@router.get(
    "/{asset_id}",
    response_model=AssetRead,
    summary="Detalhe de um ativo visível ao usuário (US05)",
    responses={404: {"description": "Ativo inexistente ou não vinculado ao autor"}},
)
def get_asset(asset_id: int, db: DbSession, user: CurrentUser) -> Asset:
    """Perfil NIT vê qualquer ativo; perfil AUTOR, só os vinculados a ele."""
    try:
        return asset_service.get_asset_for(db, user, asset_id)
    except asset_service.AssetNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get(
    "/{asset_id}/timeline",
    response_model=list[TimelineEntryRead],
    summary="Linha do tempo do ativo: despachos da RPI (US14)",
    responses={404: {"description": "Ativo inexistente ou não vinculado ao autor"}},
)
def get_timeline(asset_id: int, db: DbSession, user: CurrentUser) -> list[timeline_service.TimelineEntry]:
    """Do despacho mais novo para o mais antigo. Mesmo acesso do detalhe do ativo."""
    try:
        return timeline_service.timeline_for(db, user, asset_id)
    except asset_service.AssetNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post(
    "/",
    response_model=AssetRead,
    status_code=status.HTTP_201_CREATED,
    summary="Cadastra um novo ativo (US04) — apenas perfil NIT",
    responses={
        403: {"description": "Usuário sem perfil NIT"},
        409: {"description": "Número de processo já cadastrado"},
        422: {"description": "Dados inválidos ou autor não encontrado"},
    },
)
def create_asset(data: AssetCreate, db: DbSession, _user: NitUser) -> Asset:
    try:
        return asset_service.create_asset(db, asset_service.NewAsset(**data.model_dump()))
    except asset_service.DuplicateProcessError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except asset_service.AuthorNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc


@router.put(
    "/{asset_id}",
    response_model=AssetRead,
    summary="Edita um ativo (US05) — apenas perfil NIT",
    responses={
        403: {"description": "Usuário sem perfil NIT"},
        404: {"description": "Ativo inexistente"},
        409: {"description": "Número de processo já cadastrado ou bloqueado por despachos da RPI"},
        422: {"description": "Dados inválidos ou autor não encontrado"},
    },
)
def update_asset(asset_id: int, data: AssetUpdate, db: DbSession, _user: NitUser) -> Asset:
    """Substitui todos os campos. `author_email` é obrigatório: null ou "" removem o autor vinculado."""
    try:
        return asset_service.update_asset(db, asset_id, asset_service.AssetChanges(**data.model_dump()))
    except asset_service.AssetNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except (asset_service.DuplicateProcessError, asset_service.ProcessNumberLockedError) as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except asset_service.AuthorNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
