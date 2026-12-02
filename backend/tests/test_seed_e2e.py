"""Dados do teste ponta a ponta da tela de alertas (python -m app.seed_e2e).

Banco em memória, sem internet e sem SMTP: urlopen e o envio de e-mail falham o teste se forem chamados.
"""

import urllib.request
from datetime import date

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import seed_e2e as comando
from app.models import Alert, Asset, Dispatch, RpiEdition, RpiEditionStatus, User
from app.seed import seed
from app.seed_e2e import E2E_ASSETS, E2E_COMPLEMENT, E2eSeedError, check_database, seed_e2e
from app.services import alert_service, email_service

NIT = "nit@instituicao.edu.br"
FERNANDA = "fernanda.costa@instituicao.edu.br"
JOAO = "joao.silva@instituicao.edu.br"

# O que o e2e espera de cada código: (exige ação, prazo).
ESPERADO = {
    "2.5": (True, date(2026, 11, 12)),
    "090": (False, None),
    "3.1": (True, None),
    "082": (True, date(2027, 1, 16)),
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
        raise AssertionError("os dados do e2e não podem enviar e-mail")

    monkeypatch.setattr(email_service, "send_email", send_email)


@pytest.fixture
def banco_do_seed(db_session: Session) -> Session:
    """Usuários, ativos e glossário de app/seed.py, como no e2e depois de `python -m app.seed --reset`."""
    seed(db_session)
    return db_session


@pytest.fixture
def banco_do_teste(db_session: Session, monkeypatch: pytest.MonkeyPatch) -> Session:
    """Faz o comando usar o banco em memória do teste (e se apresentar como o e2e.db), nunca o real."""
    monkeypatch.setattr(comando, "init_db", lambda: None)
    monkeypatch.setattr(comando, "SessionLocal", lambda: db_session)
    monkeypatch.setattr(comando.settings, "database_url", "sqlite:///./e2e.db")
    return db_session


def _contagens(db: Session) -> tuple[int, int, int, int]:
    return tuple(
        db.scalar(select(func.count()).select_from(model)) for model in (Asset, RpiEdition, Dispatch, Alert)
    )


def _rodar(db: Session) -> comando.E2eSeedResult:
    result = seed_e2e(db)
    db.commit()
    return result


def _alertas(db: Session, email: str) -> list[Alert]:
    user = db.scalar(select(User).where(User.email == email))
    return list(db.scalars(select(Alert).where(Alert.user_id == user.id)))


# --- O que a tela de alertas do e2e espera ----------------------------------------------------------------------------


def test_alertas_por_usuario(banco_do_seed: Session) -> None:
    result = _rodar(banco_do_seed)

    nit = _alertas(banco_do_seed, NIT)
    fernanda = _alertas(banco_do_seed, FERNANDA)
    joao = _alertas(banco_do_seed, JOAO)

    assert (len(nit), sum(a.requires_action for a in nit)) == (5, 3)
    assert (len(fernanda), sum(a.requires_action for a in fernanda)) == (2, 1)
    assert len(joao) == 1
    assert result.alerts_created == 5 + 2 + 1
    assert {a.asset_title for a in fernanda} == {E2E_ASSETS[comando.AGROTRACK]}
    assert [a.asset_title for a in joao] == [E2E_ASSETS[comando.SIGA]]
    assert not any(a.is_read for a in nit + fernanda + joao)


def test_exige_acao_e_prazo_vem_do_glossario(banco_do_seed: Session) -> None:
    _rodar(banco_do_seed)

    nit = _alertas(banco_do_seed, NIT)
    assert {a.dispatch_code: (a.requires_action, a.deadline) for a in nit} == ESPERADO
    for despacho in banco_do_seed.scalars(select(Dispatch)):
        assert despacho.dispatch_code is not None
        assert despacho.description == despacho.dispatch_code.official_description
        assert despacho.complement == E2E_COMPLEMENT


def test_alertas_ficam_fora_da_fila_de_emails(banco_do_seed: Session) -> None:
    _rodar(banco_do_seed)

    assert all(alerta.email_sent for alerta in banco_do_seed.scalars(select(Alert)))
    # send_email falha o teste se for chamado (fixture sem_email).
    assert alert_service.send_pending_alert_emails(banco_do_seed) == 0


def test_edicoes_processadas_e_carteira_sem_ativos_novos(banco_do_seed: Session) -> None:
    _rodar(banco_do_seed)

    assert banco_do_seed.scalar(select(func.count()).select_from(Asset)) == 5
    edicoes = {e.number: e for e in banco_do_seed.scalars(select(RpiEdition))}
    assert {numero: e.dispatch_count for numero, e in edicoes.items()} == {9901: 2, 9902: 3}
    assert all(e.status == RpiEditionStatus.PROCESSADA for e in edicoes.values())
    # Irrigação e Dispositivo, usados pelos outros specs, ficam sem despachos.
    com_despacho = set(banco_do_seed.scalars(select(Dispatch.process_number)))
    assert com_despacho == set(E2E_ASSETS)


def test_rodar_duas_vezes_nao_duplica(banco_do_seed: Session) -> None:
    _rodar(banco_do_seed)
    antes = _contagens(banco_do_seed)

    segundo = _rodar(banco_do_seed)

    assert _contagens(banco_do_seed) == antes
    assert (segundo.editions_created, segundo.dispatches_created, segundo.alerts_created) == (0, 0, 0)


def test_sem_o_seed_para_sem_gravar(db_session: Session) -> None:
    with pytest.raises(E2eSeedError, match="python -m app.seed --reset"):
        seed_e2e(db_session)
    db_session.rollback()

    assert _contagens(db_session) == (0, 0, 0, 0)


# --- Banco: só o e2e.db ----------------------------------------------------------------------------------------------


@pytest.mark.parametrize("url", ["sqlite:///./e2e.db", "sqlite:////tmp/radar/e2e.db"])
def test_aceita_o_banco_do_e2e(url: str) -> None:
    check_database(url)


@pytest.mark.parametrize(
    "url",
    [
        "sqlite:///./pi_inpi.db",
        "sqlite://",
        "sqlite:///./e2e.db.bak",
        "postgresql+psycopg://radar:segredo@host:5432/e2e.db",
    ],
)
def test_recusa_outro_banco_sem_abrir(
    url: str, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    def nao_pode_abrir(*_args, **_kwargs):
        raise AssertionError("o comando abriu o banco errado")

    monkeypatch.setattr(comando, "init_db", nao_pode_abrir)
    monkeypatch.setattr(comando, "SessionLocal", nao_pode_abrir)
    monkeypatch.setattr(comando.settings, "database_url", url)

    with pytest.raises(SystemExit) as saida:
        comando.main([])

    assert saida.value.code == 1
    mensagem = capsys.readouterr().out
    assert "e2e.db" in mensagem and "Nada foi gravado." in mensagem
    assert "segredo" not in mensagem


def test_comando_grava_no_banco_do_e2e(banco_do_teste: Session, capsys: pytest.CaptureFixture[str]) -> None:
    seed(banco_do_teste)
    capsys.readouterr()

    comando.main([])

    assert len(_alertas(banco_do_teste, NIT)) == 5
    saida = capsys.readouterr().out
    assert "Dados do e2e prontos: 2 edições (2 novas), 5 despachos (5 novos) e 8 alertas novos" in saida
