"""Linha do tempo do ativo (US14): GET /api/assets/{id}/timeline."""

from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.models import Alert, Asset, AssetType, Dispatch, DispatchCode, RpiEdition, RpiEditionStatus, User
from app.services.alert_service import create_alerts_for
from tests.conftest import auth_header

NIT = "nit@teste.edu.br"
AUTORA = "autora@teste.edu.br"
OUTRO_AUTOR = "outro@teste.edu.br"
ID_INEXISTENTE = 99999
PUBLICACAO = date(2026, 11, 24)
TITULO_RPI = "Exigência Técnica - Art. 36 da LPI"
EXPLICACAO = "O INPI pediu ajustes no pedido."


def _edicao(db_session: Session, number: int = 2916, publication_date: date = PUBLICACAO, **extra: object) -> RpiEdition:
    edition = RpiEdition(number=number, publication_date=publication_date, **extra)
    db_session.add(edition)
    db_session.commit()
    return edition


def _codigo(
    db_session: Session,
    code: str = "6.1",
    *,
    requires_action: bool = True,
    deadline_days: int | None = 90,
    official_description: str = TITULO_RPI,
    plain_description: str = EXPLICACAO,
) -> DispatchCode:
    created = DispatchCode(
        code=code,
        asset_type=AssetType.PATENTE,
        official_description=official_description,
        plain_description=plain_description,
        requires_action=requires_action,
        deadline_days=deadline_days,
    )
    db_session.add(created)
    db_session.commit()
    return created


def _despacho(
    db_session: Session,
    edition: RpiEdition,
    asset: Asset,
    *,
    code: str = "6.1",
    glossario: DispatchCode | None = None,
    description: str = TITULO_RPI,
    complement: str | None = None,
    com_alertas: bool = False,
) -> Dispatch:
    """Despacho do ativo; com_alertas=True cria os alertas como o cruzamento da RPI faz."""
    dispatch = Dispatch(
        edition=edition,
        asset=asset,
        process_number=asset.process_number,
        code=glossario.code if glossario else code,
        dispatch_code=glossario,
        description=description,
        complement=complement,
        publication_date=edition.publication_date,
    )
    db_session.add(dispatch)
    if com_alertas:
        create_alerts_for(db_session, dispatch)
    db_session.commit()
    return dispatch


def _linha(client: TestClient, asset_id: int, email: str = NIT) -> list[dict[str, object]]:
    response = client.get(f"/api/assets/{asset_id}/timeline", headers=auth_header(client, email))
    assert response.status_code == 200, response.text
    return response.json()


def _alertas_do_ativo(client: TestClient, asset_id: int, email: str = NIT) -> list[dict[str, object]]:
    alerts = client.get("/api/alerts/", headers=auth_header(client, email)).json()
    return [alert for alert in alerts if alert["asset_id"] == asset_id]


# --- Acesso por perfil -----------------------------------------------------------------------------------------------


def test_nit_ve_linha_do_tempo_de_ativo_de_outro_autor(client: TestClient, db_session: Session, assets, users) -> None:
    edition = _edicao(db_session)
    dispatch = _despacho(db_session, edition, assets[1], glossario=_codigo(db_session), com_alertas=True)

    assert _linha(client, assets[1].id) == [
        {
            "id": dispatch.id,
            "edition_number": 2916,
            "publication_date": "2026-11-24",
            "dispatch_code": "6.1",
            "dispatch_description": TITULO_RPI,
            "dispatch_plain_description": EXPLICACAO,
            "requires_action": True,
            "deadline": "2027-02-22",
            "complement": None,
        }
    ]


def test_autor_ve_a_linha_do_tempo_do_proprio_ativo(client: TestClient, db_session: Session, assets, users) -> None:
    _despacho(db_session, _edicao(db_session), assets[0])

    assert [item["dispatch_code"] for item in _linha(client, assets[0].id, AUTORA)] == ["6.1"]


@pytest.mark.parametrize("indice", [1, 2], ids=["de_outro_autor", "sem_autor"])
def test_autor_nao_ve_ativo_alheio(client: TestClient, db_session: Session, assets, users, indice: int) -> None:
    _despacho(db_session, _edicao(db_session), assets[indice])
    headers = auth_header(client, AUTORA)

    alheio = client.get(f"/api/assets/{assets[indice].id}/timeline", headers=headers)
    inexistente = client.get(f"/api/assets/{ID_INEXISTENTE}/timeline", headers=headers)

    assert alheio.status_code == inexistente.status_code == 404
    assert alheio.json() == inexistente.json() == {"detail": "Ativo não encontrado."}


