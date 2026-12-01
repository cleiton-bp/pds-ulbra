// @vitest-environment jsdom

import { beforeAll, describe, expect, it, vi } from 'vitest'
import type { WidgetLauncherViewModel } from '@/contracts'

/**
 * O QUE ESTES TESTES TRAVAM: o lugar guardado que **nao vale mais** quando a pessoa volta.
 *
 * O cliente trocou o canto no painel depois que a pessoa arrastou o botao. **Ao entrar na
 * pagina, o carregador confere, apaga o lugar de antes e mostra o botao no canto novo** do
 * cliente, sem gravar nada no lugar: quem nao arrastar de novo nao tem nada guardado.
 */
const ORIGEM = 'https://cdn.pds.test'
const ITEM = 'relatofacil.botao.pk_teste'

const aparencia: WidgetLauncherViewModel = {
  IsEnabled: true,
  AccentColor: null,
  Position: 'BottomRight',
  Theme: 'Light',
  FormBackgroundColor: null,
  OffsetX: 20,
  OffsetY: 20,
  LauncherIcon: 'None',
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

let gravacoes = 0

beforeAll(async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({ ok: true, json: async () => ({ Data: aparencia }) })),
  )

  // Arrastado quando o botao do cliente ficava no alto da esquerda.
  window.localStorage.setItem(
    ITEM,
    JSON.stringify({ v: 1, side: 'right', y: 0.4, base: 'TopLeft|20|20' }),
  )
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

function borda(elemento: HTMLElement, nome: string): string {
  const valor = elemento.style.getPropertyValue(nome)
  const numero = /^calc\((-?[\d.]+)px/.exec(valor)
  return numero ? `${numero[1]}px` : valor
}

describe('o carregador com um lugar que nao vale mais', () => {
  it('apaga o lugar de antes e mostra o botao no canto novo do cliente, sem gravar nada', async () => {
    await vi.waitFor(() => expect(document.querySelector('pds-launcher')).not.toBeNull())
    const host = document.querySelector<HTMLElement>('pds-launcher') as HTMLElement
    await vi.waitFor(() => expect(borda(host, 'right')).toBe('20px'))

    expect(borda(host, 'bottom')).toBe('20px')
    expect(borda(host, 'left')).toBe('auto')
    expect(window.localStorage.getItem(ITEM)).toBeNull()
    expect(gravacoes).toBe(0)
  })
})
