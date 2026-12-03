"""Despachos e alertas para o teste ponta a ponta (e2e) da tela de alertas (US12), sem acesso ao INPI.

Execute a partir da pasta backend, logo depois do seed (o playwright.config.js faz isso ao subir a API do e2e):

    python -m app.seed --reset && python -m app.seed_e2e

- Não cria usuários nem ativos: usa os de app/seed.py, então a carteira e as contagens dos outros specs
  não mudam. Os despachos ficam em três ativos (Purificação, AgroTrack e SIGA), que os specs alertas e
  detalhe-ativo abrem só para ler: os dados deles não podem mudar sem rever esses dois specs.
- Grava 2 edições fictícias da RPI (9901 e 9902) e 5 despachos. Os alertas são criados por
  alert_service.create_alerts_for, com "exige ação" e prazo do glossário. Resultado: o NIT recebe 5 alertas
  (3 exigem ação), fernanda.costa recebe 2 (1 exige ação) e joao.silva recebe 1.
- Só grava em banco SQLite cujo arquivo se chama e2e.db (o do playwright.config.js). Com qualquer outro
  banco (o de desenvolvimento, o do Render), para com uma mensagem antes de abrir o banco.
- Não envia e-mail: os alertas são gravados com email_sent=True, fora da fila de send_pending_alert_emails.
- A gravação é uma única transação: se algo falhar, nada fica gravado. Rodar de novo não duplica edições,
  despachos nem alertas.

Números escolhidos como em app/seed_demo.py: as edições ficam acima da esperada pela data, então nunca
entram na janela do agendamento, e não coincidem com as edições 9001 a 9003 da demonstração.
"""

import argparse
from dataclasses import dataclass
from datetime import UTC, date, datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database import SessionLocal
from app.database.init_db import init_db
from app.models import Asset, Dispatch, DispatchCode, RpiEdition, RpiEditionStatus, User, UserRole
from app.services import alert_service

E2E_DATABASE_NAME = "e2e.db"
E2E_COMPLEMENT = "Dados do teste ponta a ponta: despacho fictício, não publicado pelo INPI."

# Ativos de app/seed.py que recebem despachos, pelo número. O título é conferido porque o e2e o procura na tela.
PURIFICACAO = "BR 10 2022 009981-0"
AGROTRACK = "BR 51 2023 004512-7"
SIGA = "BR 51 2024 000871-2"
E2E_ASSETS: dict[str, str] = {
    PURIFICACAO: "Processo de purificação de água por membranas",
    AGROTRACK: "Aplicativo de monitoramento de safra — AgroTrack",
    SIGA: "Software de gestão acadêmica — SIGA",
}

# Terças-feiras, como as edições reais.
E2E_EDITIONS: dict[int, date] = {
    9901: date(2026, 10, 13),
    9902: date(2026, 11, 17),
}


@dataclass(frozen=True)
class E2eDispatch:
    process_number: str
    edition_number: int
    code: str  # o título publicado e o prazo vêm do glossário


# Na ordem de criação: na tela, os alertas mais novos aparecem primeiro. Prazos vistos em 01/12/2026.
E2E_DISPATCHES: tuple[E2eDispatch, ...] = (
    E2eDispatch(PURIFICACAO, 9901, "2.5"),  # exige ação, 30 dias: vence em 12/11/2026 (já vencido)
    E2eDispatch(AGROTRACK, 9901, "090"),  # informativo
    E2eDispatch(PURIFICACAO, 9902, "3.1"),  # exige ação, sem prazo
    E2eDispatch(AGROTRACK, 9902, "082"),  # exige ação, 60 dias: vence em 16/01/2027
    E2eDispatch(SIGA, 9902, "730"),  # informativo
)


class E2eSeedError(Exception):
    """Problema que impede gravar os dados do e2e. É levantado antes de qualquer gravação."""


@dataclass(frozen=True)
class E2eSeedResult:
    editions_created: int
    dispatches_created: int
    alerts_created: int


def _utc_now() -> datetime:
    # UTC sem fuso, como as demais colunas DateTime do projeto.
    return datetime.now(UTC).replace(tzinfo=None)


def check_database(database_url: str) -> None:
    """Aceita só um banco SQLite cujo arquivo se chama e2e.db. Levanta E2eSeedError nos demais."""
    url = make_url(database_url)
    if url.get_backend_name() != "sqlite" or not url.database or Path(url.database).name != E2E_DATABASE_NAME:
        raise E2eSeedError(
            f"Os dados do e2e só são gravados no banco SQLite {E2E_DATABASE_NAME} "
            f"(DATABASE_URL=sqlite:///./{E2E_DATABASE_NAME}), e o banco em uso é "
            f"{url.render_as_string(hide_password=True)}."
        )


