"""Dados de demonstração com despachos da RPI e alertas, para a apresentação (sem acesso ao INPI).

Execute a partir da pasta backend:  python -m app.seed_demo [--autor-email E-MAIL]

- Não cria usuários nem tem senhas: os alertas vão para os usuários NIT que já existem no banco e,
  com --autor-email, para um usuário AUTOR já cadastrado, vinculado a dois ativos da demonstração.
- Grava 4 ativos com título "[Demo] ...", 3 edições fictícias da RPI e 6 despachos. Os alertas são
  criados por alert_service.create_alerts_for, com "exige ação" e prazo do glossário.
- Tudo é conferido antes de gravar, e a gravação é uma única transação: se algo falhar, nada fica
  gravado. Rodar de novo não duplica ativos, edições, despachos nem alertas, e
  também não cria alertas de despachos que já têm algum (quem chega depois não recebe os antigos).
- Nunca altera nem apaga dados que não sejam da demonstração e não tem opção de reset. Não roda na
  subida da API (render.yaml).
- Não envia e-mail. Por padrão, os alertas criados aqui ficam fora da fila de envio (email_sent=True):
  send_pending_alert_emails envia TODOS os pendentes e é chamada pelo agendamento (inclusive cerca de
  30 s depois de a API subir) e pelo "Processar agora". Sem isso, os NIT e o autor receberiam e-mails
  de processos fictícios. Com --manter-emails-pendentes, eles entram na fila (use só no banco local).
- Banco que não é SQLite (por exemplo, o do Render): sem --confirmar-banco NOME_DO_BANCO, só confere
  e mostra o que faria, sem gravar.

Números escolhidos para não atrapalhar a coleta real:
- Edições 9001 a 9003: ficam acima da edição esperada pela data, então nunca entram na janela do
  agendamento (rpi_job_service.pending_numbers) nem mudam a regra "banco sem edições: só a esperada".
  Um número real (ou próximo do atual, como 2918) faria o agendamento pular a RPI verdadeira.
- Processos do ano 2099 (BR 10 2099 ..., BR 51 2099 ...): seguem o formato da RPI, mas não coincidem
  com processos reais, então nenhum despacho real cruza com os ativos da demonstração.

Limitação: não há comando para remover os dados de demonstração (ver README, "Dados de demonstração").
"""

import argparse
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy import func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database import SessionLocal
from app.database.init_db import init_db
from app.models import Alert, Asset, AssetType, Dispatch, DispatchCode, RpiEdition, RpiEditionStatus, User, UserRole
from app.services import alert_service
from app.services.alert_message import build_alert_email
from app.services.auth_service import get_user_by_email
from app.services.process_number import normalize_process_number

DEMO_PREFIX = "[Demo]"
DEMO_AUTHORS = "Autores fictícios (demonstração)"
DEMO_COMPLEMENT = "Dados de demonstração: despacho fictício, não publicado pelo INPI."


@dataclass(frozen=True)
class DemoAsset:
    title: str
    asset_type: AssetType
    process_number: str
    deposit_date: date
    status: str
    with_author: bool  # recebe o autor de --autor-email


@dataclass(frozen=True)
class DemoDispatch:
    process_number: str
    edition_number: int
    code: str  # o título publicado e o prazo vêm do glossário


# Terças-feiras, como as edições reais. Prazos (glossário): 2.5 vence em 10/12/2026 e 082 em
# 12/12/2026, poucos dias depois da apresentação (07/12/2026); 6.1 vence em 15/02/2027.
DEMO_EDITIONS: dict[int, date] = {
    9001: date(2026, 10, 13),
    9002: date(2026, 11, 10),
    9003: date(2026, 11, 17),
}

DEMO_ASSETS: tuple[DemoAsset, ...] = (
    DemoAsset(
        "[Demo] Sensor de umidade do solo de baixo custo",
        AssetType.PATENTE,
        "BR 10 2099 000001-1",
        date(2024, 3, 5),
        "Em exame",
        with_author=True,
    ),
    DemoAsset(
        "[Demo] Processo de reciclagem de baterias de lítio",
        AssetType.PATENTE,
        "BR 10 2099 000002-2",
        date(2026, 9, 15),
        "Em exigência",
        with_author=False,
    ),
    DemoAsset(
        "[Demo] Aplicativo de agendamento de laboratórios",
        AssetType.PROGRAMA_DE_COMPUTADOR,
        "BR 51 2099 000003-3",
        date(2026, 8, 20),
        "Em exigência",
        with_author=True,
    ),
    DemoAsset(
        "[Demo] Sistema de inventário de equipamentos",
        AssetType.PROGRAMA_DE_COMPUTADOR,
        "BR 51 2099 000004-4",
        date(2026, 6, 10),
        "Registrado",
        with_author=False,
    ),
)

