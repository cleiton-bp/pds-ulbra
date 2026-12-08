/** Espelho de `Pds.Domain/Dtos/ReportDto.cs` e `ViewModels/ReportViewModels.cs`. */

import type { SatisfactionStyle } from '@/contracts/cycleSettings'
import type { PublicOutcome } from '@/contracts/projectPublicStage'

/**
 * Um relato saindo da ferramenta embutida no site do cliente.
 *
 * Nao ha sessao nesta requisicao: quem diz de qual projeto o relato e, e so, a
 * `Key`. Ela nao autentica ninguem — apenas enderece o relato.
 */
export interface CreateReportRequest {
  /** Chave publica do projeto, a mesma que esta no `data-key` do script. */
  Key: string
  /**
   * O tipo que a pessoa escolheu: o `PublicId` de um dos `Types` que a configuracao
   * da ferramenta entregou. Com o seletor escondido, o pre-marcado.
   */
  TypeId: string
  /**
   * A resposta a "em poucas palavras, o que aconteceu?", numa linha. Nulo quando a
   * pessoa nao respondeu, ou quando a pergunta esta escondida. Vira o titulo do card
   * para o time, e e o unico titulo que volta para ela.
   */
  Title: string | null
  /**
   * As respostas as perguntas do tipo, **uma para cada e na ordem delas** — a pulada
   * vai em branco. Vazia no tipo sem perguntas.
   *
   * A API confere contra as perguntas de agora (ver `Questions`): se elas mudaram
   * depois de a ferramenta abrir, a resposta casaria com a pergunta errada.
   */
  Answers: string[]
  /**
   * As perguntas **como o formulario as mostrou**, na ordem. A API compara letra por
   * letra com as de agora: o tamanho sozinho nao pega a pergunta reescrita, nem duas
   * trocadas de lugar, e a resposta iria parar embaixo de uma pergunta que a pessoa
   * nao leu.
   */
  Questions: string[]
  /**
   * A caixa de texto livre. **Nulo no tipo sem caixa**: mandar texto para ele e
   * recusado. Ate `MAX_REPORT_TEXT_LENGTH` sozinha, e ate `MAX_REPORT_ANSWER_LENGTH`
   * junto de perguntas.
   */
  Text: string | null
  /**
   * Caminho da pagina de onde o relato foi aberto. A API descarta o que vier
   * depois do `?` ou do `#` antes de gravar, mas quem envia ja manda so o
   * caminho: dado que nao sai da maquina nao precisa de confianca no servidor.
   */
  Route: string | null
  /**
   * Dominio da pagina que embutiu a ferramenta, declarado por ela mesma. A API
   * guarda como veio e **nunca** trata como prova de origem.
   */
  Origin: string | null
  /**
   * Quem escreve aceita responder duvidas da equipe sobre este relato.
   *
   * **E escolha dela, e nao do projeto.** Quem relatou um defeito as pressas pode
   * nao querer virar parte da investigacao, e prometer resposta a quem nao vai
   * responder deixa o relato pendurado esperando. O projeto so escolhe como a
   * caixa vem marcada.
   *
   * **Nulo quando o formulario nao perguntou**, com o pedido de informacao desligado:
   * a API aplica o padrao do projeto, como faz com quem nao manda.
   */
  AcceptsQuestions: boolean | null
  /** O que veio junto sem ninguem digitar: navegador, tamanho da tela. */
  Context: Record<string, string> | null
  /**
   * O codigo pessoal de quem ja relatou antes neste projeto.
   *
   * **Ausente quando este navegador nunca relatou aqui** — e ai a resposta traz um
   * codigo novo. Codigo desconhecido nao e recusado: vira um novo, porque a
   * diferenca entre conhecido e desconhecido e como se enumera codigo alheio.
   *
   * Em projeto que nao usa este modo, mandar um codigo e recusado.
   */
  ReporterCode?: string
  /**
   * O cracha da pessoa, assinado pelo servidor do cliente — so no projeto que herda a
   * identidade, e so quando a pagina o entregou (`data-identity` ou `data-user-*` no script).
   *
   * **Fora desse modo e ignorado**, e nao recusado como o codigo: a pagina pode ter
   * ficado com o atributo depois de o projeto trocar de modo. Cracha que nao confere
   * vale como "sem cracha", e o projeto decide se recusa ou aceita como protocolo.
   */
  IdentityToken?: string

  /** Como a pessoa quer ser chamada. So vai quando o projeto pergunta. */
  ReporterName?: string
  /**
   * Ela quis assinar este relato.
   *
   * **Ausente e "nao".** Ao contrario de `AcceptsQuestions`, aqui o silencio nao
   * cai num padrao do projeto: o que esta em jogo e o nome dela ao lado de um
   * texto que qualquer um le.
   */
  ReporterNameIsPublic?: boolean

  /**
   * O bilhete do desafio, quando a entrada pediu um (429 com `Reason` = `Challenge`).
   * Ausente no relato comum.
   */
  ChallengeToken?: string
  /** A resposta do desafio: o numero que faz o SHA-256 de `ChallengeToken + ChallengeNonce` comecar com os bits zero pedidos. */
  ChallengeNonce?: string
}

/**
 * A recusa por excesso da entrada do relato (429), no `Data`: cedo demais depois do
 * anterior (`TooSoon`), o desafio a resolver (`Challenge`) ou envios pausados (`Paused`).
 */
export interface ReportRefusalViewModel {
  Reason: 'TooSoon' | 'Challenge' | 'Paused'
  RetryAfterSeconds: number
  /** Quando a pausa acaba. So em `Paused`. */
  ResumesAt: string | null
  /** O desafio. So em `Challenge`. */
  Challenge: ReportChallengeViewModel | null
}

/**
 * O desafio invisivel: achar um nonce (so digitos) tal que o SHA-256 de `Token + nonce`,
 * em UTF-8, comece com `Difficulty` bits zero. Vale dois minutos e uma vez so.
 */
export interface ReportChallengeViewModel {
  Token: string
  Difficulty: number
  ExpiresAt: string
}

/**
 * O relato recem-criado, como a ferramenta o mostra a quem acabou de escrever.
 * Sai daqui o minimo: nem identificador de projeto, nem de conta.
 */
export interface CreatedReportViewModel {
  /** O protocolo, para anotar e repetir. */
  TrackingCode: string
  /**
   * O que abre o acompanhamento. Vem **uma unica vez**: o banco fica so com o
   * hash, e nenhuma rota consegue revela-lo de novo.
   */
  AccessToken: string
  CreatedAt: string
  /**
   * O codigo pessoal de quem escreveu, quando o projeto usa esse modo; **nulo**
   * nos outros.
   *
   * **Vem em toda confirmacao, e nao so na primeira.** A ferramenta guarda no
   * navegador e manda de volta no relato seguinte — e se o navegador foi limpo,
   * ou se o codigo mandado nao existia mais, o que chega aqui e um novo.
   * Devolver sempre e o que faz a tela mostrar o codigo que **de fato** vale.
   */
  ReporterCode: string | null
  /**
   * So no projeto que herda a identidade: a pessoa foi reconhecida pelo cracha
   * (`true`), ou o relato entrou sem identidade (`false`) — sem cracha, ou com um que
   * nao conferiu. **Nulo nos outros modos.** E o que faz a confirmacao dizer se o
   * relato ficou ligado a pessoa ou se o link e a unica volta.
   */
  Identified: boolean | null
}

/** Limite da coluna `text`, declarado em `Report.MaxTextLength`. */
export const MAX_REPORT_TEXT_LENGTH = 5000

