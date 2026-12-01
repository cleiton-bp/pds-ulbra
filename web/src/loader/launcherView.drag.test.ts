// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { WidgetLauncherViewModel } from '@/contracts'
import { createLauncherView } from '@/loader/launcherView'

/**
 * O QUE ESTES TESTES TRAVAM: arrastar o botao, quando o projeto deixa (`LauncherMovable`).
 *
 * **Sem o projeto deixar, nada muda**: arrastar nao move, e o clique abre. Deixando, **o mouse
 * arrasta depois de andar alguns pixels** (menos que isso e clique), e **o toque arrasta depois
 * de segurar**, para o dedo que so passa pelo botao continuar rolando a pagina. Solto, o botao
 * encosta na lateral mais perto, e o clique do fim do arrasto nao abre o formulario. Solto perto
 * do lugar do cliente, volta a ele. Trocar o canto no painel devolve o botao ao canto novo.
 *
 * O jsdom nao desenha: a caixa do botao e lida das quatro bordas que a vista escreve, numa
 * janela de 1000 por 800.
 */

const JANELA = { width: 1000, height: 800 }

const APARENCIA: WidgetLauncherViewModel = {
  IsEnabled: true,
  AccentColor: '#2563eb',
  Position: 'BottomRight',
  Theme: 'Light',
  FormBackgroundColor: null,
  OffsetX: 20,
  OffsetY: 20,
  LauncherIcon: 'Chat',
  LauncherIconOnly: false,
  LauncherSize: 'Medium',
  LauncherShape: 'Pill',
  LauncherTextColor: null,
  LauncherShadow: false,
  LauncherMovable: true,
  MobileMode: 'Same',
  OpenAnimation: 'None',
  OpenAnimationSpeed: 'Normal',
  HiddenPaths: [],
  LauncherLabel: 'Relatar',
}

const raizes: ShadowRoot[] = []

beforeAll(() => {
  const anexar = Element.prototype.attachShadow
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (
    this: Element,
    init: ShadowRootInit,
  ) {
    const raiz = anexar.call(this, init)
    raizes.push(raiz)
    return raiz
  })
  // O jsdom nao tem captura de ponteiro.
  const elemento = HTMLElement.prototype as unknown as Record<string, unknown>
  elemento.setPointerCapture ??= () => undefined
  elemento.releasePointerCapture ??= () => undefined
  elemento.hasPointerCapture ??= () => false
})

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

/**
 * Uma borda escrita pela vista, em pixels. Na pagina do cliente ela soma a area segura do
 * aparelho (`calc(20px + env(...))`), que no jsdom e zero: vale o numero de dentro.
 */
