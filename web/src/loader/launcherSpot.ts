import { MAX_OFFSET, type WidgetLauncherViewModel, type WidgetPosition } from '@/embed/launcher'

/**
 * O LUGAR QUE QUEM VISITA ESCOLHEU PARA O BOTAO, quando o projeto deixa arrastar
 * (`LauncherMovable`).
 *
 * **Uma lateral e uma altura**, e nao um ponto: ao soltar, o botao encosta na lateral mais
 * perto, e a altura vira uma parte da faixa livre, de 0 (o alto) a 1 (o pe). Assim o lugar
 * continua valendo quando a janela muda de tamanho ou o celular gira, e o botao nunca fica
 * no meio do conteudo.
 *
 * **As distancias continuam as do cliente.** A da horizontal e a distancia da lateral; a da
 * vertical e a folga que fica no alto e no pe da faixa. Quem visita escolhe so a lateral e a
 * altura.
 *
 * **Fica no navegador de quem visita**, no `localStorage` do site do cliente, um por projeto,
 * e so depois que a pessoa arrasta: na primeira visita nada e gravado. A cada visita o lugar e
 * conferido antes de valer: o projeto ainda deixa arrastar, o canto e as distancias do cliente
 * sao os mesmos de quando a pessoa arrastou, e o que esta gravado tem a forma certa. O que nao
 * passa e apagado, e o botao volta ao canto do cliente.
 */
export interface LauncherSpot {
  side: 'left' | 'right'
  /** A altura na faixa livre: 0 encosta na folga de cima, 1 na de baixo. */
  y: number
}

/** Onde o lugar fica guardado, seguido da chave publica do projeto. */
export const SPOT_STORAGE_PREFIX = 'relatofacil.botao.'

/** A forma do que esta gravado. Outra versao nao e lida: o botao volta ao canto do cliente. */
const SPOT_VERSION = 1

/**
 * Soltar o botao ate esta distancia do lugar do cliente o devolve a ele, e o lugar guardado e
 * apagado: e o jeito de voltar ao canto de antes.
 */
export const HOME_DISTANCE = 24

/** O que do cliente decide onde o botao fica. */
type ClientPlacement = Pick<WidgetLauncherViewModel, 'Position' | 'OffsetX' | 'OffsetY'>

/** O que precisa ser conferido para o lugar guardado valer. */
type SpotRules = ClientPlacement & Pick<WidgetLauncherViewModel, 'LauncherMovable'>

interface Size {
  width: number
  height: number
}

/** O pedaco do armazenamento que o lugar usa. O `localStorage`, na pagina do cliente. */
export interface SpotStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/**
 * O canto e as distancias do cliente, numa linha. **Guardada junto do lugar**: se o cliente
 * trocar o canto ou as distancias no painel, o lugar de antes deixa de valer e todo mundo
 * volta para o lugar novo, que foi escolhido por um motivo.
 */
export function spotBase(appearance: ClientPlacement): string {
  return `${appearance.Position}|${appearance.OffsetX}|${appearance.OffsetY}`
}

/** As distancias do cliente, no intervalo de sempre: a da lateral e a folga do alto e do pe. */
export function spotMargins(appearance: ClientPlacement): { x: number; y: number } {
  return {
    x: clamp(appearance.OffsetX, 0, MAX_OFFSET),
    y: clamp(appearance.OffsetY, 0, MAX_OFFSET),
  }
}

/** A distancia do alto ate o botao, nesta janela. */
function topOf(spot: LauncherSpot, size: Size, viewport: Size, margins: { y: number }): number {
  const faixa = Math.max(0, viewport.height - size.height - margins.y * 2)
  return margins.y + clamp(spot.y, 0, 1) * faixa
}

/**
 * O lugar escrito como o resto do botao o entende: **o canto mais perto e a distancia ate
 * ele**. O botao, a tela de "abrindo" e o formulario usam a mesma conta (`placeFrame`), cada
 * um com o seu tamanho: o formulario abre do lado e na altura em que o botao esta.
 */
export function spotCorner(
  spot: LauncherSpot,
  size: Size,
  viewport: Size,
  margins: { x: number; y: number },
): { position: WidgetPosition; offsetX: number; offsetY: number } {
  const topo = topOf(spot, size, viewport, margins)
  const emCima = topo + size.height / 2 < viewport.height / 2
  const esquerda = spot.side === 'left'
  const position: WidgetPosition = esquerda
    ? emCima
      ? 'TopLeft'
      : 'BottomLeft'
    : emCima
      ? 'TopRight'
      : 'BottomRight'
  const offsetY = emCima ? topo : viewport.height - topo - size.height
  return { position, offsetX: margins.x, offsetY: Math.max(0, Math.round(offsetY)) }
}

