# Radar INPI: contexto para o Claude Code

Leia este arquivo antes de qualquer tarefa. A divisão completa do trabalho está em `docs/divisao-tarefas.md`.

## O que é o projeto

Sistema web para o NIT (Núcleo de Inovação Tecnológica) acompanhar **patentes e programas de computador** no INPI. Hoje isso é manual: alguém lê a Revista da Propriedade Industrial (RPI, publicada toda terça) e procura os processos da instituição. O sistema baixa a RPI, cruza os despachos com os processos cadastrados e avisa a equipe antes de um prazo se perder.

Projeto da disciplina de Desenvolvimento de Software. **Apresentação final (Sprint 4): 07/12/2026.** Congelamento do código: 06/12.

Perfis de usuário:
- **NIT**: vê toda a carteira, cadastra e edita ativos.
- **AUTOR**: vê apenas os ativos vinculados a ele.

Os usuários não são técnicos: a interface deve ser clara e simples.

## Stack e estrutura

- `backend/`: Python, FastAPI, SQLAlchemy 2, SQLite (PostgreSQL depois), autenticação JWT (expira em 8 horas).
- `frontend/`: React 19, Vite, Tailwind 4, React Router.

Back-end em camadas. Um pedido passa por: `routes/` (recebe) → `schemas/` (valida o formato) → `services/` (regra de negócio) → `models/` (banco).

```
backend/app/{core,database,models,schemas,services,routes}  + main.py, seed.py
backend/tests/                  testes pytest
frontend/src/{pages,layouts,components,components/ui,api,context,hooks,utils}
frontend/src/index.css          cores e tokens visuais
frontend/e2e/                   testes Playwright
docs/qualidade/divida-tecnica.md  dívida técnica conhecida (DT-01 a DT-13)
```

## Como rodar

Back-end (pasta `backend`, com o ambiente `.venv` ativo):

```
python -m pip install -r requirements-dev.txt
copy .env.example .env          (macOS/Linux: cp)
python -m app.seed              (python -m app.seed --reset recomeça do zero)
python -m app.seed_codes        (só os códigos de despacho, sem usuários de teste; serve para produção)
python -m app.create_user --email E-MAIL --perfil NIT   (cria um usuário real; a senha é pedida no terminal)
python -m app.seed_demo         (ativos [Demo], despachos e alertas da apresentação; não cria usuários nem envia e-mail; fora do SQLite exige --confirmar-banco NOME)
uvicorn app.main:app --reload   (API em http://localhost:8000/docs)
pytest
```

Front-end (pasta `frontend`):

```
npm install
npm run dev                     (http://localhost:5173)
npm test
npm run test:e2e                (primeira vez: npx playwright install chromium)
```

Usuários de teste (só desenvolvimento): `nit@instituicao.edu.br` / `nit12345` e `fernanda.costa@instituicao.edu.br` / `autor12345`.

## Regras de código

- Textos da interface, mensagens de erro, docstrings e comentários em **português**, como no código existente.
- Regra de negócio fica em `services/`. As rotas só traduzem exceções de domínio em respostas HTTP. Os services não importam schemas HTTP (DT-05).
- Antes de criar um model, veja `models/columns.py`, `models/limits.py` e os models existentes e siga o mesmo padrão.
- Toda mudança de back-end vem com teste em `backend/tests/`. Rode `pytest` depois de alterar.
- Mudança de front-end: rode `npm test` e mantenha as cores nos tokens de `index.css`.
- Nunca leia, altere nem commite `.env`, arquivos `*.db` ou segredos.
- Leia os arquivos vizinhos antes de escrever, para seguir o padrão. Faça só o que foi pedido.

## Git

