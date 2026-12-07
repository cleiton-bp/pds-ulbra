import {
  type CSSProperties,
  type PointerEvent as EventoDoPonteiro,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { type Toast, useToastStore } from '@/shared/components/toastStore'
import { cn } from '@/shared/lib/cn'

/**
 * Os avisos do painel: **uma pilha de cartas de vidro no alto, à direita**, abaixo do cabeçalho.
 *
 * - **Fechada**, o aviso mais novo fica na frente e os dois anteriores aparecem atrás dele,
 *   um pouco abaixo e menores, só com a borda à vista. Os mais antigos ficam escondidos.
 * - **Com o ponteiro ou o foco na pilha, ela abre**: cada aviso no seu lugar, um embaixo do
 *   outro, e a contagem de todos para. Sair retoma de onde parou.
 * - **Um cartão pequeno e enxuto**, com a cor do aviso (verde no que deu certo, vermelho no
 *   erro) cobrindo uns 70% dele a partir da esquerda, o ícone de contorno na mesma cor, o
 *   título em negrito ("Tudo certo", "Não deu certo") com a mensagem embaixo e uma linha da
 *   cor na borda de baixo, que é a barra do tempo: ela vai diminuindo até o aviso sumir. O
 *   erro fica mais tempo (10 s), com a barra vermelha, e o X sempre à vista.
 * - **Arrastar para o lado fecha o aviso**, no mouse e no toque; soltar antes do ponto devolve
 *   ele ao lugar.
 * - **Entra com mola**, descendo com um leve balanço no fim, e sai subindo e sumindo.
 *
 * No alto, à direita: o lugar de sempre dos avisos do painel.
 */

/** Quantos avisos aparecem na pilha fechada: o da frente e dois atrás. */
const NA_PILHA = 3
/** Quanto cada aviso de trás desce e encolhe na pilha fechada. */
const DEGRAU_PX = 10
const ENCOLHE = 0.05
/** O espaço entre os avisos com a pilha aberta. */
const ESPACO_PX = 8
/** A altura de um aviso antes de ele ser medido. */
const ALTURA_PADRAO = 56
/** Arrastar além disto, ou soltar rápido (px por ms), fecha o aviso. */
const ARRASTO_FECHA_PX = 80
const ARRASTO_RAPIDO = 0.5
/** Até aqui o gesto ainda é um clique, e não um arrasto. */
const ARRASTO_COMECA_PX = 6

export function Toaster() {
  const toasts = useToastStore((state) => state.toasts)
  const pause = useToastStore((state) => state.pause)
  const resume = useToastStore((state) => state.resume)
  const [aberta, setAberta] = useState(false)
  const [alturas, setAlturas] = useState<Record<string, number>>({})
  /** O lugar de cada aviso na última vez: o que está saindo sai de onde estava. */
  const ultimaPosicao = useRef(new Map<string, number>())

  const ativos = toasts.filter((item) => !item.saindo)
  const frente = ativos.at(-1)
  const alturaDe = (id: string) => alturas[id] ?? ALTURA_PADRAO
  // O lugar a partir da frente: o mais novo é 0, o anterior 1, e assim por diante.
  const posicoes = new Map(ativos.map((item, i) => [item.id, ativos.length - 1 - i]))
  const posicaoDe = (item: Toast) =>
    posicoes.get(item.id) ?? ultimaPosicao.current.get(item.id) ?? 0

  useEffect(() => {
    for (const [id, posicao] of posicoes) ultimaPosicao.current.set(id, posicao)
  })

  // A pilha aberta segura a contagem de todos, também a de quem chega com ela aberta.
  useEffect(() => {
    if (aberta) for (const item of toasts) pause(item.id)
  }, [aberta, toasts, pause])

  // Sem aviso, a pilha volta a fechar: o ponteiro pode ter ficado onde ela estava.
  useEffect(() => {
    if (toasts.length === 0) setAberta(false)
  }, [toasts.length])

  const abrir = () => setAberta(true)
  const fechar = () => {
    setAberta(false)
    for (const item of useToastStore.getState().toasts) resume(item.id)
  }

  const medir = (id: string, altura: number) =>
    setAlturas((antes) => (antes[id] === altura ? antes : { ...antes, [id]: altura }))

  /** Com a pilha aberta, o quanto o aviso desce: a altura dos mais novos e os espaços. */
  const descidaAberta = (posicao: number) =>
    ativos
      .filter((item) => (posicoes.get(item.id) ?? 0) < posicao)
      .reduce((soma, item) => soma + alturaDe(item.id), 0) +
    posicao * ESPACO_PX

  const alturaDaPilha = !frente
    ? 0
    : aberta
      ? ativos.reduce((soma, item) => soma + alturaDe(item.id), 0) + (ativos.length - 1) * ESPACO_PX
      : alturaDe(frente.id) + Math.min(ativos.length - 1, NA_PILHA - 1) * DEGRAU_PX

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: o ponteiro e o foco só abrem a pilha para mostrar os avisos; nada é acionado por ela
    <div
      data-toasts
      aria-live="off"
      onPointerEnter={abrir}
      onPointerLeave={fechar}
      onFocus={abrir}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) fechar()
      }}
      style={{ height: alturaDaPilha }}
      className={cn(
        'fixed top-[4.5rem] right-4 z-toast w-[min(20rem,calc(100vw-2rem))] sm:right-5',
        'transition-[height] duration-300 ease-out motion-reduce:transition-none',
        toasts.length > 0 ? 'pointer-events-auto' : 'pointer-events-none',
      )}
    >
      {toasts.map((item) => {
        const posicao = posicaoDe(item)
        return (
          <Cartao
            key={item.id}
            item={item}
            posicao={posicao}
            aberta={aberta}
            alturaDaFrente={frente ? alturaDe(frente.id) : ALTURA_PADRAO}
            descida={aberta ? descidaAberta(posicao) : posicao * DEGRAU_PX}
            aoMedir={(altura) => medir(item.id, altura)}
          />
        )
      })}
    </div>
  )
}