@pytest.mark.parametrize("email", [NIT, AUTORA], ids=["nit", "autor"])
def test_id_inexistente_retorna_404(client: TestClient, assets, email: str) -> None:
    response = client.get(f"/api/assets/{ID_INEXISTENTE}/timeline", headers=auth_header(client, email))

    assert response.status_code == 404
    assert response.json() == {"detail": "Ativo não encontrado."}


def test_sem_login_retorna_401(client: TestClient, assets) -> None:
    assert client.get(f"/api/assets/{assets[0].id}/timeline").status_code == 401


# --- Conteúdo e ordem ------------------------------------------------------------------------------------------------


def test_ativo_sem_despachos_retorna_lista_vazia(client: TestClient, assets) -> None:
    assert _linha(client, assets[0].id) == []


def test_nao_mostra_despachos_de_outro_ativo(client: TestClient, db_session: Session, assets) -> None:
    edition = _edicao(db_session)
    proprio = _despacho(db_session, edition, assets[0])
    _despacho(db_session, edition, assets[2])

    assert [item["id"] for item in _linha(client, assets[0].id)] == [proprio.id]


def test_ordem_mais_novo_primeiro_e_codigo_natural_na_mesma_edicao(
    client: TestClient, db_session: Session, assets
) -> None:
    antiga = _edicao(db_session, 2900, date(2026, 8, 4))
    nova = _edicao(db_session, 2916, PUBLICACAO)
    _despacho(db_session, antiga, assets[0], code="6.1")
    for code in ["10.1", "2.1", "1.1.1"]:  # gravados fora de ordem
        _despacho(db_session, nova, assets[0], code=code)

    ordem = [(item["edition_number"], item["dispatch_code"]) for item in _linha(client, assets[0].id)]

    assert ordem == [(2916, "1.1.1"), (2916, "2.1"), (2916, "10.1"), (2900, "6.1")]


def test_mesma_data_desempata_pelo_numero_da_edicao(client: TestClient, db_session: Session, assets) -> None:
    _despacho(db_session, _edicao(db_session, 2917), assets[0], code="1.1")
    _despacho(db_session, _edicao(db_session, 2918), assets[0], code="9.1")

    assert [item["edition_number"] for item in _linha(client, assets[0].id)] == [2918, 2917]


def test_mesmo_codigo_em_edicoes_diferentes_gera_dois_itens(client: TestClient, db_session: Session, assets) -> None:
    primeira = _despacho(db_session, _edicao(db_session, 2900, date(2026, 8, 4)), assets[0])
    segunda = _despacho(db_session, _edicao(db_session, 2916), assets[0])

    assert [item["id"] for item in _linha(client, assets[0].id)] == [segunda.id, primeira.id]


def test_complemento_presente_e_ausente(client: TestClient, db_session: Session, assets) -> None:
    edition = _edicao(db_session)
    _despacho(db_session, edition, assets[0], code="1.1", complement="Prazo para manifestação do depositante.")
    _despacho(db_session, edition, assets[0], code="2.1")

    complementos = {item["dispatch_code"]: item["complement"] for item in _linha(client, assets[0].id)}

    assert complementos == {"1.1": "Prazo para manifestação do depositante.", "2.1": None}


def test_descricao_vem_do_despacho_e_nao_do_glossario(client: TestClient, db_session: Session, assets) -> None:
    code = _codigo(db_session, official_description="Título da tabela oficial")
    _despacho(db_session, _edicao(db_session), assets[0], glossario=code, description="Título publicado na RPI")

    [item] = _linha(client, assets[0].id)

    assert item["dispatch_description"] == "Título publicado na RPI"
    assert item["dispatch_plain_description"] == EXPLICACAO


def test_edicao_com_status_erro_mantem_despachos_ja_gravados(client: TestClient, db_session: Session, assets) -> None:
    # Edição processada antes e que falhou num reprocessamento: os despachos gravados continuam válidos.
    edition = _edicao(db_session, status=RpiEditionStatus.ERRO, error_message="Falha no download.")
    dispatch = _despacho(db_session, edition, assets[0])

    [item] = _linha(client, assets[0].id)

    assert item["id"] == dispatch.id
    assert "status" not in item and "error_message" not in item