- Nunca trabalhe direto na `main`. Uma branch por tarefa, nome `tipo/assunto`: `feat/rpi-parser`, `feat/alertas-email`, `test/e2e-fluxo`, `chore/deploy`.
- Antes de começar: `git pull origin main`.
- Commits pequenos, de um assunto só, no formato `tipo(escopo): descrição curta`. Tipos: `feat`, `fix`, `test`, `docs`, `chore`. Exemplo: `feat(email): configuração SMTP no .env`.
- **Não rode `git commit`, `git push` nem abra Pull Request, a menos que o usuário peça.** Quando for útil, sugira a mensagem de commit.
- **Não adicione** `Co-Authored-By` nem "Generated with Claude Code" em commits ou descrições de PR.
- No GitHub o merge é feito com **"Create a merge commit"**, nunca com squash (squash apaga a contagem de commits de cada pessoa).
- Se a tarefa depende de um PR de outra pessoa que ainda não está na `main`, avise o usuário. Use `git fetch` e `git log origin/main` para conferir.
- Arquivos com mais risco de conflito: `models/__init__.py`, `main.py`, `App.jsx`, `Sidebar.jsx`, `seed.py`. Faça mudanças mínimas neles.

## Equipe e frentes

| Pessoa | Frente | US |
|---|---|---|
| Fred | Coleta e cruzamento da RPI | US08, US09, US10 |
| David | Alertas e e-mail | US11, US12, US13 |
| Guilherme | Editar ativo, linha do tempo, tela de edições da RPI | US05, US14, front da US10 |
| Kaio | Códigos de despacho, glossário, deploy, README | apoio à US11 |
| Breno | Qualidade, DT-13, teste de ponta a ponta, revisão de PRs | validação |

Não crie models, rotas ou telas que pertencem à frente de outra pessoa.

## Combinados entre as frentes

Models da RPI (Fred, devem entrar na `main` primeiro):
- `RpiEdition`: número, data, status (baixada, processada, erro), quantidade de despachos encontrados.
- `Dispatch`: ativo, edição, código, descrição, data de publicação, complemento.
- `DispatchCode`: código (seção 200 patentes, 700 programas), descrição, `exige_acao`, `prazo_dias`.

Model `Alert` (David): destinatário, despacho, ativo, tipo (informativo ou exige ação), prazo (publicação + `prazo_dias`), lido, e-mail enviado.

Função usada pela frente da RPI: `create_alerts_for(db, dispatch)`, no módulo de alertas (David). Cria um alerta para cada usuário NIT e para o autor vinculado ao ativo. Os alertas de um despacho nascem uma única vez, quando ele é gravado: se o despacho já tem qualquer alerta, `create_alerts_for` não cria nenhum (NIT cadastrado depois e autor vinculado depois não recebem alertas antigos). Despacho sem nenhum alerta ainda recebe.

Formato JSON de `/rpi/editions`: definido e validado pelo front (ver "Coleta da RPI" abaixo).

Alertas (US12, David). Cada usuário (NIT ou AUTOR) só vê e altera os próprios alertas; alerta de outro usuário ou inexistente responde 404.
- `GET /api/alerts/`: lista, do mais novo para o mais antigo, sem paginação. Filtros combináveis: `?unread=true` (só não lidos) e `?requires_action=true` (só os que exigem ação).
- `GET /api/alerts/unread-count`: `{"count": 3}`.
- `PATCH /api/alerts/{id}/read`: marca como lido e devolve o alerta (repetir não é erro).
- Campos de cada alerta: `id`, `asset_id`, `asset_title`, `process_number` (como cadastrado), `dispatch_code`, `dispatch_description`, `dispatch_plain_description` (explicação do glossário ou `null`), `publication_date`, `requires_action`, `deadline` (data ou `null`), `is_read`, `created_at`.