/** Um aviso da pilha: o vidro, o ícone, a frase, o botão, o X, a barra e o arrasto. */
function Cartao({
  item,
  posicao,
  aberta,
  alturaDaFrente,
  descida,
  aoMedir,
}: {
  item: Toast
  /** O lugar a partir da frente: 0 é o aviso mais novo. */
  posicao: number
  aberta: boolean
  alturaDaFrente: number
  /** Quanto o aviso desce a partir do alto da pilha. */
  descida: number
  aoMedir: (altura: number) => void
}) {
  const dismiss = useToastStore((state) => state.dismiss)
  const danger = item.tone === 'danger'
  const saindo = item.saindo === true
  const conteudo = useRef<HTMLDivElement>(null)
  const [arrasto, setArrasto] = useState(0)
  const [segurando, setSegurando] = useState(false)
  /** Para que lado o aviso foi arrastado para fora: ele termina de sair por lá. */
  const [voando, setVoando] = useState<-1 | 0 | 1>(0)
  const gesto = useRef<{ x: number; quando: number; ponteiro: number } | null>(null)

  // A altura de verdade, mesmo quando a pilha fechada corta o aviso de trás na altura do da frente.
  // biome-ignore lint/correctness/useExhaustiveDependencies: mede uma vez e segue pelo observador
  useLayoutEffect(() => {
    const elemento = conteudo.current
    if (!elemento) return
    aoMedir(elemento.offsetHeight || ALTURA_PADRAO)
    if (typeof ResizeObserver === 'undefined') return
    const observador = new ResizeObserver(() => aoMedir(elemento.offsetHeight || ALTURA_PADRAO))
    observador.observe(elemento)
    return () => observador.disconnect()
  }, [])

  const naFrente = posicao === 0
  const mostraConteudo = aberta || naFrente
  const escondido = !aberta && posicao >= NA_PILHA
  const escala = aberta ? 1 : 1 - posicao * ENCOLHE

  const soltar = (evento: EventoDoPonteiro<HTMLDivElement>) => {
    const inicio = gesto.current
    gesto.current = null
    if (!inicio) return
    const distancia = evento.clientX - inicio.x
    const rapido =
      Math.abs(distancia) / Math.max(1, performance.now() - inicio.quando) > ARRASTO_RAPIDO
    const arrastou = segurando
    setSegurando(false)
    if (arrastou && (Math.abs(distancia) > ARRASTO_FECHA_PX || rapido)) {
      setVoando(distancia > 0 ? 1 : -1)
      dismiss(item.id)
      return
    }
    setArrasto(0)
  }

  const estilo: CSSProperties = {
    zIndex: 100 - posicao,
    height: !aberta && !naFrente ? alturaDaFrente : undefined,
    transform: voando
      ? `translateY(${descida}px) translateX(${voando * 115}%) scale(${escala})`
      : `translateY(${descida}px) translateX(${arrasto}px) scale(${escala})`,
    opacity: escondido || voando ? 0 : 1 - Math.min(Math.abs(arrasto) / 260, 0.6),
    transition: segurando
      ? 'none'
      : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease-out, height 300ms ease-out',
  }

  return (
    <div
      role={saindo ? undefined : danger ? 'alert' : 'status'}
      aria-hidden={saindo || undefined}
      inert={saindo || escondido}
      style={estilo}
      onPointerDown={(evento) => {
        if ((evento.target as HTMLElement).closest('button')) return
        if (evento.pointerType === 'mouse' && evento.button !== 0) return
        gesto.current = { x: evento.clientX, quando: performance.now(), ponteiro: evento.pointerId }
      }}
      onPointerMove={(evento) => {
        const inicio = gesto.current
        if (!inicio || evento.pointerId !== inicio.ponteiro) return
        const distancia = evento.clientX - inicio.x
        if (!segurando) {
          if (Math.abs(distancia) < ARRASTO_COMECA_PX) return
          setSegurando(true)
          evento.currentTarget.setPointerCapture?.(evento.pointerId)
        }
        setArrasto(distancia)
      }}
      onPointerUp={soltar}
      onPointerCancel={() => {
        gesto.current = null
        setSegurando(false)
        setArrasto(0)
      }}
      className={cn(
        'group absolute inset-x-0 top-0 origin-top touch-pan-y overflow-hidden rounded-xl border',
        'vidro',
        // A cor do aviso, que entra pela esquerda e marca a borda de baixo, e o fundo do chip da
        // mesma cor, de onde sai a cor no escuro (ver `vidro`).
        danger
          ? '[--aviso-cor:var(--chip-red-glyph)] [--aviso-fundo:var(--chip-red-surface)]'
          : '[--aviso-cor:var(--chip-green-glyph)] [--aviso-fundo:var(--chip-green-surface)]',
        escondido || saindo ? 'pointer-events-none' : 'pointer-events-auto',
        segurando ? 'cursor-grabbing select-none' : undefined,
        saindo && !voando ? 'animate-aviso-sai' : 'animate-aviso-entra',
      )}
    >
      <div
        ref={conteudo}
        data-aviso-conteudo
        className={cn(
          'flex items-start gap-2.5 py-2.5 pr-2 pl-3 transition-opacity duration-200',
          mostraConteudo ? 'opacity-100' : 'opacity-0',
        )}
      >
        <Icone danger={danger} />
        {/* O título diz o tipo de relance; a mensagem, embaixo, diz o que aconteceu. O leitor de
            tela lê só a mensagem: "Não deu certo. Não deu para..." seria a mesma coisa duas vezes. */}
        <div className="min-w-0 flex-1">
          <p aria-hidden className="font-semibold text-detail text-fg leading-snug">
            {danger ? 'Não deu certo' : 'Tudo certo'}
          </p>
          <p data-aviso-mensagem className="text-balance text-detail text-fg-muted leading-snug">
            {item.message}
          </p>
        </div>
        {/* O botão do aviso ("Desfazer", "Abrir"): roda e fecha o aviso. */}
        {item.action && (
          <button
            type="button"
            onClick={() => {
              dismiss(item.id)
              item.action?.run()
            }}
            className="h-6 shrink-0 self-center rounded-md border border-border bg-surface px-2 font-medium text-caption text-fg transition-colors hover:bg-surface-sunken pointer-coarse:h-9"
          >
            {item.action.label}
          </button>
        )}
        {/* O X aparece com o ponteiro ou o foco no aviso; no toque e no erro, que fica mais
            tempo, ele fica sempre à vista. */}
        <button
          type="button"
          onClick={() => dismiss(item.id)}
          aria-label="Fechar aviso"
          className={cn(
            '-my-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-fg-muted transition-[color,background-color,opacity] duration-150 hover:bg-fg/10 hover:text-fg focus-visible:opacity-100 pointer-coarse:size-9 pointer-coarse:opacity-100',
            danger
              ? 'opacity-100'
              : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
          )}
        >
          <svg
            viewBox="0 0 16 16"
            className="size-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M4 4l8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      {/* O tempo que falta: a barra encolhe até o aviso sair, e para com a pilha aberta. */}
      {item.duracao ? (
        <span
          aria-hidden
          className={cn(
            'animate-aviso-tempo pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left motion-reduce:hidden',
            danger ? 'bg-chip-red-glyph' : 'bg-chip-green-glyph',
            mostraConteudo ? 'opacity-100' : 'opacity-0',
          )}
          style={{
            animationDuration: `${item.duracao}ms`,
            animationPlayState: aberta ? 'paused' : 'running',
          }}
        />
      ) : null}
    </div>
  )
}

/**
 * O ícone do aviso: um círculo de contorno na cor do aviso, com o visto ou
 * a exclamação, na altura do título (18 px, o traço um pouco mais firme para o tamanho).
 */
function Icone({ danger }: { danger: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn('size-4.5 shrink-0', danger ? 'text-chip-red-glyph' : 'text-chip-green-glyph')}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="12" r="9.25" />
      {danger ? <path d="M12 7.5v5.25M12 16.25v.25" /> : <path d="m8.25 12.25 2.5 2.5 5-5.25" />}
    </svg>
  )
}