/**
 * Quanto cabe no nome de quem relata. Espelho de `Report.MaxReporterNameLength`.
 *
 * Curto de proposito: e um nome, e nao um espaco livre. Sem teto, o campo vira
 * um segundo relato — e num projeto publico identificado ele sai ao lado do
 * texto, onde caberia qualquer coisa que a moderacao teria de ler duas vezes.
 */
export const MAX_REPORTER_NAME_LENGTH = 80

/**
 * Um relato na lista do painel.
 *
 * O `Text` vem inteiro, e nao cortado: quem corta para caber na linha e a tela.
 * Se a API cortasse, ler o resto exigiria uma rota que ainda nao existe.
 */
/**
 * De onde o card veio. Espelho do `CardKindEnum` em C#.
 *
 * **Todo card mora na mesma lista**: o relato chegou de fora, pela ferramenta; o
 * card do time nasceu aqui, e **nunca tem lado de fora** — sem protocolo, sem
 * link, sem etapa publica, sem moderacao.
 */
export type CardKind = 'Report' | 'Team'

/** Teto do titulo do card do time, o mesmo da API. */
export const MAX_CARD_TITLE_LENGTH = 200

/** Teto da descricao do card do time, em Markdown, o mesmo da API. */
export const MAX_CARD_DESCRIPTION_LENGTH = 10000

/** Quantas etiquetas um card leva, o mesmo da API. */
export const MAX_LABELS_PER_CARD = 10

/**
 * A paleta fixa de etiqueta e prioridade, espelho do `CardColorEnum` em C#. Cada
 * cor tem o par certo no tema claro e no escuro (`tokens.css`); um hexadecimal
 * livre ficaria ilegivel num dos dois.
 */
export const CARD_COLORS = [
  'Gray',
  'Blue',
  'Green',
  'Yellow',
  'Orange',
  'Red',
  'Purple',
  'Pink',
] as const
export type CardColor = (typeof CARD_COLORS)[number]

/**
 * O desenho de um tipo de relato, espelho do `ReportTypeIconEnum` em C#.
 *
 * **Lista fixa, como a paleta.** O nome e a cor do tipo sao do time; o desenho sai
 * daqui porque cada um precisa existir, legivel, no card do painel e no botao da
 * ferramenta. Os desenhos moram em `shared/components/ReportTypeGlyph.tsx`.
 */
export const REPORT_TYPE_ICONS = [
  'Bug',
  'Improvement',
  'Question',
  'Idea',
  'Praise',
  'Other',
] as const
export type ReportTypeIcon = (typeof REPORT_TYPE_ICONS)[number]

/**
 * O tipo de um relato, com o nome, a cor e o desenho **de agora**: renomear o tipo
 * muda o que o card mostra, como na prioridade. O nome da epoca fica no evento da
 * entrada.
 */
export interface CardReportTypeViewModel {
  PublicId: string
  Name: string
  Color: CardColor
  Icon: ReportTypeIcon
  /** Falso quando foi desativado: continua no relato, marcado, e nao e mais oferecido. */
  IsActive: boolean
}

/**
 * Uma resposta de quem relatou, com a pergunta **como ela estava no envio** — mudar a
 * pergunta depois nao reescreve o relato.
 */
export interface ReportAnswerViewModel {
  /** A pergunta; **nula** na caixa livre, que vem sempre no fim. */
  Question: string | null
  /** O que a pessoa escreveu. A pergunta pulada nao vem. */
  Answer: string
}

/** Outro card citado por este: o pai da subtarefa, ou o original do duplicado. */
export interface CardParentViewModel {
  PublicId: string
  /** O #42 do card. */
  Number: number
  /** O titulo do card: o do time, senao o de quem relatou, senao o comeco do texto. */
  Headline: string
}

/**
 * Um vinculo visto do card aberto. O banco guarda a direcao em que vale; a tela le e
 * escreve pelo card que esta aberto.
 */
export const CARD_LINK_RELATIONS = [
  'DuplicateOf',
  'DuplicatedBy',
  'Blocks',
  'BlockedBy',
  'RelatesTo',
] as const
export type CardLinkRelation = (typeof CARD_LINK_RELATIONS)[number]

/** O outro card de um vinculo. */
export interface CardLinkCardViewModel {
  PublicId: string
  Kind: CardKind
  Number: number
  Headline: string
  StatePublicId: string | null
  StateName: string | null
  /** Se terminou, pela mesma regra do prazo: e o que solta o bloqueado. */
  Finished: boolean
  ArchivedAt: string | null
}

/** Um vinculo do card, visto dele. */
export interface CardLinkViewModel {
  /** O identificador do vinculo: e o que se manda para desfazer. */
  PublicId: string
  Type: CardLinkRelation
  Card: CardLinkCardViewModel
}

/**
 * Vincular o card aberto a outro do projeto. Um vinculo por par de cards; marcar como
 * duplicado leva o duplicado para o arquivo.
 */
export interface CreateCardLinkRequest {
  Type: CardLinkRelation
  TargetPublicId: string
}

/**
 * Quem esta com o card. **Quem saiu do time continua aqui**, como registro:
 * `InTeam` falso, e a tela o marca ate alguem trocar.
 */
export interface CardAssigneeViewModel {
  UserPublicId: string
  /** Nulo quando a conta da pessoa foi esvaziada. */
  Name: string | null
  AvatarUrl: string | null
  InTeam: boolean
}

/** A prioridade de um card, com o nome e a cor de agora. */
export interface CardPriorityViewModel {
  PublicId: string
  Name: string
  Color: CardColor
  /** Falso quando foi aposentada: continua no card, e nao e mais oferecida. */
  IsActive: boolean
}

/** Uma etiqueta de um card. */
export interface CardLabelViewModel {
  PublicId: string
  Name: string
  Color: CardColor
}