# Em ordem de publicação: os alertas mais novos aparecem primeiro no painel.
DEMO_DISPATCHES: tuple[DemoDispatch, ...] = (
    DemoDispatch("BR 10 2099 000001-1", 9001, "3.1"),  # exige ação, sem prazo
    DemoDispatch("BR 51 2099 000003-3", 9001, "082"),  # exige ação, 60 dias
    DemoDispatch("BR 51 2099 000004-4", 9001, "090"),  # informativo
    DemoDispatch("BR 10 2099 000002-2", 9002, "2.5"),  # exige ação, 30 dias
    DemoDispatch("BR 10 2099 000001-1", 9003, "6.1"),  # exige ação, 90 dias (linha do tempo com 2 despachos)
    DemoDispatch("BR 51 2099 000004-4", 9003, "730"),  # informativo (linha do tempo com 2 despachos)
)


class DemoSeedError(Exception):
    """Problema que impede a demonstração. É levantado antes de qualquer gravação."""


@dataclass(frozen=True)
class DemoEntry:
    """Um despacho da demonstração, com "exige ação" e prazo gravados nos alertas."""

    edition_number: int
    publication_date: date
    process_number: str
    code: str
    requires_action: bool
    deadline: date | None


@dataclass(frozen=True)
class DemoSeedResult:
    nit_count: int
    author_email: str | None
    assets_created: int
    editions_created: int
    dispatches_created: int
    alerts_created: int
    emails_pending: bool
    entries: tuple[DemoEntry, ...]
    email_preview: tuple[str, str] | None  # assunto e corpo de um alerta, sem enviar


@dataclass(frozen=True)
class _Plan:
    """Resultado da conferência: o que já existe e o que será usado na gravação."""

    nits: list[User]
    author: User | None
    codes: dict[tuple[AssetType, str], DispatchCode]
    assets: dict[str, Asset]  # ativos da demonstração já gravados, pelo número
    editions: dict[int, RpiEdition]  # edições da demonstração já gravadas, pelo número


def _utc_now() -> datetime:
    # UTC sem fuso, como as demais colunas DateTime do projeto.
    return datetime.now(UTC).replace(tzinfo=None)


def _asset_type_of(process_number: str) -> AssetType:
    return next(asset.asset_type for asset in DEMO_ASSETS if asset.process_number == process_number)


def check_demo(db: Session, author_email: str | None = None) -> _Plan:
    """Confere tudo o que a demonstração precisa, sem gravar. Levanta DemoSeedError com o motivo."""
    nits = list(db.scalars(select(User).where(User.role == UserRole.NIT).order_by(User.id)))
    if not nits:
        raise DemoSeedError(
            "Nenhum usuário NIT no banco. Crie um com: python -m app.create_user --email E-MAIL --perfil NIT"
        )

    author = None
    if author_email:
        author = get_user_by_email(db, author_email)
        if author is None or author.role != UserRole.AUTOR:
            raise DemoSeedError(
                f"Nenhum usuário com perfil AUTOR encontrado com o e-mail {author_email}. Crie com: "
                "python -m app.create_user --email E-MAIL --perfil AUTOR"
            )

    needed = {(_asset_type_of(d.process_number), d.code) for d in DEMO_DISPATCHES}
    codes = {
        (code.asset_type, code.code): code
        for code in db.scalars(select(DispatchCode).where(DispatchCode.code.in_({c for _, c in needed})))
        if (code.asset_type, code.code) in needed
    }
    missing = sorted(needed - codes.keys(), key=lambda key: (key[0].value, key[1]))
    if missing:
        listed = ", ".join(f"{code} ({asset_type.value})" for asset_type, code in missing)
        raise DemoSeedError(
            f"Códigos de despacho fora do glossário: {listed}. Carregue-os com: python -m app.seed_codes"
        )

    # Comparação pelo número normalizado, como no cruzamento da RPI.
    by_key: dict[str, list[Asset]] = {}
    for asset in db.scalars(select(Asset).order_by(Asset.id)):
        by_key.setdefault(normalize_process_number(asset.process_number), []).append(asset)

    assets: dict[str, Asset] = {}
    for demo in DEMO_ASSETS:
        for asset in by_key.get(normalize_process_number(demo.process_number), []):
            if asset.process_number != demo.process_number or not asset.title.startswith(DEMO_PREFIX):
                raise DemoSeedError(
                    f"O processo {demo.process_number} já pertence a um ativo que não é da demonstração "
                    f"(id {asset.id}, \"{asset.title}\")."
                )
            if demo.with_author and author is not None and asset.author_user_id not in (None, author.id):
                raise DemoSeedError(
                    f"O ativo de demonstração {demo.process_number} já está vinculado a outro autor. "
                    "Rode sem --autor-email ou com o e-mail do autor já vinculado."
                )
            assets[demo.process_number] = asset

    demo_asset_ids = {asset.id for asset in assets.values()}
    editions: dict[int, RpiEdition] = {}
    for number, publication_date in DEMO_EDITIONS.items():
        edition = db.scalar(select(RpiEdition).where(RpiEdition.number == number))
        if edition is None:
            continue
        foreign = db.scalar(
            select(func.count())
            .select_from(Dispatch)
            .where(Dispatch.edition_id == edition.id, Dispatch.asset_id.not_in(demo_asset_ids))
        )
        if edition.publication_date != publication_date or foreign:
            raise DemoSeedError(f"A edição {number} da RPI já existe no banco e não é da demonstração.")
        editions[number] = edition

    return _Plan(nits=nits, author=author, codes=codes, assets=assets, editions=editions)


