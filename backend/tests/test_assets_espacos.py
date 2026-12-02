"""Espaços nos campos de texto do ativo, no cadastro (US04) e na edição (US05): BUG-01 (docs/testes/defeitos.md).

Os limites de tamanho valem para o texto já limpo (espaços colapsados e aparados), e o valor gravado é o limpo.
"""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Asset
from app.models.limits import (
    AUTHORS_MAX_LENGTH,
    PROCESS_NUMBER_MAX_LENGTH,
    STATUS_MAX_LENGTH,
)
from tests.conftest import auth_header

NIT = "nit@teste.edu.br"
CAMPOS_DE_TEXTO = ["title", "process_number", "status", "authors"]

NOVO_ATIVO = {
    "title": "Método de compostagem acelerada",
    "asset_type": "Patente",
    "process_number": "BR 10 2025 000999-9",
    "deposit_date": "2025-02-14",
    "status": "Em análise",
    "authors": "Fulano de Tal, Beltrana Souza",
}

# Corpo completo para editar assets[0] ("Patente da autora"), com os valores já gravados.
EDICAO = {
    "title": "Patente da autora",
    "asset_type": "Patente",
    "process_number": "BR 10 2023 000001-1",
    "deposit_date": "2023-01-10",
    "status": "Em exame",
    "authors": "Autora Teste",
    "author_email": "autora@teste.edu.br",
}

# Os casos marcados ainda passam pelo BUG-01: o tamanho é conferido antes de limpar os espaços.
BUG_01 = pytest.mark.xfail(strict=True, raises=AssertionError, reason="BUG-01")


def _cadastrar(client: TestClient, **campos: object):
    return client.post("/api/assets/", json={**NOVO_ATIVO, **campos}, headers=auth_header(client, NIT))


def _editar(client: TestClient, asset_id: int, **campos: object):
    return client.put(f"/api/assets/{asset_id}", json={**EDICAO, **campos}, headers=auth_header(client, NIT))


def _total_de_ativos(db_session: Session) -> int:
    return db_session.scalar(select(func.count(Asset.id)))


def _gravado(db_session: Session, asset_id: int) -> dict[str, str]:
    """Campos de texto como estão no banco (recarrega o objeto da sessão)."""
    ativo = db_session.get(Asset, asset_id)
    db_session.refresh(ativo)
    return {campo: getattr(ativo, campo) for campo in CAMPOS_DE_TEXTO}


# --- Edição só com espaços (lacuna G9) ----------------------------------------


# US05 / CA05-4 — partição inválida: campo só com espaços (tamanho bruto ≥ mínimo)
@BUG_01
@pytest.mark.parametrize(
    ("campo", "valor"),
    [("title", "     "), ("process_number", "       "), ("status", "    "), ("authors", "    ")],
    ids=CAMPOS_DE_TEXTO,
)
def test_edicao_com_campo_so_com_espacos_retorna_422(
    client: TestClient, db_session: Session, assets, campo: str, valor: str
) -> None:
    antes = _gravado(db_session, assets[0].id)

    response = _editar(client, assets[0].id, **{campo: valor})

    assert response.status_code == 422
    assert _gravado(db_session, assets[0].id) == antes


# US05 / CA05-4 — valor-limite (L13) na edição: 2 caracteres efetivos com espaços nas bordas
@BUG_01
def test_edicao_com_titulo_de_2_caracteres_efetivos_retorna_422(
    client: TestClient, db_session: Session, assets
) -> None:
    antes = _gravado(db_session, assets[0].id)

    response = _editar(client, assets[0].id, title="  ab  ")

    assert response.status_code == 422
    assert _gravado(db_session, assets[0].id) == antes


# --- Outros caracteres de espaço no cadastro -------------------------------------


# US04 — CA04-3, CA04-4, CA04-7, CA04-8 — partição inválida: só tabulação e quebra de linha, ou só espaço não separável
@BUG_01
@pytest.mark.parametrize("valor", ["\t\n\t\n\t\n", " " * 6], ids=["tab_e_quebra_de_linha", "espaco_nao_separavel"])
@pytest.mark.parametrize("campo", CAMPOS_DE_TEXTO)
def test_cadastro_com_campo_so_de_caracteres_de_espaco_retorna_422(
    client: TestClient, db_session: Session, users, campo: str, valor: str
) -> None:
    response = _cadastrar(client, **{campo: valor})

    assert response.status_code == 422
    assert _total_de_ativos(db_session) == 0


# --- Limite superior efetivo nos outros campos -----------------------------------


# US04 — CA04-4, CA04-7, CA04-8 — valor-limite superior efetivo: máximo + espaços nas bordas → 201, gravado limpo
@BUG_01
@pytest.mark.parametrize(
    ("campo", "maximo", "gravado"),
    [
        ("process_number", PROCESS_NUMBER_MAX_LENGTH, "B" * PROCESS_NUMBER_MAX_LENGTH),
        ("status", STATUS_MAX_LENGTH, "b" * STATUS_MAX_LENGTH),
        ("authors", AUTHORS_MAX_LENGTH, "b" * AUTHORS_MAX_LENGTH),
    ],
    ids=["process_number", "status", "authors"],
)
def test_cadastro_com_maximo_efetivo_e_espacos_nas_bordas_e_aceito(
    client: TestClient, db_session: Session, users, campo: str, maximo: int, gravado: str
) -> None:
    response = _cadastrar(client, **{campo: "  " + "b" * maximo + "  "})

    assert response.status_code == 201
    assert response.json()[campo] == gravado
    assert _gravado(db_session, response.json()["id"])[campo] == gravado


# --- O valor gravado continua o mesmo -------------------------------------------


# US04 / CA04-3 e US05 / CA05-4 — a limpeza dos espaços não muda: colapsa os de dentro e apara as bordas
def test_cadastro_grava_titulo_com_espacos_limpos(client: TestClient, db_session: Session, users) -> None:
    response = _cadastrar(client, title=" Título  com   espaços ")

    assert response.status_code == 201
    assert response.json()["title"] == "Título com espaços"
    assert _gravado(db_session, response.json()["id"])["title"] == "Título com espaços"


def test_edicao_grava_titulo_com_espacos_limpos(client: TestClient, db_session: Session, assets) -> None:
    response = _editar(client, assets[0].id, title=" Título  com   espaços ")

    assert response.status_code == 200
    assert response.json()["title"] == "Título com espaços"
    assert _gravado(db_session, assets[0].id)["title"] == "Título com espaços"


# --- Valor que não é texto --------------------------------------------------------


# US04 / US05 — partição inválida: tipo errado continua recusado como texto inválido (string_type)
@pytest.mark.parametrize("valor", [None, 123], ids=["nulo", "numero"])
@pytest.mark.parametrize("campo", CAMPOS_DE_TEXTO)
@pytest.mark.parametrize("rota", ["cadastro", "edicao"])
def test_campo_de_texto_que_nao_e_texto_retorna_422_string_type(
    client: TestClient, db_session: Session, assets, rota: str, campo: str, valor: object
) -> None:
    antes = _gravado(db_session, assets[0].id)

    if rota == "cadastro":
        response = _cadastrar(client, **{campo: valor})
    else:
        response = _editar(client, assets[0].id, **{campo: valor})

    assert response.status_code == 422
    erros = [erro for erro in response.json()["detail"] if erro["loc"] == ["body", campo]]
    assert [erro["type"] for erro in erros] == ["string_type"]
    assert _total_de_ativos(db_session) == len(assets)
    assert _gravado(db_session, assets[0].id) == antes