def test_ativo_antigo_fora_das_regras_tem_linha_do_tempo(client: TestClient, db_session: Session, users) -> None:
    # Ativo fora das regras do cadastro: a linha do tempo não serializa o ativo e responde normalmente (DT-13).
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
    _despacho(db_session, _edicao(db_session), antigo)

    assert [item["dispatch_code"] for item in _linha(client, antigo.id)] == ["6.1"]


# --- Exige ação e prazo: despacho SEM alertas segue o glossário atual ------------------------------------------------


def test_sem_alertas_prazo_pelo_glossario(client: TestClient, db_session: Session, assets) -> None:
    _despacho(db_session, _edicao(db_session), assets[0], glossario=_codigo(db_session, deadline_days=90))

    [item] = _linha(client, assets[0].id)

    assert item["requires_action"] is True
    assert item["deadline"] == (PUBLICACAO + timedelta(days=90)).isoformat()


def test_sem_alertas_prazo_vencido_vem_como_data(client: TestClient, db_session: Session, assets) -> None:
    antiga = _edicao(db_session, 2560, date(2020, 1, 7))
    _despacho(db_session, antiga, assets[0], glossario=_codigo(db_session, deadline_days=90))

    [item] = _linha(client, assets[0].id)

    # Sem campo "vencido": quem decide o destaque é o front, com a data de hoje.
    assert item["deadline"] == "2020-04-06"
    assert set(item) == {
        "id",
        "edition_number",
        "publication_date",
        "dispatch_code",
        "dispatch_description",
        "dispatch_plain_description",
        "requires_action",
        "deadline",
        "complement",
    }


def test_sem_alertas_exige_acao_sem_prazo(client: TestClient, db_session: Session, assets) -> None:
    _despacho(db_session, _edicao(db_session), assets[0], glossario=_codigo(db_session, deadline_days=None))

    [item] = _linha(client, assets[0].id)

    assert (item["requires_action"], item["deadline"]) == (True, None)


def test_sem_alertas_codigo_informativo_com_deadline_days_nao_tem_prazo(
    client: TestClient, db_session: Session, assets
) -> None:
    code = _codigo(db_session, requires_action=False, deadline_days=30)
    _despacho(db_session, _edicao(db_session), assets[0], glossario=code)

    [item] = _linha(client, assets[0].id)

    assert (item["requires_action"], item["deadline"]) == (False, None)


def test_sem_alertas_glossario_alterado_vale_o_atual(client: TestClient, db_session: Session, assets) -> None:
    code = _codigo(db_session, deadline_days=90)
    _despacho(db_session, _edicao(db_session), assets[0], glossario=code)
    code.deadline_days = 30
    db_session.commit()

    [item] = _linha(client, assets[0].id)

    assert item["deadline"] == (PUBLICACAO + timedelta(days=30)).isoformat()


@pytest.mark.parametrize("com_alertas", [False, True], ids=["sem_alertas", "com_alertas"])
def test_codigo_fora_do_glossario_e_informativo(
    client: TestClient, db_session: Session, assets, users, com_alertas: bool
) -> None:
    _despacho(db_session, _edicao(db_session), assets[0], code="99.9", description="Despacho 99.9", com_alertas=com_alertas)

    [item] = _linha(client, assets[0].id)

    assert item["dispatch_description"] == "Despacho 99.9"
    assert item["dispatch_plain_description"] is None
    assert (item["requires_action"], item["deadline"]) == (False, None)


# --- Exige ação e prazo: despacho COM alertas mostra o que foi gravado neles -----------------------------------------


def test_com_alertas_glossario_alterado_depois_mantem_o_mesmo_valor_dos_alertas(
    client: TestClient, db_session: Session, assets, users
) -> None:
    code = _codigo(db_session, deadline_days=90)
    _despacho(db_session, _edicao(db_session), assets[0], glossario=code, com_alertas=True)
    code.deadline_days = 30
    db_session.commit()

    [item] = _linha(client, assets[0].id)
    [alerta] = _alertas_do_ativo(client, assets[0].id)

    gravado = (PUBLICACAO + timedelta(days=90)).isoformat()
    assert item["deadline"] == alerta["deadline"] == gravado
    assert item["requires_action"] is alerta["requires_action"] is True


