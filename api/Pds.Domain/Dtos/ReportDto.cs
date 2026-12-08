using Pds.Domain.Enums;

namespace Pds.Domain.Dtos;

/// <summary>
/// Um relato chegando da ferramenta embutida no site do cliente.
///
/// <para>Nao ha sessao nesta requisicao: quem diz de qual projeto o relato e, e
/// so, a <see cref="Key"/>.</para>
/// </summary>
public class CreateReportDto
{
    /// <summary>
    /// Chave publica do projeto. E a unica credencial da requisicao — ela nao
    /// autentica ninguem, apenas diz para onde o relato vai.
    /// </summary>
    /// <example>pk_ABC123</example>
    public string? Key { get; set; }

    /// <summary>
    /// O identificador publico do tipo que a pessoa escolheu — um dos tipos
    /// <b>ativos</b> do projeto, como a leitura da configuracao da ferramenta os
    /// entrega. Obrigatorio: com o seletor escondido, a ferramenta manda o
    /// pre-marcado.
    /// </summary>
    public Guid? TypeId { get; set; }

    /// <summary>
    /// A resposta a "em poucas palavras, o que aconteceu?", numa linha. Opcional, a
    /// nao ser que o projeto torne a pergunta obrigatoria. Vira o titulo do card para
    /// o time — que pode reescrever — e e o unico titulo que volta para quem relatou.
    /// </summary>
    /// <example>O botão de pagar não responde no celular</example>
    public string? Title { get; set; }

    /// <summary>
    /// As respostas as perguntas curtas do tipo, <b>na ordem delas e uma para cada</b>
    /// — a pergunta pulada vai em branco. Cada uma ate 1000 caracteres.
    ///
    /// <para>Vazio ou ausente no tipo sem perguntas. Uma lista de outro tamanho e
    /// recusada: e sinal de que as perguntas mudaram depois de a ferramenta abrir, e
    /// casar a resposta com a pergunta errada seria pior do que pedir de novo.</para>
    /// </summary>
    public List<string?>? Answers { get; set; }

    /// <summary>
    /// As perguntas <b>como a ferramenta as mostrou</b>, na ordem. Quando vem, tem de ser
    /// igual as de agora, letra por letra; senao o relato e recusado.
    ///
    /// <para><b>O tamanho da lista nao basta</b>: uma pergunta reescrita, ou duas
    /// trocadas de lugar, deixam a quantidade igual — e a resposta seria guardada
    /// embaixo de uma pergunta que a pessoa nao leu. Ausente, so o tamanho e conferido,
    /// para quem fala direto com a rota.</para>
    /// </summary>
    public List<string>? Questions { get; set; }

    /// <summary>
    /// O que a pessoa escreveu na caixa livre. So no tipo que mostra a caixa: mandar
    /// texto para um tipo sem ela e recusado. Ate 5000 caracteres sozinha, e ate 1000
    /// junto de perguntas.
    ///
    /// <para>Pelo menos uma resposta, ou a caixa, tem de vir preenchida.</para>
    /// </summary>
    /// <example>O botão de finalizar compra não responde no passo de pagamento.</example>
    public string? Text { get; set; }

    /// <summary>
    /// Caminho da pagina de onde o relato foi aberto. O que vier depois do
    /// <c>?</c> ou do <c>#</c> e descartado antes de gravar.
    /// </summary>
    /// <example>/checkout</example>
    public string? Route { get; set; }

    /// <summary>
    /// Dominio da pagina que embutiu a ferramenta, informado por ela mesma.
    /// Guardado como veio, e nunca tratado como prova de origem.
    /// </summary>
    /// <example>loja.exemplo.com</example>
    public string? Origin { get; set; }

