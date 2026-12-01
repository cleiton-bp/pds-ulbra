import { CAPTURE_GLOBAL, type CaptureModule } from '@/capture/area'
import { type FrameMotion, frameMotion, prefersReducedMotion } from '@/embed/frameMotion'
import {
  type FrameViewport,
  frameRadius,
  placeFrame,
  readLauncherAppearance,
  readResize,
  type WidgetLauncherViewModel,
} from '@/embed/launcher'
import {
  CAPTURE_CAPABILITY,
  type CaptureRequestMessage,
  DOWNLOAD_CAPABILITY,
  FRAME_SIZE,
  HOST_LAUNCHER,
  type InitMessage,
  isOurMessage,
  MESSAGE_SOURCE,
  MOVE_CAPABILITY,
  type OpenMessage,
  type ResizeMessage,
  readMove,
} from '@/embed/protocol'
import { openAreaPicker } from '@/loader/areaPicker'
import { createCaptureHandler } from '@/loader/captureFlow'
import {
  readSavedSpot,
  type SpotStorage,
  saveSpot,
  spotCorner,
  spotMargins,
} from '@/loader/launcherSpot'
import { createLauncherView, type LauncherView } from '@/loader/launcherView'
import { createTopLayer, type TopLayer, watchTopLayer } from '@/loader/topLayer'

/**
 * O CARREGADOR — a unica linha que o cliente cola no site dele.
 *
 * <script src="https://.../v1/relatofacil.js" data-key="pk_..." defer></script>
 *
 * O nome segue o dominio do produto. O `v1/pds.js` continua publicado como copia, para o
 * site que colou o endereco antigo, e os nomes antigos de abrir e de esconder da captura
 * (`Pds.open()`, `data-pds-open`, `data-pds-no-capture`) continuam valendo.
 *
 * **Nada pesado ate alguem pedir.** O carregador le so a aparencia do botao (uma
 * resposta pequena, guardada cinco minutos pelo navegador) e desenha o botao ele mesmo,
 * num elemento so, dentro de uma sombra fechada — ver `launcherView`. O quadro, com o
 * formulario e tudo que ele arrasta, so e criado quando a pessoa pede para abrir; passar
 * o mouse, focar ou tocar no botao ja o adianta, escondido, para o clique parecer
 * instantaneo. Ate o quadro responder, o carregador mostra a tela de "abrindo".
 *
 * **O cliente pode dispensar o nosso botao** (`data-button="none"`) e abrir pelo dele:
 * `RelatoFacil.open()`, ou qualquer elemento com `data-relatofacil-open`. Ai nao sai requisicao
 * nenhuma ate alguem pedir.
 *
 * **A excecao e a captura**, e so quando a pessoa pede: codigo dentro de um quadro
 * de outra origem nao alcanca a pagina, entao quem captura e o carregador. Ele
 * desenha a camada de marcar a area — numa sombra, com o proprio estilo — e baixa
 * a biblioteca que redesenha a pagina so nesse clique. Ver `captureFlow`.
 *
 * Tres cuidados que a origem cruzada exige:
 *
 * **A origem sai do proprio `src`.** Nao ha valor fixo no codigo: o carregador
 * serve-se de onde quer que tenha sido servido. Trocar de dominio deixa de ser
 * publicar versao nova.
 *
 * **O `init` e reenviado ate o `ack`.** O `onload` de um `iframe` de outra origem
 * e a peca mais fragil deste caminho — em alguns navegadores ele dispara antes de
 * o script de dentro rodar. Reenviar resolve sem depender de quem dispara
 * primeiro.
 *
 * **Toda mensagem recebida passa por tres conferencias.** A segunda,
 * `event.source === iframe.contentWindow`, e a que impede outro quadro da mesma
 * origem de se passar pelo nosso — e a que costuma faltar.
 */

const script = document.currentScript as HTMLScriptElement | null

/** Sem chave nao ha o que abrir, e falhar calado e pior do que nao carregar. */
const key = script?.dataset.key?.trim() ?? ''

/** A origem de onde ESTE arquivo veio, que e tambem de onde o quadro vem. */
const origin = script ? new URL(script.src, window.location.href).origin : ''

/** O arquivo da captura mora ao lado deste, na mesma versao. */
const captureSrc = script ? new URL('relatofacil-captura.js', script.src).href : ''

/** Os nomes de abrir pelo botao do cliente: o do dominio e o antigo, que continua valendo. */
const ABRIR = ['data-relatofacil-open', 'data-pds-open']

/** A funcao de abrir fica nos dois nomes, o novo primeiro. */
const GLOBAIS = ['RelatoFacil', 'Pds'] as const

/**
 * O cliente dispensou o nosso botao e abre pelo dele. **Ai nada sai daqui ate alguem
 * pedir** — nem a leitura da aparencia.
 */