Coleta da RPI (Fred, US08 e US10). Só o perfil NIT; sem login responde 401 e perfil AUTOR, 403. Formato validado pelo front (tela `/edicoes-rpi`, Guilherme).
- `GET /api/rpi/editions`: lista sem paginação, da edição mais nova para a mais antiga (número decrescente). Campos: `id`, `number`, `publication_date`, `status` (`Baixada`, `Processando`, `Processada` ou `Erro`), `dispatch_count`, `error_message` (ou `null`), `processed_at` (última mudança de status, UTC sem indicação de fuso, ou `null`). `dispatch_count` conta os despachos gravados da edição, ligados a ativos da carteira; o total da revista é o `total_in_rpi`, que só vem no POST.
- Há falhas que não ficam gravadas na lista: edição nova que falhou antes de ser gravada, edição ainda não publicada (404) e nova falha de download de uma edição já `Processada` (ela continua `Processada`). Nesses casos o erro só vem na resposta do POST.
- Uma edição em `Processando` há mais de 10 minutos pode ser retomada por outro POST (`PROCESSING_TIMEOUT` em `rpi_processing_service.py`). O front repete esse valor em `PROCESSING_TIMEOUT_MS` (`frontend/src/utils/rpi.js`): mude os dois juntos.
- `POST /api/rpi/process`: "Processar agora". Corpo opcional `{"number": 2917}`; sem corpo, `{}` ou `{"number": null}` processa a edição esperada pela data (a da terça mais recente, horário de Brasília). `number` entre 1 e 99999, senão 422. Síncrono: pode levar alguns minutos. Se o XML salvo não puder ser lido, baixa de novo uma vez.
- Resposta 200: `edition` (mesmos campos de um item de `/rpi/editions`), `total_in_rpi`, `skipped_by_parser`, `matched`, `new_dispatches`, `existing_dispatches`, `alerts_created`, `unknown_codes` (lista de `{asset_type, code, count}`), `type_mismatches` e `ambiguous_processes` (listas de números de processo), `duplicates_in_rpi`. Reprocessar é permitido e não duplica despachos nem alertas.
- Erros tratados, com `{"detail": "mensagem em português"}`: 404 edição ainda não publicada; 409 edição já em processamento; 502 falha no download ou arquivo do INPI ilegível; 500 falha ao cruzar ou gravar. No 422 o `detail` é a lista do Pydantic. Um 500 não previsto (exceção fora desses casos) sai sem cabeçalho CORS, e o front o enxerga como falta de resposta.
- Os e-mails dos alertas saem depois da resposta, só quando o processamento dá certo.
- Agendamento: terças e quartas às 9h, 13h e 18h (horário de Brasília) e cerca de 30 s depois da subida. Processa as edições que não estão `Processada` entre a esperada e até 3 anteriores (sem passar da mais antiga gravada; com o banco vazio, só a esperada), e no fim de toda execução envia os e-mails pendentes. Ligado só com `RPI_SCHEDULER_ENABLED=true` (padrão desligado); em produção, um único worker do uvicorn.
- Tela `/edicoes-rpi` (só NIT): lista as edições, "Processar agora" e "Processar de novo" (edição em `Erro` ou presa em `Processando`). No e2e, o POST nunca chega à API (ela acessa o INPI): todo teste intercepta `**/api/rpi/process` e simula a resposta, e o `playwright.config.js` desliga o agendador.

Glossário (Kaio). Qualquer usuário logado (NIT ou AUTOR) lê o glossário inteiro.
- `GET /api/dispatch-codes/`: lista sem paginação, patentes antes de programas e em ordem natural de código (`1.1`, `1.1.1`, `1.2`, `2.1`, `10.1`, `100`). Filtro opcional: `?asset_type=Patente` ou `?asset_type=Programa de Computador`.
- Campos de cada código: `id`, `code`, `asset_type`, `official_description`, `plain_description`, `requires_action`, `deadline_days` (dias corridos a partir da publicação, ou `null`).