    /// <summary>
    /// Quem escreveu aceita responder duvidas da equipe sobre este relato.
    ///
    /// <para><b>Ausente nao e "nao".</b> Quando o campo nao vem, vale o padrao que
    /// o projeto configurou — e nao o mais restritivo. A ferramenta manda o que a
    /// pessoa marcou, e nulo quando nem mostra a caixa (o pedido de informacao esta
    /// desligado, e a resposta nao serviria a nada); quem omite e uma versao antiga
    /// dela, ou alguem falando direto com a rota, e nesses casos o certo e seguir a
    /// configuracao do projeto em vez de silenciar o relato.</para>
    /// </summary>
    /// <example>true</example>
    public bool? AcceptsQuestions { get; set; }

    /// <summary>
    /// O bilhete do desafio, quando a entrada pediu um (429 com <c>Reason</c> =
    /// <c>Challenge</c>). Ausente no relato comum.
    /// </summary>
    public string? ChallengeToken { get; set; }

    /// <summary>
    /// A resposta do desafio: o numero (so digitos) que faz o SHA-256 de
    /// <c>ChallengeToken + ChallengeNonce</c> comecar com os bits zero pedidos.
    /// </summary>
    /// <example>183402</example>
    public string? ChallengeNonce { get; set; }

    /// <summary>
    /// O código pessoal de quem já relatou antes neste projeto.
    ///
    /// <para><b>Opcional sempre.</b> Quem nunca teve um recebe o dele na resposta;
    /// quem tem manda, e os relatos ficam na mesma lista.</para>
    ///
    /// <para><b>Código desconhecido não é recusado: vira um código novo.</b>
    /// Recusar diria "este código não existe aqui", e essa diferença entre conhecido
    /// e desconhecido é exatamente como se enumera código alheio.</para>
    ///
    /// <para>Em projeto que não usa este modo, mandar um código é recusado — aceitar
    /// em silêncio gravaria um vínculo que a configuração diz não existir.</para>
    /// </summary>
    /// <example>H7QK-3M2X-P9WD</example>
    public string? ReporterCode { get; set; }

    /// <summary>
    /// O token do sistema do cliente, no modo de identidade herdada: JWT ES256 dedicado,
    /// assinado pela chave privada dele, com `aud` igual à chave pública do projeto e
    /// validade curta. Fora desse modo é ignorado — vem da página, e não da pessoa.
    /// </summary>
    public string? IdentityToken { get; set; }

    /// <summary>
    /// Como a pessoa quer ser chamada. <b>Opcional em toda configuracao.</b>
    ///
    /// <para>Guardado como <b>interno</b>: o time ve, o lado de fora nao. Para
    /// aparecer junto do relato publicado sao precisas duas coisas ao mesmo tempo
    /// — o projeto em publico identificado, e <see cref="ReporterNameIsPublic"/>
    /// verdadeiro.</para>
    ///
    /// <para>Vazio e nulo sao a mesma coisa aqui: ninguem se chama "".</para>
    /// </summary>
    /// <example>Ana</example>
    public string? ReporterName { get; set; }

    /// <summary>
    /// A pessoa escolheu <b>assinar</b> este relato.
    ///
    /// <para><b>Ausente e "nao".</b> Ao contrario de <see cref="AcceptsQuestions"/>,
    /// aqui o silencio nao pode cair num padrao do projeto: o que esta em jogo e o
    /// nome dela ao lado de um texto que qualquer um le, e essa escolha nao se
    /// herda de configuracao nenhuma.</para>
    ///
    /// <para>Sem nome, marcar isto nao faz nada — nao ha o que mostrar.</para>
    /// </summary>
    /// <example>false</example>
    public bool? ReporterNameIsPublic { get; set; }

    /// <summary>
    /// O que veio junto, sem ninguem digitar: navegador, tamanho da tela, e o que
    /// o produto passar a capturar. Pares livres, gravados como texto.
    /// </summary>
    public Dictionary<string, string?>? Context { get; set; }
}