def test_com_alertas_codigo_ligado_depois_continua_informativo_mas_traz_a_explicacao(
    client: TestClient, db_session: Session, assets, users
) -> None:
    # Alertas criados com o código fora do glossário; o reprocessamento liga o código depois.
    dispatch = _despacho(db_session, _edicao(db_session), assets[0], code="6.1", com_alertas=True)
    dispatch.dispatch_code = _codigo(db_session, deadline_days=90)
    db_session.commit()

    [item] = _linha(client, assets[0].id)

    assert (item["requires_action"], item["deadline"]) == (False, None)
    assert item["dispatch_plain_description"] == EXPLICACAO


def test_com_alertas_divergentes_vale_o_de_menor_id(
    client: TestClient, db_session: Session, assets, users: dict[str, User]
) -> None:
    dispatch = _despacho(db_session, _edicao(db_session), assets[0], glossario=_codigo(db_session))
    primeiro = Alert(user=users["autora"], dispatch=dispatch, requires_action=True, deadline=date(2027, 1, 5))
    db_session.add(primeiro)
    db_session.commit()
    db_session.add(Alert(user=users["nit"], dispatch=dispatch, requires_action=False, deadline=None))
    db_session.commit()

    [item] = _linha(client, assets[0].id)

    assert (item["requires_action"], item["deadline"]) == (True, "2027-01-05")


def test_autor_novo_ve_historico_com_valores_gravados_e_antigo_perde_acesso(
    client: TestClient, db_session: Session, assets, users
) -> None:
    ativo = assets[0]  # da autora
    code = _codigo(db_session, deadline_days=90)
    _despacho(db_session, _edicao(db_session), ativo, glossario=code, com_alertas=True)
    code.deadline_days = 30
    db_session.commit()

    corpo = {
        "title": ativo.title,
        "asset_type": ativo.asset_type.value,
        "process_number": ativo.process_number,
        "deposit_date": ativo.deposit_date.isoformat(),
        "status": ativo.status,
        "authors": ativo.authors,
        "author_email": OUTRO_AUTOR,
    }
    response = client.put(f"/api/assets/{ativo.id}", json=corpo, headers=auth_header(client, NIT))
    assert response.status_code == 200, response.text

    gravado = (PUBLICACAO + timedelta(days=90)).isoformat()
    # O autor novo não tem alertas deste despacho, mas vê o valor gravado nos alertas do NIT.
    assert _alertas_do_ativo(client, ativo.id, OUTRO_AUTOR) == []
    [alerta_nit] = _alertas_do_ativo(client, ativo.id, NIT)
    assert alerta_nit["deadline"] == gravado
    [item] = _linha(client, ativo.id, OUTRO_AUTOR)
    assert (item["requires_action"], item["deadline"]) == (True, gravado)

    antigo = client.get(f"/api/assets/{ativo.id}/timeline", headers=auth_header(client, AUTORA))
    assert antigo.status_code == 404


# --- Consultas -------------------------------------------------------------------------------------------------------


def _consultas(client: TestClient, db_session: Session, asset_id: int, headers: dict[str, str]) -> int:
    """Quantidade de comandos SQL executados por uma chamada à linha do tempo."""
    executados: list[str] = []

    def registra(_conn, _cursor, statement, *_args) -> None:
        executados.append(statement)

    engine = db_session.get_bind()
    db_session.expire_all()  # mesmo ponto de partida nas duas medições
    event.listen(engine, "before_cursor_execute", registra)
    try:
        response = client.get(f"/api/assets/{asset_id}/timeline", headers=headers)
    finally:
        event.remove(engine, "before_cursor_execute", registra)
    assert response.status_code == 200, response.text
    return len(executados)


def test_numero_de_consultas_nao_cresce_com_despachos(client: TestClient, db_session: Session, assets, users) -> None:
    # Os dois ativos têm autor vinculado: o detalhe carrega o autor numa consulta a mais quando ele existe.
    um, cinco = assets[1], assets[0]
    _despacho(db_session, _edicao(db_session, 2900), um, glossario=_codigo(db_session, "1.1"), com_alertas=True)
    for indice in range(5):
        edition = _edicao(db_session, 2910 + indice)
        code = _codigo(db_session, f"{indice + 2}.1")
        _despacho(db_session, edition, cinco, glossario=code, com_alertas=True)
    headers = auth_header(client, NIT)

    assert _consultas(client, db_session, um.id, headers) == _consultas(client, db_session, cinco.id, headers)