export interface ReportSummaryViewModel {
  PublicId: string
  Kind: CardKind
  /** O numero curto do card no projeto — o #42. Interno: nenhuma rota publica o devolve. */
  Number: number
  /**
   * O titulo do time: o do card do time, ou o que o time reescreveu no relato —
   * nulo no relato que ninguem reescreveu. A tela mostra este, senao
   * `ReporterTitle`, senao o comeco do texto.
   */
  Title: string | null
  /** O titulo que quem relatou escreveu na ferramenta; nunca muda. Nulo no card do time. */
  ReporterTitle: string | null
  /** O protocolo, o mesmo que a pessoa que relatou anotou. Nulo no card do time. */
  TrackingCode: string | null
  /** O tipo, com o nome, a cor e o desenho de agora. Nulo no card do time. */
  Type: CardReportTypeViewModel | null
  /**
   * O relato inteiro em texto. Com perguntas, as respostas juntas, **sem as
   * perguntas** — o card aberto as mostra lado a lado (`Answers`, no detalhe). Nulo no
   * card do time.
   */
  Text: string | null
  /** So o caminho da pagina: a API descarta query e fragmento antes de gravar. */
  Route: string | null
  /** Dominio informado pela pagina hospedeira. Indicio, nunca prova de origem. */
  Origin: string | null
  /** Onde o relato esta na fila; **nulo** quando o projeto nao tinha coluna ativa quando ele chegou. */
  StatePublicId: string | null
  /** O nome da coluna **agora**: renomear a coluna muda o que a lista mostra. */
  StateName: string | null
  /**
   * O passo da jornada em que quem relatou ve este relato, ou nulo quando ele nao
   * aparece em nenhum.
   *
   * **Viaja na lista sem ser desenhado nela**, de proposito: a lista responde "o
   * que ainda nao tratei", e uma segunda etiqueta em toda linha disputaria essa
   * leitura. Quem le e a tela do relato aberto — inclusive na resposta do proprio
   * movimento, que e como ela sabe o que aquele movimento causou la fora sem abrir
   * o detalhe de novo. Abrir de novo **grava um evento de leitura**, e isso mediria
   * cliques do time em vez de leituras. (A releitura com `refresh=true` nao grava; e
   * a do tempo real.)
   */
  PublicStageLabel: string | null
  /**
   * Quem relatou aceita responder duvidas da equipe.
   *
   * **Sao tres estados, e nao dois.** `true` e o sim, `false` e o nao, e **`null`**
   * e o relato que entrou antes de a pergunta existir — a quem ninguem perguntou
   * nada. Mostrar o nulo como "nao aceita" poria na boca da pessoa uma resposta que
   * ela nunca deu.
   *
   * O efeito de `false` e de `null` e o mesmo: sem um sim, nao se abre pedido de
   * informacao. O que muda e o que a tela diz.
   */
  AcceptsQuestions: boolean | null
  /**
   * Quando o ultimo movimento passa a valer para quem relatou, ou **nulo** quando
   * nao ha espera pendente.
   *
   * **Preenchido, a janela de desfazer esta aberta**: o time moveu e o lado de fora
   * ainda nao sabe. Mostrar isto e o que torna a janela util — sem a data na tela,
   * quem moveu por engano nao tem como saber que ainda da tempo.
   *
   * Desfazer e mover de volta. Nao ha acao propria, e nem precisa: o agendamento e
   * reescrito a cada movimento.
   */
  PublicStageDueAt: string | null
  /** Quando o card saiu da tela de Trabalho; nulo enquanto esta nela. */
  ArchivedAt: string | null
  CreatedAt: string
  /** Quem esta com o card; nulo enquanto ninguem assumiu. */
  Assignee: CardAssigneeViewModel | null
  /** Nula e sem prioridade — e como o card nasce. */
  Priority: CardPriorityViewModel | null
  /** Em ordem de nome. */
  Labels: CardLabelViewModel[]
  /** O prazo, so a data (`aaaa-mm-dd`); nulo e sem prazo. */
  DueDate: string | null
  /** Os comentarios do card — os internos e os trocados com quem relatou. Numero da frente do card. */
  CommentCount: number
  /** Os anexos confirmados do card. */
  AttachmentCount: number
  /**
   * Se o relato ja tem um encerramento valendo. E o que diz ao quadro se soltar o
   * card na coluna que encerra pede desfecho e motivo: o ja encerrado so anda.
   */
  Closed: boolean
  /**
   * Se quem relatou ja confirmou o encerramento que vale. O confirmado nao reabre ao sair
   * da coluna que encerra: o quadro e o lote so perguntam "Reabrir?" sem ele.
   */
  ClosureConfirmed: boolean
  /**
   * Se o card ja terminou: o relato encerrado, ou o card na ultima coluna ativa (com
   * duas colunas ou mais). **Quem decide e a API**, pela mesma regra do filtro de
   * vencidos: o prazo do card que terminou nao fica vermelho nem amarelo.
   */
  Finished: boolean
  /** O pai, quando o card e subtarefa — um nivel so: subtarefa nao tem subtarefa. */
  Parent: CardParentViewModel | null
  /** Quantas subtarefas o card tem fora do arquivo. */
  SubtaskCount: number
  /** Delas, quantas terminaram — o progresso do pai (2/5). */
  SubtasksDone: number
  /**
   * Os numeros dos cards que bloqueiam este e ainda nao terminaram. Vazio e card livre.
   * So marca: mover continua livre.
   */
  BlockedBy: number[]
  /** O original, quando o card e duplicado — e esta no arquivo por isso. */
  DuplicateOf: CardParentViewModel | null
  /**
   * Quantos relatos duplicados deste ainda esperam o desfecho: as pessoas a mais que
   * leem o motivo quando ele encerra.
   */
  DuplicateReporters: number
  /** A sprint do card, com a sprint ligada; nula e o backlog. */
  Sprint: CardSprintViewModel | null
  /** A estimativa em pontos, de 0 a 999 com meio ponto; nula e sem estimativa. */
  StoryPoints: number | null
  /**
   * A ultima mudanca gravada no proprio card: um campo, a coluna, o lugar no quadro.
   * Comentario, anexo e etiqueta nao contam. E o "Atualizado" da lista, e uma das ordens dela.
   */
  UpdatedAt: string
  /**
   * "Origem bloqueada": o relato veio de um endereco que o projeto bloqueou, e o time
   * ainda nao decidiu mante-lo. **Quem decide e a API**, pela lista de bloqueados de
   * agora — desbloquear o endereco tira a marca, e manter o card tambem.
   */
  BlockedOrigin: boolean
  /**
   * O que as subtarefas deste card tem a ver com o filtro: a subtarefa nao aparece
   * sozinha na tela de Trabalho, e o pai entra no lugar dela com a marca ("1 subtarefa
   * sua", "na subtarefa"). So na lista e no quadro; nulo, ou ausente, quando nenhuma
   * subtarefa casou.
   */
  SubtaskMatch?: SubtaskMatchViewModel | null
}

/** Por que o pai entrou no filtro pelas subtarefas. */
export interface SubtaskMatchViewModel {
  /** Quantas subtarefas de cada pessoa do filtro de responsavel; vazia sem esse filtro. */
  Assignees: SubtaskAssigneeMatchViewModel[]
  /** A busca achou o termo no titulo ou na descricao de uma subtarefa. */
  Search: boolean
}

/** As subtarefas de uma pessoa do filtro, dentro do pai. */
export interface SubtaskAssigneeMatchViewModel {
  UserPublicId: string
  /** O nome, ou o e-mail de quem nao tem nome. */
  Name: string
  /** E quem esta olhando: a marca diz "sua", e nao o nome. */
  IsMe: boolean
  Count: number
}

/**
 * Quais cards de origem bloqueada um lote alcanca: os escolhidos na lista, ou todos os
 * de um bloqueio — um dos dois. O card que nao esta marcado fica de fora.
 */
export interface BlockedOriginReportsRequest {
  ReportIds?: string[]
  BlockedOriginId?: string
}

/**
 * O apagar de vez pede a confirmacao escrita: a palavra `apagar`, ou o endereco de onde
 * todos os cards vieram. A API confere de novo.
 */
export interface DeleteBlockedOriginReportsRequest extends BlockedOriginReportsRequest {
  Confirmation: string
}

/** O que o lote fez. Espelho de `BlockedOriginReportsResultViewModel`. */
export interface BlockedOriginReportsResultViewModel {
  /** Os cards marcados alcancados (no apagar, sem as subtarefas que foram junto). */
  Affected: number
  /** Dos escolhidos, os que ficaram de fora por nao estarem marcados. */
  Skipped: number
  /** No apagar, as subtarefas que foram com o pai. */
  SubtasksDeleted: number
}

/** A sprint de um card. */
export interface CardSprintViewModel {
  PublicId: string
  Name: string
  State: SprintState
}

/** Onde a sprint esta: planejada, em andamento (a do quadro) ou fechada. */
export type SprintState = 'Planned' | 'Active' | 'Closed'

/**
 * A ordem da lista: `recent`, do mais novo para o mais antigo (a de sempre), ou
 * `board`, a que o time arrumou em cada coluna do quadro. Na ultima coluna ativa,
 * `board` traz so o que entrou nela nos dias que o projeto escolheu no Ciclo.
 */
export type ReportListOrder = 'recent' | 'board' | 'backlog'

/** Um lugar novo para o card na propria coluna do quadro. */
export interface SetCardPositionRequest {
  /** O card que fica logo acima deste, na mesma coluna. **Nulo poe no topo.** */
  AfterPublicId: string | null
}