/// <summary>
/// A consulta da lista publica, feita pela ferramenta.
///
/// <para>A chave publica e a unica credencial, e como sempre ela nao autentica
/// ninguem: so diz de qual projeto se esta falando.</para>
/// </summary>
public class PublishedReportsDto
{
    /// <summary>Chave publica do projeto.</summary>
    /// <example>pk_ABC123</example>
    public string? Key { get; set; }
}

/// <summary>
/// A decisao de moderacao sobre um relato, vinda do painel.
/// </summary>
public class ModerateReportDto
{
    /// <summary>
    /// <c>Approved</c> libera para o publico; <c>Rejected</c> decide que nao vai.
    ///
    /// <para><b><c>Pending</c> nao e aceito.</b> Voltar para "ninguem olhou" depois
    /// de alguem ter olhado seria apagar a decisao de uma pessoa — e a fila diria
    /// que falta ler o que ja foi lido. Mudar de ideia e decidir de novo, e a nova
    /// decisao fica gravada por cima com quem a tomou.</para>
    /// </summary>
    /// <example>Approved</example>
    public ReportModerationStateEnum? Decision { get; set; }

    /// <summary>
    /// O estado em que a tela viu o relato (opcional). Se ele ja nao esta assim, a
    /// decisao e <b>recusada com 409</b>, e nada muda.
    ///
    /// <para><b>Duas pessoas leem a mesma cabeca da fila.</b> Sem isto, a segunda
    /// decisao gravava por cima da primeira sem aviso — e "liberar" podia desfazer um
    /// "nao publicar" que a outra pessoa tinha acabado de decidir lendo o mesmo texto.
    /// Ausente, vale a regra de antes: decide sobre o que estiver la.</para>
    /// </summary>
    /// <example>Pending</example>
    public ReportModerationStateEnum? From { get; set; }
}

/// <summary>
/// A pagina da fila de moderacao pedida pelo painel: a aba, onde continuar e os filtros.
/// </summary>
public class ModerationQueryDto
{
    /// <summary><c>Pending</c> (padrao), <c>Approved</c> ou <c>Rejected</c>.</summary>
    /// <example>Pending</example>
    public ReportModerationStateEnum State { get; set; } = ReportModerationStateEnum.Pending;

    /// <summary>
    /// O <c>NextCursor</c> da pagina anterior, como veio. Ausente: a primeira pagina. E
    /// opaco — e o cursor de uma aba nao vale na outra.
    /// </summary>
    public string? After { get; set; }

    /// <summary>Quantos trazer: 25 sem pedir, ate 50. Fora da faixa e corrigido, e nao recusado.</summary>
    /// <example>25</example>
    public int? Limit { get; set; }

    /// <summary>
    /// A busca: no texto, no titulo de quem relatou, no numero (<c>42</c> ou <c>#42</c>) e no
    /// protocolo, sem diferenciar acento nem maiuscula — a mesma da tela de Trabalho.
    /// </summary>
    public string? Q { get; set; }

    /// <summary>Tipo: o identificador de um tipo de relato do projeto (os desativados tambem). Repetivel.</summary>
    public List<string>? Type { get; set; }

    /// <summary>
    /// Chegou a partir deste instante (inclusivo), em ISO 8601. A tela manda o comeco do
    /// dia de quem olha, e nao a data: no fim da noite no Brasil, o dia em UTC ja e o
    /// seguinte.
    /// </summary>
    public DateTime? From { get; set; }

    /// <summary>Chegou antes deste instante (exclusivo), em ISO 8601.</summary>
    public DateTime? To { get; set; }

    /// <summary>
    /// O dominio de onde o relato veio, como a lista de dominios observados o mostra; ou
    /// <c>none</c>, os que chegaram sem dominio informado.
    /// </summary>
    /// <example>loja.com.br</example>
    public string? Origin { get; set; }
}