const ownTrigger = script?.dataset.button?.trim().toLowerCase() === 'none'

/** O teto do cracha, o mesmo da API. */
const MAX_IDENTITY_LENGTH = 4096

/**
 * O cracha da pessoa, assinado pelo servidor do cliente, so no projeto que herda a
 * identidade. **Lido a cada abertura**, e nao uma vez: o site pode trocar os atributos
 * quando a sessao dele renova, e a pessoa pode entrar ou sair sem recarregar a pagina.
 *
 * Dois formatos, pelos atributos do proprio script:
 * - **A assinatura simples (HMAC)**: `data-user-id`, `data-user-expires`,
 *   `data-user-signature` e, se quiser, `data-user-name`. O carregador junta os quatro
 *   num cracha so (`rfh1.`), e o resto do caminho nao muda: quem confere e a API.
 * - **O JWT**: `data-identity`, como veio.
 */
function identity(): string | null {
  const assinatura = script?.getAttribute('data-user-signature')?.trim() ?? ''
  const valor =
    assinatura.length > 0 ? crachaSimples(assinatura) : (script?.dataset.identity?.trim() ?? '')
  return valor.length > 0 && valor.length <= MAX_IDENTITY_LENGTH ? valor : null
}

/**
 * O cracha HMAC: `rfh1.{id}.{expira}.{assinatura}[.{nome}]`, com o id e o nome em
 * base64url (podem ter ponto, espaco e acento). **O id vai exatamente como esta no
 * atributo**, sem aparar: e esse texto que o servidor do cliente assinou. Sem id ou sem
 * validade, nao ha cracha.
 */
function crachaSimples(assinatura: string): string {
  const id = script?.getAttribute('data-user-id') ?? ''
  const expira = script?.getAttribute('data-user-expires')?.trim() ?? ''
  const nome = script?.getAttribute('data-user-name')?.trim() ?? ''
  if (id.trim().length === 0 || !/^\d+$/.test(expira)) return ''

  const partes = ['rfh1', base64Url(id), expira, assinatura]
  if (nome.length > 0) partes.push(base64Url(nome))
  return partes.join('.')
}

