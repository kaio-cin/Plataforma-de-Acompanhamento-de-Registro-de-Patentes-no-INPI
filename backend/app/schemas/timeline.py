from datetime import date

from pydantic import BaseModel, ConfigDict


class TimelineEntryRead(BaseModel):
    """Despacho na linha do tempo do ativo, como o front-end recebe (US14).

    Os nomes são os mesmos de AlertRead quando o dado é o mesmo. Só saída: herda direto de
    BaseModel, sem limites de tamanho nem validadores, para um dado antigo ou fora das regras atuais
    não derrubar a lista inteira (ver DT-13).
    """

    model_config = ConfigDict(from_attributes=True)

    id: int
    edition_number: int
    publication_date: date
    dispatch_code: str
    dispatch_description: str
    dispatch_plain_description: str | None
    requires_action: bool
    deadline: date | None
    complement: str | None