/// <summary>
/// A consulta do acompanhamento, feita por quem relatou.
///
/// <para><b>Os dois campos juntos, e a recusa e a mesma para qualquer um dos dois
/// errado.</b> Assim quem sonda a rota nao descobre se um protocolo existe — a
/// mesma regra da chave publica, que responde igual para ausente, desconhecida e
/// revogada.</para>
///
/// <para><b>Por que isto e um POST, se e leitura.</b> Duas razoes. O token e um
/// segredo, e segredo em query string entra no log do servidor, no historico do
/// navegador e no <c>Referer</c> que sai da pagina — no corpo, nao entra em
/// nenhum dos tres. E a consulta nao e leitura pura: ela grava o evento de
/// visualizacao, que e o dado da pesquisa sobre o relator voltar.</para>
/// </summary>
public class OpenReportTrackingDto
{
    /// <summary>O protocolo, que a pessoa anotou e que tambem vai no link.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }

    /// <summary>
    /// O token entregue uma unica vez na criacao do relato. E ele que prova que o
    /// relato e desta pessoa; o protocolo sozinho nao abre nada.
    /// </summary>
    public string? Token { get; set; }
}

/// <summary>
/// A inscricao para acompanhar um relato ao vivo, pelo hub publico
/// (<c>/realtime/tracking</c>).
///
/// <para><b>Leva a mesma credencial que abriu o relato</b>, e so uma delas: o token do
/// link, a chave com o codigo pessoal, ou a chave com o cracha do site. E a unica coisa
/// que o navegador manda; depois ele so recebe. Sem esta prova, qualquer um escutaria
/// qualquer relato.</para>
///
/// <para><b>Nao grava visualizacao.</b> Abrir o relato ja gravou; acompanhar e continuar
/// olhando a mesma tela.</para>
/// </summary>
public class WatchReportTrackingDto
{
    /// <summary>O protocolo do relato que a tela mostra.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }

    /// <summary>O token do link, quando a tela abriu por ele.</summary>
    public string? Token { get; set; }

    /// <summary>A chave publica do projeto, com o codigo pessoal ou com o cracha.</summary>
    public string? Key { get; set; }

    /// <summary>O codigo pessoal, quando a tela abriu pela lista do codigo.</summary>
    public string? ReporterCode { get; set; }

    /// <summary>O cracha do site, quando a tela abriu pela lista da identidade.</summary>
    public string? IdentityToken { get; set; }
}

/// <summary>
/// A resposta de quem relatou: resolveu.
///
/// <para><b>Leva uma das credenciais que abrem o relato</b>, e so uma: o token do
/// link, a chave com o codigo pessoal, ou a chave com o cracha do site. O retorno
/// sobre o encerramento e de quem relatou, por qualquer porta que prove isso, como
/// responder a pergunta do time; anexar continua so pelo link. Recusa igual para
/// qualquer credencial errada.</para>
/// </summary>
public class ConfirmReportDto
{
    /// <summary>O protocolo, o mesmo do link.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }

    /// <summary>O token do link, quando a pagina abriu por ele.</summary>
    public string? Token { get; set; }

    /// <summary>A chave publica do projeto, com o codigo pessoal ou com o cracha.</summary>
    public string? Key { get; set; }

    /// <summary>O codigo pessoal, quando a pagina abriu pela lista do codigo.</summary>
    public string? ReporterCode { get; set; }

    /// <summary>O cracha do site, quando a pagina abriu pela lista da identidade.</summary>
    public string? IdentityToken { get; set; }

    /// <summary>
    /// A nota de 1 a 5 sobre como foi o tratamento, ou nula.
    ///
    /// <para>Nula com <see cref="SatisfactionDeclined"/> falso quer dizer "nao quis
    /// nem dizer que nao quis" — a pessoa confirmou e foi embora. E um terceiro
    /// estado, e nao uma variacao dos outros dois.</para>
    /// </summary>
    /// <example>5</example>
    public int? Satisfaction { get; set; }

    /// <summary>
    /// A pessoa clicou em "prefiro nao responder".
    ///
    /// <para><b>Nao e a nota zero, e nao e a sexta estrela.</b> Dentro da escala,
    /// a recusa viraria a pior avaliacao para quem le depressa, e a media contaria
    /// como insatisfacao o que foi so recusa em opinar.</para>
    /// </summary>
    public bool SatisfactionDeclined { get; set; }
}

