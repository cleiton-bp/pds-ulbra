import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import {
  MAX_NOTIFICATION_VOLUME,
  MIN_NOTIFICATION_VOLUME,
  type NotificationKind,
  type NotificationSettingsViewModel,
  type NotificationSound,
  type SaveNotificationSettingsRequest,
} from '@/contracts'
import { describeError, notificationService } from '@/data'
import { useSessionStore } from '@/features/auth/sessionStore'
import { DeleteAccountDialog } from '@/features/profile/DeleteAccountDialog'
import { Button } from '@/shared/components/Button'
import { initialsOf } from '@/shared/components/cardFace'
import { Modal } from '@/shared/components/Modal'
import { Select } from '@/shared/components/Select'
import { Skeleton } from '@/shared/components/Skeleton'
import { useAsyncResource } from '@/shared/hooks/useAsyncResource'
import { useScrollEdges } from '@/shared/hooks/useScrollEdges'
import { cn } from '@/shared/lib/cn'
import {
  NOTIFICATION_KIND_LABELS,
  NOTIFICATION_SOUNDS,
  playNotificationSound,
} from '@/shared/lib/notificationSounds'
import { PROFILE_SOUNDS_SECTION, useProfileDialogStore } from '@/shared/lib/profileDialogStore'

/** Quanto o volume espera depois do ultimo movimento para gravar: uma gravacao por ajuste. */
const VOLUME_MS = 400

/** O volume que volta quando a pessoa tira o mudo sem nunca ter tido outro. */
const VOLUME_PADRAO = 60

/**
 * Centralizado no computador; no celular, a tela inteira, porque a caixa estreita no meio
 * deixava as escolhas de som espremidas. Quem rola e o corpo do `Modal`, com o titulo e o
 * X sempre a vista.
 */
const CAIXA =
  'flex max-h-[calc(100dvh-2rem)] flex-col lg:h-[min(34rem,calc(100dvh-2rem))] max-sm:inset-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:p-5 max-sm:[--modal-pad:1.25rem]'

/**
 * Os tipos que so chegam a quem administra o projeto. Ficam num grupo proprio, com o
 * titulo dizendo para quem sao, em vez de "(quem administra)" repetido em cada rotulo.
 * Quem nao administra escolhe o som assim mesmo, e ele vale no dia em que passar a
 * administrar.
 */
const SO_PARA_QUEM_ADMINISTRA: NotificationKind[] = ['OriginPending', 'ReportsPaused']

/**
 * **Quando cada som toca, e como o aviso chega.** So o nome ("Um domínio novo manda
 * relato") nao dizia de onde o som vinha nem o que fazer com ele: cada linha tem um
 * "Quando toca", que abre a frase de quando ele toca e o aviso de exemplo, desenhado como
 * o sino desenha (o ponto de nao lido, a frase, o comentario na mencao, o projeto e a hora).
 */
const QUANDO_TOCA: Record<
  NotificationKind,
  { quando: string; frase: ReactNode; comentario?: string }
> = {
  Mention: {
    quando: 'Toca quando alguém do time escreve @ e o seu nome num comentário entre o time.',
    frase: (
      <>
        Ana Souza mencionou você em <span className="tabular-nums">#42</span> O botão de pagar não
        responde
      </>
    ),
    comentario: 'Consegue olhar isso ainda hoje?',
  },
  Assignment: {
    quando: 'Toca quando alguém do time escolhe você como responsável por um card.',
    frase: (
      <>
        Bruno Lima escolheu você como responsável por <span className="tabular-nums">#57</span>{' '}
        Cupom some ao voltar ao carrinho
      </>
    ),
  },
  ReporterReplied: {
    quando:
      'Toca quando quem relatou responde ao pedido de informação de um card que você pediu ou de que é responsável.',
    frase: (
      <>
        Quem relatou respondeu ao pedido em <span className="tabular-nums">#42</span> O botão de
        pagar não responde
      </>
    ),
  },
  OriginPending: {
    quando:
      'Toca quando chega o primeiro relato de um domínio que ainda não foi permitido nem bloqueado em Domínios.',
    frase: 'loja.exemplo.com mandou um relato: permitir ou bloquear?',
  },
  ReportsPaused: {
    quando:
      'Toca quando chegam relatos demais em pouco tempo e os novos envios do projeto ficam pausados por alguns minutos.',
    frase: 'Muitos relatos vindos de loja.exemplo.com: novos envios pausados por 15 min',
  },
}

