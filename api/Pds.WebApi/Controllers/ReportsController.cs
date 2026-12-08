using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Pds.Domain.Dtos;
using Pds.Domain.Enums;
using Pds.Domain.Interfaces.ServiceInterfaces;
using Pds.Domain.ViewModels;
using Pds.Shared.Models;
using Pds.WebApi.Authorization;

namespace Pds.WebApi.Controllers;

/// <summary>
/// Os cards de um projeto, para o time que usa o painel: os relatos que chegaram
/// e os cards que o proprio time criou. A rota se chama <c>reports</c> porque o
/// relato veio primeiro; todo card mora nela.
///
/// **É o outro lado do `/public/reports`.** Lá o relato entra sem que ninguém
/// esteja identificado, porque quem escreve é um visitante anônimo do site do
/// cliente; aqui ele só sai para quem é dono dele. São as duas pontas da mesma
/// tabela, com exigências opostas de propósito.
/// </summary>
[Authorize]
[RequireAccount]
[RequireProjectRole(ProjectRoleEnum.Member)]
[Route("projects/{publicId:guid}/reports")]
[Produces("application/json")]
[Tags(SwaggerTags.Reports)]
public class ReportsController : BaseController
{
    private readonly IReportService _reportService;

    public ReportsController(IReportService reportService)
    {
        _reportService = reportService;
    }