def _load_assets(db: Session) -> dict[str, Asset]:
    assets: dict[str, Asset] = {}
    for process_number, title in E2E_ASSETS.items():
        asset = db.scalar(select(Asset).where(Asset.process_number == process_number))
        if asset is None or asset.title != title:
            raise E2eSeedError(
                f'O ativo "{title}" ({process_number}) do seed não está no banco. '
                "Rode antes: python -m app.seed --reset"
            )
        assets[process_number] = asset
    return assets


def _load_codes(db: Session, assets: dict[str, Asset]) -> dict[tuple[str, str], DispatchCode]:
    codes: dict[tuple[str, str], DispatchCode] = {}
    for item in E2E_DISPATCHES:
        asset_type = assets[item.process_number].asset_type
        code = db.scalar(
            select(DispatchCode).where(DispatchCode.asset_type == asset_type, DispatchCode.code == item.code)
        )
        if code is None:
            raise E2eSeedError(
                f"Código de despacho fora do glossário: {item.code} ({asset_type.value}). "
                "Carregue-o com: python -m app.seed_codes"
            )
        codes[(item.process_number, item.code)] = code
    return codes


def seed_e2e(db: Session) -> E2eSeedResult:
    """Grava as edições, os despachos e os alertas do e2e. Não faz commit: quem chama grava ou desfaz.

    Levanta E2eSeedError (antes de gravar qualquer coisa) se faltar algo do seed.
    """
    if db.scalar(select(func.count()).select_from(User).where(User.role == UserRole.NIT)) == 0:
        raise E2eSeedError("Nenhum usuário NIT no banco. Rode antes: python -m app.seed --reset")
    assets = _load_assets(db)
    codes = _load_codes(db, assets)

    editions: dict[int, RpiEdition] = {}
    for number, publication_date in E2E_EDITIONS.items():
        edition = db.scalar(select(RpiEdition).where(RpiEdition.number == number))
        if edition is not None and edition.publication_date != publication_date:
            raise E2eSeedError(f"A edição {number} da RPI já existe no banco com outra data.")
        editions[number] = edition

    editions_created = 0
    for number, publication_date in E2E_EDITIONS.items():
        if editions[number] is None:
            editions[number] = RpiEdition(
                number=number,
                publication_date=publication_date,
                status=RpiEditionStatus.PROCESSADA,
                processed_at=_utc_now(),
            )
            db.add(editions[number])
            editions_created += 1
    db.flush()

    dispatches_created = alerts_created = 0
    for item in E2E_DISPATCHES:
        edition = editions[item.edition_number]
        code = codes[(item.process_number, item.code)]
        dispatch = db.scalar(
            select(Dispatch).where(
                Dispatch.edition_id == edition.id,
                Dispatch.process_number == item.process_number,
                Dispatch.code == item.code,
            )
        )
        if dispatch is None:
            dispatch = Dispatch(
                edition=edition,
                asset=assets[item.process_number],
                process_number=item.process_number,
                code=item.code,
                dispatch_code=code,
                description=code.official_description,
                complement=E2E_COMPLEMENT,
                publication_date=edition.publication_date,
            )
            db.add(dispatch)
            dispatches_created += 1
        # Os alertas nascem uma única vez: despacho que já tem algum não ganha outros, então rodar de novo não repete.
        created = alert_service.create_alerts_for(db, dispatch)
        for alert in created:
            alert.email_sent = True  # fora da fila de e-mails
        alerts_created += len(created)

    for edition in editions.values():
        edition.dispatch_count = db.scalar(
            select(func.count()).select_from(Dispatch).where(Dispatch.edition_id == edition.id)
        )
    db.flush()

    return E2eSeedResult(
        editions_created=editions_created, dispatches_created=dispatches_created, alerts_created=alerts_created
    )


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Grava despachos e alertas do e2e no banco e2e.db. Não cria usuários nem envia e-mail."
    )
    parser.parse_args(argv)

    try:
        check_database(settings.database_url)
    except E2eSeedError as exc:
        print(f"{exc} Nada foi gravado.")
        raise SystemExit(1) from None

    init_db()
    with SessionLocal() as db:
        try:
            result = seed_e2e(db)
            db.commit()
        except E2eSeedError as exc:
            db.rollback()
            print(f"{exc} Nada foi gravado.")
            raise SystemExit(1) from None
        except Exception:
            db.rollback()
            print("Erro inesperado ao gravar os dados do e2e. Nada foi gravado.")
            raise

    print(
        f"Dados do e2e prontos: {len(E2E_EDITIONS)} edições ({result.editions_created} novas), "
        f"{len(E2E_DISPATCHES)} despachos ({result.dispatches_created} novos) e "
        f"{result.alerts_created} alertas novos, fora da fila de e-mails."
    )


if __name__ == "__main__":
    main()
