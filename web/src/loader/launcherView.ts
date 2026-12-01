import { isUsableAccent, prefersDarkInk, resolveTheme, watchSystemTheme } from '@/embed/appearance'
import {
  launcherFrame,
  launcherMode,
  launcherRadius,
  launcherSize,
  placeFrame,
  type WidgetLauncherViewModel,
} from '@/embed/launcher'
import { createLauncherIcon } from '@/embed/launcherIcons'
import { MESSAGE_SOURCE, type ResizeMessage } from '@/embed/protocol'
import {
  isHomeSpot,
  type LauncherSpot,
  spotBase,
  spotCorner,
  spotFromBox,
  spotMargins,
} from '@/loader/launcherSpot'

/**
 * O BOTAO NA PAGINA DO CLIENTE, desenhado pelo carregador — e a tela de "abrindo" que
 * aparece no lugar dele ate o quadro chegar.
 *
 * **Um elemento so na pagina do cliente**, `<pds-launcher>`, com tudo dentro de uma
 * sombra **fechada**: o CSS dele nao alcanca o nosso botao, o nosso nao vaza para a
 * pagina dele, e o script dele nao percorre o que esta la dentro. Nenhum estilo global,
 * nenhum outro no no documento.
 *
 * **As contas sao as de `embed/launcher.ts`**, as mesmas que o quadro usava para se
 * desenhar: o tamanho, os cantos, a regra do celular, as paginas escondidas, onde ele
 * fica. A previa do painel monta este mesmo modulo na pagina de mentira — o que ela
 * mostra e o que o site mostra.
 *
 * **Montado elemento a elemento, e nao por `innerHTML`**: pagina com Trusted Types
 * recusa `innerHTML`, e o botao nem apareceria.
 */

/**
 * **As cores sao declaradas uma vez, aqui, e so aqui.** O botao mora fora do nosso
 * documento, onde os tokens nao existem: estes valores repetem os de `tokens.css` (a
 * superficie, o acento e a tinta dele, o texto, a borda, nos dois temas, e o par fixo de
 * tintas sobre a cor do cliente), e `designSystem.test.ts` confere a lista. A cor do
 * cliente entra por variavel, no elemento: e dado, nao paleta.
 */