    /// <summary>Lista os relatos do projeto, do mais novo para o mais antigo — ou na ordem escolhida (`sort`).</summary>
    /// <remarks>
    /// **O texto vem inteiro.** Cortar aqui exigiria uma segunda rota só para ler o
    /// resto, e enquanto ela não existisse o time leria pela metade o que a pessoa
    /// escreveu. Quem limita o tamanho da resposta é a página; quem corta para
    /// caber na linha é a tela.
    ///
    /// O `Total` do envelope é o número de relatos do projeto, e não o desta
    /// página: é ele que diz se ainda há o que carregar.
    ///
    /// Página e tamanho fora da faixa são **corrigidos**, não recusados — pedir a
    /// página zero é engano de quem chama, e não motivo para a tela ficar sem
    /// lista. O tamanho padrão é 50, e o máximo é 100.
    ///
    /// Lista vazia não é erro: é um projeto que ainda não recebeu nada.
    ///
    /// **O filtro por coluna da fila** vai em `state`: ausente traz tudo, um
    /// identificador de estado traz só aquela coluna, e a palavra `none` traz os
    /// que ainda não têm lugar na fila. O `Total` acompanha o filtro — filtrando,
    /// ele é o número daquela coluna, e não o do projeto.
    ///
    /// Identificador que não existe no projeto é **recusado**, e não vira lista
    /// vazia: lista vazia responderia "não há relatos ali" a uma pergunta sobre uma
    /// coluna que não existe, e o erro de digitação passaria despercebido.
    ///
    /// Vêm os relatos e os cards do time, cada um com `Kind` e o número (`Number`).
    /// **O arquivado não vem**: `archived=true` troca a lista pelos arquivados — os
    /// dois nunca juntos.
    ///
    /// **`order=board` é a ordem do quadro**: a que o time arrumou na coluna, de cima
    /// para baixo. Na **última coluna ativa**, ela traz só o que entrou ali nos dias
    /// que o projeto escolheu em Colunas (de fábrica 14; zero traz todos) — o `Total`
    /// acompanha, e o resto continua na lista. Sem `order`, ou com `recent`, a lista
    /// de sempre: do mais recente para o mais antigo.
    ///
    /// **`after` é o "Mostrar mais" do quadro**: os que vêm logo depois daquele card
    /// na coluna, e não a página seguinte — o card que sai de cima, ou chega ao topo,
    /// muda as páginas, e a seguinte pularia um card ou repetiria outro.
    ///
    /// Cada card traz os números da frente do quadro: `CommentCount`,
    /// `AttachmentCount`, `Closed` (se o relato já tem encerramento valendo) e
    /// `Finished` (se o card já terminou: encerrado, ou na última coluna ativa).
    ///
    /// **Os filtros da tela de Trabalho** valem aqui e na contagem das colunas, iguais:
    /// `assignee` (`me`, `none` ou o identificador de alguém do time), `label`,
    /// `priority` (o identificador ou `none`), `type` (o identificador de um tipo de
    /// relato ou `team`), `due=overdue` com `today` (o dia de quem olha) e `q`, a busca — no
    /// título, no texto, na descrição, no número (`42` ou `#42`) e no protocolo, sem
    /// diferenciar maiúscula nem acento. Repetir um filtro soma (a etiqueta A **ou** a
    /// B); filtros diferentes se cruzam (da Ana **e** vencido). O identificador que não
    /// é do projeto é recusado, como o de coluna. Vencido é o card com prazo antes de
    /// `today` que ainda não terminou.
    ///
    /// Também valem `open=true` (o "Em aberto": só o que não terminou — sai o relato
    /// encerrado e o card na última coluna, pela regra do vencido) e `column`, as
    /// colunas do filtro da lista: o identificador ou `none`, repetível. **`column` não
    /// é `state`**: `state` continua sendo o recorte de uma coluna só, o do quadro; a
    /// coluna que sumiu do projeto, em `column`, não casa com card nenhum — como a
    /// etiqueta apagada. E `origin=blocked`: só os relatos marcados com a origem
    /// bloqueada — vieram de um endereço que o projeto bloqueou, e o time ainda não
    /// decidiu manter. Todo card da resposta diz isso em `BlockedOrigin`.
    ///
    /// **A subtarefa não vem** — nem na lista, nem no quadro, nem no backlog, nem nos
    /// arquivados, nem na contagem: ela mora dentro do pai, e só `parent` (as
    /// subtarefas daquele card, com `archived` valendo igual) a traz. Em troca, o pai
    /// entra no filtro de responsável quando uma subtarefa é da pessoa, e na busca
    /// quando o termo está no título ou na descrição de uma subtarefa — e diz por quê
    /// em `SubtaskMatch`: `Assignees` (quantas de cada pessoa do filtro, com `IsMe`
    /// para quem olha) e `Search`. Nulo quando nenhuma subtarefa casou.
    ///
    /// **`sort` é a ordem que a pessoa escolheu na tabela**: `number`, `state` (a ordem
    /// das colunas), `assignee` (o nome), `priority` (a ordem do projeto), `due`,
    /// `created` ou `updated` (a última mudança gravada no próprio card), com `dir`
    /// `asc` (o padrão) ou `desc`. O vazio — sem prazo, sem prioridade, sem
    /// responsável, sem coluna — fica **no fim nas duas direções**; o mais novo
    /// desempata. Só na lista de sempre: com `order=board` ou `order=backlog`, `sort` é
    /// recusado — a ordem ali é a que o time arrumou. Sem `sort`, a lista de sempre, do
    /// mais novo para o mais antigo. Cada card traz `UpdatedAt`.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="page">Página, começando em 1.</param>
    /// <param name="pageSize">Quantos relatos por página. Padrão 50, máximo 100.</param>
    /// <param name="state">Identificador da coluna, ou `none` para os que não têm lugar na fila. Ausente traz tudo.</param>
    /// <param name="archived">Verdadeiro traz só os arquivados.</param>
    /// <param name="order">`recent` (o padrão) ou `board`, a ordem do quadro.</param>
    /// <param name="after">Só com `order=board` e `state`: o card depois do qual a leitura continua — o "Mostrar mais" do quadro. Com ele, a página não vale.</param>
    /// <param name="filters">Os filtros da tela de Trabalho — ver acima.</param>
    /// <param name="sort">A ordem escolhida na tabela: `number`, `state`, `assignee`, `priority`, `due`, `created` ou `updated`. Só sem `order`, ou com `recent`.</param>
    /// <param name="dir">`asc` (o padrão) ou `desc`. Só junto de `sort`.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Relatos do projeto.</response>
    /// <response code="400">Filtro de estado fora do formato, ordem desconhecida, `after` fora do quadro ou sem coluna, `sort` ou `dir` desconhecido, `sort` com `order=board` ou `order=backlog`, `dir` sem `sort`, ou um filtro fora do formato (busca com mais de 200 caracteres, tipo, prazo ou coluna desconhecido).</response>
    /// <response code="404">Projeto, estado ou o card de `after` não existe no projeto, ou a pessoa não está no projeto. A pessoa, a etiqueta ou a prioridade do filtro que sumiu não é erro: não casa com card nenhum.</response>
    /// <response code="409">O card de `after` já saiu da coluna: a tela lê a coluna de novo.</response>
    [HttpGet]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<ReportSummaryViewModel>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> List(
        Guid publicId,
        CancellationToken cancellationToken,
        [FromQuery] int page = 1,
        [FromQuery] int pageSize = 50,
        [FromQuery] string? state = null,
        [FromQuery] bool archived = false,
        [FromQuery] string? order = null,
        [FromQuery] Guid? after = null,
        [FromQuery] ReportFilterDto? filters = null,
        [FromQuery] string? sort = null,
        [FromQuery] string? dir = null)
    {
        try
        {
            var reports = await _reportService.ListAsync(publicId, page, pageSize, state, archived, order, after, filters, sort, dir, cancellationToken);
            return Success(reports.Items, total: reports.Total);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Conta os relatos de cada coluna da fila.</summary>
    /// <remarks>
    /// **É pergunta separada da lista de propósito.** A lista traz uma página; a
    /// contagem varre tudo. Na mesma resposta, ou a contagem mente ou a lista deixa
    /// de paginar — e mostrar "Análise 12" contando as 20 linhas que vieram seria a
    /// primeira coisa a ficar errada.
    ///
    /// Sai **uma linha por coluna do projeto, inclusive as vazias**: a coluna com
    /// zero precisa aparecer no filtro, senão ela some da tela no dia em que o
    /// último relato dela é movido, e quem olha acha que ela deixou de existir.
    ///
    /// A coluna aposentada também vem, com `IsActive` falso — ela pode continuar
    /// segurando relatos antigos, e escondê-la esconderia esses relatos.
    ///
    /// A linha com `StatePublicId` nulo são os relatos que ainda não têm lugar na
    /// fila, e ela **só aparece quando existe algum**. Sem ela, a soma das colunas
    /// não bateria com o total e ninguém saberia por quê.
    ///
    /// **`ClosesReport` diz qual coluna encerra o relato**, e vem daqui porque é
    /// daqui que o painel tira a lista de colunas. A tela precisa saber disso
    /// *antes* de mover, para pedir o desfecho e o motivo no mesmo gesto — perguntar
    /// depois seria mandar o movimento, levar a recusa, e só então abrir o diálogo.
    /// Vem verdadeiro em uma linha no máximo: a última coluna ativa.
    ///
    /// **Com os filtros da tela de Trabalho** — os mesmos da lista —, conta só o que
    /// passa neles: o número de cada coluna é o que a tela mostra.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="filters">Os filtros da tela de Trabalho, os mesmos da lista.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">A contagem de cada coluna.</response>
    /// <response code="400">Um filtro fora do formato.</response>
    /// <response code="404">Projeto não existe, ou a pessoa não está no projeto. A pessoa, a etiqueta ou a prioridade do filtro que sumiu não casa com card nenhum.</response>
    [HttpGet("counts")]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<ReportStateCountViewModel>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Counts(Guid publicId, CancellationToken cancellationToken, [FromQuery] ReportFilterDto? filters = null)
    {
        try
        {
            var counts = await _reportService.CountByStateAsync(publicId, filters, cancellationToken);
            return Success(counts, total: counts.Count);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>A fila de moderação do projeto: uma página de uma aba.</summary>
    /// <remarks>
    /// **Todo relato nasce pendente, inclusive em projeto privado.** Não é excesso
    /// de zelo: se o relato de projeto privado nascesse liberado, o dia em que
    /// alguém marcasse o projeto como público publicaria o histórico inteiro de uma
    /// vez, sem ninguém ter lido nada.
    ///
    /// **Duas ordens, uma por aba.** `Pending` é fila: do mais antigo para o mais
    /// novo — fila que se lê de trás para frente deixa o primeiro que chegou
    /// esperando para sempre. `Approved` e `Rejected` são histórico: da decisão mais
    /// recente para a mais antiga, para quem acabou de liberar por engano achar o
    /// relato no topo e tirá-lo do público.
    ///
    /// **Página por cursor.** Vêm `limit` relatos (25 sem pedir, até 50; fora da faixa
    /// é corrigido) e, havendo mais, `NextCursor` — o `after` da próxima página, opaco,
    /// que só vale na mesma aba. O cursor guarda o **valor** da ordem, e não um relato:
    /// decidir os de cima não faz a próxima página pular nem repetir ninguém.
    ///
    /// **Filtros**: `q` (o texto, o título de quem relatou, o número e o protocolo, como
    /// na busca do Trabalho), `type` (repetível), `from`/`to` (instantes ISO 8601 da
    /// chegada: `from` inclusivo, `to` exclusivo) e `origin` (o domínio, ou `none`).
    ///
    /// **`Counts` traz as três abas numa consulta só** — com filtro, quantos passam nele.
    /// `PendingTotal` viaja sempre, **sem filtro e em qualquer aba**: é o número que o
    /// painel mostra na lateral, e ele não pode sumir porque alguém abriu a aba dos já
    /// decididos ou buscou uma palavra.
    ///
    /// O relato retido pela origem não aparece aqui: ninguém do time o recebeu ainda.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="query">A aba (`state`: `Pending`, `Approved` ou `Rejected`; padrão `Pending`), o cursor e os filtros.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Uma página da aba, a contagem das abas e quantos ainda esperam decisão.</response>
    /// <response code="400">Cursor fora do formato ou de outra aba, busca longa demais, ou `from` depois de `to`.</response>
    /// <response code="404">Projeto não existe, ou a pessoa não está no projeto. O tipo do filtro que sumiu não casa com relato nenhum.</response>
    [HttpGet("moderation")]
    [ProducesResponseType(typeof(ApiResponse<ModerationQueueViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Moderation(Guid publicId, [FromQuery] ModerationQueryDto query, CancellationToken cancellationToken = default)
    {
        try
        {
            var queue = await _reportService.ListModerationAsync(publicId, query, cancellationToken);
            return Success(queue, total: queue.Items.Count);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Libera o relato para o público, ou decide que ele não vai.</summary>
    /// <remarks>
    /// **Liberar não publica sozinho.** São duas condições, e nenhuma basta: o
    /// projeto precisa estar num nível público, e o relato precisa ter sido
    /// liberado aqui. Um relato liberado em projeto privado continua invisível para
    /// todo mundo — e é por isso que marcar um projeto como público depois não
    /// publica o histórico inteiro de uma vez.
    ///
    /// **Recusar não apaga nem encerra.** O relato continua no painel, continua no
    /// ciclo, e quem escreveu continua acompanhando pelo link. A recusa fala só da
    /// vitrine — e quem relatou **não é avisado** dela, porque ela é decisão
    /// editorial do time e não um recado sobre o problema.
    ///
    /// **Decidir de novo é permitido; voltar para `Pending` não é.** Quem liberou
    /// por engano recusa, e quem recusou e mudou de ideia libera. O que não existe
    /// é desfazer para "ninguém olhou", porque alguém olhou.
    ///
    /// **`From` é o estado em que a tela viu o relato** (opcional). Se ele já não está
    /// assim — outra pessoa decidiu no meio —, a resposta é 409 e nada muda: a segunda
    /// decisão não grava por cima da primeira sem aviso.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="dto">A decisão.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O relato, com a decisão gravada.</response>
    /// <response code="400">Decisão ausente, desconhecida, ou `Pending`.</response>
    /// <response code="404">Projeto ou relato não encontrado entre os que a pessoa enxerga.</response>
    /// <response code="409">Com `From`: o relato já não está no estado que a tela viu — outra pessoa decidiu antes.</response>
    [HttpPut("{reportPublicId:guid}/moderation")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ModerationItemViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Moderate(Guid publicId, Guid reportPublicId, [FromBody] ModerateReportDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var item = await _reportService.ModerateAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(item, item.State == ReportModerationStateEnum.Approved
                ? "Relato liberado para o público."
                : "Relato marcado como não publicável.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Tudo que aconteceu com o relato, em ordem.</summary>
    /// <remarks>
    /// **Montado a partir dos eventos**, e não de uma coluna de histórico. Uma
    /// coluna seria uma segunda versão do mesmo fato, e as duas divergiriam no
    /// primeiro erro de gravação sem ninguém notar.
    ///
    /// **Os nomes das colunas são os que valiam na época**, guardados no evento.
    /// Buscar o nome atual faria uma coluna renomeada — ou aposentada — reescrever o
    /// passado, dizendo que o relato esteve num estado que ainda não existia.
    ///
    /// **Esta consulta não grava.** Diferente da que abre o relato: registrar um
    /// evento por abertura do histórico encheria o próprio histórico de linhas sobre
    /// alguém ter olhado o histórico.
    ///
    /// **Das leituras do time, vem só a primeira**; as de quem relatou, pela página de
    /// acompanhamento, vêm todas. As duas têm o mesmo tipo, e é `Source` que as separa:
    /// `Panel` é o time, `PublicPage` é quem relatou.
    ///
    /// Inteiro, do mais antigo para o mais novo. O painel lê aos pedaços, por
    /// `GET .../history/page`.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O histórico, do mais antigo para o mais novo.</response>
    /// <response code="404">Relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpGet("{reportPublicId:guid}/history")]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<ReportHistoryEntryViewModel>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> History(Guid publicId, Guid reportPublicId, CancellationToken cancellationToken)
    {
        try
        {
            var history = await _reportService.HistoryAsync(publicId, reportPublicId, cancellationToken);
            return Success(history, total: history.Count);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>O histórico do relato aos pedaços, do mais novo para o mais antigo.</summary>
    /// <remarks>
    /// É o histórico do card fechado até alguém abrir: a primeira leitura traz os mais
    /// recentes, e cada "Mostrar mais" traz os de antes do mais antigo que a tela já tem
    /// (`before`). Ler tudo a cada card aberto era trazer o que quase ninguém olha.
    ///
    /// As mesmas regras da rota inteira: das leituras do time, só a primeira. De quem
    /// relatou, só a primeira, e as voltas com `returns=true`. `Total` diz quantos são ao
    /// todo, `ReporterReturns` quantas voltas ficaram de fora e `FirstReporterVisit` qual
    /// leitura de quem relatou é a primeira.
    ///
    /// **Esta consulta não grava**, como a rota inteira.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="before">O evento de referência: vêm os de antes dele. Ausente traz os mais recentes.</param>
    /// <param name="limit">Quantos eventos (de 1 a 50). Padrão 10.</param>
    /// <param name="returns">Inclui as voltas de quem relatou à página de acompanhamento.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O pedaço do histórico, do mais novo para o mais antigo.</response>
    /// <response code="404">Relato, projeto ou evento de referência não existe, ou a pessoa não está no projeto.</response>
    [HttpGet("{reportPublicId:guid}/history/page")]
    [ProducesResponseType(typeof(ApiResponse<ReportHistoryPageViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> HistoryPage(
        Guid publicId,
        Guid reportPublicId,
        [FromQuery] Guid? before,
        [FromQuery] int? limit,
        [FromQuery] bool returns,
        CancellationToken cancellationToken)
    {
        try
        {
            var pedaco = await _reportService.HistoryPageAsync(
                publicId, reportPublicId, before, limit ?? PedacoDoHistorico, returns, cancellationToken);
            return Success(pedaco, total: pedaco.Total);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Quantos eventos do histórico a primeira leitura traz, sem `limit`.</summary>
    private const int PedacoDoHistorico = 10;

    /// <summary>Devolve o relato pedindo informação, em vez de encerrar.</summary>
    /// <remarks>
    /// **"Volta para o relator" são dois casos, e não um.** Precisar de contexto e
    /// recusar de fato são decisões opostas, e chegando iguais do outro lado a
    /// pessoa entende que acabou e para de responder — o relato morre por ruído,
    /// que é o problema que este produto existe para resolver. Por isso "não
    /// reproduzi" **não encerra**: abre um pedido, que diz *o que* falta.
    ///
    /// O texto vira um **comentário público**: a conversa acontece pelo próprio
    /// relato, e a pessoa responde por lá, pelo link, pelo código pessoal ou pelo crachá.
    /// A pergunta pode citar uma mensagem dessa conversa (`ReplyToPublicId`).
    ///
    /// **O painel não usa esta rota.** Lá, a mensagem do time na conversa com quem
    /// relatou (`comments/public`) já abre o pedido, com os mesmos prazos; esta continua
    /// para quem integra pela API.
    ///
    /// **Recusado com 403 quando quem escreveu não aceitou responder dúvidas** — e
    /// também quando o relato entrou antes de a pergunta existir. Prometer resposta
    /// a quem não vai responder deixa o relato pendurado, e encerrar por "sem
    /// retorno" quem nunca aceitou responder seria cobrar uma promessa que ninguém
    /// fez. Quem precisa saber disso antes de tentar lê `CanAskInfo` no relato
    /// aberto.
    ///
    /// Os **dois prazos são gravados no pedido**, e não lidos da configuração na
    /// hora de mostrar: mudar o prazo do projeto não pode mover o prazo de um
    /// pedido que já está correndo.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="dto">O que falta, escrito para quem relatou.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O relato, agora esperando resposta.</response>
    /// <response code="400">Texto em branco ou longo demais.</response>
    /// <response code="403">O projeto não usa pedido de informação, ou quem escreveu não aceitou responder.</response>
    /// <response code="404">Relato, projeto ou mensagem citada não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">O relato já está encerrado, ou já há um pedido aberto.</response>
    [HttpPost("{reportPublicId:guid}/info-request")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> AskInfo(Guid publicId, Guid reportPublicId, [FromBody] AskInfoDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var report = await _reportService.AskInfoAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(report, "Pedido enviado a quem relatou.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Encerra o relato, com desfecho e motivo.</summary>
    /// <remarks>
    /// **É o encerramento por botão**, e existe nos dois gatilhos. A configuração
    /// do projeto diz por qual *gesto* o painel oferece encerrar; ela não tira do
    /// time o direito de encerrar. Sem esta rota, o relato parado na última coluna
    /// desde antes da regra existir nunca poderia ser encerrado — mover para onde
    /// ele já está não é movimento.
    ///
    /// **Não move o relato de coluna.** O botão atende o time cuja última coluna
    /// não quer dizer "acabou" — "Aguardando deploy", "Arquivado". Arrastar o
    /// relato por causa do encerramento desarrumaria a fila de quem escolheu esta
    /// opção justamente para não ter de arrumá-la.
    ///
    /// **Relato já encerrado é recusado com 409.** Não é engano de digitação: é a
    /// segunda aba, ou o segundo clique. Uma linha por fechamento é o que faz a
    /// sequência "fechou, reabriu, fechou de novo" contar a história certa.
    ///
    /// **Esta rota não registra visualização**, diferente da que abre o relato: a
    /// tela já está aberta, e a resposta é ela mesma atualizada.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="dto">O desfecho e o motivo.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O relato, agora encerrado.</response>
    /// <response code="400">Desfecho ausente, motivo em branco ou longo demais.</response>
    /// <response code="404">Relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">O relato já está encerrado.</response>
    [HttpPost("{reportPublicId:guid}/closure")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Close(Guid publicId, Guid reportPublicId, [FromBody] CloseReportDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var report = await _reportService.CloseAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(report, "Relato encerrado.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Move o relato para outra coluna da fila.</summary>
    /// <remarks>
    /// **O evento vem antes do cache, na mesma gravação.** A coluna guardada no
    /// relato é conveniência para a lista não precisar reconstruir o caminho de
    /// cada um; a verdade é a sequência de eventos. Se o evento falhasse e a coluna
    /// passasse, o dado da pesquisa sumiria e ninguém perceberia.
    ///
    /// **Mover para a coluna em que ele já está devolve 200 sem gravar nada.** O
    /// histórico encheria de linhas que não dizem nada, e a contagem passaria a
    /// medir cliques em vez de movimentos.
    ///
    /// **Não há regra de transição**: qualquer coluna, em qualquer ordem, inclusive
    /// para trás. Quem move é o time, e ele é quem conhece o caso — o relato que
    /// volta de "Testando" para "Corrigindo" é o caso mais comum de todos.
    ///
    /// O evento guarda **o nome das duas colunas**, além dos identificadores:
    /// renomear uma coluna depois não pode reescrever o passado dizendo que o
    /// relato esteve num estado que ainda não existia.
    ///
    /// **Cair na última coluna ativa encerra o relato**, e aí `Outcome` e `Reason`
    /// passam a ser obrigatórios. O motivo não é desencorajado: é impossível
    /// encerrar sem ele. É esse texto que quem relatou lê na página de
    /// acompanhamento, e sem ele o produto reproduz exatamente o que existe para
    /// resolver — a pessoa fica sabendo que acabou, e não o que aconteceu.
    ///
    /// **Aposentada não conta.** Quem encerra é a última coluna *ativa*, então
    /// aposentar a última muda qual delas encerra. Quem precisa saber disso antes
    /// de mover lê `ClosesReport` na contagem por coluna.
    ///
    /// **Fora dela, os dois campos são recusados** em vez de ignorados: aceitá-los
    /// num movimento que não encerra gravaria um fim que o relato não teve, e quem
    /// mandou continuaria achando que encerrou.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="dto">A coluna de destino, mais o desfecho e o motivo quando ela encerra, e o lugar nela (`AfterPublicId`, o card que fica logo acima; nulo é o topo).</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O relato, na coluna nova.</response>
    /// <response code="400">Coluna de destino ausente; encerramento sem desfecho ou sem motivo; desfecho ou motivo num movimento que não encerra.</response>
    /// <response code="404">Relato, projeto, estado ou o card de referência (`AfterPublicId`) não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">A coluna de destino está aposentada, ou o card de referência já não está nela.</response>
    [HttpPut("{reportPublicId:guid}/state")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportSummaryViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Move(Guid publicId, Guid reportPublicId, [FromBody] MoveReportDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var report = await _reportService.MoveAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(report, "Relato movido.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Muda o card de lugar na própria coluna do quadro.</summary>
    /// <remarks>
    /// `AfterPublicId` é o card que fica logo acima deste, **na mesma coluna**; nulo
    /// põe no topo. Trocar de coluna é mover (`PUT .../state`, que também aceita o
    /// lugar).
    ///
    /// **Não é evento, e não aparece na história.** Arrumar a coluna não muda o card —
    /// nem a coluna, nem o que quem relatou vê.
    ///
    /// A ordem é a mesma para o time inteiro. Dois soltando na mesma coluna ao mesmo
    /// tempo esperam um pelo outro, e o card de referência que já não está na coluna
    /// (outra pessoa o moveu) recusa o pedido em vez de pôr o card num lugar que
    /// ninguém escolheu.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do card.</param>
    /// <param name="dto">O card que fica logo acima, ou nulo para o topo.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O card, no lugar novo.</response>
    /// <response code="400">O card de referência é o próprio card.</response>
    /// <response code="404">Card, projeto ou o card de referência não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">O card está arquivado, ou o card de referência já não está na coluna.</response>
    [HttpPut("{reportPublicId:guid}/position")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportSummaryViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetPosition(Guid publicId, Guid reportPublicId, [FromBody] SetCardPositionDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var report = await _reportService.SetPositionAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(report, "Card no lugar novo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Abre um relato, com o contexto que veio junto.</summary>
    /// <remarks>
    /// **Esta consulta grava — na primeira vez.** A primeira abertura do relato pelo
    /// time registra um evento de visualização com origem no painel, e o intervalo entre
    /// ele e a criação é o tempo que o time levou para ir olhar — metade da pergunta que
    /// este trabalho investiga. As aberturas seguintes não gravam.
    ///
    /// Por isso ela **não deve ser chamada para adiantar dado que ninguém pediu**: uma
    /// lista que abrisse os relatos sozinha inventaria a primeira leitura de relatos que
    /// ninguém olhou. A releitura com `refresh=true`, do card já aberto quando outra
    /// pessoa mexe nele, nunca grava.
    ///
    /// O contexto sai em ordem de chave. Ele vem do navegador de quem relatou, e
    /// não de quem digitou: serve para reproduzir o problema, nunca para
    /// identificar a pessoa.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="refresh">
    /// Verdadeiro na **releitura do card que já está aberto**, quando outra pessoa mexe
    /// nele (o painel fica sabendo pelo tempo real): a leitura foi registrada ao abrir,
    /// e esta não registra outra. Abrir é sempre sem ele.
    /// </param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">O relato, com o contexto. A primeira visualização do time fica registrada — nunca com <c>refresh</c>.</response>
    /// <response code="404">Relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpGet("{reportPublicId:guid}")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Get(Guid publicId, Guid reportPublicId, [FromQuery] bool refresh, CancellationToken cancellationToken)
    {
        try
        {
            var report = await _reportService.GetAsync(publicId, reportPublicId, recordView: !refresh, cancellationToken);
            return Success(report);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Cria um card do time.</summary>
    /// <remarks>
    /// Sem relator e **sem lado de fora**: não tem protocolo, link de
    /// acompanhamento, etapa pública nem moderação — e o banco recusa a linha que
    /// tente ter. Ganha o próximo número do projeto, como o relato.
    ///
    /// O título é obrigatório (até 200 caracteres, uma linha); a descrição é
    /// Markdown, opcional (até 10 000). Sem `StatePublicId`, nasce no primeiro estado
    /// ativo do projeto.
    ///
    /// **Responsável e prioridade podem vir na própria criação** — `AssigneeUserPublicId`
    /// e `PriorityPublicId`, opcionais —, pelas regras das rotas de campo
    /// (`PUT …/assignee` e `PUT …/priority`), com as mesmas recusas: o responsável tem
    /// de estar no time do projeto (400), e a prioridade tem de ser do projeto (404) e
    /// ativa (409). O registro também é o mesmo: no histórico, depois de "criou", a
    /// mudança de responsável e a de prioridade; e o aviso no sino da pessoa escolhida,
    /// se não for quem cria. Tudo numa transação só: recusado um, o card não nasce.
    ///
    /// **Com `ParentPublicId`, nasce como subtarefa** daquele card — um relato ou card
    /// do time do projeto, fora do arquivo, que não seja subtarefa: um nível só. Nasce
    /// no primeiro estado ativo, sem responsável e sem prioridade; mandar a coluna, o
    /// responsável ou a prioridade junto é recusado (400).
    /// </remarks>
    /// <response code="200">O card criado.</response>
    /// <response code="400">Sem título, título ou descrição longos demais, o responsável fora do time do projeto, ou a coluna, o responsável ou a prioridade mandados com o pai.</response>
    /// <response code="403">O projeto está arquivado.</response>
    /// <response code="404">Projeto, estado, sprint, prioridade ou o card pai não existe no projeto, ou a pessoa não está no projeto.</response>
    /// <response code="409">O estado ou a prioridade escolhidos estão aposentados, a sprint já foi concluída ou o projeto não trabalha em sprints, ou o pai está arquivado ou é subtarefa.</response>
    [HttpPost]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> CreateTeamCard(Guid publicId, [FromBody] CreateTeamCardDto dto, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.CreateTeamCardAsync(publicId, dto, cancellationToken), "Card criado.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Grava o título e a descrição de um card do time.</summary>
    /// <remarks>
    /// Os dois inteiros. **Relato é recusado** (409): o texto dele é de quem
    /// relatou. Arquivado também: editar pede desarquivar antes.
    ///
    /// **`Base` é o texto de onde a edição partiu** — o título e a descrição que a
    /// tela leu ao abrir o editor. Se o card já não tem esse texto, outra pessoa
    /// salvou no meio, e a gravação é recusada com 409 em vez de apagar o que ela
    /// escreveu; a tela lê a versão nova e a pessoa decide. É o texto, e não a data
    /// de alteração do card: trocar a prioridade ou a coluna no meio não é conflito.
    /// Sem `Base`, grava como sempre.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">Sem título, ou título ou descrição longos demais.</response>
    /// <response code="404">Card ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">É um relato, o card está arquivado, ou outra pessoa salvou o título ou a descrição depois de `Base`.</response>
    [HttpPut("{reportPublicId:guid}")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> EditTeamCard(Guid publicId, Guid reportPublicId, [FromBody] EditTeamCardDto dto, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.EditTeamCardAsync(publicId, reportPublicId, dto, cancellationToken), "Card salvo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Arquiva ou desarquiva um card.</summary>
    /// <remarks>
    /// Arquivado sai da tela de Trabalho; se lê e se comenta, e mover ou editar pedem
    /// desarquivar antes.
    ///
    /// **O relato só se arquiva com a regra do ciclo ligada** (`AllowsReportArchiving`),
    /// e o relato **aberto** é encerrado junto: pede `Outcome` e `Reason`, que quem
    /// relatou lê pelo link — e a partir dali pode reabrir ou finalizar, com a
    /// avaliação. Reabrir pelo link traz o relato de volta para a tela de Trabalho.
    /// O relato já encerrado e o card do time arquivam sem desfecho nem motivo.
    ///
    /// **As subtarefas vão junto, e voltam junto**: arquivar o pai arquiva as que estão
    /// fora do arquivo, no mesmo instante, e desarquivar traz de volta só as que têm
    /// esse instante. Com o pai no arquivo, a subtarefa não sai dele sozinha (409).
    ///
    /// **Desarquivar o duplicado desfaz o vínculo** com o original: de volta ao quadro,
    /// ele deixa de ser duplicado.
    ///
    /// Pedir o que já é verdade não é erro: devolve o card como está.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">Sem `Archived`; relato aberto sem desfecho ou motivo; ou desfecho e motivo onde não cabem.</response>
    /// <response code="403">O projeto não arquiva relato.</response>
    /// <response code="404">Card ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">Desarquivar a subtarefa com o pai ainda no arquivo.</response>
    [HttpPut("{reportPublicId:guid}/archive")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetArchived(Guid publicId, Guid reportPublicId, [FromBody] ArchiveCardDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var card = await _reportService.SetArchivedAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(card, card.ArchivedAt is null ? "Card de volta ao Trabalho." : "Card arquivado.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Põe o card numa sprint, ou no backlog, e no lugar da lista.</summary>
    /// <remarks>
    /// Com as sprints ligadas (em Sprints; senão 409). `SprintPublicId` nulo é o backlog. O
    /// lugar: logo abaixo de `AfterPublicId`, na lista de destino; sem ele, o topo
    /// (`Top`) ou o fim. A mesma lista arruma a ordem — que é do time inteiro, como a do
    /// quadro. **A subtarefa vai com o pai** (mover a subtarefa é 409), e a sprint
    /// fechada não recebe card (409). Grava `card_sprint_changed` quando a sprint muda;
    /// arrumar a ordem não é evento.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="404">Card, sprint ou o card de referência não existe aqui.</response>
    /// <response code="409">Sem sprints no projeto, card arquivado, subtarefa, sprint concluída, ou o card de referência saiu da lista.</response>
    [HttpPut("{reportPublicId:guid}/sprint")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetSprint(Guid publicId, Guid reportPublicId, [FromBody] SetCardSprintDto dto, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.SetSprintAsync(publicId, reportPublicId, dto, cancellationToken), "Card planejado.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>A estimativa do card em pontos.</summary>
    /// <remarks>
    /// De 0 a 999, de meio em meio ponto; nulo tira. Com as sprints ligadas (senão 409), e
    /// nunca na subtarefa (409) — ela vai com o pai.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">Fora de 0 a 999, ou sem ser de meio em meio.</response>
    /// <response code="404">Card ou projeto não existe aqui.</response>
    /// <response code="409">Sem sprints no projeto, card arquivado ou subtarefa.</response>
    [HttpPut("{reportPublicId:guid}/points")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetPoints(Guid publicId, Guid reportPublicId, [FromBody] SetCardPointsDto dto, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.SetPointsAsync(publicId, reportPublicId, dto, cancellationToken), "Estimativa salva.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Lista os vínculos do card.</summary>
    /// <remarks>
    /// Vistos do card pedido, na ordem em que foram feitos: `DuplicateOf` (este é
    /// duplicado do outro), `DuplicatedBy`, `Blocks`, `BlockedBy` e `RelatesTo`. Cada um
    /// traz o outro card com o número, o título, a coluna, se terminou e se está no
    /// arquivo. Interno: nenhuma rota pública lê vínculo.
    /// </remarks>
    /// <response code="200">Os vínculos do card.</response>
    /// <response code="404">Card ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpGet("{reportPublicId:guid}/links")]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<CardLinkViewModel>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListLinks(Guid publicId, Guid reportPublicId, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.ListLinksAsync(publicId, reportPublicId, cancellationToken));
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Vincula o card a outro do mesmo projeto.</summary>
    /// <remarks>
    /// `Type` é o vínculo visto deste card. **Um vínculo por par de cards**, em qualquer
    /// direção: trocar o tipo é desfazer e vincular de novo. Os dois cards fora do
    /// arquivo.
    ///
    /// **Bloquear só marca**: o bloqueado mostra "Bloqueado por #N" enquanto o
    /// bloqueador não terminou (relato encerrado, ou card na última coluna) e não foi
    /// para o arquivo. Mover continua livre.
    ///
    /// **Marcar como duplicado** (`DuplicateOf`, ou `DuplicatedBy` pelo original):
    /// - o duplicado vai para o arquivo, com as subtarefas;
    /// - o relato duplicado acompanha o original: a etapa pública dele segue a do
    ///   original, e quando o original encerra ele recebe o mesmo desfecho e o mesmo
    ///   motivo — se ainda não tiver encerramento. Se o original já encerrou, recebe na hora;
    /// - os duplicados do duplicado passam para o original;
    /// - relato só é duplicado de relato (409): é do original que quem relatou recebe o
    ///   andamento e o desfecho. O card do time pode ser duplicado de qualquer card;
    /// - o original não pode ser duplicado de outro card (409, com o original dele).
    ///
    /// Quem relatou o duplicado pode reabrir ou responder pela página: o card volta ao
    /// quadro, e o vínculo vira `RelatesTo`.
    /// </remarks>
    /// <response code="200">Os vínculos do card, como ficaram.</response>
    /// <response code="400">Sem tipo ou sem card; tipo desconhecido; o card com ele mesmo.</response>
    /// <response code="404">Um dos cards, ou o projeto, não existe aqui; ou a pessoa não está no projeto.</response>
    /// <response code="409">Card arquivado; os dois já vinculados; relato duplicado de card do time; original que já é duplicado.</response>
    [HttpPost("{reportPublicId:guid}/links")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<CardLinkViewModel>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> Link(Guid publicId, Guid reportPublicId, [FromBody] CreateCardLinkDto dto, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.LinkAsync(publicId, reportPublicId, dto, cancellationToken), "Cards vinculados.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Desfaz um vínculo do card.</summary>
    /// <remarks>
    /// Vale pelos dois cards do vínculo, e mesmo com o duplicado no arquivo — é o
    /// caminho de volta dele: **desfazer o duplicado traz o duplicado de volta ao
    /// quadro**, com as subtarefas que foram com ele (a não ser que seja subtarefa de
    /// um pai arquivado). O que o relato duplicado já recebeu do original — a etapa e o
    /// encerramento — fica com ele.
    /// </remarks>
    /// <response code="200">Os vínculos do card, como ficaram.</response>
    /// <response code="404">Card, vínculo ou projeto não existe aqui, ou a pessoa não está no projeto.</response>
    [HttpDelete("{reportPublicId:guid}/links/{linkPublicId:guid}")]
    [ProducesResponseType(typeof(ApiResponse<IReadOnlyList<CardLinkViewModel>>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> Unlink(Guid publicId, Guid reportPublicId, Guid linkPublicId, CancellationToken cancellationToken)
    {
        try
        {
            return Success(await _reportService.UnlinkAsync(publicId, reportPublicId, linkPublicId, cancellationToken), "Vínculo desfeito.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Dá ao relato o título do time — ou volta ao de quem relatou.</summary>
    /// <remarks>
    /// O título que a pessoa escreveu na ferramenta **nunca muda** (`ReporterTitle`), e é
    /// o único que volta para ela. O do time é interno. `Title` vazio, ou igual ao de
    /// quem relatou, volta a ele.
    ///
    /// O card do time é recusado (409): lá o título se edita junto da descrição, em
    /// `PUT .../reports/{reportPublicId}`.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">Título comprido demais.</response>
    /// <response code="404">Card ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">Card do time, ou card arquivado.</response>
    [HttpPut("{reportPublicId:guid}/title")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetTitle(Guid publicId, Guid reportPublicId, [FromBody] SetCardTitleDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var card = await _reportService.SetTitleAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(card, "Título salvo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Escolhe quem do time fica com o card — ou ninguém.</summary>
    /// <remarks>
    /// **Um só responsável.** Só quem está no time agora pode ser escolhido. Quem sai do
    /// time continua nos cards que eram dele, como registro, com `InTeam` falso — até
    /// alguém trocar. `UserPublicId` nulo tira o responsável.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">A pessoa não está no time do projeto.</response>
    /// <response code="404">Card ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">Card arquivado.</response>
    [HttpPut("{reportPublicId:guid}/assignee")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetAssignee(Guid publicId, Guid reportPublicId, [FromBody] SetCardAssigneeDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var card = await _reportService.SetAssigneeAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(card, "Responsável salvo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Escolhe a prioridade do card — ou nenhuma.</summary>
    /// <remarks>
    /// Uma prioridade ativa do projeto. A aposentada continua no card que já a tinha, e
    /// não vai para outro (409). `PriorityPublicId` nulo é sem prioridade — como o card
    /// nasce, se não se escolhe uma ao criar.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="404">Card, projeto ou prioridade não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">Prioridade aposentada, ou card arquivado.</response>
    [HttpPut("{reportPublicId:guid}/priority")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetPriority(Guid publicId, Guid reportPublicId, [FromBody] SetCardPriorityDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var card = await _reportService.SetPriorityAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(card, "Prioridade salva.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Troca as etiquetas do card de uma vez.</summary>
    /// <remarks>
    /// `LabelPublicIds` é **o conjunto inteiro**: a lista que vier passa a ser a do card,
    /// e a vazia tira todas. Etiquetas do projeto, até dez. Para uma etiqueta que ainda
    /// não existe, crie antes em `POST /projects/{publicId}/labels` — qualquer pessoa do
    /// time pode.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">Sem a lista, ou mais de dez etiquetas.</response>
    /// <response code="404">Card, projeto ou alguma etiqueta não existe neste projeto.</response>
    /// <response code="409">Card arquivado.</response>
    [HttpPut("{reportPublicId:guid}/labels")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetLabels(Guid publicId, Guid reportPublicId, [FromBody] SetCardLabelsDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var card = await _reportService.SetLabelsAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(card, "Etiquetas salvas.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Dá um prazo ao card — ou tira.</summary>
    /// <remarks>
    /// Só a data, sem hora (`2026-10-16`). Data no passado é aceita: registrar um prazo
    /// que já venceu é um registro válido. `DueDate` nulo tira o prazo.
    /// </remarks>
    /// <response code="200">O card como ficou.</response>
    /// <response code="400">Data fora dos anos 2000 a 2100.</response>
    /// <response code="404">Card ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">Card arquivado.</response>
    [HttpPut("{reportPublicId:guid}/due-date")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<ReportDetailViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> SetDueDate(Guid publicId, Guid reportPublicId, [FromBody] SetCardDueDateDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var card = await _reportService.SetDueDateAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(card, "Prazo salvo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }
}
