"""Seed de demonstração com despachos e alertas (python -m app.seed_demo).

Banco em memória, sem internet e sem SMTP: urlopen e o envio de e-mail falham o teste se forem chamados.
"""

import urllib.request
from datetime import date, timedelta
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import seed_demo as comando
from app.dispatch_codes_data import DISPATCH_CODES
from app.models import Alert, Asset, AssetType, Dispatch, RpiEdition, RpiEditionStatus, User, UserRole
from app.schemas.asset import AssetCreate
from app.seed_codes import seed_dispatch_codes
from app.seed_demo import (
    DEMO_ASSETS,
    DEMO_COMPLEMENT,
    DEMO_DISPATCHES,
    DEMO_EDITIONS,
    DemoSeedError,
    seed_demo,
)
from app.services import alert_service, email_service
from app.services.rpi_job_service import expected_edition_number, pending_numbers
from app.services.timeline_service import timeline_for

APRESENTACAO = date(2026, 12, 7)
AUTORA = "autora@teste.edu.br"
OUTRO_AUTOR = "outro@teste.edu.br"
PATENTE_LINHA_DO_TEMPO = "BR 10 2099 000001-1"
PROGRAMA_DO_AUTOR = "BR 51 2099 000003-3"

# O que o cenário promete, conferido contra a tabela oficial carregada no glossário.
ESPERADO = {
    "3.1": (True, None),
    "082": (True, date(2026, 12, 12)),
    "090": (False, None),
    "2.5": (True, date(2026, 12, 10)),
    "6.1": (True, date(2027, 2, 15)),
    "730": (False, None),
}


@pytest.fixture(autouse=True)
def sem_internet(monkeypatch: pytest.MonkeyPatch) -> None:
    def urlopen(*_args, **_kwargs):
        raise AssertionError("o teste tentou acessar a internet")

    monkeypatch.setattr(urllib.request, "urlopen", urlopen)


@pytest.fixture(autouse=True)
def sem_email(monkeypatch: pytest.MonkeyPatch) -> None:
    def send_email(*_args) -> bool:
        raise AssertionError("o seed de demonstração não pode enviar e-mail")

    monkeypatch.setattr(email_service, "send_email", send_email)


@pytest.fixture
def glossario(db_session: Session) -> None:
    seed_dispatch_codes(db_session)
    db_session.commit()