/**
 * Depois de a explicacao abrir (ela cresce em 300 ms), traz o fim dela para dentro da area
 * que rola, se ficou embaixo da borda: a coluna dos sons na tela larga, o corpo do dialogo
 * no celular. Quem ja esta vendo tudo nao e rolado (`nearest`).
 */
function mostrarAoAbrir(id: string) {
  const semMovimento = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  window.setTimeout(
    () =>
      document
        .getElementById(id)
        ?.scrollIntoView?.({ block: 'nearest', behavior: semMovimento ? 'auto' : 'smooth' }),
    semMovimento ? 0 : 320,
  )
}

/** A coluna dos controles nas linhas: o som e o volume ficam com a mesma largura. */
const CONTROLES = 'flex w-full items-center gap-1.5 sm:w-60'

/**
 * O perfil da pessoa: quem ela e (o nome, o e-mail e a foto vem da conta Google, e a
 * conta propria nasceu no primeiro acesso) e o som de cada aviso.
 *
 * **E um dialogo, e nao uma pagina**: abre sobre a tela em que a pessoa esta, pelo menu
 * da conta ou pelo "Preferências de aviso" do sino, sem trocar o endereco. Fechar (X, Esc
 * ou clique fora) deixa a pessoa onde estava, com o foco no botao que abriu. Quem abre e
 * o `profileDialogStore`; este componente fica montado nas duas cascas.
 *
 * **O desenho e uma lista, e nao cartoes.** Quem a pessoa e fica no alto, solto, e uma
 * linha fina separa os sons: uma lista de linhas com o rotulo a esquerda e o controle a
 * direita, como numa tela de ajustes. A versao anterior empilhava cartao dentro de secao
 * dentro do dialogo, com um titulo "Você" sobre o proprio nome e a explicacao dos sons
 * antes de quem a pessoa era; cabia mal e parecia montada.
 *
 * **Duas colunas na tela larga, para nao rolar.** Empilhados, o alto, os sons e a exclusao
 * passavam da altura de um notebook. Do `lg` para cima, quem a pessoa e fica a esquerda,
 * com a exclusao da conta no pe da coluna, e os sons, que sao a parte alta, a direita. No
 * celular e na tela estreita, uma coluna so, na mesma ordem de leitura.
 *
 * **Na tela larga, a moldura nao muda de tamanho.** A altura e fixa, a do conteudo fechado,
 * e quem rola e so a coluna dos sons: abrir um "Quando toca" empurrava o dialogo inteiro
 * para baixo e para cima, com o perfil e a exclusao indo junto. Agora o lado da pessoa fica
 * parado, e a explicacao aberta rola para dentro da coluna, se ficou embaixo da borda. A
 * coluna avanca ate a borda do dialogo e recua por dentro: a barra de rolagem fica no
 * canto, longe dos controles, como em todo dialogo (ver o corpo do `Modal`).
 *
 * **Uma rolagem so**: o corpo do `Modal` ja rola. Um segundo contêiner com rolagem aqui
 * dentro, com margem negativa para chegar a borda, passava da largura do primeiro e
 * abria uma barra de rolagem lateral.
 *
 * **Escolher toca e grava**: escolher um som e experimentar, e o "Salvar" no fim dobrava
 * os cliques (e sair sem salvar perdia a escolha). Vale em todos os projetos, e em
 * qualquer computador, porque fica guardado na pessoa.
 */
