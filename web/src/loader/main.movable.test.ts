// @vitest-environment jsdom

import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { WidgetLauncherViewModel } from '@/contracts'
import { FRAME_SIZE, MESSAGE_SOURCE } from '@/embed/protocol'

/**
 * O QUE ESTES TESTES TRAVAM: o carregador com o arrasto ligado e um lugar ja guardado.
 *
 * **Ao entrar na pagina, o lugar da ultima vez e conferido e vale**: o botao nasce na lateral
 * e na altura que a pessoa deixou, a tela de "abrindo" aparece ali, e **o formulario abre
 * daquele lado**, e nao no canto do cliente. O que esta guardado continua la, sem regravar.
 *
 * O carregador roda uma vez por pagina e guarda estado no modulo, entao os casos abaixo sao
 * uma sequencia. O lugar que nao vale mais fica em `main.movableStale.test.ts`.
 */
const ORIGEM = 'https://cdn.pds.test'
const ITEM = 'relatofacil.botao.pk_teste'
const GUARDADO = JSON.stringify({ v: 1, side: 'left', y: 0, base: 'BottomRight|20|20' })

const aparencia: WidgetLauncherViewModel = {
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
let gravacoes = 0

beforeAll(async () => {
  const anexar = Element.prototype.attachShadow
  vi.spyOn(Element.prototype, 'attachShadow').mockImplementation(function (
    this: Element,
    init: ShadowRootInit,
  ) {
    const raiz = anexar.call(this, init)
    raizes.push(raiz)
    return raiz
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ Data: aparencia }) })),
  )

  // A pessoa ja tinha arrastado o botao para o alto da esquerda, numa visita anterior.
  window.localStorage.setItem(ITEM, GUARDADO)
  const gravar = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
    this: Storage,
    chave: string,
    valor: string,
  ) {
    if (chave === ITEM) gravacoes++
    gravar.call(this, chave, valor)
  })

  const script = document.createElement('script')
  script.src = `${ORIGEM}/v1/relatofacil.js`
  script.dataset.key = 'pk_teste'
  Object.defineProperty(document, 'currentScript', { configurable: true, get: () => script })

  await import('@/loader/main')
})

/** Uma borda escrita pelo carregador, sem a area segura do aparelho (zero no jsdom). */
function borda(elemento: HTMLElement, nome: string): string {
  const valor = elemento.style.getPropertyValue(nome)
  const numero = /^calc\((-?[\d.]+)px/.exec(valor)
  return numero ? `${numero[1]}px` : valor
}

function host(): HTMLElement {
  const elemento = document.querySelector<HTMLElement>('pds-launcher')
  if (!elemento) throw new Error('sem o elemento do botao')
  return elemento
}

function botao(): HTMLButtonElement {
  const elemento = raizes[0]?.querySelector<HTMLButtonElement>('button.botao')
  if (!elemento) throw new Error('sem o botao')
  return elemento
}

function quadro(): HTMLIFrameElement {
  const elemento = document.querySelector<HTMLIFrameElement>('iframe[data-relatofacil]')
  if (!elemento) throw new Error('sem o quadro')
  return elemento
}

describe('o carregador com um lugar guardado', () => {
  it('o botao nasce no lugar que a pessoa deixou, e nada e regravado so por abrir a pagina', async () => {
    await vi.waitFor(() => expect(document.querySelector('pds-launcher')).not.toBeNull())
    await vi.waitFor(() => expect(borda(host(), 'left')).toBe('20px'))

    expect(borda(host(), 'top')).toBe('20px')
    expect(borda(host(), 'right')).toBe('auto')
    expect(window.localStorage.getItem(ITEM)).toBe(GUARDADO)
    expect(gravacoes).toBe(0)
  })

  it('a tela de abrindo aparece onde o botao estava', () => {
    botao().click()
    expect(borda(host(), 'left')).toBe('20px')
    expect(borda(host(), 'top')).toBe('20px')
  })

  it('o formulario abre do lado do botao, e nao no canto do cliente', () => {
    const quadroAberto = quadro()
    window.dispatchEvent(
      new MessageEvent('message', {
        data: { source: MESSAGE_SOURCE, type: 'resize', ...FRAME_SIZE.expanded },
        origin: ORIGEM,
        source: quadroAberto.contentWindow,
      }),
    )

    expect(quadroAberto.style.visibility).toBe('visible')
    expect(quadroAberto.style.left).toBe('20px')
    expect(quadroAberto.style.right).toBe('auto')
    expect(quadroAberto.style.top).toBe('20px')
  })
})