@pytest.fixture
def banco_do_teste(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    """Faz o comando usar o banco em memória do teste (e se apresentar como SQLite), nunca o real."""
    monkeypatch.setattr(comando, "init_db", lambda: None)
    monkeypatch.setattr(comando, "SessionLocal", lambda: db_session)
    monkeypatch.setattr(comando.settings, "database_url", "sqlite://")
    return db_session


def _contagens(db: Session) -> tuple[int, int, int, int]:
    return tuple(
        db.scalar(select(func.count()).select_from(model)) for model in (Asset, RpiEdition, Dispatch, Alert)
    )


def _rodar(db: Session, **kwargs) -> comando.DemoSeedResult:
    result = seed_demo(db, **kwargs)
    db.commit()
    return result


def _ativo(db: Session, numero: str) -> Asset:
    return db.scalar(select(Asset).where(Asset.process_number == numero))


def _ativo_real(db: Session, numero: str, titulo: str = "Ativo real") -> Asset:
    ativo = Asset(
        title=titulo,
        asset_type=AssetType.PATENTE,
        process_number=numero,
        deposit_date=date(2023, 1, 10),
        status="Em exame",
        authors="Equipe",
    )
    db.add(ativo)
    db.commit()
    return ativo


def _alerta_real_pendente(db: Session) -> Alert:
    """Despacho real, de uma edição real, com alerta ainda não enviado."""
    ativo = _ativo_real(db, "BR 10 2023 000009-9")
    edicao = RpiEdition(number=2916, publication_date=date(2026, 11, 24), status=RpiEditionStatus.PROCESSADA)
    db.add(edicao)
    db.flush()
    despacho = Dispatch(
        edition_id=edicao.id,
        asset=ativo,
        process_number=ativo.process_number,
        code="2.1",
        description="Pedido Depositado",
        publication_date=edicao.publication_date,
    )
    db.add(despacho)
    (alerta,) = alert_service.create_alerts_for(db, despacho)
    db.commit()
    return alerta


# --- Conferências antes de gravar ------------------------------------------------------------------------------------


def test_sem_nit_para_sem_gravar(db_session: Session, glossario: None) -> None:
    with pytest.raises(DemoSeedError, match="Nenhum usuário NIT"):
        seed_demo(db_session)
    db_session.rollback()

    assert _contagens(db_session) == (0, 0, 0, 0)


@pytest.mark.parametrize("email", ["ninguem@teste.edu.br", "nit@teste.edu.br"])
def test_autor_inexistente_ou_que_nao_e_autor_para_sem_gravar(
    db_session: Session, users: dict[str, User], glossario: None, email: str
) -> None:
    with pytest.raises(DemoSeedError, match="perfil AUTOR"):
        seed_demo(db_session, author_email=email)
    db_session.rollback()

    assert _contagens(db_session) == (0, 0, 0, 0)


def test_sem_os_codigos_no_glossario_pede_seed_codes(db_session: Session, users: dict[str, User]) -> None:
    with pytest.raises(DemoSeedError, match="app.seed_codes"):
        seed_demo(db_session)


def test_numero_da_demo_em_ativo_real_para_sem_gravar(
    db_session: Session, users: dict[str, User], glossario: None
) -> None:
    _ativo_real(db_session, "BR10.2099.000002-2")  # mesmo número da demonstração, outra formatação

    with pytest.raises(DemoSeedError, match="não é da demonstração"):
        seed_demo(db_session)
    db_session.rollback()

    assert _contagens(db_session) == (1, 0, 0, 0)


def test_numero_da_demo_em_ativo_sem_o_prefixo_para(db_session: Session, users: dict[str, User], glossario: None) -> None:
    _ativo_real(db_session, "BR 10 2099 000001-1", titulo="Sensor de umidade (cadastro real)")

    with pytest.raises(DemoSeedError, match="não é da demonstração"):
        seed_demo(db_session)


def test_edicao_com_o_numero_da_demo_e_outra_data_para(
    db_session: Session, users: dict[str, User], glossario: None
) -> None:
    db_session.add(RpiEdition(number=9002, publication_date=date(2026, 11, 3), status=RpiEditionStatus.PROCESSADA))
    db_session.commit()

    with pytest.raises(DemoSeedError, match="edição 9002"):
        seed_demo(db_session)
    db_session.rollback()

    assert _contagens(db_session) == (0, 1, 0, 0)


def test_edicao_da_demo_com_despacho_de_ativo_real_para(
    db_session: Session, users: dict[str, User], glossario: None
) -> None:
    ativo = _ativo_real(db_session, "BR 10 2023 000009-9")
    edicao = RpiEdition(number=9001, publication_date=DEMO_EDITIONS[9001], status=RpiEditionStatus.PROCESSADA)
    db_session.add(edicao)
    db_session.flush()
    db_session.add(
        Dispatch(
            edition_id=edicao.id,
            asset=ativo,
            process_number=ativo.process_number,
            code="2.1",
            description="Pedido Depositado",
            publication_date=edicao.publication_date,
        )
    )
    db_session.commit()

    with pytest.raises(DemoSeedError, match="edição 9001"):
        seed_demo(db_session)


def test_ativo_da_demo_vinculado_a_outro_autor_para(
    db_session: Session, users: dict[str, User], glossario: None
) -> None:
    _rodar(db_session, author_email=AUTORA)
    antes = _contagens(db_session)

    with pytest.raises(DemoSeedError, match="outro autor"):
        seed_demo(db_session, author_email=OUTRO_AUTOR)
    db_session.rollback()

    assert _contagens(db_session) == antes
    assert _ativo(db_session, PATENTE_LINHA_DO_TEMPO).author_user.email == AUTORA


# --- Cenário ---------------------------------------------------------------------------------------------------------


def test_cenario_confere_com_a_tabela_oficial() -> None:
    oficial = {(entry.asset_type, entry.code): entry for entry in DISPATCH_CODES}
    tipos = {asset.process_number: asset.asset_type for asset in DEMO_ASSETS}

    for despacho in DEMO_DISPATCHES:
        entry = oficial[(tipos[despacho.process_number], despacho.code)]
        publicacao = DEMO_EDITIONS[despacho.edition_number]
        prazo = publicacao + timedelta(days=entry.deadline_days) if entry.deadline_days else None
        assert (entry.requires_action, prazo) == ESPERADO[despacho.code]

    assert {asset.asset_type for asset in DEMO_ASSETS} == set(AssetType)
    assert all(publicacao.weekday() == 1 for publicacao in DEMO_EDITIONS.values())  # terças


def test_ativos_da_demo_seguem_as_regras_do_cadastro() -> None:
    for demo in DEMO_ASSETS:
        validado = AssetCreate(
            title=demo.title,
            asset_type=demo.asset_type,
            process_number=demo.process_number,
            deposit_date=demo.deposit_date,
            status=demo.status,
            authors=comando.DEMO_AUTHORS,
        )
        assert validado.title == demo.title
        assert validado.process_number == demo.process_number
        assert demo.title.startswith(comando.DEMO_PREFIX)


def test_numeros_da_demo_nao_atrapalham_a_coleta_real() -> None:
    assert min(DEMO_EDITIONS) > expected_edition_number(date(2030, 1, 1))
    assert all(" 2099 " in asset.process_number for asset in DEMO_ASSETS)


def test_grava_ativos_edicoes_e_despachos(db_session: Session, users: dict[str, User], glossario: None) -> None:
    result = _rodar(db_session)

    assert (result.assets_created, result.editions_created, result.dispatches_created) == (4, 3, 6)
    titulos = db_session.scalars(select(Asset.title)).all()
    assert len(titulos) == 4 and all(titulo.startswith("[Demo]") for titulo in titulos)

    edicoes = {edicao.number: edicao for edicao in db_session.scalars(select(RpiEdition))}
    assert set(edicoes) == set(DEMO_EDITIONS)
    assert {numero: edicao.dispatch_count for numero, edicao in edicoes.items()} == {9001: 3, 9002: 1, 9003: 2}
    assert all(edicao.status == RpiEditionStatus.PROCESSADA for edicao in edicoes.values())

    for despacho in db_session.scalars(select(Dispatch)):
        assert despacho.dispatch_code is not None
        assert despacho.description == despacho.dispatch_code.official_description
        assert despacho.complement == DEMO_COMPLEMENT
        assert despacho.publication_date == despacho.edition.publication_date


def test_alertas_com_prazo_do_glossario(db_session: Session, users: dict[str, User], glossario: None) -> None:
    result = _rodar(db_session, author_email=AUTORA)

    nit = users["nit"]
    alertas = db_session.scalars(select(Alert).where(Alert.user_id == nit.id)).all()
    assert {a.dispatch_code: (a.requires_action, a.deadline) for a in alertas} == ESPERADO
    assert {(e.code, e.requires_action, e.deadline) for e in result.entries} == {
        (codigo, *valores) for codigo, valores in ESPERADO.items()
    }

    autora = users["autora"]
    do_autor = db_session.scalars(select(Alert).where(Alert.user_id == autora.id)).all()
    assert sorted(a.dispatch_code for a in do_autor) == ["082", "3.1", "6.1"]
    assert result.alerts_created == 6 + 3
    assert {a.process_number for a in autora.assets} == {PATENTE_LINHA_DO_TEMPO, PROGRAMA_DO_AUTOR}


def test_prazos_abertos_na_apresentacao_e_um_perto_de_vencer(
    db_session: Session, users: dict[str, User], glossario: None
) -> None:
    result = _rodar(db_session)

    prazos = [entry.deadline for entry in result.entries if entry.deadline is not None]
    assert prazos and all(prazo > APRESENTACAO for prazo in prazos)
    assert min(prazos) - APRESENTACAO <= timedelta(days=7)
    assert any(entry.requires_action and entry.deadline is None for entry in result.entries)
    assert any(not entry.requires_action for entry in result.entries)


def test_linha_do_tempo_com_dois_despachos(db_session: Session, users: dict[str, User], glossario: None) -> None:
    _rodar(db_session)

    ativo = _ativo(db_session, PATENTE_LINHA_DO_TEMPO)
    linha = timeline_for(db_session, users["nit"], ativo.id)

    assert [(item.dispatch_code, item.edition_number) for item in linha] == [("6.1", 9003), ("3.1", 9001)]
    assert linha[0].deadline == ESPERADO["6.1"][1]
    assert linha[1].requires_action is True and linha[1].deadline is None


# --- Rodar de novo e não mexer no que não é da demonstração ----------------------------------------------------------


def test_rodar_duas_vezes_nao_duplica(db_session: Session, users: dict[str, User], glossario: None) -> None:
    _rodar(db_session, author_email=AUTORA)
    antes = _contagens(db_session)

    segundo = _rodar(db_session, author_email=AUTORA)

    assert _contagens(db_session) == antes
    assert (segundo.assets_created, segundo.editions_created, segundo.dispatches_created) == (0, 0, 0)
    assert segundo.alerts_created == 0


def test_rodar_de_novo_sem_autor_mantem_o_vinculo(db_session: Session, users: dict[str, User], glossario: None) -> None:
    _rodar(db_session, author_email=AUTORA)
    _rodar(db_session)

    assert _ativo(db_session, PROGRAMA_DO_AUTOR).author_user.email == AUTORA


def test_nit_e_autor_que_chegam_depois_nao_recebem_alertas_antigos(
    db_session: Session, users: dict[str, User], glossario: None
) -> None:
    _rodar(db_session)
    antes = db_session.scalar(select(func.count()).select_from(Alert))
    novo_nit = User(email="nit2@teste.edu.br", hashed_password="x", role=UserRole.NIT)
    db_session.add(novo_nit)
    db_session.commit()

    segundo = _rodar(db_session, author_email=AUTORA)

    assert segundo.alerts_created == 0
    assert db_session.scalar(select(func.count()).select_from(Alert)) == antes
    donos = set(db_session.scalars(select(Alert.user_id)))
    assert novo_nit.id not in donos
    assert users["autora"].id not in donos


def test_falha_no_meio_nao_deixa_nada_gravado(
    banco_do_teste: Session, users: dict[str, User], glossario: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    original = alert_service.create_alerts_for
    chamadas = []

    def create_alerts_for(db, dispatch):
        chamadas.append(dispatch)
        if len(chamadas) == 3:
            raise RuntimeError("falha simulada")
        return original(db, dispatch)

    monkeypatch.setattr(alert_service, "create_alerts_for", create_alerts_for)

    with pytest.raises(RuntimeError):
        comando.main([])

    assert _contagens(banco_do_teste) == (0, 0, 0, 0)


def test_dados_reais_ficam_como_estavam(db_session: Session, users: dict[str, User], glossario: None) -> None:
    alerta = _alerta_real_pendente(db_session)
    ativo = alerta.dispatch.asset
    antes = (ativo.title, ativo.process_number, ativo.status, alerta.is_read, alerta.email_sent)

    _rodar(db_session, author_email=AUTORA)
    db_session.refresh(ativo)
    db_session.refresh(alerta)

    assert (ativo.title, ativo.process_number, ativo.status, alerta.is_read, alerta.email_sent) == antes
    assert db_session.get(RpiEdition, alerta.dispatch.edition_id).dispatch_count == 0


def test_agendamento_nao_muda_por_causa_da_demo(db_session: Session, users: dict[str, User], glossario: None) -> None:
    _rodar(db_session)
    assert pending_numbers(db_session, 2917) == [2917]  # como no banco sem edições

    db_session.add(RpiEdition(number=2915, publication_date=date(2026, 11, 17), status=RpiEditionStatus.PROCESSADA))
    db_session.commit()
    assert pending_numbers(db_session, 2917) == [2916, 2917]


# --- E-mail ----------------------------------------------------------------------------------------------------------


def test_alertas_da_demo_ficam_fora_da_fila_de_email(
    db_session: Session, users: dict[str, User], glossario: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    real = _alerta_real_pendente(db_session)
    _rodar(db_session, author_email=AUTORA)

    enviados = []
    monkeypatch.setattr(email_service, "send_email", lambda to, subject, body: enviados.append(subject) or True)
    assert alert_service.send_pending_alert_emails(db_session) == 1  # só o alerta real

    assert len(enviados) == 1 and real.process_number in enviados[0]


def test_manter_emails_pendentes_deixa_na_fila(db_session: Session, users: dict[str, User], glossario: None) -> None:
    _rodar(db_session, keep_emails_pending=True)

    pendentes = db_session.scalar(select(func.count()).select_from(Alert).where(Alert.email_sent.is_(False)))
    assert pendentes == 6


# --- Comando ---------------------------------------------------------------------------------------------------------


def test_comando_grava_e_mostra_resumo_e_previa(
    banco_do_teste: Session, users: dict[str, User], glossario: None, capsys: pytest.CaptureFixture[str]
) -> None:
    comando.main(["--autor-email", AUTORA])

    saida = capsys.readouterr().out
    assert "Banco: sqlite://" in saida
    assert "Demonstração pronta" in saida
    assert "exige ação até 10/12/2026" in saida
    assert "fora da fila" in saida
    assert "Prévia do e-mail" in saida and "Ação necessária até 10/12/2026" in saida
    assert _contagens(banco_do_teste)[0] == 4


def test_comando_com_erro_explica_e_sai_com_codigo_1(
    banco_do_teste: Session, glossario: None, capsys: pytest.CaptureFixture[str]
) -> None:
    with pytest.raises(SystemExit) as exc_info:
        comando.main([])

    assert exc_info.value.code == 1
    assert "Nenhum usuário NIT" in capsys.readouterr().out
    assert _contagens(banco_do_teste) == (0, 0, 0, 0)


@pytest.mark.parametrize("argumentos", [[], ["--confirmar-banco", "outro_banco"]])
def test_banco_que_nao_e_sqlite_sem_confirmacao_nao_grava(
    banco_do_teste: Session,
    users: dict[str, User],
    glossario: None,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
    argumentos: list[str],
) -> None:
    monkeypatch.setattr(comando.settings, "database_url", "postgresql+psycopg://radar:segredo@host:5432/radar_inpi")

    with pytest.raises(SystemExit) as exc_info:
        comando.main(argumentos)

    saida = capsys.readouterr().out
    assert exc_info.value.code == 1
    assert "Banco: postgresql+psycopg://radar:***@host:5432/radar_inpi" in saida
    assert "segredo" not in saida
    assert "--confirmar-banco radar_inpi" in saida
    assert _contagens(banco_do_teste) == (0, 0, 0, 0)


def test_banco_que_nao_e_sqlite_com_confirmacao_grava(
    banco_do_teste: Session, users: dict[str, User], glossario: None, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(comando.settings, "database_url", "postgresql+psycopg://radar:segredo@host:5432/radar_inpi")

    comando.main(["--confirmar-banco", "radar_inpi"])

    assert _contagens(banco_do_teste)[:3] == (4, 3, 6)


def test_comando_nao_tem_reset_e_nao_roda_na_subida() -> None:
    with pytest.raises(SystemExit):
        comando.main(["--reset"])

    render = (Path(__file__).resolve().parents[2] / "render.yaml").read_text(encoding="utf-8")
    assert "seed_demo" not in render