export function ProfileDialog() {
  const open = useProfileDialogStore((state) => state.open)
  const closeProfile = useProfileDialogStore((state) => state.closeProfile)
  const corpo = useRef<HTMLDivElement>(null)

  /**
   * A secao pedida ao abrir (os sons, vindo do sino), rolada para o topo do corpo e com o
   * foco no titulo dela: quem chegou pelo teclado continua dali, e o leitor de tela
   * anuncia onde esta. Sem secao, ou sem achar, o foco vai para o X, como nos outros.
   */
  function secaoPedida(): HTMLElement | null {
    const id = useProfileDialogStore.getState().section
    if (!id) return null
    const alvo = document.getElementById(id)
    if (!alvo || !corpo.current?.contains(alvo)) return null
    alvo.scrollIntoView?.({ block: 'start' })
    const titulo = /^H[1-6]$/.test(alvo.tagName) ? alvo : alvo.querySelector<HTMLElement>('h2, h3')
    if (!titulo) return alvo
    // O `tabindex` fica: o menu que abriu devolve o foco ao botao dele um instante depois,
    // e o dialogo o traz de volta para o ultimo focado, que precisa continuar focavel.
    if (!titulo.hasAttribute('tabindex')) titulo.tabIndex = -1
    return titulo
  }

  return (
    <Modal
      open={open}
      onOpenChange={(aberto) => {
        if (!aberto) closeProfile()
      }}
      title="Perfil"
      // A frase dos sons descreve o dialogo: o leitor de tela diz, ao abrir, que tudo
      // grava sozinho.
      describedBy="perfil-sons-texto"
      closeButton
      // Na tela larga, duas colunas e quase o dobro da largura: quem a pessoa e a esquerda,
      // os sons a direita, e tudo cabe sem rolar. Abaixo disso, uma coluna, como antes.
      width="w-[min(36rem,calc(100vw-2rem))] lg:w-[min(60rem,calc(100vw-2rem))]"
      className={CAIXA}
      // Na tela larga o corpo nao rola: quem rola e a coluna dos sons, com a barra no canto.
      // Ele tambem deixa de recortar, para a coluna chegar ate a borda do dialogo.
      bodyClassName="lg:overflow-visible lg:[scrollbar-gutter:auto]"
      initialFocus={secaoPedida}
      // O menu que abriu ja fechou: o foco volta ao botao dele, se ainda esta na tela.
      fallbackFocus={() => {
        const botao = useProfileDialogStore.getState().returnFocusTo
        return botao?.isConnected ? botao : null
      }}
    >
      {/* Na tela larga ocupa a altura do corpo inteira, para a coluna dos sons rolar por dentro. */}
      <div ref={corpo} className="pb-1 lg:h-full lg:min-h-0 lg:pb-0">
        <ProfileContent />
      </div>
    </Modal>
  )
}

type Gravacao = 'nada' | 'salvando' | 'salvo' | 'falhou'