const STYLE = `
  :host {
    all: initial;
    --superficie: #fcfcfd;
    --acento: #1c2024;
    --tinta-do-acento: #ffffff;
    --texto: #1c2024;
    --texto-suave: #60646c;
    --borda: #d9d9e0;
    --tinta-escura: #1c2024;
    --tinta-clara: #ffffff;
    --sombra: rgb(0 0 0 / 18%);
  }
  :host([data-tema='escuro']) {
    --superficie: #111113;
    --acento: #edeef0;
    --tinta-do-acento: #111113;
    --texto: #edeef0;
    --texto-suave: #b0b4ba;
    --borda: #363a3f;
  }
  [hidden] { display: none !important; }
  /* Sem moldura: o anel com a cor da superficie em volta do botao virava uma borda
     escura grossa no tema escuro. O botao fica sozinho, e a sombra (quando ligada)
     acompanha a forma dele. */
  .anel {
    position: relative;
    box-sizing: border-box; width: 100%; height: 100%;
    display: flex; align-items: center; justify-content: center;
    padding: 0;
    background: transparent;
    border-radius: var(--raio-anel, 999px);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
  }
  /* No toque, o alvo passa um pouco da borda: o botao pequeno tem 32 de altura, e o dedo
     erra o alvo de 32. O desenho nao muda; so a area que abre o formulario cresce. */
  @media (pointer: coarse) {
    .anel::before { content: ''; position: absolute; inset: -4px; border-radius: inherit; }
  }
  /* No botao, e nao no anel: o anel e o espaco reservado, mais alto que o botao, e a
     sombra nele desenhava uma segunda pilula atras, com a pagina aparecendo entre as duas. */
  .botao.com-sombra { box-shadow: 0 4px 14px var(--sombra); }
  /* **Arrastar, quando o projeto deixa.** Segurar o botao nao seleciona texto nem abre o menu
     do aparelho. Pronto para arrastar (no toque, depois de segurar), o botao cresce um pouco;
     arrastando, ele sobe com a sombra, e a mao fecha. */
  .anel { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .botao { transition: transform 160ms ease-out, box-shadow 160ms ease-out; }
  :host([data-arrasto]) .botao { transform: scale(1.06); }
  :host([data-arrasto='sim']) .botao { box-shadow: 0 8px 24px var(--sombra); }
  :host([data-arrasto='sim']) .anel, :host([data-arrasto='sim']) .botao { cursor: grabbing; }
  @media (prefers-reduced-motion: reduce) { .botao { transition: none; } }
  .botao {
    box-sizing: border-box; width: 100%; height: var(--altura, 40px); margin: 0;
    display: flex; align-items: center; justify-content: center; gap: var(--vao, 8px);
    padding: 0 var(--margem, 16px);
    border: 0; border-radius: var(--raio-botao, 999px);
    background: var(--cor-do-botao, var(--acento));
    color: var(--cor-do-texto, var(--tinta-do-acento));
    font: 500 var(--fonte, 14px) / 1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
    cursor: pointer; overflow: hidden;
    -webkit-tap-highlight-color: transparent;
  }
  .botao.so-icone { padding: 0; }
  /* So com mouse: no toque o hover gruda depois do toque, e o botao ficava escuro. */
  @media (hover: hover) { .botao:hover { filter: brightness(0.94); } }
  .botao:focus-visible { outline: 2px solid var(--texto); outline-offset: 1px; }
  .botao svg { flex: none; }
  .rotulo { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .painel {
    box-sizing: border-box; width: 100%;
    display: flex; align-items: center; gap: 12px;
    padding: 14px 12px 14px 16px;
    background: var(--superficie); color: var(--texto);
    border: 1px solid var(--borda); border-radius: 14px;
    box-shadow: 0 10px 40px var(--sombra);
    font: 400 14px / 1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }
  .giro {
    flex: none; width: 16px; height: 16px; box-sizing: border-box;
    border: 2px solid var(--borda); border-top-color: var(--texto); border-radius: 50%;
    animation: girar 0.8s linear infinite;
  }
  .painel[aria-busy='false'] .giro { display: none; }
  .texto { flex: 1; min-width: 0; }
  .fechar {
    flex: none; margin: 0; padding: 4px 8px; border: 0; border-radius: 6px;
    background: transparent; color: var(--texto-suave); cursor: pointer;
    font: inherit;
  }
  .fechar:hover { color: var(--texto); }
  .fechar:focus-visible { outline: 2px solid var(--texto); outline-offset: 1px; }
  /* O "Fechar" da tela de "abrindo" com 44 no toque: e a saida de quem desistiu. */
  @media (pointer: coarse) { .fechar { min-height: 44px; min-width: 44px; margin: -8px -4px -8px 0; } }
  @keyframes girar { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .giro { animation-duration: 2.4s; } }
`

/** O tamanho da letra de cada tamanho do botao — os mesmos do quadro (`text-detail`, `text-body`, `text-dialog`). */
const FONTE = { Small: 13, Medium: 14, Large: 16 } as const

/** A largura da tela de "abrindo", e a altura usada para a conta do canto. */
const PAINEL = { width: 280, height: 64 } as const

/** Acima de quase tudo, e abaixo do maximo: aviso de cookie tem de continuar por cima. */
const Z_INDEX = '2147483000'

/** O mouse precisa andar isto com o botao apertado para virar arrasto: menos e um clique. */
const MOUSE_LIMIAR = 5
/** No toque, quanto o dedo pode tremer enquanto segura. Mais que isto e a pessoa rolando. */
const TOQUE_FOLGA = 10
/** No toque, quanto tempo segurar para o botao ficar pronto para arrastar. */
const SEGURAR_MS = 450
/** O deslize do lugar em que a pessoa soltou ate a lateral. */
const ASSENTAR_MS = 260
/** Depois de um arrasto, o clique que o navegador dispara no fim nao abre o formulario. */
const ENGOLIR_MS = 400

/**
 * O gesto em andamento: esperando o limiar (ou o segurar, no toque), pronto para arrastar,
 * ou arrastando. `x` e `y` sao onde o ponteiro desceu; `dx` e `dy`, a distancia dele ao canto
 * de cima a esquerda do botao, para o botao nao pular para baixo do ponteiro.
 */
interface Gesto {
  id: number
  toque: boolean
  fase: 'espera' | 'pronto' | 'arrastando'
  x: number
  y: number
  dx: number
  dy: number
  segurar: ReturnType<typeof setTimeout> | undefined
}

function clamp(valor: number, minimo: number, maximo: number): number {
  return Math.min(Math.max(valor, minimo), maximo)
}