/// <summary>
/// A resposta de quem relatou: nao resolveu.
///
/// <para><b>Nao leva nota</b>, e isso e decisao e nao esquecimento: quem reabre
/// esta dizendo que o trabalho nao acabou, e avaliar servico inacabado mede outra
/// coisa. A nota volta a ser pedida quando o relato for encerrado de novo.</para>
///
/// <para>Aceita as mesmas credenciais de <see cref="ConfirmReportDto"/>: o link, o
/// codigo pessoal ou o cracha.</para>
/// </summary>
public class ReopenReportDto
{
    /// <summary>O protocolo, o mesmo do link.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }

    /// <summary>O token do link, quando a pagina abriu por ele.</summary>
    public string? Token { get; set; }

    /// <summary>A chave publica do projeto, com o codigo pessoal ou com o cracha.</summary>
    public string? Key { get; set; }

    /// <summary>O codigo pessoal, quando a pagina abriu pela lista do codigo.</summary>
    public string? ReporterCode { get; set; }

    /// <summary>O cracha do site, quando a pagina abriu pela lista da identidade.</summary>
    public string? IdentityToken { get; set; }

    /// <summary>
    /// Por que o relato esta voltando. Obrigatorio quando o projeto pede.
    ///
    /// <para>Existe para quem for pegar o trabalho de novo saber o que faltou, e
    /// nao para a pessoa ter de justificar o pedido.</para>
    /// </summary>
    /// <example>O botão voltou a travar depois da atualização de ontem.</example>
    public string? Comment { get; set; }
}

/// <summary>
/// O time devolve o relato pedindo informacao.
///
/// <para><b>O painel nao usa esta rota.</b> La, a mensagem do time na conversa com quem
/// relatou ja abre o pedido (ver <c>comments/public</c>); esta continua para quem integra
/// pela API.</para>
///
/// <para><b>O texto diz o que falta, e nao que falta.</b> "Preciso de mais
/// detalhes" devolve o problema para quem ja nao sabia o que dizer; "em qual
/// navegador, e o que aparecia na tela" e uma pergunta que da para responder.</para>
/// </summary>
public class AskInfoDto
{
    /// <summary>
    /// O que falta, escrito para quem relatou. Vira um comentario publico — a
    /// conversa acontece pelo proprio relato.
    /// </summary>
    /// <example>Em qual navegador isso aconteceu, e o que aparecia na tela?</example>
    public string? Body { get; set; }

    /// <summary>
    /// A mensagem da conversa com quem relatou que esta pergunta responde. Nula quando nao
    /// responde nenhuma. Tem de ser deste mesmo relato. A citacao aparece no painel; quem
    /// relatou le so o texto.
    /// </summary>
    public Guid? ReplyToPublicId { get; set; }
}

/// <summary>
/// A resposta de quem relatou ao pedido de informacao.
///
/// <para><b>So enquanto ha pedido aberto.</b> Nao e canal livre: sem a pergunta do
/// outro lado, isto viraria uma caixa de entrada sem dono e sem moderacao — e a
/// conversa nao passa por moderacao, de proposito. O pedido nasce da mensagem do time
/// na conversa, e a resposta o fecha.</para>
///
/// <para>Aceita as mesmas credenciais de <see cref="ConfirmReportDto"/>: o link, o
/// codigo pessoal ou o cracha. Responder e de quem relatou, por qualquer porta que prove
/// isso.</para>
/// </summary>
public class ReplyToReportDto
{
    /// <summary>O protocolo, o mesmo do link.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }

    /// <summary>O token do link, quando a pagina abriu por ele.</summary>
    public string? Token { get; set; }

    /// <summary>A chave publica do projeto, com o codigo pessoal ou com o cracha.</summary>
    public string? Key { get; set; }

