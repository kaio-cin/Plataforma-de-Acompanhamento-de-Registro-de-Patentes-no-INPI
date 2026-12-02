# Backlog de defeitos encontrados pelos testes (Sprint 3)

## BUG-01 — Campos de texto só com espaços (ou com espaços nas bordas) burlam o tamanho mínimo e gravam o ativo com campo vazio

| Campo | Valor |
|---|---|
| Encontrado por | Suíte v1 (LLM): `test_titulo_com_menos_de_3_caracteres_efetivos_retorna_422`. Ampliado pela v2 (partições "só espaços" de título, processo, situação e autores). |
| User story / critério | US04 — CA04-3, CA04-4, CA04-7, CA04-8; efeito colateral em US06 — CA06-1; o mesmo efeito aparece na edição de ativo, US05 — CA05-4 (lacuna G9, seção 9.5 da matriz de rastreabilidade; testes da edição em `backend/tests/test_assets_espacos.py`) |
| Severidade | **Média**: grava o ativo com campo vazio; a listagem não cai mais por causa disso. |
| Local | `backend/app/schemas/asset.py` — `AssetBase` (`Field(min_length=…)` + `@field_validator` em modo *after*) |
| Status | **Corrigido** (`eed7850`) |

**Como reproduzir**

1. Logado como NIT, `POST /api/assets/` com `"title": "   "` (ou `"status": "  "`, ou `"process_number": "      "`).
2. A API responde **201** e grava o ativo com o campo vazio. O `PUT /api/assets/{id}` com o mesmo tipo de valor responde **200**.
3. Em `GET /api/assets/` (e no detalhe), o ativo aparece com o campo em branco.

**Causa.** No Pydantic v2, as restrições declarativas do `Field` (`min_length`, `max_length`) são verificadas sobre o
valor bruto, e o `@field_validator` padrão (modo *after*) roda depois. O validador colapsa os espaços, então um valor
que tinha o tamanho mínimo só por causa dos espaços sai menor que o mínimo (ou vazio), e o `create_asset` grava.
Histórico: até a DT-13 (`13ef647`), o `response_model=AssetRead` herdava as mesmas restrições e revalidava a saída, o
que fazia o cadastro responder 500 e derrubava a listagem com 500.

O mesmo erro, no sentido oposto, rejeita valores válidos: um título com 499 caracteres e 4 espaços nas bordas
(503 brutos) é recusado, embora tenha 499 caracteres efetivos.

**Correção.** Os validadores de `AssetBase` (`_strip` e `_normalize_process_number`) passaram para `mode="before"`:
a limpeza (espaços colapsados e aparados; no número do processo, também maiúsculas) roda **antes** de `min_length` e
`max_length`, e os limites valem para o texto já limpo. A função de limpeza é a mesma de antes, então o valor gravado
não mudou: `" Título  com   espaços "` continua gravado como `"Título com espaços"`. Valor que não é texto (`null`,
número) segue para a validação normal e continua recusado com `string_type`. Vale para o cadastro e para a edição
(`AssetUpdate` herda as regras). Os limites, o OpenAPI e o `AssetRead` não mudaram.

Efeito para quem usa a API:

- campo só com espaços (inclusive tabulação, quebra de linha e espaço não separável) ou curto demais depois de limpo
  responde **422** (`string_too_short`), no POST e no PUT, e nada é gravado;
- o máximo com espaços nas bordas passa a ser aceito (por exemplo, 500 caracteres efetivos no título) e é gravado limpo.

Dados já gravados com campo vazio continuam sendo devolvidos como estão (DT-13). Para editar um desses ativos é
preciso preencher o campo, o que já acontecia antes da correção: o valor vazio reenviado não passava no tamanho mínimo.

Testes: os 7 casos da v2 (`tests/v2/test_v2_lacunas.py`) perderam a marcação `xfail` e passam; os casos da edição
(lacuna G9), dos outros caracteres de espaço, do máximo com espaços nas bordas e do valor que não é texto estão em
`backend/tests/test_assets_espacos.py`.

## BUG-02 — Campo só com espaço de largura zero (U+200B) é aceito e gravado

| Campo | Valor |
|---|---|
| Encontrado por | Reprodução manual durante a correção do BUG-01 (variações de caracteres de espaço). |
| User story / critério | US04 — CA04-3, CA04-4, CA04-7, CA04-8; US05 — CA05-4 |
| Severidade | **Baixa**: exige colar um caractere invisível; o campo fica com aparência de vazio na tela. |
| Local | `backend/app/schemas/asset.py` — `_collapse_spaces` (`\s` não casa com U+200B); `frontend/src/utils/assetForm.js` — `validateAssetForm` (`trim()` não remove U+200B) |
| Status | Aberto (sem correção nesta entrega) |

**Como reproduzir**

1. Logado como NIT, `POST /api/assets/` com `"title"` formado só por seis caracteres U+200B.
2. A API responde **201** e grava os seis caracteres; na tela, o título aparece em branco.
3. No formulário, o mesmo valor colado no campo passa pela validação do navegador, que só recusa campo vazio
   depois do `trim()`.

**Causa.** O U+200B (*zero width space*) é um caractere de formatação (categoria `Cf`), não de espaço, para o Unicode.
Nem o `\s` das expressões regulares do Python nem o `String.prototype.trim()` do JavaScript o removem, então o valor
continua com o tamanho mínimo depois da limpeza.
