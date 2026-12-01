"""CORS: o navegador só deixa o frontend chamar a API se a origem estiver autorizada."""

from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.database import get_db
from app.main import create_app
from app.models import Asset, AssetType
from tests.conftest import auth_header

FRONTEND = "http://localhost:5173"


@pytest.fixture
def cors_client() -> TestClient:
    return TestClient(create_app(cors_origins=[FRONTEND]))


@pytest.fixture
def cors_api(db_session: Session) -> TestClient:
    """Cliente com CORS e banco de teste que devolve o 500 em vez de relançar a exceção do servidor.

    Assim o teste vê o que o navegador recebe: o código HTTP e os cabeçalhos da resposta.
    """
    application = create_app(cors_origins=[FRONTEND])
    application.dependency_overrides[get_db] = lambda: db_session
    # Sem o "with", o lifespan (que criaria o banco real) não é executado.
    return TestClient(application, raise_server_exceptions=False)


def preflight(client: TestClient, origin: str, headers: str = "authorization,content-type"):
    return client.options(
        "/api/assets/",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": headers,
        },
    )


def test_preflight_do_frontend_autorizado(cors_client: TestClient) -> None:
    response = preflight(cors_client, FRONTEND)

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND
    allowed = response.headers["access-control-allow-headers"].lower()
    assert "authorization" in allowed and "content-type" in allowed


def test_preflight_de_origem_desconhecida_e_recusado(cors_client: TestClient) -> None:
    response = preflight(cors_client, "https://site-malicioso.example")

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_resposta_comum_inclui_cabecalho_cors(cors_client: TestClient) -> None:
    response = cors_client.get("/api/health", headers={"Origin": FRONTEND})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == FRONTEND


@pytest.mark.xfail(strict=True, raises=AssertionError, reason="DT-13")
@pytest.mark.parametrize("rota", ["lista", "detalhe"])
def test_dt13_ativo_legado_responde_com_cabecalho_cors(
    cors_api: TestClient, db_session: Session, users, rota: str
) -> None:
    # Ativo antigo gravado direto no banco, abaixo do mínimo do cadastro. O 500 que ele causa sai sem o
    # cabeçalho CORS, e o navegador mostra uma falha de conexão em vez do erro.
    antigo = Asset(
        title="X",
        asset_type=AssetType.PATENTE,
        process_number="BR1",
        deposit_date=date(2010, 1, 1),
        status="?",
        authors="A",
    )
    db_session.add(antigo)
    db_session.commit()
    url = "/api/assets/" if rota == "lista" else f"/api/assets/{antigo.id}"

    response = cors_api.get(url, headers={**auth_header(cors_api, "nit@teste.edu.br"), "Origin": FRONTEND})

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == FRONTEND


def test_cors_nao_usa_cookies(cors_client: TestClient) -> None:
    # A autenticação é por JWT no cabeçalho Authorization, não por cookie.
    response = preflight(cors_client, FRONTEND)

    assert "access-control-allow-credentials" not in response.headers


def test_cors_origins_aceita_lista_separada_por_virgula(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("CORS_ORIGINS", " http://localhost:5174/ , https://radar.instituicao.edu.br ")

    assert Settings(_env_file=None).cors_origins == ["http://localhost:5174", "https://radar.instituicao.edu.br"]


def test_cors_origins_padrao_libera_o_vite(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("CORS_ORIGINS", raising=False)

    assert FRONTEND in Settings(_env_file=None).cors_origins