    /// <summary>O codigo pessoal, quando a pagina abriu pela lista do codigo.</summary>
    public string? ReporterCode { get; set; }

    /// <summary>O cracha do site, quando a pagina abriu pela lista da identidade.</summary>
    public string? IdentityToken { get; set; }

    /// <summary>A resposta.</summary>
    /// <example>Foi no Chrome do celular, e a tela ficava branca depois de tocar em pagar.</example>
    public string? Body { get; set; }
}

/// <summary>
/// Para onde o relato vai na fila. O relato e o projeto vem da rota.
/// </summary>
public class MoveReportDto
{
    /// <summary>
    /// A coluna de destino. Precisa ser do mesmo projeto e estar <b>ativa</b> —
    /// mandar relato para uma coluna aposentada seria desfazer pela porta dos
    /// fundos o que aposentar decidiu.
    /// </summary>
    public Guid? StatePublicId { get; set; }

    /// <summary>
    /// Qual final foi este, quando o movimento <b>encerra</b> o relato.
    ///
    /// <para>Obrigatorio ao cair na ultima coluna ativa, e recusado fora dela: um
    /// desfecho gravado num movimento que nao encerra nada seria um fim que o
    /// relato nao teve.</para>
    /// </summary>
    /// <example>Done</example>
    public PublicOutcomeEnum? Outcome { get; set; }

    /// <summary>
    /// Por que acabou. <b>Obrigatorio quando o movimento encerra</b>, e e o texto
    /// que quem relatou le na pagina de acompanhamento.
    ///
    /// <para>Nao e desencorajado, e impossivel: sem ele o produto reproduz o que
    /// existe para resolver — a pessoa fica sabendo que acabou, e nao o que
    /// aconteceu.</para>
    /// </summary>
    /// <example>Corrigimos o botão de finalizar compra na versão desta semana.</example>
    public string? Reason { get; set; }

    /// <summary>
    /// O card que fica logo acima deste na coluna de destino, quando ele foi solto
    /// num lugar do quadro. <b>Nulo poe no topo</b> — e e onde o card chega quando
    /// ninguem escolheu o lugar, como pelo seletor de coluna.
    /// </summary>
    public Guid? AfterPublicId { get; set; }
}

/// <summary>
/// Um lugar novo para o card na propria coluna do quadro.
/// </summary>
public class SetCardPositionDto
{
    /// <summary>
    /// O card que fica logo acima deste, na mesma coluna. <b>Nulo poe no topo.</b>
    /// </summary>
    public Guid? AfterPublicId { get; set; }
}

/// <summary>
/// O encerramento pedido por um botao, e nao por um movimento.
///
/// <para><b>Existe mesmo nos projetos que encerram pela ultima coluna.</b> A
/// configuracao diz por qual gesto o painel <b>oferece</b> encerrar; ela nao tira
/// do time o direito de encerrar um relato que ja esta parado na ultima coluna
/// desde antes de a regra existir.</para>
/// </summary>
public class CloseReportDto
{
    /// <summary>Qual dos quatro finais foi este. Obrigatorio.</summary>
    /// <example>Done</example>
    public PublicOutcomeEnum? Outcome { get; set; }

    /// <summary>
    /// Por que acabou. Obrigatorio, e e o texto que quem relatou le na pagina de
    /// acompanhamento.
    /// </summary>
    /// <example>Corrigimos o botão de finalizar compra na versão desta semana.</example>
    public string? Reason { get; set; }
}

/// <summary>
/// A consulta da lista pessoal, pelo código.
///
/// <para><b>É `POST` e não `GET` pelo mesmo motivo da consulta de acompanhamento:</b>
/// o código é o que identifica a pessoa, e em query string ele entraria no log de
/// acesso do servidor, no histórico do navegador e no `Referer` que sai da página.
/// No corpo, não entra em nenhum dos três.</para>
/// </summary>
public class ReporterCodeLookupDto
{
    /// <summary>A chave pública do projeto, que diz onde o código vale.</summary>
    /// <example>pk_EXEMPLO1</example>
    public string? Key { get; set; }