Detalhe e edição de ativo (US05, Guilherme). Sem login responde 401.
- `GET /api/assets/{id}`: NIT vê qualquer ativo; AUTOR, só os vinculados a ele. Ativo inexistente ou não vinculado ao autor responde 404 com a mesma mensagem, `"Ativo não encontrado."`.
- Campos da resposta (os mesmos de `GET /api/assets/` e do PUT): `id`, `title`, `asset_type`, `process_number`, `deposit_date`, `status`, `authors`, `author_user_id` (ou `null`), `author_email` (ou `null`). Um ativo antigo fora das regras do cadastro é devolvido como está gravado: a resposta não revalida as regras de entrada.
- `PUT /api/assets/{id}`: só NIT (AUTOR recebe 403, mesmo no próprio ativo ou em id inexistente). Substitui todos os campos: `title`, `asset_type`, `process_number`, `deposit_date`, `status`, `authors` e `author_email`, todos obrigatórios. `author_email` ausente responde 422; `null` ou `""` removem o vínculo. Mesmas validações e limpeza do cadastro (espaços, número em maiúsculas, data de depósito não pode estar no futuro). Responde 200 com o ativo já atualizado, nos campos do GET.
- Erros: 404 ativo inexistente; 409 número já cadastrado em outro ativo (comparado já normalizado, como no cruzamento da RPI, quando o número normalizado muda; o mesmo número com formatação idêntica à de outro ativo também dá 409) ou troca de número em ativo que já tem despachos da RPI; 422 dados inválidos, ou autor inexistente ou que não é AUTOR.
- `detail`: nos 404 e 409, e no 422 de autor, é uma mensagem em português (`{"detail": "..."}`). No 422 de validação dos campos é o padrão do FastAPI: uma lista de objetos com `type`, `loc`, `msg` e `input` (alguns erros trazem também `ctx`) (mensagens do Pydantic, em inglês; a da data no futuro vem como `"Value error, A data de depósito não pode estar no futuro."`).
- Mudar só a formatação do número (mesmo número normalizado) ou a natureza é permitido, mesmo com despachos.
- Ao trocar ou remover um autor com perfil AUTOR, os alertas dele sobre o ativo são apagados na mesma transação (combinado com o David); se a edição falhar, nada muda. O novo autor não recebe os alertas antigos.

Linha do tempo do ativo (US14, Guilherme). Sem login responde 401.
- `GET /api/assets/{id}/timeline`: despachos da RPI ligados ao ativo. Mesmo acesso do detalhe: NIT vê qualquer ativo; AUTOR, só os vinculados a ele. Ativo inexistente ou não vinculado ao autor responde 404 com `"Ativo não encontrado."`. Ativo sem despachos responde `[]`. Não é afetada pela DT-13.
- Lista sem paginação, do mais novo para o mais antigo: data de publicação, depois número da edição (decrescentes); na mesma edição, ordem natural de código (`1.1.1`, `2.1`, `10.1`).
- Campos de cada item (mesmos nomes de `/api/alerts` quando o dado é o mesmo): `id` (do despacho), `edition_number`, `publication_date`, `dispatch_code`, `dispatch_description` (texto publicado na RPI), `dispatch_plain_description` (explicação do glossário atual ou `null`), `requires_action`, `deadline` (data ou `null`), `complement` (ou `null`).
- `requires_action` e `deadline` são os mesmos dos alertas: se o despacho tem algum alerta (de qualquer usuário), valem os gravados nele (com vários, o de menor id); sem nenhum alerta, são calculados pelo glossário atual com a regra dos alertas (código fora do glossário ou sem vínculo é informativo e sem prazo; prazo só quando exige ação). Mudar o glossário depois não muda despachos que já têm alertas. Limitação: se o reprocessamento ligar ao glossário um código que estava fora dele, os alertas já criados continuam informativos e a linha do tempo também; só a explicação passa a aparecer. Prazo vencido vem como data; quem decide o destaque é o front. 
- Na tela `/ativos/:id`, prazo vencido aparece como "Prazo da providência encerrado em <data>", em tom neutro; nos alertas continua "Prazo vencido há N dias", em destaque. A diferença é proposital (combinado com o David): a linha do tempo é um histórico, e o sistema não sabe se a providência foi tomada.
- A linha do tempo é do ativo, não do usuário: um autor recém-vinculado vê o histórico inteiro; o autor desvinculado passa a receber 404.
