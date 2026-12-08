import type { PublicStageViewModel } from '@/contracts'
import { cn } from '@/shared/lib/cn'
import { formatDateTime } from '@/shared/lib/datetime'

/**
 * Um passo da linha do tempo, com a chave que o identifica. A pagina de acompanhamento
 * usa o rotulo (a API nao repete rotulo na mesma jornada); a previa do painel, o
 * identificador da etapa.
 */
export type JourneyStage = Omit<PublicStageViewModel, 'IsCurrent' | 'ReplyReceived'> & {
  id: string
  /** So na pagina publica: a previa do painel nao tem resposta de ninguem. */
  ReplyReceived?: boolean
}

/**
 * Por onde o relato passou, onde ele esta, e o que vem depois.
 *
 * **Os tres passos que a pessoa quer saber, em uma leitura.** Uma palavra dizendo so
 * onde ele esta responderia um terco da pergunta e calaria o resto.
 *
 * **Tudo antes do passo atual aparece percorrido, mesmo o que o time pulou.** Um relato
 * pode pular etapas, e o passo pulado sem marca, antes do atual, deixava quem relatou
 * em duvida se ele ainda ia acontecer. Ele sai preenchido como os outros, so sem data:
 * a data continua sendo so de quando o relato chegou de verdade.
 *
 * **Depois do atual, tudo volta a faltar**, mesmo o que tem data. O relato que voltou
 * (reaberto por quem relatou, ou devolvido pelo time) ja passou por eles, mas a linha
 * conta onde ele esta agora: o "Concluído" cheio, com data e a frase de encerrado, logo
 * abaixo do passo atual, dizia que o relato tinha acabado e recomecado ao mesmo tempo.
 * A data da passagem anterior tambem sai, pelo mesmo motivo.
 *
 * **Jornada vazia e projeto sem jornada**, e a tela diz isso em vez de prometer
 * movimento que nao vai acontecer.
 *
 * Mora em `shared` porque e o mesmo desenho em dois lugares: a pagina que quem relatou
 * abre pelo link e a previa do Andamento público, no painel. Configurar a jornada
 * olhando para outra forma faria escrever etapa que so funciona na lista do painel.
 *
 * `onSelect` so existe na previa: o rotulo vira botao, e quem configura escolhe em qual
 * etapa quer ver o relato. Na pagina publica o passo atual e o da API, e nada e clicavel.
 */