    /// <summary>O código que a pessoa guardou.</summary>
    /// <example>H7QK-3M2X-P9WD</example>
    public string? Code { get; set; }
}

/// <summary>
/// A consulta da lista pessoal, pela identidade do sistema do cliente.
///
/// <para><b>`POST` pelo mesmo motivo da consulta pelo código:</b> o token identifica a
/// pessoa, e em query string entraria em log, histórico e `Referer`.</para>
/// </summary>
public class IdentityLookupDto
{
    /// <summary>A chave pública do projeto — e a audiência do token.</summary>
    /// <example>pk_EXEMPLO1</example>
    public string? Key { get; set; }
    /// <summary>O token assinado pelo sistema do cliente, que diz quem é a pessoa.</summary>
    public string? IdentityToken { get; set; }
}

/// <summary>
/// A leitura de **um** relato pela identidade do sistema do cliente, em vez do link.
///
/// <para><b>A identidade prova que o relato é dela; o link é que dá poder sobre ele.</b>
/// A mesma regra do código pessoal: esta rota lê, e as ações vêm desligadas.</para>
/// </summary>
public class OpenByIdentityDto
{
    /// <summary>A chave pública do projeto — e a audiência do token.</summary>
    /// <example>pk_EXEMPLO1</example>
    public string? Key { get; set; }
    /// <summary>O token assinado pelo sistema do cliente.</summary>
    public string? IdentityToken { get; set; }
    /// <summary>O protocolo do relato a abrir, que veio da lista.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }
}

/// <summary>
/// A leitura de **um** relato pelo código pessoal, em vez do link.
///
/// <para><b>O código prova que o relato é dela; o link é que dá poder sobre ele.</b>
/// Por isso esta rota lê, e as ações vêm desligadas: confirmar, reabrir e responder
/// só aceitam o token do link. `tracking_code_can_act` continua gravado, e é
/// ignorado até essas três rotas aceitarem o código.</para>
/// </summary>
public class OpenByReporterCodeDto
{
    /// <summary>A chave pública do projeto.</summary>
    /// <example>pk_EXEMPLO1</example>
    public string? Key { get; set; }

    /// <summary>O código pessoal.</summary>
    /// <example>H7QK-3M2X-P9WD</example>
    public string? Code { get; set; }

    /// <summary>O protocolo do relato a abrir, que veio da lista.</summary>
    /// <example>7K2M-9QXP-4TRV</example>
    public string? TrackingCode { get; set; }
}

/// <summary>
/// O card que o time cria no painel, sem relator.
///
/// <para>Nao ha protocolo, tipo, texto de quem relatou nem nada do lado de fora:
/// o card do time nunca tem lado de fora.</para>
/// </summary>
public class CreateTeamCardDto
{
    /// <summary>O titulo. Obrigatorio, ate 200 caracteres.</summary>
    /// <example>Trocar o provedor de e-mail antes do lançamento</example>
    public string? Title { get; set; }

    /// <summary>A descricao, em Markdown. Opcional, ate 10 000 caracteres.</summary>
    /// <example>Hoje o envio sai pelo **plano grátis**; antes do lançamento, verificar o domínio.</example>
    public string? Description { get; set; }

    /// <summary>
    /// Em que estado o card nasce. Ausente, o primeiro estado ativo do projeto — ou
    /// nenhum, se o projeto ainda nao tem estado. Na subtarefa, nao vai: ela nasce no
    /// primeiro, que e o comeco do trabalho.
    /// </summary>
    public Guid? StatePublicId { get; set; }

    /// <summary>
    /// O card de que este e subtarefa: um relato ou card do time do projeto, fora do
    /// arquivo, que nao seja subtarefa. A subtarefa nasce na primeira coluna, sem
    /// responsavel e sem prioridade: mandar a coluna, o responsavel ou a prioridade
    /// junto e recusado.
    /// </summary>
    public Guid? ParentPublicId { get; set; }