function ProfileContent() {
  const user = useSessionStore((state) => state.user)
  const { data, failed, reload } = useAsyncResource(
    useCallback(() => notificationService.getSettings(), []),
  )
  // Mora aqui, e nao nos sons, para o estado aparecer ao lado do titulo da secao.
  const [gravacao, setGravacao] = useState<Gravacao>('nada')
  const [excluindo, setExcluindo] = useState(false)
  // Na tela larga a coluna dos sons rola sozinha: a borda que esconde conteudo esmaece, a
  // dica de que ha mais acima ou abaixo, em vez do texto cortado seco na borda.
  const bordasDosSons = useScrollEdges()

  return (
    // A grade so nasce no `lg`: abaixo dele as tres partes empilham na ordem do codigo. Na
    // grade, a altura e a da moldura: quem a pessoa e no alto da coluna da esquerda, a
    // exclusao no pe, e os sons, que podem crescer, com a rolagem deles.
    <div className="lg:grid lg:h-full lg:min-h-0 lg:grid-cols-[15rem_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-x-8">
      <section
        aria-label="Você"
        className="lg:col-start-1 lg:row-start-1 lg:min-h-0 lg:overflow-y-auto"
      >
        <div className="flex items-center gap-4 lg:flex-col lg:items-start lg:gap-3">
          {user?.AvatarUrl ? (
            <img
              src={user.AvatarUrl}
              alt=""
              width={56}
              height={56}
              className="size-14 flex-none rounded-full ring-1 ring-border"
              referrerPolicy="no-referrer"
            />
          ) : (
            // Sem foto, as iniciais no mesmo lugar: o alto nao muda de forma de uma conta
            // para outra.
            <span
              aria-hidden
              className="flex size-14 flex-none items-center justify-center rounded-full bg-surface-sunken font-medium text-fg-muted text-lead uppercase"
            >
              {initialsOf(user?.Name || user?.Email || '?')}
            </span>
          )}
          <dl className="min-w-0 lg:w-full">
            <dt className="sr-only">Nome</dt>
            <dd className="truncate font-semibold text-fg text-lead">{user?.Name ?? 'Sem nome'}</dd>
            <dt className="sr-only">E-mail</dt>
            {/* Na coluna estreita o e-mail inteiro quebra a linha, em vez de sumir nas reticencias. */}
            <dd className="truncate text-detail text-fg-muted lg:whitespace-normal lg:break-all">
              {user?.Email ?? 'sem e-mail'}
            </dd>
            <dt className="mt-1.5 inline text-caption text-fg-muted">Sua conta: </dt>
            <dd className="inline text-caption text-fg">{user?.Account.Name ?? 'Sem nome'}</dd>
          </dl>
        </div>
        {/* Na coluna do nome (a foto tem 56 px e o vao 16), e nao solta embaixo da foto. Na
            tela larga a foto fica em cima, e a frase acompanha o resto, sem recuo. */}
        <p className="mt-2 pl-18 text-caption text-fg-muted lg:pl-0">
          O nome, o e-mail e a foto vêm da sua conta Google.
        </p>
      </section>

      <section
        ref={bordasDosSons.ref}
        id={PROFILE_SOUNDS_SECTION}
        aria-labelledby="perfil-avisos"
        className={cn(
          'mt-5 border-border border-t pt-5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:min-h-0 lg:overflow-y-auto lg:overscroll-contain lg:-mr-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pr-6 lg:pl-8 lg:[scrollbar-gutter:stable] lg:esmaece-nas-bordas',
          bordasDosSons.acima && 'lg:[--esmaece-acima:1.5rem]',
          bordasDosSons.abaixo && 'lg:[--esmaece-abaixo:1.5rem]',
        )}
      >
        {/* Um embrulho so: e ele que o `useScrollEdges` observa crescer quando um "Quando toca" abre. */}
        <div>
          <div className="flex items-center justify-between gap-3">
            <h3 id="perfil-avisos" className="font-semibold text-body text-fg">
              Sons dos avisos
            </h3>
            <EstadoDaGravacao gravacao={gravacao} />
          </div>
          <p id="perfil-sons-texto" className="mt-1 text-detail text-fg-muted leading-relaxed">
            Tocam quando um aviso chega no sino com o painel aberto, valem em todos os projetos e
            ficam salvos assim que você escolhe.
          </p>
          {data ? (
            <SoundSettings inicial={data} gravacao={gravacao} onGravacao={setGravacao} />
          ) : failed ? (
            <div className="mt-4 rounded-xl border border-border p-5">
              <p className="mb-3.5 text-body text-fg-muted">Não deu para carregar os sons agora.</p>
              <Button onClick={reload}>Tentar de novo</Button>
            </div>
          ) : (
            <Skeleton className="mt-4 h-56 w-full" />
          )}
        </div>
      </section>

      {/* No fim, depois de tudo, e sem cor de alarme ate a pessoa pedir: quem abre o
          Perfil para escolher um som nao precisa tropecar na exclusao. Na tela larga, no pe
          da coluna de quem a pessoa e. O dialogo e que explica o que some e como desfazer. */}
      <section
        aria-labelledby="perfil-excluir"
        className="mt-6 border-border border-t pt-5 lg:col-start-1 lg:row-start-2 lg:pt-4"
      >
        <h3 id="perfil-excluir" className="font-semibold text-body text-fg">
          Excluir a conta
        </h3>
        <p className="mt-1 text-detail text-fg-muted leading-relaxed">
          Apaga a sua conta e os seus projetos, com 24 horas para desistir.
        </p>
        <Button variant="quiet" className="mt-3" onClick={() => setExcluindo(true)}>
          Excluir a conta
        </Button>
      </section>
      {excluindo && <DeleteAccountDialog onClose={() => setExcluindo(false)} />}
    </div>
  )
}