/** Um par do contexto que veio junto com o relato, sem ninguem digitar. */
export interface ReportContextViewModel {
  /** Nome do dado, em ingles e snake_case: `user_agent`, `viewport_width`. */
  Key: string
  Value: string | null
}

/**
 * O fim do relato, como **o time** o le.
 *
 * E o irmao interno de `PublicClosureViewModel`, e nao o mesmo tipo: a diferenca
 * e uma linha — o nome de quem encerrou — e e justamente ela que nao pode vazar.
 */
export interface ReportClosureViewModel {
  Outcome: PublicOutcome
  Reason: string
  ClosedAt: string
  /** Nulo quando foi o **sistema** que encerrou, ou quando a conta do autor foi esvaziada. */
  ClosedByName: string | null
  /**
   * Quando quem relatou confirmou que resolveu.
   *
   * E a metade da metafora que faltava do lado de dentro: ate aqui o painel so
   * sabia o que o time tinha decidido.
   */
  ConfirmedAt: string | null
  Satisfaction: number | null
  /** Separado da nota nula: recusar opinar nao e ausencia de opiniao. */
  SatisfactionDeclined: boolean
}

/**
 * Uma vez em que quem relatou disse que nao resolveu, como **o time** a le.
 *
 * **E o fechamento reaberto, e nao um comentario**: reabrir nao escreve na
 * conversa, e o motivo mora no proprio fechamento. `PublicId` e o mesmo
 * `ReopenPublicId` dos anexos, e e o que poe cada arquivo junto do motivo.
 */
export interface ReportReopeningViewModel {
  PublicId: string
  /** Como o time tinha encerrado, antes de a pessoa reabrir. */
  Outcome: PublicOutcome
  ClosedAt: string
  ReopenedAt: string
  /** O que ainda esta acontecendo, ou nulo quando o projeto nao pede e ficou em branco. */
  Comment: string | null
}

/**
 * Um relato aberto. O contexto so vem aqui porque e a resposta a uma pergunta que
 * so nasce depois de ler o relato — "em que navegador isso aconteceu?".
 */
/**
 * O pedido de informacao aberto, como **o time** o le.
 */
export interface ReportInfoRequestViewModel {
  /** Quem perguntou. Nulo so quando a conta do autor foi esvaziada. */
  AskedByName: string | null
  AskedAt: string
  /** A partir de quando a pagina publica avisa que vai encerrar. */
  WarnAt: string
  /** Quando encerra como "sem retorno", se ninguem responder. */
  CloseAt: string
}

export interface ReportDetailViewModel extends ReportSummaryViewModel {
  /**
   * As respostas, cada uma com a pergunta como estava no envio, na ordem; a caixa
   * livre no fim, sem pergunta. **Nula** quando o tipo nao tinha pergunta nenhuma no
   * envio — ai o relato e o `Text` —, e no card do time.
   */
  Answers: ReportAnswerViewModel[] | null
  /** A descricao do card do time, em Markdown; nula no relato. */
  Description: string | null
  /** Quem do time criou o card; nulo no relato. */
  CreatedByName: string | null
  /**
   * Da para arquivar este card **agora**: sempre no card do time; no relato, so com
   * a regra do ciclo ligada. Falso no que ja esta arquivado.
   */
  CanArchive: boolean
  /**
   * Arquivar este relato **encerra** junto, e por isso pede desfecho e motivo — o
   * que quem relatou vai ler. Verdadeiro no relato aberto.
   */
  ArchiveCloses: boolean
  /**
   * O fim do relato, ou **nulo** enquanto ele nao acabou.
   *
   * **Vem no detalhe e nao no resumo**, e a diferenca e de custo: a lista carrega
   * dezenas de relatos por pagina e nem mostra isto. Quem precisa e a tela do
   * relato aberto — para mostrar o que foi decidido, e para nao oferecer encerrar
   * o que ja acabou.
   */
  Closure: ReportClosureViewModel | null
  /** O pedido de informacao aberto, ou nulo quando nao ha. */
  InfoRequest: ReportInfoRequestViewModel | null
  /**
   * A proxima mensagem do time para quem relatou abre um pedido de informacao, **agora**:
   * pede resposta e comeca a contar os prazos.
   *
   * **E a conclusao, e nao a configuracao.** Falso pode ser o recurso desligado, o
   * relato ja encerrado, o pedido ja aberto, ou — o caso que importa — quem
   * escreveu nao ter aceitado responder duvidas. A tela diz qual e, lendo o que ja
   * tem em maos.
   */
  CanAskInfo: boolean
  /**
   * O time pode escrever para quem relatou: o projeto conversa com quem relatou, a pessoa
   * aceitou perguntas, e o relato nao esta arquivado.
   *
   * **Falso deixa a conversa so para ler**, e a tela diz o motivo pelo que ja tem em
   * maos: arquivado, recusou perguntas (`AcceptsQuestions` falso), entrou antes da
   * pergunta (nulo), ou o projeto nao conversa. Encerrado continua verdadeiro.
   */
  CanWriteToReporter: boolean
  /**
   * Se este relato ja pode ser lido por quem nao o escreveu.
   *
   * **Viaja no detalhe porque e aqui que o time le o relato.** A decisao se toma
   * na fila de moderacao, mas quem abre um relato para responder precisa saber se
   * esta falando em publico — e descobrir isso depois de escrever e descobrir
   * tarde.
   *
   * Liberado **nao quer dizer visivel**: o projeto tambem precisa estar num nivel
   * publico. Sao duas condicoes, e esta e so uma delas.
   */
  ModerationState: ReportModerationState
  /** Em ordem de chave, decidida pela API. */
  Contexts: ReportContextViewModel[]
  /** As vezes em que quem relatou reabriu, da mais antiga para a mais nova. */
  Reopenings: ReportReopeningViewModel[]
}

/**
 * O encerramento pedido por um botao, e nao por um movimento.
 *
 * Existe mesmo nos projetos que encerram pela ultima coluna: a configuracao diz
 * por qual gesto o painel **oferece** encerrar, e nao tira do time o direito de
 * encerrar um relato que ja esta parado la desde antes de a regra existir.
 */
export interface CloseReportRequest {
  Outcome: PublicOutcome
  Reason: string
}

/**
 * A consulta do acompanhamento, feita pela pagina publica.
 *
 * Os dois campos vao juntos, e a recusa da API e a mesma para qualquer um dos
 * dois errado: quem sonda a rota nao descobre se um protocolo existe.
 */
export interface OpenReportTrackingRequest {
  TrackingCode: string
  /** O que veio no link, e o unico dos dois que abre alguma coisa. */
  Token: string
}

/**
 * O relato como quem o escreveu o ve.
 *
 * **Nao estende `ReportSummaryViewModel`**, e a diferenca e o ponto: este e o
 * unico contrato que chega a alguem fora do time do cliente, e por heranca o
 * campo que o painel ganhar — comentario interno, responsavel — passaria a sair
 * aqui sem ninguem decidir isso.
 *
 * Nao ha campo de situacao interna: estado interno e assunto do painel. Quem
 * relatou ve a jornada publica.
 */
/**
 * Um passo da jornada, como quem relatou o le.
 *
 * **Tudo aqui foi escrito para quem esta de fora.** Nao ha identificador, nao ha
 * posicao e nao ha nenhuma das marcas de configuracao (terminal, permite retorno,
 * aguarda o relator), porque nenhuma delas significa alguma coisa para quem so
 * quer saber do proprio problema. `ReplyReceived` e um fato do relato, e nao uma marca.
 */