/**
 * O lugar de onde a pessoa soltou o botao: **a lateral mais perto** do centro dele, e a altura
 * na faixa livre. Solto fora da faixa (na folga do alto ou do pe), fica na ponta dela.
 */
export function spotFromBox(
  box: { left: number; top: number; width: number; height: number },
  viewport: Size,
  margins: { y: number },
): LauncherSpot {
  const side = box.left + box.width / 2 < viewport.width / 2 ? 'left' : 'right'
  const faixa = Math.max(0, viewport.height - box.height - margins.y * 2)
  const y = faixa === 0 ? 0 : clamp((box.top - margins.y) / faixa, 0, 1)
  return { side, y }
}

/** O lugar e, na pratica, o do cliente: a mesma lateral, a poucos pixels da mesma altura. */
export function isHomeSpot(
  spot: LauncherSpot,
  size: Size,
  viewport: Size,
  appearance: ClientPlacement,
): boolean {
  const esquerda = appearance.Position === 'TopLeft' || appearance.Position === 'BottomLeft'
  if (spot.side !== (esquerda ? 'left' : 'right')) return false

  const margens = spotMargins(appearance)
  const emCima = appearance.Position === 'TopLeft' || appearance.Position === 'TopRight'
  const doCliente = emCima ? margens.y : viewport.height - margens.y - size.height
  return Math.abs(topOf(spot, size, viewport, margens) - doCliente) <= HOME_DISTANCE
}

/**
 * O lugar guardado neste navegador, **ja conferido**: nulo na primeira visita, e nulo (e
 * apagado) quando ele nao vale mais. O armazenamento negado (janela privada, cookies
 * bloqueados) so deixa sem lembranca: o botao fica no canto do cliente.
 */
export function readSavedSpot(
  storage: SpotStorage | null,
  projectKey: string,
  rules: SpotRules,
): LauncherSpot | null {
  if (!storage || !projectKey) return null
  const chave = SPOT_STORAGE_PREFIX + projectKey

  const esquecer = () => {
    try {
      storage.removeItem(chave)
    } catch {
      // Sem como apagar, so nao vale: a proxima conferencia tenta de novo.
    }
    return null
  }

  let bruto: string | null
  try {
    bruto = storage.getItem(chave)
  } catch {
    return null
  }
  if (bruto === null) return null

  // O projeto deixou de deixar arrastar: o lugar sai, e ligar de novo comeca do canto.
  if (!rules.LauncherMovable) return esquecer()

  let lido: unknown
  try {
    lido = JSON.parse(bruto)
  } catch {
    return esquecer()
  }

  const gravado = lido as Partial<{ v: number; side: string; y: number; base: string }> | null
  const valido =
    typeof gravado === 'object' &&
    gravado !== null &&
    gravado.v === SPOT_VERSION &&
    (gravado.side === 'left' || gravado.side === 'right') &&
    typeof gravado.y === 'number' &&
    Number.isFinite(gravado.y) &&
    gravado.base === spotBase(rules)
  if (!valido) return esquecer()

  return { side: gravado.side as LauncherSpot['side'], y: clamp(gravado.y as number, 0, 1) }
}

/**
 * Guarda o lugar, **so depois de a pessoa arrastar** (quem chama e o fim do arrasto). Nulo
 * apaga: ela devolveu o botao ao lugar do cliente.
 */
export function saveSpot(
  storage: SpotStorage | null,
  projectKey: string,
  rules: ClientPlacement,
  spot: LauncherSpot | null,
): void {
  if (!storage || !projectKey) return
  const chave = SPOT_STORAGE_PREFIX + projectKey
  try {
    if (spot === null) {
      storage.removeItem(chave)
      return
    }
    storage.setItem(
      chave,
      JSON.stringify({
        v: SPOT_VERSION,
        side: spot.side,
        y: Math.round(clamp(spot.y, 0, 1) * 10000) / 10000,
        base: spotBase(rules),
      }),
    )
  } catch {
    // Sem onde guardar, o lugar vale ate a pagina recarregar.
  }
}