export type LauncherViewMode = 'button' | 'loading' | 'error' | 'hidden'

export interface LauncherViewOptions {
  /** Onde o elemento entra: o `body` da pagina, ou a pagina de mentira da previa. */
  parent: HTMLElement
  /** `fixed` na pagina do cliente; `absolute` dentro da pagina de mentira. */
  placement: 'fixed' | 'absolute'
  /** O tamanho de agora de onde o botao fica: a janela, ou a pagina de mentira. */
  viewport: () => { width: number; height: number }
  /**
   * A largura que decide se e celular. **Na previa nao e a da area**: a pagina de
   * mentira do computador pode ser estreita no painel e continua sendo computador.
   */
  ruleWidth?: () => number
  /**
   * Como o tema `Auto` se resolve. Sem isto, pelo sistema de quem visita, como na pagina
   * do cliente. **A previa passa o tema do painel**: o formulario dela mora num `iframe`,
   * e la o `Auto` segue o tema do painel; o botao, desenhado no proprio painel, seguia o
   * sistema. Com o painel claro e o sistema escuro, o botao de fabrica (cor padrao, tema
   * automatico) saia cinza claro na pagina clara, e a previa do projeto novo parecia nao
   * ter carregado.
   */
  autoTheme?: () => 'light' | 'dark'
  /** A pessoa clicou no botao. */
  onOpen: () => void
  /** A pessoa mostrou que vai clicar — passou o mouse, focou, tocou. */
  onIntent?: () => void
  /** A pessoa fechou a tela de "abrindo" (ou a de erro). */
  onCancel?: () => void
  /**
   * A pessoa arrastou o botao e soltou num lugar novo; nulo quando ela o devolveu ao lugar do
   * cliente. So com o projeto deixando arrastar. **O carregador guarda no navegador dela; a
   * previa, nao**: no painel o lugar vale ate sair da tela, para a previa nao parecer a
   * configuracao.
   */
  onMove?: (spot: LauncherSpot | null) => void
}

export interface LauncherView {
  /** O que esta sendo mostrado agora. */
  readonly mode: LauncherViewMode
  /** A aparencia do botao. Nula, so a tela de "abrindo" pode aparecer, com o de fabrica. */
  setAppearance(appearance: WidgetLauncherViewModel | null): void
  /** O caminho da pagina de agora, para as paginas escondidas. Nulo, nada se esconde. */
  setRoute(route: string | null): void
  /** Mostra uma das telas — ou nenhuma. O botao respeita as paginas e o celular. */
  show(mode: LauncherViewMode, message?: string): void
  /** Conta de novo: a janela mudou, o tema do sistema mudou. */
  refresh(): void
  /** Poe o foco no botao, se ele estiver a mostra. */
  focusButton(): boolean
  /** O foco esta dentro do nosso elemento? */
  hasFocus(): boolean
  /** O nosso elemento na pagina: o lugar do botao, para o clique coberto por um modal. */
  readonly element: HTMLElement
  /**
   * O lugar que quem visita escolheu, ja conferido (ver `readSavedSpot`). Nulo: o canto do
   * cliente. So vale com o projeto deixando arrastar.
   */
  setSpot(spot: LauncherSpot | null): void
  /** O lugar que vale agora: nulo sem arrasto, ou com o projeto sem deixar arrastar. */
  readonly spot: LauncherSpot | null
  /** Tira o elemento da pagina. */
  destroy(): void
}

/** Por folha construida, e nao por `<style>`: o CSP da pagina pode proibir estilo embutido. */
function aplicarEstilo(doc: Document, sombra: ShadowRoot): void {
  try {
    const folha = new (doc.defaultView as Window & typeof globalThis).CSSStyleSheet()
    folha.replaceSync(STYLE)
    sombra.adoptedStyleSheets = [folha]
  } catch {
    const estilo = doc.createElement('style')
    estilo.textContent = STYLE
    sombra.appendChild(estilo)
  }
}

const px = (valor: number | null) => (valor === null ? 'auto' : `${valor}px`)

