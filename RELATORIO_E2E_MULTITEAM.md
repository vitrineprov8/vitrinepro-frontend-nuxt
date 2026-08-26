# Relatório E2E — Multi-time (ENTERPRISE) + Equipe da Empresa

**Data:** 2026-08-25
**Ambiente:** local — backend NestJS `:3000` apontando para o **banco de DEV** (`.env-dev`, Neon `ep-super-credit`), frontend Nuxt `:4321`.
**E-mail:** modo **STUB** (`RESEND_API_KEY` vazio) — nenhum e-mail real disparado; os tokens de convite foram lidos do próprio response (`NODE_ENV !== 'production'` devolve `inviteToken`).
**Produção não foi tocada em nenhum momento.** O `.env` padrão aponta para outro banco (`ep-winter-frost`, com usuários reais); o backend foi levantado com `DATABASE_URL` sobrescrito para o de dev.

**Resultado: 100% das asserções passaram** (última execução). 14 capturas em `e2e-multiteam-shots/`.
Regressões travadas em `e2e/multiteam.spec.ts` (4 testes). **Suite Playwright completa: 76 verdes.**

---

## Contas usadas (todas descartáveis, removidas ao final)

| Conta | Papel no roteiro | Plano |
|---|---|---|
| `e2e-ent-owner-*` | dono das 2 consultorias | ENTERPRISE (via admin) |
| `e2e-manager-*` | convidado como Gerente no time Alpha | — |
| `e2e-recruiter-*` | convidado como Recrutador no time Beta | — |
| `e2e-empresa-*` | conta empresa (`isCompany`) | TEAM (via admin) |
| `e2e-emp-admin-*` | convidado como **Admin** da empresa | — |
| `e2e-admin-*` | admin descartável (para conceder planos) | — |

Os planos foram concedidos por `PATCH /admin/users/:id/plan` — o mesmo caminho manual que o Andres usa hoje para as contas empresa. Confirmado que grava `planExpiresAt` a +365d (correção de 2026-08-25); sem essa data o upgrade seria apenas cosmético.

---

## Roteiro e evidências

### 1–2. O ovo-e-galinha do switcher
`01-switcher-sem-time.png` · `02-modal-criar-time.png` · `03-consultoria-alpha-criada.png`

Conta ENTERPRISE recém-criada: `GET /me/team/accessible` devolve `[]` e o menu mostra apenas **Candidato · Hunter · + Criar consultoria**. Antes desta rodada, esse "+ Criar consultoria" levava a `/precos` (mesmo com Enterprise ativo) e o time só nascia como efeito colateral de visitar `/app/consultoria` — ou seja, **não havia caminho nenhum** partindo da interface. Agora abre um modal de nome e cria de verdade (`POST /me/teams`), ativando o contexto e navegando.

### 3. Dois times na mesma conta
`04-switcher-dois-times.png`

Segundo time criado com `201`. `GET /me/team/accessible` passa a devolver os **dois** (`Consultoria Alpha (OWNER)`, `Consultoria Beta (OWNER)`) — antes o ramo de times possuídos usava `findOne` e capava a lista em 1. O switcher lista ambos e marca o ativo.

### 4. Isolamento entre times
`05-clientes-time-beta-vazio.png` · `06-clientes-time-alpha.png`

Cliente e vaga criados no Alpha. No contexto Beta: `GET /companies` → `[]`, `GET /vagas/me` → 0 vagas, `GET /stats/consultoria` → `vagasAtivas: 0`. `Company.teamId` e `Vaga.teamId` chegam carimbados com o time ativo.

> **Bug real encontrado aqui.** Na primeira execução a **vaga do Alpha aparecia no Beta**. O predicado de "vaga do time" tinha uma metade `vaga.createdById IN (membros do time)` — que não desempata nada quando o **mesmo dono** possui os dois times e criou a vaga em ambos os contextos. Faltava uma coluna: `Vaga.teamId`, agora carimbada na criação e usada como fonte primária (`vaga.teamId = :teamId OR company.teamId = :teamId`), com backfill na migração. O teste que pegou isso está travado no spec.

### 5–6. Convites por time e aceite pelo token
`07-membros-time-beta.png` · `08-convite-token-manager.png`

