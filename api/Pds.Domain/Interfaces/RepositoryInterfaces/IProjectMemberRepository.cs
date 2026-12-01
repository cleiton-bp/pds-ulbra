using Pds.ApiBase.Interfaces;
using Pds.Domain.Entities;
using Pds.Domain.Filters;

namespace Pds.Domain.Interfaces.RepositoryInterfaces;

public interface IProjectMemberRepository : IBaseRepository<ProjectMember>
{
    /// <summary>Quem esta no time do projeto, com a pessoa de cada linha.</summary>
    Task<IReadOnlyList<ProjectMember>> ListByProjectAsync(long projectId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Quem esta no time do projeto agora: quem e dono da conta e quem entrou por
    /// convite — a mesma conta da tela Membros. Numa consulta so, e so com as chaves de
    /// cada pessoa: e quem pode ser responsavel e quem pode ser mencionado. Sem ordem:
    /// quem usa procura alguem ou confere se esta.
    /// </summary>
    Task<IReadOnlyList<TeamPerson>> ListTeamAsync(long projectId, long accountId, CancellationToken cancellationToken = default);

    /// <summary>A linha de uma pessoa no projeto, para mudar o papel ou tirar do time.</summary>
    Task<ProjectMember?> GetByProjectAndUserAsync(long projectId, long userId, CancellationToken cancellationToken = default);

    /// <summary>Se alguem do time do projeto tem este e-mail — convidar quem ja esta e recusado.</summary>
    Task<bool> ExistsByEmailAsync(long projectId, string email, CancellationToken cancellationToken = default);

    /// <summary>
    /// Se a pessoa ja esta no time, <b>sem sessao do projeto</b>: quem aceita um
    /// convite ainda nao enxerga o projeto, e o filtro esconderia a propria linha.
    /// </summary>
    Task<bool> ExistsWithoutSessionAsync(long projectId, long userId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Quem administra o projeto: as pessoas da conta dona (que administram todos os
    /// projetos dela) e quem esta no time como administrador. <b>Sem sessao</b>: quem
    /// pergunta e a entrada do relato, para avisar o time no sino.
    /// </summary>
    Task<IReadOnlyList<User>> ListAdministratorsWithoutSessionAsync(long projectId, long accountId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Destas pessoas, as que ainda enxergam o projeto: a conta dona e quem esta no time.
    /// Sem sessao, para os avisos que nascem numa rota publica.
    /// </summary>
    Task<IReadOnlyList<User>> ListTeamUsersWithoutSessionAsync(long projectId, long accountId, IReadOnlyCollection<long> userIds, CancellationToken cancellationToken = default);
}