/** O texto em base64url, pelos bytes UTF-8: o `btoa` sozinho quebra com acento. */
function base64Url(texto: string): string {
  let binario = ''
  for (const byte of new TextEncoder().encode(texto)) binario += String.fromCharCode(byte)
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * A API, a mesma que o quadro usa: as duas saem do mesmo build. Sem barra no fim — o
 * caminho da rota ja comeca com uma.
 */
const apiUrl = (
  (typeof import.meta.env.VITE_API_URL === 'string' ? import.meta.env.VITE_API_URL.trim() : '') ||
  'http://localhost:5080'
).replace(/\/+$/, '')

let captureModule: Promise<CaptureModule> | null = null

/** Quanto o arquivo da captura pode levar para chegar. */
const CAPTURE_LOAD_TIMEOUT_MS = 20_000

/**
 * Baixa o arquivo da captura, **uma vez**. Por `<script>` comum, como o proprio
 * carregador: um modulo pediria CORS do servidor dos arquivos. O que falha e
 * esquecido, para o proximo clique tentar de novo.
 *
 * **Com o `nonce` deste script.** A pagina que libera scripts por `nonce` liberou o
 * carregador pelo dele; sem repassa-lo, o arquivo da captura seria bloqueado.
 */
function loadCaptureModule(): Promise<CaptureModule> {
  captureModule ??= new Promise<CaptureModule>((resolve, reject) => {
    const tag = document.createElement('script')
    tag.src = captureSrc
    tag.async = true
    if (script?.nonce) tag.nonce = script.nonce
    const prazo = setTimeout(
      () => reject(new Error('O arquivo da captura demorou demais.')),
      CAPTURE_LOAD_TIMEOUT_MS,
    )
    tag.onload = () => {
      clearTimeout(prazo)
      const carregado = (window as unknown as Record<string, CaptureModule | undefined>)[
        CAPTURE_GLOBAL
      ]
      if (carregado && typeof carregado.capturePage === 'function') resolve(carregado)
      else reject(new Error('O arquivo da captura não trouxe o que devia.'))
    }
    tag.onerror = () => {
      clearTimeout(prazo)
      reject(new Error('Não deu para baixar o arquivo da captura.'))
    }
    document.head.appendChild(tag)
  })

  captureModule.catch(() => {
    captureModule = null
  })

  return captureModule
}

/** O pedido de captura so e atendido com os campos no formato combinado. */
function isCaptureRequest(data: { type: string }): data is CaptureRequestMessage {
  const pedido = data as Partial<CaptureRequestMessage>
  return (
    pedido.type === 'capture' &&
    typeof pedido.id === 'string' &&
    pedido.id.length > 0 &&
    (pedido.maxBytes === null || (typeof pedido.maxBytes === 'number' && pedido.maxBytes > 0))
  )
}

/** O caminho da pagina, sem o que vem depois de `?` ou `#`. */
function currentRoute(): string {
  return window.location.pathname || '/'
}

/** Com o botao a vista, confere de novo se esta pagina o esconde. */
function conferirRota(): void {
  if (view?.mode === 'button') view.setRoute(currentRoute())
}

/**
 * A aparencia do botao, pela rota leve. **Qualquer falha e "sem botao"**: chave que nao
 * vale (401), endereco fora da lista (403), ferramenta desligada, rede fora. Adivinhar
 * um botao poderia coloca-lo onde o projeto nao quer.
 *
 * Sem credencial: nenhum cookie da pagina do cliente viaja para a nossa API.
 */
async function readLauncher(): Promise<WidgetLauncherViewModel | null> {
  const query = new URLSearchParams({ key, origin: window.location.host })
  try {
    const resposta = await fetch(`${apiUrl}/public/widget-launcher?${query}`, {
      credentials: 'omit',
      mode: 'cors',
    })
    if (!resposta.ok) return null
    const envelope = (await resposta.json()) as { Data?: unknown } | null
    return readLauncherAppearance(envelope?.Data)
  } catch {
    return null
  }
}

/** Quanto a tela de "abrindo" espera o quadro antes de dizer que nao deu. */
const OPEN_TIMEOUT_MS = 15_000

/**
 * As duas cores que o carregador escreve na pagina do cliente, as duas no quadro aberto.
 * O formulario tem as dele; o botao, as de `launcherView`.
 *
 * - A sombra, em preto neutro, que descola o quadro da pagina clara.
 * - O fio de 1px em volta, em cinza meio transparente. **Numa pagina escura a sombra some**,
 *   e o formulario escuro se misturava com ela. Transparente, o fio acompanha o fundo de
 *   qualquer site sem saber o tema dele: fica um cinza claro sobre o escuro e um cinza
 *   suave sobre o claro, como as bordas de um editor de codigo.
 */
const SOMBRA = 'rgb(0 0 0 / 18%)'
const FIO = 'rgb(128 128 128 / 28%)'
const SOMBRAS = {
  open: `0 0 0 1px ${FIO}, 0 10px 40px ${SOMBRA}`,
  launcher: `0 4px 14px ${SOMBRA}`,
  none: 'none',
} as const

// `auto`, e nao vazio: o formulario arrastado troca de canto, e as quatro bordas sao
// escritas sempre; `auto` solta a borda que deixou de valer.
const px = (value: number | null) => (value === null ? 'auto' : `${value}px`)

/**
 * Onde a pessoa deixou o formulario depois de arrastar, e se ela o ampliou. **Valem ate a
 * pagina recarregar**, inclusive fechando e abrindo: quem afastou o formulario para mostrar
 * um pedaco da tela quer reencontra-lo ali.
 */
let livre: { left: number; top: number } | null = null
let grande = false
/** O arrasto em andamento: onde o ponteiro (na tela) e o quadro estavam no comeco. */
let arrasto: { x: number; y: number; left: number; top: number } | null = null
/** O tamanho ampliado: ate esta largura, e a altura da janela menos a margem. */
const AMPLIADO = { maxWidth: 820, margin: 20 } as const

/** Fechado, abrindo (a tela de "abrindo" a mostra) ou aberto (o quadro a mostra). */
let estado: 'closed' | 'opening' | 'open' = 'closed'
/** O documento ja pode receber o nosso elemento. Antes disso, abrir fica na fila. */
let pronto = false
let abrirQuandoPronto = false

let view: LauncherView | null = null
/** A aparencia lida. Nula: sem botao — dispensado, recusado, desligado ou sem rede. */
let aparencia: WidgetLauncherViewModel | null = null

let frame: HTMLIFrameElement | null = null
/** A camada onde o quadro e o botao moram. Criada no primeiro uso, com o `body` pronto. */
let layer: TopLayer | null = null
function camada(): TopLayer {
  layer ??= createTopLayer()
  return layer
}
let capture: ReturnType<typeof createCaptureHandler> | null = null
let acked = false
/** O quadro ja mandou o primeiro tamanho: esta desenhado e pode ser mostrado. */
let frameReady = false
/** O ultimo tamanho pedido, para reaplicar quando a janela mudar. */
let last: ResizeMessage | null = null
let retry: ReturnType<typeof setInterval> | undefined
let prazo: ReturnType<typeof setTimeout> | undefined
/** Quem tinha o foco quando abriu sem o nosso botao — e para onde ele volta. */
let voltarFoco: HTMLElement | null = null
/** O fim do fechar: so entao o quadro e escondido de vez. */
let sumir: ReturnType<typeof setTimeout> | undefined

/**
 * O movimento de agora: a abertura escolhida no projeto, o canto do quadro e a preferencia
 * de quem visita. Sem a aparencia (o botao e do cliente), o de fabrica.
 */
function movimento(): FrameMotion {
  const pedido = last ? noLugarDoBotao(last) : null
  return frameMotion(
    aparencia?.OpenAnimation ?? 'Smooth',
    aparencia?.OpenAnimationSpeed ?? 'Normal',
    pedido?.position ?? aparencia?.Position ?? 'BottomRight',
    prefersReducedMotion(),
    pedido ? placeFrame(pedido, janela()).sheet : false,
  )
}

/**
 * O pedido do quadro, do lado em que quem visita deixou o botao (`LauncherMovable`). **O
 * formulario abre de onde o botao esta**, na mesma altura da faixa livre, e nao no canto do
 * cliente, longe dele. A folha do celular e o editor em tela cheia nao tem canto, e a conta de
 * `placeFrame` continua ignorando o canto neles.
 */
function noLugarDoBotao(message: ResizeMessage): ResizeMessage {
  const lugar = view?.spot
  if (!lugar || !aparencia) return message
  const v = janela()
  const tamanho = placeFrame(message, v)
  return { ...message, ...spotCorner(lugar, tamanho, v, spotMargins(aparencia)) }
}

/**
 * O armazenamento do navegador de quem visita, onde fica o lugar que ela escolheu para o botao.
 * **Pode nao existir**: janela privada e cookies bloqueados negam o acesso, e ai o botao so
 * nao lembra, e fica no canto do cliente.
 */
function armazenamento(): SpotStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/**
 * A janela de quem visita, com o teclado do celular. **O teclado nao muda a janela**:
 * no telefone ele cobre o pe dela e so a area visivel (`visualViewport`) encolhe. Sem
 * descontar, a folha do formulario ficaria atras do teclado, bem onde a pessoa digita.
 * Com zoom de pinca a conta nao vale, e o teclado conta como zero.
 */
function janela(): FrameViewport {
  const visivel = window.visualViewport
  const semZoom = visivel !== null && visivel !== undefined && Math.abs(visivel.scale - 1) < 0.01
  const teclado = semZoom
    ? Math.max(0, Math.round(window.innerHeight - visivel.height - visivel.offsetTop))
    : 0
  // A medida e sem a barra de rolagem da pagina; a regra do celular conta com ela, como as
  // consultas de midia do CSS.
  return {
    width: larguraSemBarra(),
    ruleWidth: window.innerWidth,
    height: window.innerHeight,
    keyboard: teclado,
  }
}

/**
 * A largura da janela sem a barra de rolagem da pagina, que e onde o `fixed` cabe. Com a
 * `innerWidth`, o editor em tela cheia (celular deitado, ou tela baixa no computador) e a
 * folha da janela estreita passavam por baixo da barra classica do Windows, e o
 * "Adicionar" do canto saia cortado. No celular a barra nao ocupa lugar e da no mesmo; com
 * zoom de pinca (a `innerWidth` menor que o layout) e sem medida, vale a de sempre.
 */
function larguraSemBarra(): number {
  // Sem `doctype` (modo antigo), quem diz a janela e o `body`, e nao o `<html>`.
  const raiz = document.compatMode === 'BackCompat' ? document.body : document.documentElement
  const largura = raiz?.clientWidth ?? 0
  return largura > 0 && largura <= window.innerWidth ? largura : window.innerWidth
}

/**
 * Esconde o quadro pelo caminho da abertura, ao contrario. **Enquanto some, nao recebe
 * clique**: o quadro meio transparente em cima da pagina nao pode engolir o clique de
 * quem ja fechou. So no fim ele fica invisivel de vez.
 */
function esconderQuadro(quadro: HTMLIFrameElement): void {
  const style = quadro.style
  const passo = movimento()
  clearTimeout(sumir)

  if (!passo.closeMs || style.visibility !== 'visible') {
    style.visibility = 'hidden'
    return
  }

  style.pointerEvents = 'none'
  style.transformOrigin = passo.origin
  style.transition = passo.closeTransition
  style.opacity = passo.hidden.opacity
  style.transform = passo.hidden.transform
  sumir = setTimeout(() => {
    if (estado !== 'closed' || frame !== quadro) return
    style.visibility = 'hidden'
    style.pointerEvents = 'auto'
  }, passo.closeMs)
}

function ensureView(): LauncherView {
  view ??= createLauncherView({
    parent: camada().root,
    placement: 'fixed',
    viewport: () => ({ width: window.innerWidth, height: window.innerHeight }),
    onOpen: open,
    // A intencao confere a pagina antes de adiantar: sem a Navigation API, a troca de
    // rota por `pushState` nao avisa ninguem, e o botao seguia numa pagina escondida.
    onIntent: () => {
      conferirRota()
      preload()
    },
    onCancel: cancel,
    // Guardado so depois de a pessoa arrastar: quem nunca mexeu nao tem nada gravado.
    onMove: (lugar) => {
      if (aparencia) saveSpot(armazenamento(), key, aparencia, lugar)
    },
  })
  return view
}

/**
 * Mostra o nosso botao, se houver um. **Confere a pagina de novo antes**: uma aplicacao
 * de pagina unica pode ter trocado de rota sem nenhum aviso que o carregador ouca.
 */
function showButton(): void {
  if (!view) return
  if (!aparencia?.IsEnabled || ownTrigger) {
    view.show('hidden')
    return
  }
  view.setRoute(currentRoute())
  view.show('button')
}

/**
 * O quadro, criado **uma vez** e guardado: fechar so o esconde, e reabrir e
 * instantaneo. Nasce invisivel — so aparece quando alguem pediu e ele ja respondeu.
 */
function ensureFrame(): HTMLIFrameElement {
  if (frame) return frame

  const novo = document.createElement('iframe')
  novo.src = `${origin}/embed.html`
  novo.setAttribute('data-relatofacil', '')
  novo.title = 'Relato'
  // `allow-scripts` e `allow-same-origin` sao o minimo para o quadro rodar e
  // falar com a nossa API. Sem `allow-top-navigation`: um quadro nunca deve
  // conseguir levar a pagina do cliente para outro lugar. `allow-downloads` e o
  // "Baixar em arquivo" da confirmacao: o arquivo sai do proprio quadro, com o
  // texto que ele mesmo escreveu, e so no clique de quem relata.
  novo.setAttribute(
    'sandbox',
    'allow-scripts allow-same-origin allow-forms allow-popups allow-downloads',
  )

  const style = novo.style
  style.position = 'fixed'
  style.bottom = '20px'
  style.right = '20px'
  // `visibility` e nao `opacity`: o invisivel por opacidade continua recebendo
  // clique, e o quadro fica em cima do conteudo da pagina.
  style.visibility = 'hidden'
  style.width = `${FRAME_SIZE.expanded.width}px`
  style.height = `${FRAME_SIZE.expanded.height}px`
  style.border = '0'
  style.borderRadius = '14px'
  style.colorScheme = 'normal'
  // Alto o bastante para nao sumir debaixo de cabecalho fixo, e nao o maximo:
  // dialogo de consentimento e aviso de cookie tem de continuar por cima.
  style.zIndex = '2147483000'
  // Sempre clicavel quando aparece: a camada nao recebe clique, e um modal do site pode
  // ter posto `pointer-events: none` no `body`.
  style.pointerEvents = 'auto'

  // Dentro da nossa camada, na camada de cima do navegador: so assim fica acima de um
  // `<dialog>` modal do site, e clicavel. Ver `topLayer.ts`.
  camada().root.appendChild(novo)
  frame = novo
  acked = false
  frameReady = false
  last = null

  capture = createCaptureHandler({
    frameStyle: style,
    focusFrame: () => novo.focus(),
    openPicker: () => openAreaPicker(document, camada().root),
    loadModule: loadCaptureModule,
    // So para o nosso quadro, e so para a origem dele: o print e da pagina do
    // cliente, e nao pode sair para outra janela.
    reply: (message) => novo.contentWindow?.postMessage(message, origin),
  })

  // Montada a cada envio, e nao uma vez so: entre criar o quadro e o `ack` a pessoa
  // pode ter mudado a janela de tamanho, e o quadro guarda o que chegou no primeiro.
  const send = () => {
    const init: InitMessage = {
      source: MESSAGE_SOURCE,
      type: 'init',
      key,
      route: currentRoute(),
      origin: window.location.host,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      // O quadro so oferece capturar se este carregador disser que sabe.
      capabilities: [CAPTURE_CAPABILITY, MOVE_CAPABILITY, DOWNLOAD_CAPABILITY],
      // O botao e daqui: o quadro nasce no formulario e avisa quando fechar.
      launcher: HOST_LAUNCHER,
      identity: identity(),
    }
    novo.contentWindow?.postMessage(init, origin)
  }

  send()
  clearInterval(retry)
  retry = setInterval(() => {
    if (acked || frame !== novo) return clearInterval(retry)
    send()
  }, 150)
  // Desistir e melhor do que reenviar para sempre numa aba esquecida aberta.
  setTimeout(() => clearInterval(retry), 10_000)

  return novo
}

/** Joga o quadro fora: o proximo pedido cria outro, do zero. */
function discardFrame(): void {
  layer?.setFormOpen(false)
  clearInterval(retry)
  frame?.remove()
  frame = null
  capture = null
  acked = false
  frameReady = false
  last = null
}

function apply(message: ResizeMessage): void {
  if (!frame) return
  const style = frame.style
  // O tamanho limitado pela janela, a distancia do canto ate onde ela deixa, os
  // cantos e a sombra: a conta e de `placeFrame`, a mesma do botao e da previa. Do lado em
  // que quem visita deixou o botao, se ela o arrastou.
  const pedido = noLugarDoBotao(message)
  const lugar = soltar(pedido, placeFrame(pedido, janela()))
  style.width = px(lugar.width)
  style.height = px(lugar.height)
  style.borderRadius = frameRadius(lugar)
  style.boxShadow = SOMBRAS[lugar.shadow]

  // O canto vem em toda mensagem, e as quatro bordas sao escritas sempre: trocar
  // de canto sem apagar a anterior deixaria o quadro preso nas duas.
  style.left = px(lugar.left)
  style.right = px(lugar.right)
  style.top = px(lugar.top)
  style.bottom = px(lugar.bottom)

  // No meio de uma captura o quadro fica escondido — girar o telefone nao o traz
  // de volta para baixo do veu. A captura o devolve quando termina.
  if (estado === 'open' && !capture?.isCapturing()) style.visibility = 'visible'
}

/**
 * O formulario arrastado ou ampliado sai do canto e passa a ser medido do canto de cima a
 * esquerda. Sempre dentro da janela: a janela que encolheu traz o formulario de volta.
 * **So o formulario no computador**: a folha do celular e o editor da imagem ficam onde
 * a conta de `placeFrame` os poe.
 */
function soltar(message: ResizeMessage, lugar: ReturnType<typeof placeFrame>) {
  const formulario =
    message.width === FRAME_SIZE.expanded.width && message.height === FRAME_SIZE.expanded.height
  if (!formulario || lugar.sheet || (!livre && !grande)) return lugar

  const v = janela()
  const margem = AMPLIADO.margin
  const width = grande
    ? Math.max(lugar.width, Math.min(AMPLIADO.maxWidth, v.width - margem * 2))
    : lugar.width
  const height = grande ? Math.max(lugar.height, v.height - margem * 2) : lugar.height

  // Sem arrasto, o ampliado cresce a partir do mesmo canto de onde o formulario sai.
  let left = livre ? livre.left : (lugar.left ?? v.width - (lugar.right ?? margem) - width)
  let top = livre ? livre.top : (lugar.top ?? v.height - (lugar.bottom ?? margem) - height)
  // Ampliado, nunca encosta na borda: a margem de sempre continua em volta.
  const borda = grande ? margem : 0
  left = Math.min(Math.max(borda, left), Math.max(borda, v.width - width - borda))
  top = Math.min(Math.max(borda, top), Math.max(borda, v.height - height - borda))

  return { ...lugar, width, height, left, top, right: null, bottom: null }
}

/** O arrasto que veio do topo do formulario: anda o quanto o ponteiro andou na tela. */
function mover(fase: 'start' | 'move' | 'end', x: number, y: number): void {
  if (!frame || !last || estado !== 'open') return
  if (fase === 'start') {
    const caixa = frame.getBoundingClientRect()
    arrasto = { x, y, left: caixa.left, top: caixa.top }
    // Sem transicao enquanto arrasta: o quadro tem de grudar no ponteiro.
    frame.style.transition = 'none'
    return
  }
  if (!arrasto) return
  livre = { left: arrasto.left + (x - arrasto.x), top: arrasto.top + (y - arrasto.y) }
  apply(last)
  if (fase === 'end') {
    // Guarda onde ficou de fato, ja dentro da janela.
    const caixa = frame.getBoundingClientRect()
    livre = { left: caixa.left, top: caixa.top }
    arrasto = null
  }
}

/** O quadro respondeu e alguem quer ve-lo: sai a tela de "abrindo", entra ele. */
function reveal(): void {
  if (!frame || !last) return
  clearTimeout(prazo)
  estado = 'open'
  view?.show('hidden')

  // Parte do quadro fechado e vai ao lugar. No meio de um fechar, volta de onde esta.
  const style = frame.style
  const passo = movimento()
  clearTimeout(sumir)
  style.pointerEvents = 'auto'
  // Acima do que o site tiver aberto agora; com um modal dele aberto, o nosso vira o
  // modal de cima, e o formulario recebe o clique.
  camada().setFormOpen(true)
  style.transformOrigin = passo.origin
  if (style.visibility !== 'visible') {
    style.transition = 'none'
    style.opacity = passo.hidden.opacity
    style.transform = passo.hidden.transform
  }
  apply(last)
  // Ler o tamanho faz o navegador assentar o ponto de partida antes da transicao.
  void frame.offsetWidth
  style.transition = passo.openTransition
  style.opacity = '1'
  style.transform = 'none'

  frame.focus()
  // A cada abertura: o quadro poe o foco no formulario e, da segunda em diante, le
  // os tipos de novo.
  // Com o caminho de agora: o site pode ter trocado de pagina sem recarregar desde o
  // `init`, e o relato tem de dizer a pagina em que a pessoa esta.
  // E com o cracha de agora, pelo mesmo motivo.
  const aberto: OpenMessage = {
    source: MESSAGE_SOURCE,
    type: 'open',
    route: currentRoute(),
    identity: identity(),
  }
  frame.contentWindow?.postMessage(aberto, origin)
}

/** Adianta o quadro, escondido: a pessoa esta a caminho do clique. */
function preload(): void {
  if (!key || !origin || !pronto) return
  ensureFrame()
}

/** Abre: pelo nosso botao, por `RelatoFacil.open()` ou por `data-relatofacil-open`. */
function open(): void {
  if (!pronto) {
    abrirQuandoPronto = true
    return
  }
  if (!key || !origin) return
  if (estado === 'open') {
    frame?.focus()
    return
  }
  if (estado === 'opening') return

  // O foco volta ao nosso botao, se foi por ele; senao, a quem o tinha — o botao do
  // proprio cliente, quase sempre.
  const ativo = document.activeElement
  voltarFoco =
    !view?.hasFocus() && ativo instanceof HTMLElement && ativo !== document.body ? ativo : null

  estado = 'opening'
  ensureFrame()
  if (frameReady) {
    reveal()
    return
  }

  ensureView().show('loading')
  clearTimeout(prazo)
  prazo = setTimeout(() => {
    if (estado !== 'opening') return
    // Nao chegou: o proximo pedido tenta do zero, e a tela diz que nao deu.
    estado = 'closed'
    discardFrame()
    ensureView().show('error')
  }, OPEN_TIMEOUT_MS)
}

/** Devolve o foco a quem o tinha: o nosso botao, ou o elemento de onde se abriu. */
function returnFocus(): void {
  if (view?.focusButton()) return
  if (voltarFoco?.isConnected) voltarFoco.focus()
  voltarFoco = null
}

/** Fecha: o quadro e escondido e guardado, o botao volta. */
function close(): void {
  if (estado === 'closed') {
    // A tela de erro tambem fecha por aqui.
    if (view && view.mode !== 'button' && view.mode !== 'hidden') cancel()
    return
  }
  clearTimeout(prazo)
  estado = 'closed'
  // Fechado o formulario, o modal do site volta a ser o de cima e a receber o clique.
  layer?.setFormOpen(false)
  if (frame && !capture?.isCapturing()) esconderQuadro(frame)
  showButton()
  returnFocus()
}

/** A pessoa desistiu da tela de "abrindo" (ou fechou a de erro). */
function cancel(): void {
  clearTimeout(prazo)
  // O quadro que ainda carrega continua, escondido: a proxima abertura o aproveita.
  estado = 'closed'
  showButton()
  returnFocus()
}

/** O quadro disse que nao ha o que abrir aqui: sem botao, e a tela diz por que. */
function unavailable(): void {
  const esperando = estado !== 'closed'
  clearTimeout(prazo)
  estado = 'closed'
  discardFrame()
  aparencia = null
  if (esperando) ensureView().show('error', 'O formulário não está disponível nesta página.')
  else view?.show('hidden')
}

window.addEventListener('message', (event) => {
  if (!frame) return
  // 1. a origem de onde servimos o quadro.
  if (event.origin !== origin) return
  // 2. a janela exata: outro quadro da MESMA origem nao passa por aqui.
  if (event.source !== frame.contentWindow) return
  // 3. o carimbo.
  if (!isOurMessage(event.data)) return

  switch (event.data.type) {
    case 'ack':
      acked = true
      return
    case 'resize': {
      // Conferido antes de aplicar: tamanho que nao e numero recusa a mensagem, e o
      // canto ou a distancia fora do combinado caem no de sempre.
      const pedido = readResize(event.data)
      if (!pedido) return
      last = pedido
      frameReady = true
      if (estado === 'opening') reveal()
      else if (estado === 'open') apply(pedido)
      return
    }
    case 'close':
      close()
      return
    case 'move': {
      const passo = readMove(event.data)
      if (passo) mover(passo.phase, passo.x, passo.y)
      return
    }
    case 'frame-size':
      grande = (event.data as { large?: unknown }).large === true
      if (last && estado === 'open') apply(last)
      return
    case 'unavailable':
      unavailable()
      return
    default:
      if (isCaptureRequest(event.data)) void capture?.(event.data)
  }
})

function mount(): void {
  pronto = true

  // A janela muda de tamanho: girar o telefone basta para o botao virar o do celular.
  window.addEventListener('resize', () => {
    if (last && estado === 'open') apply(last)
    view?.refresh()
    // Girar o telefone tambem e uma chance de ver a rota que mudou sem aviso.
    conferirRota()
  })

  // O teclado do celular abre e fecha sem mudar a janela, so a area visivel: a folha do
  // formulario acompanha, para continuar acima dele.
  const reposicionar = () => {
    if (last && estado === 'open') apply(last)
  }
  window.visualViewport?.addEventListener('resize', reposicionar)
  window.visualViewport?.addEventListener('scroll', reposicionar)

  // O site abriu um modal ou um popover: o que e nosso e esta a mostra volta ao topo da
  // camada, para nada dele cobrir o formulario nem o botao.
  watchTopLayer(
    () => layer?.root ?? null,
    () => layer?.sync(),
  )

  // Com um modal do site aberto e o formulario fechado, o botao aparece por cima mas o
  // navegador o deixa inerte. O clique no lugar dele e pego aqui, antes do site, e abre.
  document.addEventListener(
    'click',
    (event) => {
      if (!layer?.siteModalOpen() || estado !== 'closed' || view?.mode !== 'button') return
      const caixa = view.element.getBoundingClientRect()
      const dentro =
        event.clientX >= caixa.left &&
        event.clientX <= caixa.right &&
        event.clientY >= caixa.top &&
        event.clientY <= caixa.bottom
      if (!dentro) return
      event.preventDefault()
      event.stopImmediatePropagation()
      open()
    },
    true,
  )

  // Esc fecha a tela de "abrindo". O quadro aberto cuida do proprio Esc.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && view && (view.mode === 'loading' || view.mode === 'error'))
      cancel()
  })

  // As paginas escondidas, numa aplicacao de pagina unica: **sem mexer no `history`
  // da pagina**. A Navigation API avisa toda troca de rota onde existe; voltar e
  // avancar, e a troca de ancora, sao avisados em todo navegador. O que escapar disso
  // e conferido de novo quando o botao vai aparecer (`showButton`), quando a janela muda
  // de tamanho e na intencao de abrir (passar o mouse, focar).
  const aoNavegar = conferirRota
  window.addEventListener('popstate', aoNavegar)
  window.addEventListener('hashchange', aoNavegar)
  ;(window as Window & { navigation?: EventTarget }).navigation?.addEventListener(
    'navigatesuccess',
    aoNavegar,
  )

  if (abrirQuandoPronto) open()
}