export interface PublicStageViewModel {
  Label: string
  Description: string
  NextStep: string | null
  /**
   * Quando o relato chegou a este passo, ou **nulo** se nunca chegou.
   *
   * Vem dos **eventos**, e nao da posicao: um relato pode pular etapas, e marcar
   * como percorrido tudo que esta antes contaria uma historia que nao aconteceu.
   */
  ReachedAt: string | null
  IsCurrent: boolean
  /**
   * O passo atual espera uma resposta de quem relatou, e ela ja respondeu depois de chegar
   * nele: a pagina diz que a resposta chegou, em vez de "esperando voce", ate o time mover
   * o card.
   */
  ReplyReceived: boolean
}

/**
 * O fim do relato, como quem o escreveu o le.
 *
 * **Tres campos, e nenhum diz quem encerrou.** O nome de quem mexeu e pergunta
 * interna; quem esta de fora quer saber o que aconteceu com o problema dele.
 */
export interface PublicClosureViewModel {
  Outcome: PublicOutcome
  /** Por que acabou, como o time escreveu. **Nunca vazio**: a API recusa antes. */
  Reason: string
  ClosedAt: string
  /** Quando quem relatou confirmou que resolveu, ou nulo enquanto nao respondeu. */
  ConfirmedAt: string | null
  /**
   * A nota de 1 a 5, ou nula.
   *
   * **Nula nao quer dizer insatisfacao**: pode ser que nao tenha respondido, e
   * pode ser que tenha recusado — e a recusa esta no campo ao lado, fora da escala
   * de proposito.
   */
  Satisfaction: number | null
  SatisfactionDeclined: boolean
  Actions: PublicClosureActionsViewModel
}

/**
 * O que quem relatou pode fazer neste relato encerrado.
 *
 * **Nao e a configuracao do projeto.** Cada campo ja e o cruzamento da regra com o
 * estado deste relato — "permite reabrir" ligado num relato ja confirmado chega
 * aqui como `CanReopen` falso, e a pagina nao precisa saber por que. Mandar as
 * regras cruas entregaria a quem esta de fora como o cliente organiza o trabalho.
 *
 * **A pagina nao e a trava**: tudo isto e conferido de novo quando a acao chega.
 * Esconder o botao evita o clique inutil, e nao o pedido malicioso.
 */
export interface PublicClosureActionsViewModel {
  CanConfirm: boolean
  /** Falso quando o projeto nao permite, e falso depois de confirmar. */
  CanReopen: boolean
  AsksSatisfaction: boolean
  SatisfactionStyle: SatisfactionStyle
  /** Mesmo exigindo, "prefiro nao responder" continua existindo — fora da escala. */
  SatisfactionRequired: boolean
  ReopenRequiresComment: boolean
}

/**
 * As credenciais do retorno sobre o encerramento: uma so, a mesma que abriu a pagina.
 * O token do link, a chave com o codigo pessoal, ou a chave com o cracha do site.
 */
export type ReporterFeedbackCredential =
  | { Token: string }
  | { Key: string; ReporterCode: string }
  | { Key: string; IdentityToken: string }

/**
 * A resposta de quem relatou: resolveu.
 *
 * Vale por qualquer porta que abriu o relato: o retorno sobre o encerramento e de
 * quem relatou, e prender a nota ao link fazia o relato terminar sem resposta para
 * quem volta pela lista pessoal, como responder. Anexar continua so pelo link.
 */
export type ConfirmReportRequest = ReporterFeedbackCredential & {
  TrackingCode: string
  /** A nota de 1 a 5, ou nula quando nao houve resposta. */
  Satisfaction: number | null
  /** **Nao e a nota zero, e nao e a sexta estrela.** Fica fora da escala. */
  SatisfactionDeclined: boolean
}

/**
 * A resposta de quem relatou: nao resolveu.
 *
 * **Nao leva nota**, e isso e decisao: quem reabre esta dizendo que o trabalho nao
 * acabou, e avaliar servico inacabado mede outra coisa.
 */
export type ReopenReportRequest = ReporterFeedbackCredential & {
  TrackingCode: string
  /** Por que esta voltando. Obrigatorio quando o projeto pede. */
  Comment: string | null
}

/** Limite do comentario de reabertura, em `ReportClosure.MaxReopenCommentLength`. */
export const MAX_REOPEN_COMMENT_LENGTH = 1000

/** A escala da nota, declarada em `ReportClosure.MinSatisfaction`/`MaxSatisfaction`. */
export const SATISFACTION_SCALE = [1, 2, 3, 4, 5] as const

/**
 * Uma fala da conversa, como quem relatou a le.
 *
 * **Uma lista so, com os dois lados.** Separar a resposta dela em outra lista
 * obrigaria a tela a costurar duas em ordem — e a ordem e o que faz um dialogo ser
 * lido como dialogo.
 *
 * **Nao ha nome de ninguem.** Para quem esta de fora, o que importa e se a fala e
 * dela ou da equipe.
 */
export interface PublicMessageViewModel {
  PublicId: string
  /** A fala e de quem relatou. Falso e a equipe. */
  FromReporter: boolean
  Body: string
  CreatedAt: string
}

/**
 * O pedido de informacao aberto, como quem relatou o le.
 *
 * **A tela precisa deixar claro de quem e a vez.** Um relato parado esperando a
 * pessoa e indistinguivel, sem isto, de um relato parado esperando a equipe — e
 * quem acha que a bola esta com o outro lado nao responde.
 */
export interface PublicInfoRequestViewModel {
  AskedAt: string
  /** Quando encerra como "sem retorno". **Encerrado assim continua reabrivel.** */
  CloseAt: string
  /** O primeiro prazo passou, e falta pouco. E estado de tela, e nao um envio. */
  IsWarning: boolean
}

/**
 * Uma vez em que quem relatou reabriu, como ela mesma a le: so o que disse, e
 * quando. `PublicId` e o mesmo `ReopenPublicId` dos anexos.
 */
export interface PublicReopeningViewModel {
  PublicId: string
  ReopenedAt: string
  /** O que ela escreveu ao reabrir, ou nulo quando deixou em branco. */
  Comment: string | null
}

export interface PublicReportViewModel {
  TrackingCode: string
  /**
   * O nome do tipo que ela escolheu, como o projeto o chama agora. So o nome: a cor e
   * o desenho sao do painel e da ferramenta.
   */
  TypeName: string
  /**
   * O titulo que ela escreveu, ou nulo quando nao respondeu. **Nunca o do time**: o
   * titulo reescrito no painel e interno.
   */
  Title: string | null
  /** O que ela escreveu, inteiro. Com perguntas, as respostas juntas, sem as perguntas. */
  Text: string
  /**
   * As respostas dela, cada uma com a pergunta como estava no envio; a caixa livre no
   * fim, sem pergunta. **Nula** quando o tipo nao tinha pergunta nenhuma — ai o relato
   * e o `Text`.
   */
  Answers: ReportAnswerViewModel[] | null
  CreatedAt: string
  /**
   * A jornada do projeto, na ordem. **Vazia** quando o projeto nao tem jornada
   * nenhuma — e a pagina diz isso em vez de prometer.
   */
  Journey: PublicStageViewModel[]
  /**
   * O fim do relato, ou **nulo** enquanto ele nao acabou.
   *
   * **E campo proprio, e nao um passo da jornada.** A jornada conta por onde o
   * relato andou; o fechamento conta o que foi decidido, e traz o texto que
   * explica. Um relato pode estar na etapa terminal sem ter sido encerrado.
   *
   * Nulo tambem no relato reaberto: a linha antiga continua guardada, mas nao e
   * mais o fim de nada.
   */
  Closure: PublicClosureViewModel | null
  /** O que a equipe escreveu e o que ela respondeu, em ordem. Vazia quando ninguem escreveu. */
  Conversation: PublicMessageViewModel[]
  /** O pedido aberto, ou **nulo** quando a bola nao esta com ela. */
  InfoRequest: PublicInfoRequestViewModel | null
  /**
   * Ela pode escrever agora.
   *
   * **So enquanto ha pedido aberto**, e isso e decisao: canal livre viraria uma
   * caixa de entrada sem dono e sem moderacao.
   */
  CanReply: boolean
  /**
   * As vezes em que ela reabriu, da mais antiga para a mais nova. Sem isto o motivo
   * sumia da pagina junto com o fechamento reaberto.
   */
  Reopenings: PublicReopeningViewModel[]
  /**
   * A frase do topo da pagina, escrita pelo projeto, com as variaveis como foram
   * escritas: a pagina troca com `renderWidgetText`.
   */
  TrackingIntro: string
  /** A primeira palavra do nome que ela deu, ou nulo quando nao deu. */
  ReporterFirstName: string | null
  /** O nome do projeto, so quando a frase usa `{{projeto}}`: e nome interno. */
  ProjectName: string | null
}

