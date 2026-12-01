import { useState } from 'react'
import {
  MAX_REOPEN_COMMENT_LENGTH,
  type PublicClosureViewModel,
  type PublicMediaSettingsViewModel,
  type PublicReportViewModel,
  type ReporterFeedbackCredential,
  SATISFACTION_SCALE,
} from '@/contracts'
import { describeError, reportService } from '@/data/publicIndex'
import { AttachmentEditor } from '@/embed/AttachmentEditor'
import { AttachmentPicker } from '@/embed/AttachmentPicker'
import type { AttachmentDraft } from '@/embed/useAttachmentDraft'
import { Button } from '@/shared/components/Button'
import { RequiredMark } from '@/shared/components/RequiredMark'
import { formatDateTime } from '@/shared/lib/datetime'
import { publicOutcomeLabel } from '@/shared/lib/publicOutcomes'
import type { PersonalEntry } from '@/shared/lib/tracking'
import { StarRating, StarRatingValue } from '@/tracking/StarRating'

/**
 * Como o relato terminou — e a vez de quem o escreveu.
 *
 * **É o bloco que fecha a metáfora.** Todo o resto desta página conta o que o time
 * fez; aqui a pessoa responde. "Concluído" é o time dizendo que acabou, e
 * "confirmado" é ela dizendo que chegou — sem o segundo, o produto vira o que o
 * README denuncia.
 *
 * **O motivo em corpo, o desfecho em etiqueta.** A ordem importa: "Não será feito"
 * sozinho é a recusa sem explicação que este produto existe para não repetir. O
 * que responde a pergunta de quem abriu a página é o texto embaixo.
 *
 * **A pergunta vem antes das duas ações, e não junto delas.** Dois botões soltos
 * fariam a pessoa escolher entre dois rótulos; a pergunta — "e para você, isso
 * resolveu?" — diz o que ela está decidindo antes de mostrar as saídas.
 *
 * **Recusar opinar não é ausência de opinião.** "Prefiro não responder" existe
 * mesmo quando a nota é obrigatória, e fica **fora** da escala: dentro dela viraria
 * a nota mais baixa para quem lê depressa, e a média contaria como insatisfação o
 * que foi só recusa em opinar.
 *
 * **Quem reabre não dá nota.** Está dizendo que não resolveu, e avaliar serviço
 * inacabado mede outra coisa. A nota volta a ser pedida se o relato for encerrado
 * de novo.
 *
 * **Quem reabre pode mostrar o que ainda está acontecendo**, e o print nunca segura
 * a reabertura. O texto é gravado primeiro; os arquivos sobem depois, presos a ela.
 * **Os arquivos escolhidos não moram aqui**: reaberto, o relato deixa de ter
 * fechamento e este bloco sai da tela — com a lista dentro dele, ela sairia junto,
 * antes de subir. Quem monta a página guarda a lista e sobe os arquivos.
 */
