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
/// Os comentários de um relato — os que ficam entre o time e os escritos para quem
/// relatou.
///
/// **A separação é estrutural, e não visual.** Duas rotas de escrita, dois corpos,
/// duas tabelas e dois tipos de evento. Em nenhum ponto existe um campo que decide
/// se o texto é interno ou público: quem escreve escolhe a **rota**, e não um valor
/// dentro dela.
///
/// O motivo é o pior incidente possível para este produto. O comentário interno é
/// onde o time fala livremente — suspeita, culpa, prazo que não vai ser cumprido —,
/// e se ele vazar para a camada pública a pessoa que relatou lê o que o time diz
/// dela. Com um sinalizador, vazar é esquecer um filtro numa consulta, e o
/// esquecimento não dá erro em lugar nenhum: a resposta sai com uma linha a mais.
/// Com tabelas separadas, vazar exige escrever uma consulta que não existe e que
/// ninguém teria motivo para escrever.
///
/// **O comentário público tem leitor: quem relatou.** Ele lê na página de
/// acompanhamento, na conversa, junto das próprias respostas — e a tela do painel
/// diz isso a quem escreve.
/// </summary>
[Authorize]
[RequireAccount]
[RequireProjectRole(ProjectRoleEnum.Member)]
[Route("projects/{publicId:guid}/reports/{reportPublicId:guid}/comments")]
[Produces("application/json")]
[Tags(SwaggerTags.ReportComments)]
public class ReportCommentsController : BaseController
{
    private readonly IReportCommentService _reportCommentService;

    public ReportCommentsController(IReportCommentService reportCommentService)
    {
        _reportCommentService = reportCommentService;
    }