Gerente convidado no Alpha, Recrutador no Beta. O convite cai no **time atuante** (segue `activeContextTeamId`), não no primeiro time do dono — antes os 5 endpoints de gestão de membros resolviam o time com `getOrCreateForUser`, que só enxergava o primeiro. `/convite/[token]` renderiza o nome do time correto e o aceite responde `201`.

**Isto fecha o B7**, aberto desde 2026-07-05 por falta de uma conta TEAM/ENTERPRISE para exercitar o fluxo.

### 7. Autorização cruzada (delegação B15 multi-time)

- MANAGER do **mesmo** time da vaga → `GET /vagas/:id/applications` = **200**
- RECRUITER de **outro** time do mesmo dono → **403**

Antes, `canManageAsTeamLead` resolvia **um** time do criador via `getTeamForUser` (um `findOne` por `ownerId`, sem ordenação): com dois times, a mesma requisição podia autorizar ou negar dependendo da ordem física das linhas. Agora junta todos os times do criador e exige que o ator seja OWNER/MANAGER de um **desses mesmos** times.

### 8. Assentos por conta
`09-membros-limite-assentos.png`

Com o dono rebaixado a TEAM (5 acessos): 4 membros distribuídos entre os dois times + o próprio dono = 5. O convite seguinte, feito **no time Beta**, é recusado com `SEAT_LIMIT_REACHED { used: 5, limit: 5 }`. Pela contagem antiga (por time), o Beta teria apenas 1 membro e o convite passaria — na prática, N times multiplicariam os assentos do plano de graça.

### 9. Equipe da Empresa
`10-empresa-nav-com-equipe.png` · `11-empresa-equipe-sem-time.png` · `12-empresa-equipe-criada.png` · `13-empresa-equipe-com-admin.png` · `14-consultoria-membros-label-gerente.png`

A conta empresa passa a ter o item **Equipe** na nav, CTA explícito "Criar equipe" (nada é criado em silêncio), e convida um **Admin**. Os labels são os da empresa (**Proprietário / Admin / Recrutador**) enquanto a consultoria mantém os dela (**Gerente**) — mesmo `TeamMember.role` no backend, apenas a palavra muda por contexto.

> **Bug real encontrado aqui.** O item "Equipe" **nunca aparecia**: `useEmpresaWorkspace()` roda no `setup()` da página, mas `auth.fetchMe()` só roda no `onMounted()` do layout — na hora da decisão `auth.user` ainda era `null`, o plano efetivo caía em `FREE`, e como era uma atribuição única (não reativa) o item não voltava depois. Corrigido montando a nav dentro de um `watchEffect`.

---

## Bugs reais encontrados e corrigidos nesta rodada

1. **Vaga vazando entre times do mesmo dono** — faltava `Vaga.teamId` (§4).
2. **Item "Equipe" nunca renderizava** — nav não reativa ao plano (§9).
3. **Recurso de plano pago concedido a assinatura vencida** — `companies` checava `user.plan` cru em vez do plano efetivo. Apareceu como falha da suite existente: a conta de QA `b15owner` estava com `planExpiresAt` em 05/08 (vencida) e perdeu acesso a Clientes — comportamento **correto** do fix. A conta foi renovada e a suite voltou a 100%.
4. **Migração quebrada em dois pontos**, pegos ao executá-la de verdade contra o banco: `array_agg(attname)` gerava `name[]` comparado com `text[]` (`operator does not exist`), e um comentário SQL com crase encerrava o template literal do TypeScript. Ambos corrigidos e a migração roda duas vezes seguidas sem erro (idempotente).

## Gaps aceitos (documentados, não corrigidos)

- **Exclusão de time não existe** — exigiria semântica de reatribuição de clientes/vagas/membros ainda não desenhada.
- **"Empresa delegação v2"** — um Admin da empresa gerencia as candidaturas das vagas do dono (delegação B15), mas `/app/empresa/*` e `GET /applications/me-as-owner` seguem owner-only.
- **`pipeline_templates` continua 1 por usuário** — um dono com duas consultorias compartilha um único template de pipeline.
- Cota de publicação e bloqueio por inadimplência permanecem **account-wide** de propósito (um assinante paga por todos os seus times) — política oposta à dos assentos, agora explícita em vez de acidental.
