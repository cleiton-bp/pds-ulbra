using System.Text.Json;
using Pds.Domain.Entities;
using Pds.Domain.Enums;
using Pds.Domain.Interfaces.RepositoryInterfaces;
using Pds.Domain.Interfaces.ServiceInterfaces;

namespace Pds.Service.Services;

/// <summary>
/// A conversa com quem relatou e o pedido de informacao: a vez com quem relatou, com os
/// dois prazos.
///
/// <para><b>A mensagem do time abre o pedido.</b> Quem escreve para quem aceitou perguntas
/// espera resposta: a mensagem abre o pedido quando nao ha outro aberto, e e o pedido
/// aberto que da a quem relatou onde responder. A resposta dela o fecha, e a proxima
/// mensagem do time abre outro. Um botao so, o Enviar, e a vez alternando.</para>
///
/// <para>Mora aqui, e nao no servico do relato nem no do comentario, porque os dois abrem
/// pedido: a conversa, pelo comentario para quem relatou, e a rota propria do pedido, que
/// continua existindo para quem integra pela API.</para>
/// </summary>
internal static class InfoRequests
{
    /// <summary>
    /// Se o time pode escrever para quem relatou neste relato: o projeto conversa com quem
    /// relatou, a pessoa aceitou perguntas, e o relato nao esta arquivado.
    ///
    /// <para><b>Sem o sim de quem relatou, a conversa fica fechada.</b> Toda mensagem do
    /// time pede resposta e conta prazo, e mandar isso a quem pediu para nao ser perguntado
    /// seria cobrar uma promessa que ninguem fez. O relato que entrou antes da pergunta
    /// (sem resposta gravada) fica fechado pelo mesmo motivo.</para>
    ///
    /// <para><b>O encerramento nao fecha a conversa.</b> Encerrado, o time ainda escreve, e
    /// a mensagem nao abre pedido: quem relatou responde confirmando ou reabrindo.</para>
    /// </summary>
    public static bool CanWriteToReporter(Report report, ProjectCycleSettings? regras)
        => report.Kind == CardKindEnum.Report
           && report.ArchivedAt is null
           && (regras?.InfoRequestEnabled ?? CycleSettingsDefaults.InfoRequestEnabled)
           && report.AcceptsQuestions == true;

    /// <summary>
    /// Por que o time nao pode escrever para quem relatou, na mesma ordem em que a tela
    /// explica. Chamado so quando <see cref="CanWriteToReporter"/> e falso.
    /// </summary>
    public static string RefusalToWrite(Report report, ProjectCycleSettings? regras)
    {
        if (report.Kind == CardKindEnum.Team)
            return "O card do time nao tem quem relatou para ler este comentario.";

        if (report.ArchivedAt is not null)
            return "Desarquive o relato para escrever a quem relatou.";

        if (!(regras?.InfoRequestEnabled ?? CycleSettingsDefaults.InfoRequestEnabled))
            return "Este projeto nao conversa com quem relatou.";

        return report.AcceptsQuestions is false
            ? "Quem relatou preferiu nao receber perguntas."
            : "Este relato entrou antes de existir a pergunta sobre responder duvidas.";
    }

    /// <summary>
    /// Abre o pedido, com o evento, na gravacao de quem chama. Os dois prazos saem da regra
    /// do projeto <b>agora</b> e ficam gravados: mudar a configuracao depois nao move o prazo
    /// de um pedido que ja esta correndo, porque quem foi avisado de uma data precisa
    /// continuar tendo aquela data.
    /// </summary>
    public static async Task<ReportInfoRequest> OpenAsync(
        IUnitOfWork unitOfWork,
        Report report,
        User autor,
        ProjectCycleSettings? regras,
        DateTime agora,
        CancellationToken cancellationToken)
    {
        var aviso = regras?.InfoRequestWarnDays ?? CycleSettingsDefaults.InfoRequestWarnDays;
        var encerra = regras?.InfoRequestCloseDays ?? CycleSettingsDefaults.InfoRequestCloseDays;

        var pedido = new ReportInfoRequest
        {
            ReportId = report.Id,
            AskedByUserId = autor.Id,
            AskedByUser = autor,
            AskedAt = agora,
            WarnAt = agora.AddDays(aviso),
            CloseAt = agora.AddDays(aviso + encerra),
        };

        await unitOfWork.ReportInfoRequests.AddAsync(pedido, cancellationToken);

        await unitOfWork.Events.AddAsync(new Event
        {
            AccountId = report.AccountId,
            ProjectId = report.ProjectId,
            ReportId = report.Id,
            UserId = autor.Id,
            Type = EventTypeEnum.ReportInfoRequested,
            Source = EventSourceEnum.Panel,
            // O texto do pedido nao vai junto: ele e comentario, e esta tabela nao se
            // consegue limpar. Vao os prazos, que e o que a contagem quer.
            Payload = JsonSerializer.Serialize(new
            {
                warn_days = aviso,
                close_days = encerra,
            }),
        }, cancellationToken);

        return pedido;
    }

    /// <summary>
    /// Agenda o fim do prazo, <b>depois da gravacao</b> e engolindo a falha: o prazo esta
    /// na linha do pedido, e a subida da aplicacao reencontra o que venceu sem ter sido
    /// fechado.
    /// </summary>
    public static async Task ScheduleExpiryAsync(
        IDelayedScheduler scheduler,
        Report report,
        ReportInfoRequest pedido,
        DateTime agora,
        CancellationToken cancellationToken)
    {
        try
        {
            await scheduler.ScheduleAsync(
                DelayedCheckKind.InfoRequest, report.PublicId,
                pedido.CloseAt - agora, cancellationToken);
        }
        catch (Exception)
        {
            // Ver o resumo acima.
        }
    }
}