def seed_demo(
    db: Session,
    *,
    author_email: str | None = None,
    keep_emails_pending: bool = False,
    now: Callable[[], datetime] = _utc_now,
) -> DemoSeedResult:
    """Grava a demonstração. Não faz commit: quem chama grava tudo de uma vez ou desfaz.

    Levanta DemoSeedError (antes de gravar qualquer coisa) se algo impedir a demonstração.
    """
    plan = check_demo(db, author_email)

    assets = dict(plan.assets)
    assets_created = 0
    for demo in DEMO_ASSETS:
        asset = assets.get(demo.process_number)
        if asset is None:
            asset = Asset(
                title=demo.title,
                asset_type=demo.asset_type,
                process_number=demo.process_number,
                deposit_date=demo.deposit_date,
                status=demo.status,
                authors=DEMO_AUTHORS,
            )
            db.add(asset)
            assets[demo.process_number] = asset
            assets_created += 1
        # Só vincula ativo sem autor; vínculo diferente já foi recusado na conferência.
        if demo.with_author and plan.author is not None and asset.author_user_id is None:
            asset.author_user = plan.author

    editions = dict(plan.editions)
    editions_created = 0
    for number, publication_date in DEMO_EDITIONS.items():
        if number not in editions:
            edition = RpiEdition(
                number=number,
                publication_date=publication_date,
                status=RpiEditionStatus.PROCESSADA,
                processed_at=now(),
            )
            db.add(edition)
            editions[number] = edition
            editions_created += 1
    db.flush()

    dispatches: list[Dispatch] = []
    dispatches_created = alerts_created = 0
    for demo in DEMO_DISPATCHES:
        edition = editions[demo.edition_number]
        code = plan.codes[(_asset_type_of(demo.process_number), demo.code)]
        dispatch = db.scalar(
            select(Dispatch).where(
                Dispatch.edition_id == edition.id,
                Dispatch.process_number == demo.process_number,
                Dispatch.code == demo.code,
            )
        )
        if dispatch is None:
            dispatch = Dispatch(
                edition=edition,
                asset=assets[demo.process_number],
                process_number=demo.process_number,
                code=demo.code,
                dispatch_code=code,
                description=code.official_description,
                complement=DEMO_COMPLEMENT,
                publication_date=edition.publication_date,
            )
            db.add(dispatch)
            dispatches_created += 1
        elif dispatch.dispatch_code_id is None:
            dispatch.dispatch_code = code
        # Chamado também nos despachos existentes, mas os alertas nascem uma única vez: despacho que já
        # tem algum alerta não ganha outros. NIT e autor cadastrados ou vinculados depois da primeira
        # execução não recebem os alertas antigos (rode o seed_demo com todos os usuários já criados).
        created = alert_service.create_alerts_for(db, dispatch)
        if not keep_emails_pending:
            for alert in created:
                alert.email_sent = True
        alerts_created += len(created)
        dispatches.append(dispatch)

    for edition in editions.values():
        count = db.scalar(select(func.count()).select_from(Dispatch).where(Dispatch.edition_id == edition.id))
        if edition.status != RpiEditionStatus.PROCESSADA or edition.dispatch_count != count:
            edition.status = RpiEditionStatus.PROCESSADA
            edition.dispatch_count = count
            edition.error_message = None
            edition.processed_at = now()
    db.flush()

    entries = []
    first_alerts: dict[int, Alert] = {}
    for dispatch in dispatches:
        # Como na linha do tempo: valem os valores do alerta de menor id.
        alert = db.scalar(select(Alert).where(Alert.dispatch_id == dispatch.id).order_by(Alert.id).limit(1))
        first_alerts[dispatch.id] = alert
        entries.append(
            DemoEntry(
                edition_number=dispatch.edition.number,
                publication_date=dispatch.publication_date,
                process_number=dispatch.process_number,
                code=dispatch.code,
                requires_action=alert.requires_action,
                deadline=alert.deadline,
            )
        )

    with_deadline = [d for d in dispatches if first_alerts[d.id].deadline is not None]
    preview = None
    if with_deadline:
        nearest = min(with_deadline, key=lambda d: first_alerts[d.id].deadline)
        preview = build_alert_email(first_alerts[nearest.id])

    return DemoSeedResult(
        nit_count=len(plan.nits),
        author_email=plan.author.email if plan.author is not None else None,
        assets_created=assets_created,
        editions_created=editions_created,
        dispatches_created=dispatches_created,
        alerts_created=alerts_created,
        emails_pending=keep_emails_pending,
        entries=tuple(entries),
        email_preview=preview,
    )