/**
 * "Salvando…" e "Salvo", ao lado do titulo, numa regiao anunciada. Ali nao ocupa uma linha
 * so para ele no fim da lista, que ficava vazia quase o tempo todo. A falha tem texto
 * mais longo e o botao de tentar de novo: aparece embaixo dos sons.
 */
function EstadoDaGravacao({ gravacao }: { gravacao: Gravacao }) {
  return (
    <div role="status" className="min-h-5 text-caption text-fg-muted">
      {gravacao === 'salvando' && (
        <span key="salvando" className="animate-fade-in">
          Salvando…
        </span>
      )}
      {gravacao === 'salvo' && (
        <span key="salvo" className="flex animate-fade-in items-center gap-1">
          <svg
            viewBox="0 0 12 12"
            className="size-3 flex-none text-chip-green-glyph"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M2.5 6.3 4.8 8.6 9.5 3.9" />
          </svg>
          Salvo
        </span>
      )}
    </div>
  )
}

function SoundSettings({
  inicial,
  gravacao,
  onGravacao,
}: {
  inicial: NotificationSettingsViewModel
  gravacao: Gravacao
  onGravacao: (gravacao: Gravacao) => void
}) {
  const [volume, setVolume] = useState(inicial.Volume)
  const [sons, setSons] = useState(inicial.Sounds)
  const [erro, setErro] = useState<string | null>(null)
  /** O ultimo som tocado, para as ondas do botao dele acenderem: a `vez` reinicia o desenho. */
  const [toque, setToque] = useState<{ tipo: NotificationKind; vez: number } | null>(null)
  /** Os "Quando toca" abertos: cada linha abre e fecha o seu. */
  const [explicados, setExplicados] = useState<ReadonlySet<NotificationKind>>(() => new Set())
  function alternarExplicacao(tipo: NotificationKind) {
    setExplicados((atuais) => {
      const proximos = new Set(atuais)
      if (proximos.has(tipo)) proximos.delete(tipo)
      else proximos.add(tipo)
      return proximos
    })
  }
  const idVolume = useId()
  const idCampo = useId()
  /** O volume de antes do mudo: tirar o mudo volta a ele, e nao a um numero qualquer. */
  const antesDoMudo = useRef(inicial.Volume > 0 ? inicial.Volume : VOLUME_PADRAO)

  // O perfil segue o que chegou do servidor quando ele muda (outra aba salvou).
  useEffect(() => {
    setVolume(inicial.Volume)
    setSons(inicial.Sounds)
  }, [inicial])

  /** A gravacao mais nova: a resposta de uma mais velha, chegando depois, nao diz nada. */
  const vez = useRef(0)
  /** O volume esperando a pessoa soltar o controle, gravado ao fechar o perfil se faltar. */
  const pendente = useRef<{
    timer: ReturnType<typeof setTimeout>
    pedido: SaveNotificationSettingsRequest
  } | null>(null)

  const gravar = useCallback(
    async (pedido: SaveNotificationSettingsRequest) => {
      if (pendente.current) {
        clearTimeout(pendente.current.timer)
        pendente.current = null
      }
      const minha = ++vez.current
      onGravacao('salvando')
      setErro(null)
      try {
        await notificationService.saveSettings(pedido)
        if (minha === vez.current) onGravacao('salvo')
      } catch (falha) {
        if (minha === vez.current) {
          onGravacao('falhou')
          setErro(describeError(falha, 'salvar a sua escolha'))
        }
      }
    },
    [onGravacao],
  )

  // Fechou o perfil com o volume esperando: grava assim mesmo, e a escolha nao se perde.
  useEffect(
    () => () => {
      if (pendente.current) {
        clearTimeout(pendente.current.timer)
        void notificationService.saveSettings(pendente.current.pedido).catch(() => {})
        pendente.current = null
      }
    },
    [],
  )

  function tocar(tipo: NotificationKind, som: NotificationSound) {
    playNotificationSound(som, volume)
    if (som !== 'None' && volume > 0) setToque({ tipo, vez: Date.now() })
  }

  function escolher(tipo: NotificationKind, som: NotificationSound) {
    const novos = sons.map((linha) => (linha.Kind === tipo ? { ...linha, Sound: som } : linha))
    setSons(novos)
    tocar(tipo, som)
    void gravar({ Volume: volume, Sounds: novos })
  }

  function mudarVolume(valor: number) {
    setVolume(valor)
    if (valor > 0) antesDoMudo.current = valor
    if (pendente.current) clearTimeout(pendente.current.timer)
    const pedido = { Volume: valor, Sounds: sons }
    pendente.current = { pedido, timer: setTimeout(() => void gravar(pedido), VOLUME_MS) }
  }

  // O alto-falante ao lado do volume liga e desliga o som de uma vez, e grava na hora.
  function alternarMudo() {
    const valor = volume === 0 ? antesDoMudo.current : 0
    setVolume(valor)
    void gravar({ Volume: valor, Sounds: sons })
    if (valor > 0) ouvirVolume(valor)
  }

  // Soltar o controle toca o som da mencao no volume novo, senao o primeiro que toca.
  function ouvirVolume(valor = volume) {
    const som =
      sons.find((linha) => linha.Kind === 'Mention' && linha.Sound !== 'None')?.Sound ??
      sons.find((linha) => linha.Sound !== 'None')?.Sound
    if (som) playNotificationSound(som, valor)
  }

  const pessoais = sons.filter((linha) => !SO_PARA_QUEM_ADMINISTRA.includes(linha.Kind))
  const deQuemAdministra = sons.filter((linha) => SO_PARA_QUEM_ADMINISTRA.includes(linha.Kind))
  const cheio =
    ((volume - MIN_NOTIFICATION_VOLUME) / (MAX_NOTIFICATION_VOLUME - MIN_NOTIFICATION_VOLUME)) * 100

  function linhaDeSom(linha: { Kind: NotificationKind; Sound: NotificationSound }) {
    const rotulo = NOTIFICATION_KIND_LABELS[linha.Kind]
    const campo = `${idCampo}-${linha.Kind}`
    const tocando = toque?.tipo === linha.Kind
    const explicado = explicados.has(linha.Kind)
    const idExplicacao = `${campo}-quando`
    return (
      <Linha
        key={linha.Kind}
        rotulo={
          <label htmlFor={campo} className="text-body text-fg leading-snug">
            {rotulo}
          </label>
        }
        alternador={
          <button
            type="button"
            onClick={() => {
              if (!explicado) mostrarAoAbrir(idExplicacao)
              alternarExplicacao(linha.Kind)
            }}
            aria-expanded={explicado}
            aria-controls={idExplicacao}
            className="inline-flex justify-self-start items-center gap-1 rounded text-caption text-fg-muted transition-colors hover:text-fg pointer-coarse:-my-1.5 pointer-coarse:py-1.5"
          >
            <svg
              viewBox="0 0 12 12"
              aria-hidden
              className={cn(
                'size-2.5 flex-none transition-transform duration-300 ease-out motion-reduce:transition-none',
                explicado && 'rotate-90',
              )}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m4.5 2.5 3.5 3.5-3.5 3.5" />
            </svg>
            Quando toca
          </button>
        }
        detalhe={<QuandoToca id={idExplicacao} aberto={explicado} tipo={linha.Kind} />}
      >
        <Select
          id={campo}
          value={linha.Sound}
          onChange={(valor) => escolher(linha.Kind, valor as NotificationSound)}
          options={NOTIFICATION_SOUNDS}
          className="min-w-0 flex-1"
        />
        <Button
          variant="ghost"
          disabled={linha.Sound === 'None' || volume === 0}
          onClick={() => tocar(linha.Kind, linha.Sound)}
          aria-label={`Ouvir o som: ${rotulo.toLowerCase()}`}
          title="Ouvir"
          className="w-9 px-0 text-fg-muted enabled:hover:text-fg pointer-coarse:w-11"
        >
          <IconeSom key={tocando ? toque.vez : 'parado'} tocando={tocando} />
        </Button>
      </Linha>
    )
  }

  return (
    <>
      <div className="mt-3 divide-y divide-border">
        <Linha
          rotulo={
            <label htmlFor={idVolume} className="text-body text-fg">
              Volume
            </label>
          }
        >
          <Button
            variant="ghost"
            onClick={alternarMudo}
            aria-label="Silenciar os avisos"
            aria-pressed={volume === 0}
            title={volume === 0 ? 'Ligar o som' : 'Silenciar'}
            className="w-9 px-0 text-fg-muted enabled:hover:text-fg pointer-coarse:w-11"
          >
            <IconeSom mudo={volume === 0} tocando={false} />
          </Button>
          <input
            id={idVolume}
            type="range"
            min={MIN_NOTIFICATION_VOLUME}
            max={MAX_NOTIFICATION_VOLUME}
            step={5}
            value={volume}
            onChange={(evento) => mudarVolume(Number(evento.target.value))}
            onPointerUp={() => ouvirVolume()}
            onKeyUp={(evento) => {
              if (evento.key.startsWith('Arrow') || evento.key === 'Home' || evento.key === 'End')
                ouvirVolume()
            }}
            aria-valuetext={volume === 0 ? 'Mudo' : `${volume}%`}
            style={{ '--cheio': `${cheio}%` } as CSSProperties}
            // No toque a faixa que pega o dedo cresce para 40; o trilho segue no meio.
            className="range-soft min-w-0 flex-1 pointer-coarse:h-10"
          />
          <span className="w-10 flex-none text-right text-detail text-fg tabular-nums">
            {volume === 0 ? 'Mudo' : `${volume}%`}
          </span>
        </Linha>
        {pessoais.map(linhaDeSom)}
      </div>

      {deQuemAdministra.length > 0 && (
        <fieldset className="m-0 mt-4 min-w-0 border-0 p-0">
          <legend className="p-0 font-medium text-caption text-fg-muted">
            Se você administra o projeto
          </legend>
          <div className="mt-1 divide-y divide-border">{deQuemAdministra.map(linhaDeSom)}</div>
        </fieldset>
      )}

      {gravacao === 'falhou' && (
        <div
          role="alert"
          className="mt-3 flex animate-fade-in flex-wrap items-center gap-x-3 gap-y-1 text-detail text-error-fg"
        >
          <span>{erro ?? 'Não deu para salvar a sua escolha agora.'}</span>
          <button
            type="button"
            onClick={() => void gravar({ Volume: volume, Sounds: sons })}
            className="font-medium underline underline-offset-2"
          >
            Tentar de novo
          </button>
        </div>
      )}
    </>
  )
}