function lerBorda(valor: string): string {
  const numero = /^calc\((-?[\d.]+)px/.exec(valor)
  return numero ? `${numero[1]}px` : valor
}

/** A caixa do elemento pelas bordas que a vista escreveu, como o navegador a mediria. */
function caixa(elemento: HTMLElement): DOMRect {
  const borda = (nome: string) => {
    const valor = lerBorda(elemento.style.getPropertyValue(nome))
    return valor && valor !== 'auto' ? Number.parseFloat(valor) : null
  }
  const width = borda('width') ?? 0
  const height = borda('height') ?? 0
  const left = borda('left') ?? JANELA.width - (borda('right') ?? 0) - width
  const top = borda('top') ?? JANELA.height - (borda('bottom') ?? 0) - height
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

function montar(extra: Partial<WidgetLauncherViewModel> = {}) {
  const abrir = vi.fn()
  const mover = vi.fn()
  const vista = createLauncherView({
    parent: document.body,
    placement: 'fixed',
    viewport: () => JANELA,
    onOpen: abrir,
    onMove: mover,
  })
  vista.setAppearance({ ...APARENCIA, ...extra })
  vista.show('button')
  const host = vista.element
  host.getBoundingClientRect = () => caixa(host)
  const raiz = raizes.at(-1)
  const botao = raiz?.querySelector<HTMLButtonElement>('button.botao')
  if (!botao) throw new Error('sem o botao')
  return { vista, abrir, mover, host, botao }
}

/** Um evento de ponteiro: o jsdom nao tem `PointerEvent`, e os campos dele vao por cima. */
function ponteiro(alvo: EventTarget, tipo: string, x: number, y: number, tipoDoPonteiro = 'mouse') {
  const evento = new MouseEvent(tipo, {
    clientX: x,
    clientY: y,
    bubbles: true,
    composed: true,
    cancelable: true,
    button: 0,
  })
  Object.defineProperties(evento, {
    pointerId: { value: 1 },
    pointerType: { value: tipoDoPonteiro },
    isPrimary: { value: true },
  })
  alvo.dispatchEvent(evento)
}

const bordas = (host: HTMLElement) => ({
  left: lerBorda(host.style.getPropertyValue('left')),
  right: lerBorda(host.style.getPropertyValue('right')),
  top: lerBorda(host.style.getPropertyValue('top')),
  bottom: lerBorda(host.style.getPropertyValue('bottom')),
})

describe('arrastar o botao', () => {
  it('sem o projeto deixar, arrastar nao move nada, e o clique abre', () => {
    const { host, botao, abrir, mover } = montar({ LauncherMovable: false })
    const antes = bordas(host)

    ponteiro(botao, 'pointerdown', 900, 750)
    ponteiro(document, 'pointermove', 300, 300)
    ponteiro(document, 'pointerup', 300, 300)
    botao.click()

    expect(bordas(host)).toEqual(antes)
    expect(mover).not.toHaveBeenCalled()
    expect(abrir).toHaveBeenCalledTimes(1)
  })

  it('um movimento menor que o limiar e clique: abre, e o botao fica onde estava', () => {
    const { host, botao, abrir, mover } = montar()
    const antes = bordas(host)

    ponteiro(botao, 'pointerdown', 900, 750)
    ponteiro(document, 'pointermove', 903, 751)
    ponteiro(document, 'pointerup', 903, 751)
    botao.click()

    expect(bordas(host)).toEqual(antes)
    expect(mover).not.toHaveBeenCalled()
    expect(abrir).toHaveBeenCalledTimes(1)
  })

  it('com o mouse, o botao segue o ponteiro, encosta na lateral mais perto e avisa o lugar', () => {
    const { host, botao, abrir, mover } = montar()
    const inicio = caixa(host)

    ponteiro(botao, 'pointerdown', inicio.left + 10, inicio.top + 10)
    ponteiro(document, 'pointermove', 200, 400)
    // Arrastando: o canto de cima a esquerda do botao fica a 10 do ponteiro, como pegou.
    expect(host.getAttribute('data-arrasto')).toBe('sim')
    expect(bordas(host)).toMatchObject({ left: '190px', top: '390px' })

    ponteiro(document, 'pointerup', 200, 400)
    // Encostado na esquerda, a 20 da borda (a distancia do cliente), na altura em que ficou.
    expect(host.hasAttribute('data-arrasto')).toBe(false)
    expect(bordas(host)).toMatchObject({ left: '20px', right: 'auto' })
    expect(caixa(host).top).toBeCloseTo(390, 0)
    expect(mover).toHaveBeenCalledTimes(1)
    expect(mover.mock.calls[0]?.[0]).toMatchObject({ side: 'left' })

    // O clique que o navegador dispara no fim do arrasto nao abre o formulario...
    botao.click()
    expect(abrir).not.toHaveBeenCalled()
    // ...e o proximo clique de verdade abre.
    const agora = window.performance.now()
    const relogio = vi.spyOn(window.performance, 'now').mockReturnValue(agora + 1000)
    botao.click()
    relogio.mockRestore()
    expect(abrir).toHaveBeenCalledTimes(1)
  })

  it('solto perto do lugar do cliente, volta a ele e o lugar guardado e apagado', () => {
    const { host, botao, mover } = montar()
    const antes = bordas(host)
    const inicio = caixa(host)

    ponteiro(botao, 'pointerdown', inicio.left + 10, inicio.top + 10)
    ponteiro(document, 'pointermove', inicio.left - 30, inicio.top - 5)
    ponteiro(document, 'pointerup', inicio.left - 30, inicio.top - 5)

    expect(mover).toHaveBeenCalledWith(null)
    expect(bordas(host)).toEqual(antes)
  })

  it('no toque, arrastar sem segurar e rolar a pagina: o botao nao se move', () => {
    vi.useFakeTimers()
    const { host, botao, mover } = montar()
    const antes = bordas(host)

    ponteiro(botao, 'pointerdown', 900, 750, 'touch')
    ponteiro(document, 'pointermove', 900, 700, 'touch')
    vi.advanceTimersByTime(600)
    ponteiro(document, 'pointermove', 300, 300, 'touch')
    ponteiro(document, 'pointerup', 300, 300, 'touch')

    expect(host.hasAttribute('data-arrasto')).toBe(false)
    expect(bordas(host)).toEqual(antes)
    expect(mover).not.toHaveBeenCalled()
  })

  it('no toque, segurar deixa o botao pronto, e ai o dedo arrasta e o toque do fim nao abre', () => {
    vi.useFakeTimers()
    const { host, botao, abrir, mover } = montar()

    ponteiro(botao, 'pointerdown', 900, 750, 'touch')
    vi.advanceTimersByTime(450)
    expect(host.getAttribute('data-arrasto')).toBe('pronto')

    ponteiro(document, 'pointermove', 100, 200, 'touch')
    ponteiro(document, 'pointerup', 100, 200, 'touch')
    botao.click()

    expect(mover.mock.calls[0]?.[0]).toMatchObject({ side: 'left' })
    expect(bordas(host)).toMatchObject({ left: '20px', right: 'auto' })
    expect(abrir).not.toHaveBeenCalled()
  })

  it('no toque, segurar e soltar sem arrastar nao abre o formulario', () => {
    vi.useFakeTimers()
    const { botao, abrir, mover } = montar()

    ponteiro(botao, 'pointerdown', 900, 750, 'touch')
    vi.advanceTimersByTime(450)
    ponteiro(document, 'pointerup', 900, 750, 'touch')
    botao.click()

    expect(abrir).not.toHaveBeenCalled()
    expect(mover).not.toHaveBeenCalled()
  })
})

describe('o lugar escolhido', () => {
  it('o lugar guardado poe o botao na lateral e na altura dele, e a tela de abrindo aparece ali', () => {
    const { vista, host } = montar()

    vista.setSpot({ side: 'left', y: 0 })
    expect(vista.spot).toEqual({ side: 'left', y: 0 })
    expect(bordas(host)).toMatchObject({ left: '20px', top: '20px', right: 'auto', bottom: 'auto' })

    vista.show('loading')
    expect(bordas(host)).toMatchObject({ left: '20px', top: '20px' })
  })

  it('o cliente trocou o canto no painel, ou desligou o arrasto: o botao volta ao canto dele', () => {
    const { vista, host } = montar()

    vista.setSpot({ side: 'left', y: 0.5 })
    vista.setAppearance({ ...APARENCIA, Position: 'TopRight' })
    expect(vista.spot).toBeNull()
    expect(bordas(host)).toMatchObject({ right: '20px', top: '20px' })

    vista.setAppearance(APARENCIA)
    vista.setSpot({ side: 'left', y: 0.5 })
    vista.setAppearance({ ...APARENCIA, LauncherMovable: false })
    expect(vista.spot).toBeNull()
    expect(bordas(host)).toMatchObject({ right: '20px', bottom: '20px' })
  })
})