    /// <summary>Lista os comentários do relato, em duas listas separadas.</summary>
    /// <remarks>
    /// `Internal` e `Public` saem como **listas distintas**, e não como uma lista com
    /// um campo dizendo qual é qual. Uma lista só devolveria o interno para qualquer
    /// consumidor que esquecesse de filtrar.
    ///
    /// Os dois vêm do mais antigo para o mais novo: comentário é conversa, e
    /// conversa se lê na ordem em que aconteceu.
    ///
    /// Com `limit`, cada lista traz só as mensagens mais recentes, e `HasOlderInternal` e
    /// `HasOlderPublic` dizem se há anteriores: o chat do card carrega as outras ao subir,
    /// por `GET .../comments/internal` e `GET .../comments/public`. Sem `limit`, vêm todas.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="limit">Quantas mensagens mais recentes de cada conversa (de 1 a 100). Ausente traz todas.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Os comentários do relato.</response>
    /// <response code="404">Relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpGet]
    [ProducesResponseType(typeof(ApiResponse<ReportCommentsViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> List(Guid publicId, Guid reportPublicId, [FromQuery] int? limit, CancellationToken cancellationToken)
    {
        try
        {
            var comments = await _reportCommentService.ListAsync(publicId, reportPublicId, limit, cancellationToken);
            return Success(comments);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Lista os comentários entre o time anteriores a uma mensagem.</summary>
    /// <remarks>
    /// É o chat do card subindo: `before` é a mensagem mais antiga que a tela já tem, e a
    /// resposta traz as anteriores a ela, da mais antiga para a mais nova, com `HasOlder`
    /// dizendo se ainda há mais. A página é pela posição da mensagem, e não por pular N:
    /// mensagem nova chegando enquanto a pessoa sobe não repete nem perde nenhuma.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="before">A mensagem de referência: vêm as anteriores a ela.</param>
    /// <param name="limit">Quantas mensagens (de 1 a 100). Padrão 20.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">As mensagens anteriores.</response>
    /// <response code="404">Relato, projeto ou mensagem de referência não existe neste relato.</response>
    [HttpGet("internal")]
    [ProducesResponseType(typeof(ApiResponse<InternalCommentsPageViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListOlderInternal(Guid publicId, Guid reportPublicId, [FromQuery] Guid before, [FromQuery] int? limit, CancellationToken cancellationToken)
    {
        try
        {
            var pagina = await _reportCommentService.ListOlderInternalAsync(publicId, reportPublicId, before, limit ?? PaginaPadrao, cancellationToken);
            return Success(pagina);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Lista os comentários para quem relatou anteriores a uma mensagem.</summary>
    /// <remarks>
    /// O mesmo de `GET .../comments/internal`, na conversa com quem relatou.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="before">A mensagem de referência: vêm as anteriores a ela.</param>
    /// <param name="limit">Quantas mensagens (de 1 a 100). Padrão 20.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">As mensagens anteriores.</response>
    /// <response code="404">Relato, projeto ou mensagem de referência não existe neste relato.</response>
    [HttpGet("public")]
    [ProducesResponseType(typeof(ApiResponse<PublicCommentsPageViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> ListOlderPublic(Guid publicId, Guid reportPublicId, [FromQuery] Guid before, [FromQuery] int? limit, CancellationToken cancellationToken)
    {
        try
        {
            var pagina = await _reportCommentService.ListOlderPublicAsync(publicId, reportPublicId, before, limit ?? PaginaPadrao, cancellationToken);
            return Success(pagina);
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>O pedaço que as rotas de mensagens anteriores devolvem sem `limit`.</summary>
    private const int PaginaPadrao = 20;

    /// <summary>Escreve um comentário que fica entre o time.</summary>
    /// <remarks>
    /// **Este texto não sai desta tabela** — nem para o payload do evento. O evento
    /// registra que houve comentário, e não o que foi dito: evento só cresce e nunca
    /// é apagado, e copiar o texto para lá criaria uma segunda cópia do dado mais
    /// perigoso da aplicação numa tabela que não se consegue limpar.
    ///
    /// O autor é obrigatório e vem da sessão, nunca do corpo. Comentário interno sem
    /// autor não serve para decidir nada depois.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="dto">O texto.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Comentário escrito.</response>
    /// <response code="400">Texto em branco ou comprido demais.</response>
    /// <response code="404">Relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpPost("internal")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<InternalCommentViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> AddInternal(Guid publicId, Guid reportPublicId, [FromBody] CreateInternalCommentDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var comment = await _reportCommentService.AddInternalAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(comment, "Comentário interno salvo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Corrige um comentário que fica entre o time.</summary>
    /// <remarks>
    /// **Só quem escreveu** (403 para as outras pessoas, inclusive quem administra): o
    /// comentário é a palavra de alguém, com o nome dela em cima.
    ///
    /// As menções passam a ser as do texto novo: quem entrou é avisado no sino, e o
    /// aviso de quem saiu sai junto — corrigir o "@" na pessoa errada é isso. O
    /// comentário volta com `EditedAt`, e a tela o marca como editado. **Só o
    /// interno**: o comentário para quem relatou já saiu da empresa, e não se corrige.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="commentPublicId">Identificador público do comentário interno.</param>
    /// <param name="dto">O texto novo.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Comentário corrigido.</response>
    /// <response code="400">Texto em branco ou comprido demais.</response>
    /// <response code="403">O comentário é de outra pessoa.</response>
    /// <response code="404">Comentário, relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpPut("internal/{commentPublicId:guid}")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<InternalCommentViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> EditInternal(Guid publicId, Guid reportPublicId, Guid commentPublicId, [FromBody] EditInternalCommentDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var comment = await _reportCommentService.EditInternalAsync(publicId, reportPublicId, commentPublicId, dto, cancellationToken);
            return Success(comment, "Comentário interno corrigido.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Apaga um comentário que fica entre o time.</summary>
    /// <remarks>
    /// **Só quem escreveu** (403 para as outras pessoas). Sai da conversa e da contagem
    /// da frente do card, e os avisos das menções dele saem do sino. A linha do
    /// histórico que diz que houve comentário fica: o histórico registra que houve, e
    /// não o que foi dito.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="commentPublicId">Identificador público do comentário interno.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Comentário apagado.</response>
    /// <response code="403">O comentário é de outra pessoa.</response>
    /// <response code="404">Comentário, relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    [HttpDelete("internal/{commentPublicId:guid}")]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    public async Task<IActionResult> DeleteInternal(Guid publicId, Guid reportPublicId, Guid commentPublicId, CancellationToken cancellationToken)
    {
        try
        {
            await _reportCommentService.DeleteInternalAsync(publicId, reportPublicId, commentPublicId, cancellationToken);
            return Success<object?>(null, "Comentário interno apagado.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }

    /// <summary>Escreve um comentário para quem relatou.</summary>
    /// <remarks>
    /// **É uma rota diferente, e não a mesma com um campo de visibilidade.** Um
    /// campo seria o sinalizador que as duas tabelas existem para evitar: bastaria
    /// um valor errado, vindo de qualquer lugar, para o texto interno acabar na
    /// tabela que vai ser lida de fora.
    ///
    /// **Quem relatou lê**, na página de acompanhamento: o que se escreve aqui sai da
    /// empresa.
    ///
    /// **A mensagem pede resposta.** Com o relato aberto e sem pedido aberto, ela abre o
    /// pedido de informação: quem relatou ganha onde responder, e os dois prazos do
    /// projeto começam a contar. Com um pedido já aberto, só entra na conversa. Encerrado,
    /// não abre: quem relatou responde confirmando ou reabrindo.
    ///
    /// **Só com o sim de quem relatou.** Se a pessoa marcou que não quer perguntas, se o
    /// relato entrou antes dessa pergunta, ou se o projeto não conversa com quem relatou,
    /// a conversa fica só para ler e esta rota recusa com 403.
    /// </remarks>
    /// <param name="publicId">Identificador público do projeto.</param>
    /// <param name="reportPublicId">Identificador público do relato.</param>
    /// <param name="dto">O texto.</param>
    /// <param name="cancellationToken"></param>
    /// <response code="200">Comentário escrito.</response>
    /// <response code="400">Texto em branco ou comprido demais.</response>
    /// <response code="403">A conversa com quem relatou está fechada neste relato.</response>
    /// <response code="404">Relato ou projeto não existe, ou a pessoa não está no projeto.</response>
    /// <response code="409">Card do time, ou relato arquivado.</response>
    [HttpPost("public")]
    [Consumes("application/json")]
    [ProducesResponseType(typeof(ApiResponse<PublicCommentViewModel>), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status400BadRequest)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status403Forbidden)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status404NotFound)]
    [ProducesResponseType(typeof(ApiResponse<object>), StatusCodes.Status409Conflict)]
    public async Task<IActionResult> AddPublic(Guid publicId, Guid reportPublicId, [FromBody] CreatePublicCommentDto dto, CancellationToken cancellationToken)
    {
        try
        {
            var comment = await _reportCommentService.AddPublicAsync(publicId, reportPublicId, dto, cancellationToken);
            return Success(comment, "Comentário para quem relatou salvo.");
        }
        catch (Exception exception)
        {
            return HandleError(exception);
        }
    }
}