export function PublicJourney({
  stages,
  currentId,
  onSelect,
  className,
}: {
  stages: readonly JourneyStage[]
  /** A chave do passo em que o relato esta agora. Nula: ainda nao entrou na jornada. */
  currentId: string | null
  /** So na previa: escolher em qual passo o relato esta. */
  onSelect?: (id: string) => void
  className?: string
}) {
  if (stages.length === 0) {
    return (
      <div className={cn('rounded-xl border border-border bg-surface-sunken px-5 py-4', className)}>
        <p className="text-detail text-fg leading-relaxed">
          Ainda não há andamento para mostrar. Quem cuida deste site já pode ver o seu relato.
        </p>
      </div>
    )
  }

  const indiceAtual = currentId === null ? -1 : stages.findIndex((passo) => passo.id === currentId)
  const temAtual = indiceAtual >= 0
  /**
   * Ja passou: esta antes do atual (inclusive o pulado). Sem passo atual, vale a data, que
   * e tudo o que se sabe. Depois do atual, nunca: o relato que voltou mostra o que falta.
   */
  const percorrido = (index: number) =>
    temAtual ? index < indiceAtual : stages[index]?.ReachedAt != null
  /** A data so ate o passo atual: depois dele, seria a de uma passagem que ja nao vale. */
  const mostraData = (index: number) => !temAtual || index <= indiceAtual

  return (
    <section className={cn('rounded-xl border border-border bg-surface-raised p-5', className)}>
      <h2 className="mb-1 font-semibold text-fg text-lead">Andamento</h2>
      {/* **A frase promete o que a pagina faz, e nada alem.** Com o relato aberto, a tela
          recebe do servidor o que muda (o acompanhamento ao vivo, ver `TrackingReport`), e
          a linha anda sem recarregar. Ela nao busca sozinha: cada abertura grava uma
          visualizacao, e buscar de tempos em tempos encheria o historico de leituras que
          ninguem fez. */}
      <p className="mb-5 text-detail text-fg-muted leading-relaxed">
        {!temAtual
          ? 'O seu relato ainda não entrou nesta jornada. Ele está registrado e aguardando.'
          : 'Enquanto esta tela estiver aberta, ela mostra na hora onde o seu relato está, sem você precisar avisar ninguém'}
      </p>

      <ol className="flex flex-col">
        {stages.map((passo, index) => {
          const atual = passo.id === currentId
          return (
            <li key={passo.id} className="flex gap-3">
              {/* A coluna do marcador e da linha. A linha para no penultimo, senao ela
                  desce para fora do ultimo passo e a jornada parece continuar. */}
              <div className="flex flex-none flex-col items-center">
                <Marcador atual={atual} percorrido={percorrido(index)} />
                {/* Cheia ate o passo seguinte quando ele ja foi alcancado: a linha diz por
                    onde o relato ja andou. */}
                {index < stages.length - 1 && (
                  <div
                    className={`w-px flex-1 ${index + 1 === indiceAtual || percorrido(index + 1) ? 'bg-fg-muted' : 'bg-border'}`}
                  />
                )}
              </div>

              <div className={`min-w-0 flex-1 ${index < stages.length - 1 ? 'pb-5' : ''}`}>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  {onSelect ? (
                    <button
                      type="button"
                      aria-pressed={atual}
                      aria-label={`Ver o relato em ${passo.Label}`}
                      onClick={() => onSelect(passo.id)}
                      className={cn(
                        'rounded text-left underline-offset-4 hover:underline pointer-coarse:-my-3 pointer-coarse:py-3',
                        atual ? 'font-medium text-body text-fg' : 'text-body text-fg-muted',
                      )}
                    >
                      {passo.Label}
                    </button>
                  ) : (
                    <span
                      className={
                        atual ? 'font-medium text-body text-fg' : 'text-body text-fg-muted'
                      }
                    >
                      {passo.Label}
                    </span>
                  )}
                  {atual && (
                    <span className="rounded-full border border-border px-2 py-px text-caption text-fg-muted">
                      agora
                    </span>
                  )}
                  {passo.ReachedAt !== null && mostraData(index) && (
                    <span className="text-caption text-fg-muted tabular-nums">
                      {formatDateTime(passo.ReachedAt)}
                    </span>
                  )}
                </div>

                {/* A vez de quem relatou ja passou: a frase do passo ("precisa de uma
                    resposta sua") e o depois ("assim que voce responder") falariam do que ela
                    ja fez. Fica assim ate o time mover o card. */}
                <p className="mt-0.5 text-detail text-fg-muted leading-relaxed">
                  {atual && passo.ReplyReceived
                    ? 'Sua resposta chegou à equipe, que continua de onde parou.'
                    : passo.Description}
                </p>

                {/* "O que vem depois" so no passo atual: nos outros ele e ruido (no que ja
                    passou, o depois ja aconteceu; no que nao chegou, a frase do proprio
                    passo ja diz o que vai acontecer). */}
                {atual && !passo.ReplyReceived && passo.NextStep !== null && (
                  <p className="mt-1.5 text-caption text-fg-muted leading-relaxed">
                    {passo.NextStep}
                  </p>
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/**
 * O ponto de cada passo: cheio no que ja foi percorrido (inclusive o pulado, antes do
 * atual), anel no passo atual, vazio no que ainda nao chegou (ou nao chegou de novo).
 *
 * **A forma carrega a informacao junto com a cor**, porque cor sozinha nao e lida por
 * quem nao a distingue — e esta e a tela que qualquer pessoa abre do telefone.
 *
 * **E os tres estados tem nome**, em vez de o ponto ser decorativo: sem isso, quem usa
 * leitor de tela teria so a presenca ou ausencia da data para adivinhar o que ja
 * aconteceu.
 */
function Marcador({ atual, percorrido }: { atual: boolean; percorrido: boolean }) {
  if (atual) {
    return (
      <span
        role="img"
        aria-label="Passo atual"
        className="mt-1 size-2.5 flex-none rounded-full border-2 border-fg bg-surface-raised"
      />
    )
  }

  if (!percorrido) {
    return (
      <span
        role="img"
        aria-label="Ainda não chegou aqui"
        className="mt-1 size-2.5 flex-none rounded-full border border-border"
      />
    )
  }

  return (
    <span
      role="img"
      aria-label="Já passou por aqui"
      className="mt-1 size-2.5 flex-none rounded-full bg-fg-muted"
    />
  )
}