/**
 * Uma linha da lista: o rotulo a esquerda e os controles a direita, numa coluna de
 * largura fixa para o som e o volume alinharem. No celular, o rotulo em cima e os
 * controles embaixo, na largura toda.
 */
function Linha({
  rotulo,
  children,
  alternador,
  detalhe,
}: {
  rotulo: ReactNode
  children: ReactNode
  /** O botao que abre o `detalhe` ("Quando toca"). */
  alternador?: ReactNode
  /** O que abre embaixo da linha inteira, como o "Quando toca". */
  detalhe?: ReactNode
}) {
  return (
    // **O botao fica colado no que ele abre.** No celular, o nome, o som, o "Quando toca"
    // e o que ele abre, nessa ordem: com o botao embaixo do nome, ele ficava em cima da
    // escolha do som e abria embaixo dela. Do `sm` para cima a linha e uma so, com o botao
    // embaixo do nome (`row-start-2`) e o som ao lado dos dois, e o que abre vem logo
    // abaixo da linha.
    <div className="grid gap-x-6 gap-y-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-y-0.5">
      <div className="min-w-0 sm:col-start-1 sm:row-start-1">{rotulo}</div>
      <div className={cn(CONTROLES, alternador && 'sm:col-start-2 sm:row-span-2 sm:row-start-1')}>
        {children}
      </div>
      {alternador && <div className="flex sm:col-start-1 sm:row-start-2">{alternador}</div>}
      {detalhe && <div className="-mt-2 sm:col-span-2 sm:mt-0">{detalhe}</div>}
    </div>
  )
}