export function createLauncherView(options: LauncherViewOptions): LauncherView {
  const doc = options.parent.ownerDocument
  const host = doc.createElement('pds-launcher')
  host.setAttribute('data-pds-launcher', '')

  /**
   * Com `important`: e o unico elemento nosso na pagina do cliente, e uma regra dele
   * como `div, * { position: static !important }` nao pode tira-lo do canto. A
   * sombra protege o que esta dentro; o elemento em si so o estilo dele protege.
   */
  const fixar = (propriedade: string, valor: string) =>
    host.style.setProperty(propriedade, valor, 'important')

  fixar('position', options.placement)
  fixar('display', 'none')
  fixar('margin', '0')
  fixar('padding', '0')
  fixar('border', '0')
  fixar('box-sizing', 'border-box')
  fixar('z-index', Z_INDEX)
  // Um modal do site pode por `pointer-events: none` no `body`; o botao nao herda.
  fixar('pointer-events', 'auto')

  // Fechada: o script da pagina nao chega ao botao por `host.shadowRoot`.
  const sombra = host.attachShadow({ mode: 'closed' })
  aplicarEstilo(doc, sombra)

  const anel = doc.createElement('div')
  anel.className = 'anel'
  const botao = doc.createElement('button')
  botao.type = 'button'
  botao.className = 'botao'
  const rotulo = doc.createElement('span')
  rotulo.className = 'rotulo'
  anel.appendChild(botao)

  const painel = doc.createElement('div')
  painel.className = 'painel'
  painel.setAttribute('role', 'status')
  painel.setAttribute('aria-live', 'polite')
  const giro = doc.createElement('span')
  giro.className = 'giro'
  giro.setAttribute('aria-hidden', 'true')
  const texto = doc.createElement('span')
  texto.className = 'texto'
  const fechar = doc.createElement('button')
  fechar.type = 'button'
  fechar.className = 'fechar'
  fechar.textContent = 'Fechar'
  painel.append(giro, texto, fechar)
  painel.hidden = true

  sombra.append(anel, painel)

  // O fim de um arrasto nao e um clique: o formulario so abre no clique de verdade.
  botao.addEventListener('click', () => {
    if (!cliqueEngolido()) options.onOpen()
  })
  // O espaco em volta do botao tambem abre: o elemento tem a altura do botao mais o anel, e
  // o toque que cai na borda (ou alem dela, no toque) nao pode ser um toque perdido. So
  // quando o alvo e o proprio anel, senao o clique no botao abriria duas vezes.
  anel.addEventListener('click', (evento) => {
    if (evento.target === anel && !cliqueEngolido()) options.onOpen()
  })
  // A intencao adianta o quadro: quando o clique chega, ele ja esta a caminho.
  const intencao = () => options.onIntent?.()
  botao.addEventListener('pointerenter', intencao)
  botao.addEventListener('focus', intencao)
  anel.addEventListener('touchstart', intencao, { passive: true })
  fechar.addEventListener('click', () => options.onCancel?.())

  let aparencia: WidgetLauncherViewModel | null = null
  let rota: string | null = null
  let modo: LauncherViewMode = 'hidden'
  /**
   * O que esta dentro do botao agora (forma, icone, rotulo, tamanho). **Os filhos so sao
   * trocados quando isto muda.** Reconstrui-los a cada desenho tirava de baixo do mouse o
   * `<span>` em que o `mousedown` aconteceu: o foco que o `mousedown` da ao botao dispara
   * a intencao, a intencao confere a rota, a rota redesenha — e o Chrome nao dispara o
   * `click` quando o no do `mousedown` saiu do documento antes do `mouseup`. O primeiro
   * clique no botao nao abria nada.
   */
  let composicao = ''
  let pararTema: () => void = () => {}

  // ─── Arrastar ──────────────────────────────────────────────────────────────
  /** O lugar escolhido por quem visita (ver `launcherSpot`). Nulo: o canto do cliente. */
  let lugar: LauncherSpot | null = null
  /** O canto e as distancias do cliente quando o lugar foi escolhido: trocando, o lugar cai. */
  let baseDoLugar = ''
  /** O tamanho do botao no ultimo desenho, para as contas do lugar. */
  let tamanho = { width: 0, height: 0 }
  let gesto: Gesto | null = null
  /** Ate quando o clique e engolido (ver `ENGOLIR_MS`). */
  let engolirAte = 0

  function relogio(): number {
    return doc.defaultView?.performance.now() ?? Date.now()
  }

  function cliqueEngolido(): boolean {
    return relogio() < engolirAte
  }

  /** O lugar escolhido, se ainda vale: o projeto deixa arrastar e o canto do cliente e o mesmo. */
  function lugarValido(): LauncherSpot | null {
    const a = aparencia
    return lugar && a?.LauncherMovable && baseDoLugar === spotBase(a) ? lugar : null
  }

  /** De onde as coordenadas do elemento contam: a janela, ou o canto da pagina de mentira. */
  function origem(): { x: number; y: number } {
    if (options.placement === 'fixed') return { x: 0, y: 0 }
    const caixa = options.parent.getBoundingClientRect()
    return { x: caixa.left + options.parent.clientLeft, y: caixa.top + options.parent.clientTop }
  }

  function ouvirGesto(ligar: boolean): void {
    if (ligar) {
      doc.addEventListener('pointermove', aoMover, true)
      doc.addEventListener('pointerup', aoSoltar, true)
      doc.addEventListener('pointercancel', aoCancelar, true)
      return
    }
    doc.removeEventListener('pointermove', aoMover, true)
    doc.removeEventListener('pointerup', aoSoltar, true)
    doc.removeEventListener('pointercancel', aoCancelar, true)
  }

  /** Termina o gesto de agora, se houver, e devolve como ele estava. */
  function encerrarGesto(): Gesto | null {
    const atual = gesto
    gesto = null
    if (!atual) return null
    clearTimeout(atual.segurar)
    try {
      if (anel.hasPointerCapture?.(atual.id)) anel.releasePointerCapture(atual.id)
    } catch {
      // A captura ja tinha acabado.
    }
    host.removeAttribute('data-arrasto')
    ouvirGesto(false)
    return atual
  }

  // **So com o projeto deixando**, e so o botao: a tela de "abrindo" nao se arrasta. O mouse
  // arrasta depois de andar um pouco (antes disso e clique); o toque, depois de segurar,
  // para o dedo que so passa pelo botao continuar rolando a pagina.
  anel.addEventListener('pointerdown', (evento) => {
    if (modo !== 'button' || aparencia?.LauncherMovable !== true || anel.hidden) return
    if (!evento.isPrimary || (evento.pointerType === 'mouse' && evento.button !== 0)) return
    encerrarGesto()
    const novo: Gesto = {
      id: evento.pointerId,
      toque: evento.pointerType === 'touch',
      fase: 'espera',
      x: evento.clientX,
      y: evento.clientY,
      dx: 0,
      dy: 0,
      segurar: undefined,
    }
    if (novo.toque) {
      novo.segurar = setTimeout(() => {
        if (gesto !== novo || novo.fase !== 'espera') return
        novo.fase = 'pronto'
        host.setAttribute('data-arrasto', 'pronto')
        try {
          doc.defaultView?.navigator.vibrate?.(8)
        } catch {
          // Sem vibrar, o botao crescendo ja avisa.
        }
      }, SEGURAR_MS)
    }
    gesto = novo
    ouvirGesto(true)
  })

  function aoMover(evento: PointerEvent): void {
    const atual = gesto
    if (!atual || evento.pointerId !== atual.id) return
    if (atual.fase === 'espera') {
      const andou = Math.hypot(evento.clientX - atual.x, evento.clientY - atual.y)
      if (atual.toque) {
        // Andou antes de segurar: a pessoa esta rolando a pagina, e nao arrastando o botao.
        if (andou > TOQUE_FOLGA) encerrarGesto()
        return
      }
      if (andou < MOUSE_LIMIAR) return
    }
    if (atual.fase !== 'arrastando') comecarArrasto(atual)
    seguir(atual, evento)
  }

  function comecarArrasto(atual: Gesto): void {
    const caixa = host.getBoundingClientRect()
    clearTimeout(atual.segurar)
    atual.fase = 'arrastando'
    atual.dx = atual.x - caixa.left
    atual.dy = atual.y - caixa.top
    host.setAttribute('data-arrasto', 'sim')
    try {
      anel.setPointerCapture(atual.id)
    } catch {
      // Sem captura, o documento continua ouvindo o ponteiro.
    }
  }

  /** O botao embaixo do ponteiro, sempre dentro da janela. */
  function seguir(atual: Gesto, evento: PointerEvent): void {
    const janela = options.viewport()
    const o = origem()
    const left = clamp(
      evento.clientX - atual.dx - o.x,
      0,
      Math.max(0, janela.width - tamanho.width),
    )
    const top = clamp(
      evento.clientY - atual.dy - o.y,
      0,
      Math.max(0, janela.height - tamanho.height),
    )
    fixar('left', px(left))
    fixar('top', px(top))
    fixar('right', 'auto')
    fixar('bottom', 'auto')
  }

  function aoSoltar(evento: PointerEvent): void {
    if (!gesto || evento.pointerId !== gesto.id) return
    const fim = encerrarGesto()
    // Segurou e soltou sem arrastar: nao foi um toque no botao, e nao abre.
    if (fim?.fase === 'pronto') engolirAte = relogio() + ENGOLIR_MS
    if (fim?.fase === 'arrastando') assentar()
  }

  function aoCancelar(evento: PointerEvent): void {
    if (!gesto || evento.pointerId !== gesto.id) return
    if (encerrarGesto()?.fase === 'arrastando') assentar()
  }

  /**
   * Solto: o botao encosta na lateral mais perto, na altura em que ficou, e desliza ate la.
   * Solto perto do lugar do cliente, volta a ele, e o lugar guardado e apagado.
   */
  function assentar(): void {
    engolirAte = relogio() + ENGOLIR_MS
    const a = aparencia
    if (!a) return
    const janela = options.viewport()
    const o = origem()
    const caixa = host.getBoundingClientRect()
    let proximo: LauncherSpot | null = spotFromBox(
      { left: caixa.left - o.x, top: caixa.top - o.y, width: caixa.width, height: caixa.height },
      janela,
      spotMargins(a),
    )
    if (isHomeSpot(proximo, tamanho, janela, a)) proximo = null
    lugar = proximo
    baseDoLugar = proximo ? spotBase(a) : ''
    render()
    deslizarDe(caixa)
    options.onMove?.(proximo)
  }

  /** Do lugar em que a pessoa soltou ate a lateral, devagar; sem movimento, na hora. */
  function deslizarDe(antes: DOMRect): void {
    const depois = host.getBoundingClientRect()
    const dx = antes.left - depois.left
    const dy = antes.top - depois.top
    const parado =
      doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
    if ((dx === 0 && dy === 0) || parado || typeof host.animate !== 'function') return
    host.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
      duration: ASSENTAR_MS,
      easing: 'cubic-bezier(0.2, 0, 0, 1)',
    })
  }

  // No toque, depois de segurar, o dedo arrasta o botao e nao rola a pagina.
  anel.addEventListener(
    'touchmove',
    (evento) => {
      if (gesto && gesto.fase !== 'espera') evento.preventDefault()
    },
    { passive: false },
  )
  // Segurar o botao nao abre o menu do aparelho.
  anel.addEventListener('contextmenu', (evento) => {
    if (gesto) evento.preventDefault()
  })

  function tema(): void {
    const escolhido = aparencia?.Theme ?? 'Auto'
    const resolvido =
      escolhido === 'Auto' && options.autoTheme ? options.autoTheme() : resolveTheme(escolhido)
    host.setAttribute('data-tema', resolvido === 'dark' ? 'escuro' : 'claro')
  }

  function esconder(): void {
    fixar('display', 'none')
  }

  /**
   * A distancia do canto, mais a area segura da tela, so na pagina do cliente: no telefone
   * com recorte ou barra de gestos (pagina com `viewport-fit=cover`), o botao a 20 da borda
   * ficaria embaixo da barra. Sem recorte, a area segura e zero e nada muda. Na previa nao:
   * a pagina de mentira nao encosta na borda do aparelho.
   */
  // So onde o navegador entende `env()`: no que nao entende, o valor inteiro seria recusado
  // e o botao sairia do canto.
  const css = (doc.defaultView as (Window & typeof globalThis) | null)?.CSS
  const comAreaSegura =
    options.placement === 'fixed' &&
    typeof css?.supports === 'function' &&
    css.supports('top', 'calc(1px + env(safe-area-inset-top, 0px))')
  const lado = (valor: number | null, borda: 'top' | 'bottom' | 'left' | 'right') =>
    valor === null || !comAreaSegura
      ? px(valor)
      : `calc(${valor}px + env(safe-area-inset-${borda}, 0px))`

  /** Aplica onde fica e o tamanho, pela conta de sempre (`placeFrame`). */
  function posicionar(pedido: ResizeMessage, altura: 'fixa' | 'auto'): number {
    const lugar = placeFrame(pedido, options.viewport())
    fixar('width', px(lugar.width))
    fixar('height', altura === 'fixa' ? px(lugar.height) : 'auto')
    fixar('top', lado(lugar.top, 'top'))
    fixar('bottom', lado(lugar.bottom, 'bottom'))
    fixar('left', lado(lugar.left, 'left'))
    fixar('right', lado(lugar.right, 'right'))
    return lugar.radius
  }

  /** Desenha o botao. Falso quando a regra o esconde nesta pagina. */
  function desenharBotao(): boolean {
    const a = aparencia
    if (!a) return false

    const janela = options.viewport()
    const forma = launcherMode(a, rota, options.ruleWidth?.() ?? janela.width)
    if (forma === 'hidden') return false

    const soIcone = forma === 'icon'
    const medidas = launcherSize(a.LauncherSize)
    const cantos = launcherRadius(a.LauncherShape)

    const proximaComposicao = `${forma}|${a.LauncherIcon}|${a.LauncherLabel}|${a.LauncherSize}`
    if (proximaComposicao !== composicao) {
      composicao = proximaComposicao
      botao.replaceChildren()
      if (a.LauncherIcon !== 'None')
        botao.appendChild(createLauncherIcon(doc, a.LauncherIcon, medidas.icon))
      if (!soIcone) {
        rotulo.textContent = a.LauncherLabel
        botao.appendChild(rotulo)
      }
    }
    // O nome sempre: so o icone, o texto vira o nome e a dica — como no quadro.
    botao.setAttribute('aria-label', a.LauncherLabel)
    if (soIcone) botao.title = a.LauncherLabel
    else botao.removeAttribute('title')
    botao.classList.toggle('so-icone', soIcone)

    // A cor do cliente e a tinta: a escolhida vence; sem ela, a de maior contraste,
    // pela mesma conta do quadro; sem cor nenhuma, o acento do produto e a tinta dele.
    const escura = prefersDarkInk(a.AccentColor)
    const automatica =
      escura === null
        ? 'var(--tinta-do-acento)'
        : escura
          ? 'var(--tinta-escura)'
          : 'var(--tinta-clara)'
    host.style.setProperty(
      '--cor-do-botao',
      isUsableAccent(a.AccentColor) ? a.AccentColor.trim() : 'var(--acento)',
    )
    host.style.setProperty(
      '--cor-do-texto',
      isUsableAccent(a.LauncherTextColor) ? a.LauncherTextColor.trim() : automatica,
    )
    host.style.setProperty('--altura', `${medidas.button}px`)
    host.style.setProperty('--margem', `${medidas.paddingX}px`)
    host.style.setProperty('--vao', `${medidas.gap}px`)
    host.style.setProperty('--fonte', `${FONTE[a.LauncherSize] ?? FONTE.Medium}px`)
    host.style.setProperty('--raio-botao', `${cantos.button}px`)
    botao.classList.toggle('com-sombra', a.LauncherShadow)

    painel.hidden = true
    anel.hidden = false

    // Medido ja na pagina, e invisivel: a largura acompanha o texto, como no quadro.
    fixar('visibility', 'hidden')
    fixar('display', 'block')
    if (!host.isConnected) options.parent.appendChild(host)

    const quadro = launcherFrame(a, soIcone ? 'icon' : 'full', soIcone ? 0 : rotulo.scrollWidth)
    tamanho = { width: quadro.width, height: quadro.height }
    // No lugar que quem visita escolheu, se houver: o canto mais perto e a distancia ate ele.
    const escolhido = lugarValido()
    const noLugar = escolhido
      ? spotCorner(escolhido, quadro, options.viewport(), spotMargins(a))
      : null
    // Arrastando, quem posiciona e o ponteiro: redesenhar (o tema, a janela) nao o puxa de volta.
    const raio =
      gesto?.fase === 'arrastando'
        ? quadro.radius
        : posicionar({ source: MESSAGE_SOURCE, type: 'resize', ...quadro, ...noLugar }, 'fixa')
    host.style.setProperty('--raio-anel', `${raio}px`)

    fixar('visibility', 'visible')
    return true
  }

  /**
   * O fundo da tela de "abrindo": o do formulario, para ela ser o comeco dele. **No
   * painel, e nao no elemento**: o tema do elemento e o do botao, que fica na pagina do
   * cliente e segue o tema escolhido — o fundo do formulario nao manda nele.
   */
  function pintarPainel(): void {
    const fundo = aparencia?.FormBackgroundColor ?? null
    const propriedades = ['--superficie', '--texto', '--texto-suave', '--borda']
    if (!isUsableAccent(fundo)) {
      for (const propriedade of propriedades) painel.style.removeProperty(propriedade)
      return
    }
    const cor = fundo.trim()
    const comTexto = (parte: number) => `color-mix(in srgb, var(--texto) ${parte}%, ${cor})`
    painel.style.setProperty('--superficie', cor)
    painel.style.setProperty(
      '--texto',
      prefersDarkInk(cor) ? 'var(--tinta-escura)' : 'var(--tinta-clara)',
    )
    painel.style.setProperty('--texto-suave', comTexto(72))
    painel.style.setProperty('--borda', comTexto(20))
  }

  /** A tela de "abrindo", ou a de erro, no canto do botao — ou no de fabrica, sem ele. */
  function desenharPainel(ocupado: boolean, mensagem: string): void {
    pintarPainel()
    anel.hidden = true
    painel.hidden = false
    painel.setAttribute('aria-busy', ocupado ? 'true' : 'false')
    texto.textContent = mensagem

    fixar('visibility', 'visible')
    fixar('display', 'block')
    if (!host.isConnected) options.parent.appendChild(host)

    // Com um lugar escolhido, a tela aparece onde o botao estava: do lado e na altura dele.
    const escolhido = lugarValido()
    const noLugar =
      escolhido && aparencia
        ? spotCorner(escolhido, PAINEL, options.viewport(), spotMargins(aparencia))
        : null
    posicionar(
      {
        source: MESSAGE_SOURCE,
        type: 'resize',
        ...PAINEL,
        position: aparencia?.Position ?? 'BottomRight',
        offsetX: aparencia?.OffsetX,
        offsetY: aparencia?.OffsetY,
        ...noLugar,
      },
      'auto',
    )
  }

  function render(mensagem?: string): void {
    tema()
    if (modo === 'button') {
      if (!desenharBotao()) esconder()
      return
    }
    if (modo === 'loading') {
      desenharPainel(true, mensagem ?? 'Abrindo o formulário…')
      return
    }
    if (modo === 'error') {
      desenharPainel(false, mensagem ?? 'Não deu para abrir agora. Tente de novo em instantes.')
      return
    }
    esconder()
  }

  /** Desenha de novo o que ja esta a mostra, com o texto que ja esta nele. */
  function redesenhar(): void {
    if (modo === 'loading' || modo === 'error') render(texto.textContent ?? undefined)
    else render()
  }

  return {
    get mode() {
      return modo
    },
    setAppearance(proxima) {
      aparencia = proxima
      // O cliente desligou o arrasto, ou trocou o canto ou as distancias: o lugar cai.
      if (lugar && (!proxima?.LauncherMovable || baseDoLugar !== spotBase(proxima))) {
        lugar = null
        baseDoLugar = ''
      }
      // So `Auto` acompanha o sistema; trocar de aparencia troca o ouvinte.
      pararTema()
      pararTema = watchSystemTheme(proxima?.Theme ?? 'Auto', redesenhar)
      redesenhar()
    },
    setRoute(proxima) {
      // A mesma rota nao redesenha nada: a intencao de abrir (foco, mouse em cima)
      // confere a rota a cada vez, e redesenhar no meio de um clique o perdia.
      if (proxima === rota) return
      rota = proxima
      if (modo === 'button') render()
    },
    show(proximo, mensagem) {
      // O foco estava no botao e ele vai sumir: passa para o "Fechar" da tela nova,
      // e nao cai no `body` da pagina.
      const focoNoBotao = sombra.activeElement === botao
      // O botao saiu da tela no meio de um gesto: o gesto acaba onde esta.
      if (proximo !== 'button') encerrarGesto()
      modo = proximo
      render(mensagem)
      if (focoNoBotao && (proximo === 'loading' || proximo === 'error')) fechar.focus()
    },
    refresh() {
      if (modo !== 'hidden') redesenhar()
    },
    focusButton() {
      if (modo !== 'button' || anel.hidden || host.style.display === 'none') return false
      botao.focus()
      return true
    },
    hasFocus() {
      return sombra.activeElement !== null
    },
    element: host,
    setSpot(proximo) {
      lugar = proximo
      baseDoLugar = proximo && aparencia ? spotBase(aparencia) : ''
      redesenhar()
    },
    get spot() {
      return lugarValido()
    },
    destroy() {
      encerrarGesto()
      pararTema()
      host.remove()
    },
  }
}