/** A resposta de quem relatou. Leva as mesmas credenciais da consulta. */
/**
 * A resposta de quem relatou a mensagem do time. Vai pela porta por onde a pagina entrou:
 * o token do link, a chave com o codigo pessoal, ou a chave com o cracha.
 */
export type ReplyToReportRequest = ReporterFeedbackCredential & {
  TrackingCode: string
  Body: string
}

/**
 * Quantos relatos ha em cada coluna da fila.
 *
 * Vem uma linha por coluna do projeto, **inclusive as vazias** — a coluna com zero
 * precisa aparecer no filtro, senao ela some da tela no dia em que o ultimo relato
 * dela e movido.
 *
 * A linha com `StatePublicId` nulo sao os que ainda nao tem lugar na fila, e ela
 * so vem quando existe algum.
 */
export interface ReportStateCountViewModel {
  StatePublicId: string | null
  StateName: string | null
  /** Falso quando a coluna foi aposentada. Sempre verdadeiro na linha sem coluna. */
  IsActive: boolean
  /**
   * Mover um relato para esta coluna **encerra** o relato, e por isso a tela pede
   * desfecho e motivo antes de mandar.
   *
   * **Vem da API, e nao e derivado aqui.** Derivar pela ordem da lista obrigaria a
   * tela a repetir a regra de qual coluna encerra — e as duas copias divergiriam no
   * dia em que a regra virar configuracao do projeto. Pior: a lista traz as
   * aposentadas junto, e a ultima delas nao encerra nada.
   *
   * Verdadeiro em **uma** linha, no maximo.
   */
  ClosesReport: boolean
  Total: number
}

/** O valor que a rota aceita no lugar de um identificador, para pedir os sem coluna. */
export const WITHOUT_STATE_FILTER = 'none'

/**
 * Para onde o relato vai na fila — e, quando a coluna encerra, o que ele virou.
 *
 * **Os dois campos andam juntos com `ClosesReport`.** A API os exige na coluna que
 * encerra e os **recusa** fora dela: mandar um desfecho num movimento que nao
 * encerra gravaria um fim que o relato nao teve, e quem mandou continuaria achando
 * que encerrou.
 */
export interface MoveReportRequest {
  StatePublicId: string
  /** Qual dos quatro finais foi este. Ausente fora da coluna que encerra. */
  Outcome?: PublicOutcome
  /**
   * Por que acabou. E este texto que quem relatou le na pagina de acompanhamento —
   * nao ha encerramento sem ele.
   */
  Reason?: string
  /**
   * O card que fica logo acima deste na coluna de destino, quando ele foi solto num
   * lugar do quadro. **Ausente ou nulo poe no topo** — e e onde o card chega pelo
   * seletor de coluna.
   */
  AfterPublicId?: string | null
}

/** Limite da coluna `reason`, declarado em `ReportClosure.MaxReasonLength`. */
export const MAX_CLOSURE_REASON_LENGTH = 2000

/**
 * Um comentario que fica entre o time.
 *
 * E um tipo separado do publico, e nao o mesmo com um campo dizendo qual e qual:
 * uma lista so devolveria o interno para qualquer lugar que esquecesse de
 * filtrar, e esquecer nao da erro nenhum.
 */
export interface InternalCommentViewModel {
  PublicId: string
  AuthorName: string
  Body: string
  CreatedAt: string
  /** Quando foi corrigido pela ultima vez; nulo se nunca foi. A tela marca "editado". */
  EditedAt: string | null
  /** Quem le escreveu este comentario: so ela corrige e apaga. */
  IsYours: boolean
  /** A foto de quem escreveu (a da conta Google). Nula sem foto. */
  AuthorAvatarUrl?: string | null
  /** A mensagem que este comentario responde, como a citacao de um chat. */
  ReplyTo?: CommentReplyViewModel | null
}

/**
 * A mensagem citada numa resposta: quem escreveu e o que disse. `PublicId` e `Body` nulos
 * quando a original foi apagada, e a tela diz que ela saiu.
 */
export interface CommentReplyViewModel {
  PublicId: string | null
  AuthorName: string | null
  FromReporter: boolean
  Body: string | null
  /** A original e de quem le: a tela diz "Você" no lugar do nome. */
  IsYours?: boolean
}

/** Um comentario escrito para quem relatou — ou por ele, respondendo. Ele le na pagina de acompanhamento. */
export interface PublicCommentViewModel {
  PublicId: string
  /**
   * A fala e de **quem relatou**, respondendo a equipe.
   *
   * **Campo proprio, e nao "nome vazio".** Nome nulo tambem acontece quando a conta
   * do autor interno foi esvaziada, e os dois casos sao opostos.
   */
  FromReporter: boolean
  AuthorName: string | null
  Body: string
  CreatedAt: string
  /** Quem le escreveu esta fala, do lado de dentro. */
  IsYours?: boolean
  /** A foto de quem escreveu, do lado de dentro. Nula sem foto e para quem relatou. */
  AuthorAvatarUrl?: string | null
  /** A mensagem que esta fala responde, como a citacao de um chat. So o painel mostra. */
  ReplyTo?: CommentReplyViewModel | null
}

/**
 * Os comentarios de um relato, em **duas listas separadas**, do mais antigo para o mais
 * novo. Pedidos com limite, trazem so os mais recentes, e as marcas dizem se ha anteriores.
 */
export interface ReportCommentsViewModel {
  Internal: InternalCommentViewModel[]
  Public: PublicCommentViewModel[]
  HasOlderInternal?: boolean
  HasOlderPublic?: boolean
}

/** Os comentarios entre o time anteriores a uma mensagem: o chat do card subindo. */
export interface InternalCommentsPageViewModel {
  Items: InternalCommentViewModel[]
  HasOlder: boolean
}

/** Os comentarios para quem relatou anteriores a uma mensagem: o chat do card subindo. */
export interface PublicCommentsPageViewModel {
  Items: PublicCommentViewModel[]
  HasOlder: boolean
}

export interface CreateCommentRequest {
  Body: string
  /** A mensagem da mesma conversa que este comentario responde. Ausente, nao responde nenhuma. */
  ReplyToPublicId?: string | null
}

/** O texto novo de um comentario interno, corrigido por quem o escreveu. */
export interface EditCommentRequest {
  Body: string
}

/** Limite dos dois textos. Separados na API de proposito, iguais hoje. */
export const MAX_COMMENT_LENGTH = 5000