def _format_date(value: date) -> str:
    return value.strftime("%d/%m/%Y")


def print_summary(result: DemoSeedResult) -> None:
    author = f" e o autor {result.author_email}" if result.author_email else ""
    print(
        f"Demonstração pronta: {len(DEMO_ASSETS)} ativos ({result.assets_created} novos), "
        f"{len(DEMO_EDITIONS)} edições ({result.editions_created} novas), {len(DEMO_DISPATCHES)} despachos "
        f"({result.dispatches_created} novos) e {result.alerts_created} alertas novos para "
        f"{result.nit_count} usuário(s) NIT{author}."
    )
    for entry in result.entries:
        if not entry.requires_action:
            situation = "informativo"
        elif entry.deadline is None:
            situation = "exige ação, sem prazo"
        else:
            situation = f"exige ação até {_format_date(entry.deadline)}"
        print(
            f"  RPI {entry.edition_number}  {_format_date(entry.publication_date)}  "
            f"{entry.process_number}  {entry.code:<4} {situation}"
        )
    if result.emails_pending:
        print(
            "E-mails: os alertas novos ficaram na fila. Serão enviados na próxima execução do agendamento "
            "ou depois de um \"Processar agora\" que dê certo."
        )
    else:
        print("E-mails: os alertas novos ficaram fora da fila de envio; nenhum e-mail será enviado.")
    if result.email_preview is not None:
        subject, body = result.email_preview
        print("\nPrévia do e-mail de um alerta (não enviado):")
        print(f"  Assunto: {subject}")
        for line in body.splitlines():
            print(f"  {line}")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Grava ativos, despachos e alertas de demonstração. Não cria usuários nem envia e-mail."
    )
    parser.add_argument(
        "--autor-email",
        help="e-mail de um usuário AUTOR já cadastrado, vinculado a dois ativos da demonstração",
    )
    parser.add_argument(
        "--manter-emails-pendentes",
        action="store_true",
        help="deixa os alertas novos na fila de e-mails (use só no banco local)",
    )
    parser.add_argument(
        "--confirmar-banco",
        metavar="NOME",
        help="obrigatório para gravar em banco que não é SQLite: o nome do banco em uso",
    )
    args = parser.parse_args(argv)

    url = make_url(settings.database_url)
    print(f"Banco: {url.render_as_string(hide_password=True)}")
    write = url.get_backend_name() == "sqlite" or (
        args.confirmar_banco is not None and args.confirmar_banco == url.database
    )
    if not write and args.confirmar_banco is not None:
        print(f"O nome em --confirmar-banco ({args.confirmar_banco}) não é o do banco em uso.")

    if write:
        init_db()
    with SessionLocal() as db:
        try:
            if write:
                result = seed_demo(
                    db, author_email=args.autor_email, keep_emails_pending=args.manter_emails_pendentes
                )
                db.commit()
            else:
                check_demo(db, args.autor_email)
                db.rollback()
        except DemoSeedError as exc:
            db.rollback()
            print(f"{exc} Nada foi gravado.")
            raise SystemExit(1) from None
        except Exception:
            db.rollback()
            print("Erro inesperado ao gravar a demonstração. Nada foi gravado.")
            raise

    if not write:
        print(
            "Conferência sem problemas, mas nada foi gravado: o banco não é SQLite. Para gravar, rode de "
            f"novo com --confirmar-banco {url.database}"
        )
        raise SystemExit(1)
    print_summary(result)


if __name__ == "__main__":
    main()