/**
 * O "Quando toca" aberto: a frase de quando o som toca e o aviso de exemplo, como chega ao
 * sino. Abre e fecha deslizando a altura (`grid-rows`), e fechado sai do Tab (`inert`).
 */
function QuandoToca({ id, aberto, tipo }: { id: string; aberto: boolean; tipo: NotificationKind }) {
  const explicacao = QUANDO_TOCA[tipo]
  return (
    <div
      id={id}
      inert={!aberto}
      className={cn(
        // A folga de rolagem do tamanho da borda esmaecida: rolada ate aqui, a explicacao para
        // inteira acima do esmaecido, e nao rente a ele.
        'grid scroll-my-6 transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none',
        aberto ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="mt-2 rounded-lg border border-border bg-surface p-3">
          <p className="text-detail text-fg-muted leading-relaxed">{explicacao.quando}</p>
          <p className="mt-2.5 mb-1.5 flex items-center gap-1.5 text-caption text-fg-muted">
            <svg
              viewBox="0 0 16 16"
              aria-hidden
              className="size-3.5 flex-none"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M4 11.5V7.5a4 4 0 0 1 8 0v4l1 1.5H3z" />
              <path d="M6.5 14a1.6 1.6 0 0 0 3 0" />
            </svg>
            Assim o aviso chega ao sino
          </p>
          {/* O exemplo desenhado como o item do sino (`NotificationBell`): o ponto de nao
              lido, a frase em negrito, o comentario na mencao, e o projeto com a hora. */}
          <div
            aria-hidden
            className="flex items-start gap-2.5 rounded-lg border border-border bg-surface-raised px-2.5 py-2"
          >
            <span className="mt-1.5 size-2 flex-none rounded-full bg-accent ring-1 ring-border" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-detail text-fg leading-snug">
                {explicacao.frase}
              </span>
              {explicacao.comentario && (
                <span className="mt-0.5 block text-caption text-fg-muted italic">
                  “{explicacao.comentario}”
                </span>
              )}
              <span className="mt-0.5 block text-caption text-fg-muted">Seu projeto, agora</span>
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

/**
 * O alto-falante: de ouvir, nas linhas, e de silenciar, no volume. Quando o som toca, as
 * duas ondas saem dele uma depois da outra, e o clique responde com o desenho, e nao so
 * com o som (que pode estar baixo). No mudo, as ondas viram um X.
 */
function IconeSom({ tocando, mudo = false }: { tocando: boolean; mudo?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2.5 6.2h2L7.8 3.5v9L4.5 9.8h-2z" fill="currentColor" fillOpacity="0.12" />
      {mudo ? (
        <path d="m10.5 6.3 3.4 3.4m0-3.4-3.4 3.4" />
      ) : (
        <>
          <path d="M10.2 6.1a2.8 2.8 0 0 1 0 3.8" className={cn(tocando && 'animate-som-onda')} />
          <path
            d="M12 4.3a5.4 5.4 0 0 1 0 7.4"
            className={cn(tocando && 'animate-som-onda [animation-delay:90ms]')}
          />
        </>
      )}
    </svg>
  )
}