/**
 * O que aconteceu, nos nomes do `EventTypeEnum` em C#.
 *
 * **Os dois ultimos sao os da jornada publica**, e eles chegam ao painel pela
 * mesma rota de historico. Ficaram de fora desta lista quando nasceram, e o
 * efeito nao foi erro nenhum: `descrever` cai no proprio valor quando nao
 * conhece o tipo, entao a linha do tempo mostrava `ReportPublicStageChanged` em
 * tela, em ingles e no meio das frases em portugues. A lista completa e o que faz
 * `Record<ReportEventType, string>` cobrar a frase de cada um.
 */
export const REPORT_EVENT_TYPES = [
  'ReportCreated',
  'ReportViewed',
  'ReportStateChanged',
  'ReportInternalCommented',
  'ReportPublicCommented',
  'ReportPublicStageChanged',
  'ReportPublicStageUnmapped',
  'ReportClosed',
  'ReportConfirmed',
  'ReportReopened',
  'ReportInfoRequested',
  'ReportReplied',
  'ReportClosureCancelled',
  'ReportPublished',
  'ReportModerationRejected',
  'TeamCardCreated',
  'TeamCardEdited',
  'CardArchived',
  'CardUnarchived',
  'CardTitleChanged',
  'CardAssigneeChanged',
  'CardPriorityChanged',
  'CardLabelsChanged',
  'CardDueDateChanged',
  'CardLinked',
  'CardUnlinked',
  'CardSprintChanged',
  'CardPointsChanged',
] as const

/**
 * A lista e um **array**, e o tipo sai dele — e nao o contrario.
 *
 * Uma uniao de literais some na compilacao, e o que some nao da para conferir
 * contra o C# em teste nenhum: foi exatamente assim que dois tipos ficaram de
 * fora sem ninguem perceber. Do array, o tipo continua saindo de graca e a lista
 * continua existindo em tempo de execucao para `eventTypes.test.ts` comparar.
 */
export type ReportEventType = (typeof REPORT_EVENT_TYPES)[number]

/**
 * De onde partiu, nos nomes do `EventSourceEnum` em C# — array, como os tipos, para
 * `eventSources.test.ts` conferir contra o C#. No historico e o que separa a leitura de
 * quem relatou (`PublicPage`) da do time (`Panel`), que tem o mesmo tipo.
 */
export const REPORT_EVENT_SOURCES = ['Widget', 'Panel', 'Api', 'PublicPage', 'System'] as const

export type ReportEventSource = (typeof REPORT_EVENT_SOURCES)[number]

/**
 * Uma linha do historico.
 *
 * Os nomes das colunas sao **os que valiam na epoca**, guardados no evento —
 * buscar o nome atual faria uma coluna renomeada reescrever o passado.
 */
export interface ReportHistoryEntryViewModel {
  PublicId: string
  Type: ReportEventType
  /** De onde partiu: separa a leitura de quem relatou da do time. */
  Source: ReportEventSource
  AuthorName: string | null
  FromStateName: string | null
  ToStateName: string | null
  OccurredAt: string
  /**
   * O valor de antes, nos campos do card: o nome da prioridade (o da epoca), o nome
   * de quem estava com o card (o de agora) ou o prazo (`aaaa-mm-dd`).
   */
  From: string | null
  /** O valor de depois, do mesmo jeito. Nulo quando ficou sem. */
  To: string | null
  /** As etiquetas que entraram, com o nome da epoca. */
  Added: string[]
  /** As etiquetas que sairam. */
  Removed: string[]
  /** Na mudanca de titulo: verdadeiro quando o time voltou ao de quem relatou. */
  TitleRestored: boolean | null
}

/**
 * Um pedaco do historico, do mais novo para o mais antigo. O card abre o historico
 * fechado e, ao abrir, le os mais recentes; o "Mostrar mais" traz os de antes.
 */
export interface ReportHistoryPageViewModel {
  /** Do mais novo para o mais antigo. */
  Items: ReportHistoryEntryViewModel[]
  HasOlder: boolean
  /** Quantos eventos o historico tem ao todo, com as mesmas regras de leitura. */
  Total: number
  /** Quantas voltas de quem relatou ficaram de fora (zero quando ja vem no pedaco). */
  ReporterReturns: number
  /** A primeira visita de quem relatou ao acompanhamento; as outras sao voltas. */
  FirstReporterVisit: string | null
}

/**
 * Se o relato ja pode ser lido por quem nao o escreveu.
 *
 * Espelho do `ReportModerationStateEnum` em C#. **Todo relato nasce
 * `Pending`**, inclusive em projeto privado — e e isso que faz marcar o projeto
 * como publico depois nao publicar o historico inteiro de uma vez.
 */
export type ReportModerationState = 'Pending' | 'Approved' | 'Rejected'

/**
 * O que a varredura reconhece dentro do texto de um relato.
 *
 * Espelho do `SensitiveDataKindEnum` em C#. **Nenhum destes bloqueia nada**: a
 * varredura sinaliza e para por ai, porque falso positivo nao pode decidir.
 */
export type SensitiveDataKind = 'Cpf' | 'Cnpj' | 'CreditCard' | 'Email' | 'Phone' | 'Token'

/** Um trecho que a varredura reconheceu. E um aviso, e nao um veredito. */
export interface SensitiveFindingViewModel {
  Kind: SensitiveDataKind
  /** Onde comeca no texto, em caracteres — e o que permite marcar o trecho. */
  Start: number
  Length: number
  /** O trecho **mascarado**: a etiqueta viaja mais do que o relato. */
  Sample: string
}

/** Um relato na fila de moderacao, como o time o le antes de decidir. */
export interface ModerationItemViewModel {
  PublicId: string
  TrackingCode: string
  /** O tipo, com o nome, a cor e o desenho de agora. Nunca nulo: so relato passa por aqui. */
  Type: CardReportTypeViewModel
  /**
   * Inteiro: quem decide publicar precisa ler o que vai publicar. Com perguntas, as
   * respostas juntas — e e nele que a varredura procura.
   */
  Text: string
  /** Aparece aqui mesmo quando a pessoa **nao** quis assinar. */
  ReporterName: string | null
  ReporterNameIsPublic: boolean
  State: ReportModerationState
  ModeratedAt: string | null
  ModeratedByName: string | null
  CreatedAt: string
  /** Vazio na esmagadora maioria. Calculado na leitura, e nao guardado. */
  Findings: SensitiveFindingViewModel[]
  /**
   * A varredura parou no teto e ha mais trechos do que os que vieram.
   *
   * **Sem isto, doze pareceria "todos"** — e quem le decidiria achando que viu
   * a lista inteira.
   */
  FindingsTruncated: boolean
  /**
   * A etapa publica em que o relato esta agora, como a lista publica a mostraria; nula
   * sem etapa. E o que deixa a previa "na lista publica vai aparecer assim" nao adivinhar.
   */
  PublicStageLabel?: string | null
}

/** Quantos relatos ha em cada aba da moderacao. */
export interface ModerationCountsViewModel {
  Pending: number
  Approved: number
  Rejected: number
}

/** A fila de moderacao de um projeto: uma pagina de uma aba. */
export interface ModerationQueueViewModel {
  /**
   * Em `Pending`, do mais antigo para o mais novo: fila lida ao contrario nunca esvazia o
   * comeco. Nas abas decididas, da decisao mais recente para a mais antiga.
   */
  Items: ModerationItemViewModel[]
  /** Quantos esperam decisao, **independente do recorte pedido e dos filtros**. */
  PendingTotal: number
  /** As tres abas numa consulta so; com filtro, quantos passam nele. */
  Counts: ModerationCountsViewModel
  /** O `after` da proxima pagina, opaco; nulo quando acabou. */
  NextCursor: string | null
  HasMore: boolean
}

/** Quantos a fila traz de uma vez sem pedir. Espelho de `Report.ModerationPageSize`. */
export const MODERATION_PAGE_SIZE = 25