/** Desenha o nosso botao com a aparencia lida — ou nada, se nao houver. */
async function drawButton(leitura: Promise<WidgetLauncherViewModel | null>): Promise<void> {
  const lida = await leitura
  if (!lida?.IsEnabled) return
  aparencia = lida
  const vista = ensureView()
  vista.setAppearance(lida)
  // **Conferido a cada visita**: o lugar que a pessoa deixou na ultima vez, se o projeto ainda
  // deixa arrastar e o canto do cliente e o mesmo. O que nao vale mais e apagado.
  vista.setSpot(readSavedSpot(armazenamento(), key, lida))
  // Aberto antes de a leitura chegar (`RelatoFacil.open()`), o botao espera o fechar.
  if (estado === 'closed' && view?.mode !== 'error') showButton()
}

/**
 * Abre pelo clique em qualquer elemento com `data-relatofacil-open` (ou o antigo
 * `data-pds-open`), com **um ouvinte so**, no
 * documento, e passivo: o elemento continua sendo do cliente, com o comportamento dele.
 */
function onDeclarativeClick(event: Event): void {
  // **O caminho inteiro do clique, e nao so o alvo.** Um clique dentro de um shadow root
  // (Web Components, Lit, Stencil) chega ao documento com o alvo trocado pelo elemento
  // hospedeiro, e `closest` a partir dele nunca achava o botao do cliente. O
  // `composedPath` atravessa as sombras abertas; as fechadas ficam de fora, como devem.
  const caminho = event.composedPath()
  if (caminho.some((no) => no instanceof Element && ABRIR.some((nome) => no.hasAttribute(nome))))
    open()
}

/**
 * `window.RelatoFacil`, **uma vez e congelado**: duas copias do script na mesma pagina nao
 * abrem dois quadros, e script nenhum da pagina troca o `open` por outra coisa. O
 * `window.Pds` e o mesmo objeto, com o nome antigo, para o site que ja chama por ele.
 */
function start(): void {
  if (GLOBAIS.some((nome) => nome in window)) return

  const api = Object.freeze({ open: () => open(), close: () => close() })
  for (const nome of GLOBAIS) {
    Object.defineProperty(window, nome, { value: api, writable: false, configurable: false })
  }

  document.addEventListener('click', onDeclarativeClick, { passive: true })

  if (!key || !origin) return

  // A leitura sai ja, sem esperar o documento: quando ele fica pronto, ela ja chegou.
  const leitura = ownTrigger ? null : readLauncher()

  const montar = () => {
    mount()
    if (leitura) void drawButton(leitura)
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', montar)
  else montar()
}

start()