export function ClosurePanel({
  fechamento,
  aoResponder,
  aoReabrir = aoResponder,
  anexar = null,
  protocolo,
  token,
  pessoal = null,
}: {
  fechamento: PublicClosureViewModel
  /** A resposta da API vira o relato na tela: o que ela mostra é o que ficou gravado. */
  aoResponder: (relato: PublicReportViewModel) => void
  /** A reabertura foi gravada. Quem monta a página troca o relato e sobe os arquivos. */
  aoReabrir?: (relato: PublicReportViewModel) => void
  /**
   * O que dá para anexar ao reabrir, e a lista que quem monta a página guarda.
   * Nulo: a reabertura é só texto.
   */
  anexar?: { midia: PublicMediaSettingsViewModel; rascunho: AttachmentDraft } | null
  protocolo: string
  token: string
  /**
   * A chave e o codigo, ou a chave e o cracha, de quem abriu pela lista pessoal. Nulo
   * quando a pagina veio pelo link.
   */
  pessoal?: PersonalEntry | null
}) {
  const { Actions: acoes } = fechamento

  // O retorno vai pela porta por onde a pagina entrou: o token do link, ou a chave com
  // o codigo pessoal (ou com o cracha) da lista. A nota e de quem relatou, por qualquer
  // caminho que prove isso.
  const credencial: ReporterFeedbackCredential =
    token.length > 0 || !pessoal
      ? { Token: token }
      : 'reporterCode' in pessoal
        ? { Key: pessoal.key, ReporterCode: pessoal.reporterCode }
        : { Key: pessoal.key, IdentityToken: pessoal.identityToken }

  type Modo = 'parado' | 'confirmando' | 'reabrindo'
  const [modo, setModo] = useState<Modo>('parado')
  const [nota, setNota] = useState<number | null>(null)
  const [recusou, setRecusou] = useState(false)
  const [comentario, setComentario] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  async function enviar(
    acao: () => Promise<PublicReportViewModel>,
    depois: (relato: PublicReportViewModel) => void = aoResponder,
  ) {
    // Nem com o editor aberto: a imagem que esta nele ainda nao e a que vai.
    if (enviando || anexar?.rascunho.edicao) return

    setEnviando(true)
    setErro(null)

    try {
      depois(await acao())
    } catch (falha) {
      // O erro fica **aqui dentro**, e não vira a tela inteira: o relato continua
      // na frente da pessoa, e o que falhou foi só a resposta dela.
      setErro(describeError(falha))
    } finally {
      setEnviando(false)
    }
  }

  const textoDaReabertura = comentario.trim()
  const podeReabrir = !acoes.ReopenRequiresComment || textoDaReabertura.length > 0

  return (
    <section className="mt-5 rounded-xl border border-border bg-surface-raised p-5">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="font-semibold text-fg text-lead">Como terminou</h2>
        <span className="rounded-full border border-border px-2 py-px text-caption text-fg-muted">
          {publicOutcomeLabel(fechamento.Outcome)}
        </span>
        <time dateTime={fechamento.ClosedAt} className="text-caption text-fg-muted tabular-nums">
          {formatDateTime(fechamento.ClosedAt)}
        </time>
      </div>

      {/* `whitespace-pre-wrap` pelo mesmo motivo do relato: quem escreveu escreveu
          em linhas, e juntar tudo num parágrafo muda o que foi dito. */}
      <p className="whitespace-pre-wrap break-words text-body text-fg leading-relaxed">
        {fechamento.Reason}
      </p>

      {fechamento.ConfirmedAt && (
        <JaRespondeu fechamento={fechamento} estrelas={acoes.SatisfactionStyle === 'Stars'} />
      )}

      {modo === 'parado' && (acoes.CanConfirm || acoes.CanReopen) && (
        <div className="mt-5 border-border border-t pt-4">
          <p className="mb-3 text-detail text-fg leading-relaxed">E para você, isso resolveu?</p>

          <div className="flex flex-wrap gap-2">
            {acoes.CanConfirm && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  // Sem nota a pedir, confirmar é um clique só — abrir um painel
                  // vazio para a pessoa clicar de novo seria cerimônia.
                  if (acoes.AsksSatisfaction) setModo('confirmando')
                  else
                    void enviar(() =>
                      reportService.confirmReport({
                        TrackingCode: protocolo,
                        ...credencial,
                        Satisfaction: null,
                        SatisfactionDeclined: false,
                      }),
                    )
                }}
                disabled={enviando}
              >
                Sim, resolveu
              </Button>
            )}

            {acoes.CanReopen && (
              <Button size="sm" onClick={() => setModo('reabrindo')} disabled={enviando}>
                Não, ainda não
              </Button>
            )}
          </div>

          {erro && <p className="mt-2.5 text-caption text-error-fg">{erro}</p>}
        </div>
      )}

      {modo === 'confirmando' && (
        <div className="mt-5 border-border border-t pt-4">
          <p className="mb-3 text-detail text-fg leading-relaxed">
            Como foi o atendimento do seu relato?
            {acoes.SatisfactionRequired && <RequiredMark texto="obrigatória" />}
          </p>

          {/* `relative` segura o titulo invisivel da nota aqui dentro (ver o `sr-only` no
              index.css). */}
          <fieldset className="relative mb-3 border-0 p-0">
            <legend className="sr-only">Nota de 1 a 5</legend>

            {acoes.SatisfactionStyle === 'Stars' ? (
              <StarRating
                value={nota}
                onChange={(valor) => {
                  setNota(valor)
                  // Ver a nota da escala em numeros, logo abaixo: escolher desmarca a recusa.
                  setRecusou(false)
                }}
                disabled={enviando}
              />
            ) : (
              <div className="flex flex-wrap items-center gap-1.5">
                {SATISFACTION_SCALE.map((valor) => (
                  <label
                    key={valor}
                    // No toque, 40: os cinco ainda cabem numa linha em 320.
                    // `relative` segura o radio invisivel aqui dentro: sem ele, clicar
                    // rolava o painel do botao para baixo.
                    className={`relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border text-body pointer-coarse:size-10 ${
                      nota === valor
                        ? 'border-accent bg-surface-sunken text-fg'
                        : 'border-border text-fg-muted'
                    }`}
                  >
                    <input
                      type="radio"
                      name="nota"
                      value={valor}
                      checked={nota === valor}
                      onChange={() => {
                        setNota(valor)
                        // Escolher a nota desmarca a recusa: a API recusa os dois
                        // juntos, e deixar a tela mandar isso seria falhar depois de
                        // a pessoa já ter respondido.
                        setRecusou(false)
                      }}
                      className="sr-only"
                      aria-label={`Nota ${valor}`}
                    />
                    <span aria-hidden>{valor}</span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          {/* **Fora da escala, e não o sexto botão dela.** Dentro, a recusa viraria
              a nota mais baixa para quem lê depressa. Existe mesmo quando a nota é
              obrigatória — sem saída, obrigar vira clique sem pensar. */}
          <label className="mb-4 flex cursor-pointer items-center gap-2 text-detail text-fg-muted pointer-coarse:mb-1.5 pointer-coarse:-mt-2.5 pointer-coarse:py-2.5">
            <input
              type="checkbox"
              checked={recusou}
              onChange={(evento) => {
                setRecusou(evento.target.checked)
                if (evento.target.checked) setNota(null)
              }}
              className="size-3.5 accent-accent"
            />
            Prefiro não responder
          </label>

          {erro && <p className="mb-2.5 text-caption text-error-fg">{erro}</p>}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              disabled={enviando || (acoes.SatisfactionRequired && nota === null && !recusou)}
              onClick={() =>
                void enviar(
                  () =>
                    reportService.confirmReport({
                      TrackingCode: protocolo,
                      ...credencial,
                      Satisfaction: nota,
                      SatisfactionDeclined: recusou,
                    }),
                  // Confirmado, o fechamento continua na tela — agora dizendo o que ela
                  // respondeu. A escala ficaria embaixo, pedindo uma nota que a API
                  // já recusa.
                  (novo) => {
                    aoResponder(novo)
                    setModo('parado')
                  },
                )
              }
            >
              {enviando ? 'Enviando…' : 'Enviar'}
            </Button>
            <Button variant="quiet" size="sm" disabled={enviando} onClick={() => setModo('parado')}>
              Voltar
            </Button>
          </div>
        </div>
      )}

      {modo === 'reabrindo' && (
        // Colar em qualquer lugar da reabertura anexa, como na resposta. Texto
        // colado continua sendo texto.
        <div
          className="mt-5 border-border border-t pt-4"
          // Durante o envio a lista está travada: o que entrasse agora não subiria.
          onPaste={anexar && !enviando ? anexar.rascunho.colar : undefined}
        >
          <label htmlFor="motivo-da-reabertura" className="mb-1.5 block text-detail text-fg">
            O que ainda está acontecendo?
            {acoes.ReopenRequiresComment && <RequiredMark />}
          </label>
          <p className="mb-2 text-caption text-fg-muted leading-relaxed">
            Isso vai para quem cuida do seu relato, e é o que ajuda a chegar mais perto desta vez.
          </p>

          <textarea
            id="motivo-da-reabertura"
            value={comentario}
            onChange={(evento) => setComentario(evento.target.value)}
            maxLength={MAX_REOPEN_COMMENT_LENGTH}
            required={acoes.ReopenRequiresComment}
            disabled={enviando}
            rows={3}
            className="mb-3 block w-full resize-y rounded-lg border border-border bg-surface px-2.5 py-2 text-body text-fg leading-relaxed disabled:opacity-60"
          />

          {/* Arquivo e colagem, e não captura: esta página não é o site onde o
              problema acontece, e capturar daqui mostraria a própria página. */}
          {anexar && (
            <div className="mb-3">
              {/* Só antes da primeira imagem: com ela na lista, a frase ficaria entre o
                  texto e a imagem, que vai logo abaixo dele. */}
              {anexar.rascunho.anexos.length === 0 && (
                <p className="mb-2 text-caption text-fg-muted leading-relaxed">
                  {/* "Print" só onde imagem é aceita: com só arquivo, colar um print
                      seria recusado. */}
                  {anexar.midia.Kinds.some((kind) => kind.Kind === 'Image')
                    ? 'Se ajudar, anexe um print do que ainda está acontecendo.'
                    : 'Se ajudar, anexe um arquivo que mostre o que ainda está acontecendo.'}
                </p>
              )}
              <AttachmentPicker
                media={anexar.midia}
                anexos={anexar.rascunho.anexos}
                recusa={anexar.rascunho.recusa}
                onAdd={(arquivos) => void anexar.rascunho.adicionar(arquivos)}
                onRemove={anexar.rascunho.remover}
                onEdit={anexar.rascunho.editar}
                onResize={anexar.rascunho.redimensionar}
                disabled={enviando}
              />
            </div>
          )}

          {erro && <p className="mb-2.5 text-caption text-error-fg">{erro}</p>}

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              size="sm"
              // Arquivo ainda entrando na lista nao subiria, e sumiria com este
              // bloco. Ver `preparando` em useAttachmentDraft.
              disabled={enviando || !podeReabrir || (anexar?.rascunho.preparando ?? false)}
              onClick={() =>
                // **A reabertura primeiro, e só ela.** Os arquivos vão depois, por
                // quem monta a página: o texto nunca espera o envio.
                void enviar(
                  () =>
                    reportService.reopenReport({
                      TrackingCode: protocolo,
                      ...credencial,
                      Comment: textoDaReabertura.length > 0 ? textoDaReabertura : null,
                    }),
                  aoReabrir,
                )
              }
            >
              {enviando ? 'Enviando…' : 'Reabrir o relato'}
            </Button>
            <Button variant="quiet" size="sm" disabled={enviando} onClick={() => setModo('parado')}>
              Voltar
            </Button>
          </div>
        </div>
      )}

      {/* A imagem aberta no editor. Ver `AttachmentEditor`. */}
      {anexar && <AttachmentEditor draft={anexar.rascunho} />}
    </section>
  )
}

/**
 * O que a pessoa já respondeu.
 *
 * **Os três estados aparecem diferentes**, e não é detalhe: "deu 4", "preferiu não
 * responder" e "não respondeu" são fatos distintos, e mostrá-los iguais aqui
 * ensinaria a lê-los iguais no relatório depois.
 */
function JaRespondeu({
  fechamento,
  estrelas,
}: {
  fechamento: PublicClosureViewModel
  estrelas: boolean
}) {
  return (
    <div className="mt-4 rounded-lg border border-border bg-surface-sunken px-3.5 py-3">
      <p className="text-detail text-fg leading-relaxed">
        Você confirmou que isso resolveu.{' '}
        {fechamento.Satisfaction !== null && !estrelas && (
          <span className="text-fg-muted">Sua nota: {fechamento.Satisfaction} de 5.</span>
        )}
        {fechamento.SatisfactionDeclined && (
          <span className="text-fg-muted">Você preferiu não dar uma nota.</span>
        )}
      </p>
      {/* Em estrelas, a nota ganha linha propria: as estrelas e o "4 de 5" juntos, e nao as
          estrelas soltas no fim da frase de cima. */}
      {fechamento.Satisfaction !== null && estrelas && (
        <p className="mt-1.5 flex items-center gap-2 text-detail text-fg-muted">
          <StarRatingValue value={fechamento.Satisfaction} />
          <span>Sua nota: {fechamento.Satisfaction} de 5.</span>
        </p>
      )}
    </div>
  )
}