/** O maximo que se pede da fila de uma vez. Espelho de `Report.MaxModerationPageSize`. */
export const MAX_MODERATION_PAGE_SIZE = 50

/**
 * Quantos liberados a lista publica mostra. Espelho de `Report.MaxPublishedListed`: a
 * moderacao avisa que o liberado mais antigo que isso sai da vitrine.
 */
export const MAX_PUBLISHED_LISTED = 20

/** A decisao que o painel manda. `Pending` nao e aceito. */
export interface ModerateReportRequest {
  Decision: Exclude<ReportModerationState, 'Pending'>
  /**
   * O estado em que a tela viu o relato. Se ele ja nao esta assim — outra pessoa decidiu
   * no meio —, a API responde 409 e nada muda.
   */
  From?: ReportModerationState
}

/**
 * Um relato ja liberado, como qualquer pessoa o le.
 *
 * **Nao ha protocolo nem identificador aqui.** O protocolo e curto, falado em
 * voz alta, e e metade da credencial de quem relatou.
 */
export interface PublishedReportViewModel {
  /** O nome do tipo, como o projeto o chama agora. */
  TypeName: string
  Text: string
  StageLabel: string | null
  IsClosed: boolean
  /** So com o projeto em publico identificado **e** o relato assinado. */
  ReporterName: string | null
  PublishedAt: string
}

/** A lista publica de um projeto. Projeto privado responde vazio, e nao uma recusa. */
export interface PublishedReportsViewModel {
  Reports: PublishedReportViewModel[]
  HasMore: boolean
}

/** Um relato na lista pessoal de quem o escreveu. */
export interface ReporterCodeReportViewModel {
  TrackingCode: string
  /** O nome do tipo que ela escolheu, como o projeto o chama agora. */
  TypeName: string
  /** O titulo que ela escreveu, ou nulo quando nao respondeu. Nunca o do time. */
  Title: string | null
  /** O comeco do texto, para distinguir um relato do outro sem abrir. */
  Excerpt: string
  /** Em que passo da jornada ele esta. Nulo quando o projeto nao tem jornada. */
  StageLabel: string | null
  IsClosed: boolean
  CreatedAt: string
}

/**
 * A resposta da consulta por codigo pessoal.
 *
 * **Codigo que nao existe devolve lista vazia, e nao uma recusa.** Qualquer
 * diferenca entre "nao existe" e "existe e esta vazio" transformaria a consulta
 * num oraculo, e tentar codigos ate a resposta mudar e como se enumera.
 */
export interface ReporterCodeReportsViewModel {
  Reports: ReporterCodeReportViewModel[]

  /**
   * Ha relato alem dos que vieram.
   *
   * **E um sim ou nao, e nunca um total.** A rota e publica e nao pede
   * credencial: dizer quantos entregaria a quem sonda o tamanho da lista de outra
   * pessoa. O aviso basta para quem le saber que a lista nao e tudo.
   */
  HasMore: boolean
}

/** A consulta da lista pessoal. */
export interface ReporterCodeLookupRequest {
  Key: string
  Code: string
}

/**
 * A leitura de um relato pelo codigo, em vez do link.
 *
 * O codigo prova que o relato e dela; o link e que da poder sobre ele. As acoes
 * chegam desligadas: confirmar, reabrir e responder so aceitam o token, e a API
 * ignora `TrackingCodeCanAct` ate elas aceitarem o codigo.
 */
export interface OpenByReporterCodeRequest {
  Key: string
  Code: string
  TrackingCode: string
}

/**
 * A consulta da lista pessoal pela identidade do site, no lugar do codigo.
 *
 * O cracha diz quem e a pessoa, e a resposta e a mesma da consulta pelo codigo —
 * inclusive o vazio para o cracha que nao confere e para o projeto fora do modo.
 */
export interface IdentityLookupRequest {
  Key: string
  IdentityToken: string
}

/**
 * A leitura de um relato pela identidade do site. Le, e nao age, como pelo codigo: o
 * link continua sendo o que da poder sobre o relato.
 */
export interface OpenByIdentityRequest {
  Key: string
  IdentityToken: string
  TrackingCode: string
}

/**
 * A inscricao para acompanhar um relato ao vivo (o hub `/realtime/tracking`).
 *
 * Leva a mesma credencial que abriu o relato, e so uma: o token do link, a chave com o
 * codigo pessoal, ou a chave com o cracha do site. E a unica coisa que a tela manda;
 * depois ela so recebe o relato atualizado. Nao grava visualizacao: abrir ja gravou.
 */
export interface WatchReportTrackingRequest {
  TrackingCode: string
  Token?: string
  Key?: string
  ReporterCode?: string
  IdentityToken?: string
}

/** O card que o time cria, sem relator. */
export interface CreateTeamCardRequest {
  Title: string
  /** Markdown. Vazia, o card nasce sem descricao. */
  Description: string | null
  /** Ausente, o primeiro estado ativo do projeto. Na subtarefa, nao vai: ela nasce no primeiro. */
  StatePublicId: string | null
  /** O card de que este e subtarefa. Ausente, o card nao e subtarefa. */
  ParentPublicId?: string
  /** A sprint em que nasce — o "Criar" de uma coluna do quadro, com sprint ligada. Ausente, o backlog. */
  SprintPublicId?: string
  /**
   * Quem fica com o card desde que nasce: so quem esta no time do projeto. O registro e o
   * de escolher pelo campo — o evento no historico e o aviso no sino da pessoa, se nao
   * for quem cria. Ausente, sem responsavel. A subtarefa nao leva (a API recusa).
   */
  AssigneeUserPublicId?: string
  /**
   * A prioridade com que nasce: uma ativa do projeto, com o evento de prioridade no
   * historico. Ausente, sem prioridade. A subtarefa nao leva (a API recusa).
   */
  PriorityPublicId?: string
}

/** Por o card numa sprint (nulo e o backlog), e no lugar da lista: abaixo de um card, no topo ou no fim. */
export interface SetCardSprintRequest {
  SprintPublicId: string | null
  AfterPublicId?: string | null
  Top?: boolean
}

/** A estimativa do card: de 0 a 999, de meio em meio ponto. Nulo tira. */
export interface SetCardPointsRequest {
  Points: number | null
}

/** O titulo e a descricao de um card do time, gravados inteiros. */
export interface EditTeamCardRequest {
  Title: string
  Description: string | null
  /**
   * O titulo e a descricao de onde a edicao partiu. Se o card ja nao tem esse texto —
   * outra pessoa salvou no meio —, a API recusa com 409, em vez de apagar o que ela
   * escreveu. Sem ele, grava como sempre.
   */
  Base?: { Title: string; Description: string | null }
}

/**
 * Arquivar ou desarquivar. O desfecho e o motivo so ao arquivar um relato aberto
 * (`ArchiveCloses`): e o que quem relatou vai ler.
 */
export interface ArchiveCardRequest {
  Archived: boolean
  Outcome?: PublicOutcome
  Reason?: string
}

/** O titulo do time num relato. Vazio, ou nulo, volta ao de quem relatou. */
export interface SetCardTitleRequest {
  Title: string | null
}

/** Quem do time fica com o card; nulo tira o responsavel. */
export interface SetCardAssigneeRequest {
  UserPublicId: string | null
}

/** A prioridade do card; nula e sem prioridade. */
export interface SetCardPriorityRequest {
  PriorityPublicId: string | null
}

/** O conjunto inteiro de etiquetas do card; a lista vazia tira todas. */
export interface SetCardLabelsRequest {
  LabelPublicIds: string[]
}

/** O prazo (`aaaa-mm-dd`); nulo tira. */
export interface SetCardDueDateRequest {
  DueDate: string | null
}