    /// <summary>
    /// A sprint em que o card nasce, com a sprint ligada — o "Criar" de uma coluna do
    /// quadro manda a em andamento. Sem ela, o backlog. A subtarefa ignora: vai para a
    /// sprint do pai.
    /// </summary>
    public Guid? SprintPublicId { get; set; }

    /// <summary>
    /// Quem fica com o card desde que nasce. Opcional: ausente, o card nasce sem
    /// responsavel. A mesma regra de escolher pelo campo — so quem esta no time do
    /// projeto agora —, e o mesmo registro: o evento de responsavel no historico e o
    /// aviso no sino da pessoa escolhida, se nao for quem cria. Recusado na subtarefa.
    /// </summary>
    /// <example>a1000000-0000-4000-8000-000000000001</example>
    public Guid? AssigneeUserPublicId { get; set; }

    /// <summary>
    /// A prioridade com que o card nasce. Opcional: ausente, o card nasce sem
    /// prioridade. A mesma regra de escolher pelo campo — uma prioridade ativa do
    /// projeto —, e o mesmo evento de prioridade no historico. Recusada na subtarefa.
    /// </summary>
    /// <example>7b2f0c4e-1d3a-4a8e-9f61-0c2b5d9e8a10</example>
    public Guid? PriorityPublicId { get; set; }
}

/// <summary>
/// O titulo e a descricao de um card do time, gravados inteiros. O texto do relato
/// e de quem relatou, e nao passa por aqui.
/// </summary>
public class EditTeamCardDto
{
    /// <summary>O titulo. Obrigatorio, ate 200 caracteres.</summary>
    public string? Title { get; set; }

    /// <summary>A descricao, em Markdown. Vazia apaga.</summary>
    public string? Description { get; set; }

    /// <summary>
    /// O titulo e a descricao <b>de onde a edicao partiu</b> — os que a tela leu ao
    /// abrir o editor. Quando vem, e o card ja nao tem esse texto, a gravacao e
    /// recusada com 409: outra pessoa salvou no meio, e gravar por cima apagaria o que
    /// ela escreveu sem ninguem perceber. Sem ele, grava como sempre.
    ///
    /// <para><b>O texto, e nao a data de alteracao do card.</b> A data muda com qualquer
    /// campo gravado no card — prioridade, coluna, prazo —, e quem so trocou a prioridade enquanto o
    /// outro escrevia a descricao nao fez nada que se perca.</para>
    /// </summary>
    public TeamCardTextDto? Base { get; set; }
}

/// <summary>O titulo e a descricao de um card do time, como a tela os leu.</summary>
public class TeamCardTextDto
{
    /// <summary>O titulo lido.</summary>
    public string? Title { get; set; }

    /// <summary>A descricao lida; nula ou vazia quando nao havia.</summary>
    public string? Description { get; set; }
}

/// <summary>
/// Arquivar ou desarquivar um card.
///
/// <para><b>No relato aberto, arquivar encerra junto</b>, e por isso pede o
/// desfecho e o motivo — o que quem relatou vai ler, e a partir do que pode reabrir
/// ou finalizar. No relato ja encerrado e no card do time, os dois ficam de
/// fora.</para>
/// </summary>
public class ArchiveCardDto
{
    /// <summary>Verdadeiro arquiva; falso desarquiva. Obrigatorio.</summary>
    /// <example>true</example>
    public bool? Archived { get; set; }

    /// <summary>O desfecho, so ao arquivar um relato aberto.</summary>
    /// <example>WontDo</example>
    public PublicOutcomeEnum? Outcome { get; set; }

    /// <summary>O motivo que quem relatou le, so ao arquivar um relato aberto.</summary>
    /// <example>Esta mudança não vai entrar no produto. Obrigado por escrever.</example>
    public string? Reason { get; set; }
}
