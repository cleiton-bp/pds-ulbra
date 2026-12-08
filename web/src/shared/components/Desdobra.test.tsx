// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Desdobra } from '@/shared/components/Desdobra'

/**
 * O QUE ESTES TESTES TRAVAM: o bloco que depende de outra opcao entra e sai abrindo e
 * fechando a vaga, e escondido nao existe na pagina.
 *
 * - **O que ja aparece ao abrir a tela aparece pronto**, sem animar; o fechado nao existe.
 * - **Com movimento**, entra fechado, abre no quadro seguinte e assenta; fecha e so entao
 *   sai da pagina. Enquanto fecha, fica fora do foco (`inert`).
 * - **O fim da propria vaga assenta antes do tempo**; o fim de uma transicao de dentro, nao.
 * - **Com "reduzir movimento"** (ou sem como saber), entra e sai na hora.
 */
const bloco = () => document.querySelector<HTMLElement>('[data-desdobra]')
const fase = () => bloco()?.dataset.desdobra ?? 'fora'

/** O navegador com movimento: `prefers-reduced-motion` nao bate. */
function comMovimento() {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  )
}

describe('Desdobra', () => {
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('o que já aparece ao abrir a tela aparece pronto, e o fechado não existe', () => {
    comMovimento()
    render(
      <Desdobra aberto>
        <p>Grupo</p>
      </Desdobra>,
    )
    expect(fase()).toBe('aberto')
    expect(screen.getByText('Grupo')).toBeTruthy()
    cleanup()

    render(
      <Desdobra aberto={false}>
        <p>Grupo</p>
      </Desdobra>,
    )
    expect(bloco()).toBeNull()
    expect(screen.queryByText('Grupo')).toBeNull()
  })

  it('com movimento, abre a vaga e assenta, e ao fechar só sai da página no fim', () => {
    comMovimento()
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    })
    const { rerender } = render(
      <Desdobra aberto={false}>
        <p>Grupo</p>
      </Desdobra>,
    )

    rerender(
      <Desdobra aberto>
        <p>Grupo</p>
      </Desdobra>,
    )
    // Entra fechado: sem um quadro no meio, nao haveria de onde animar.
    expect(fase()).toBe('fechado')
    act(() => vi.advanceTimersByTime(40))
    expect(fase()).toBe('abrindo')
    act(() => vi.advanceTimersByTime(400))
    expect(fase()).toBe('aberto')

    rerender(
      <Desdobra aberto={false}>
        <p>Grupo</p>
      </Desdobra>,
    )
    // Fechando, continua na pagina, fora do foco, ate a vaga fechar.
    expect(fase()).toBe('fechado')
    expect(bloco()?.hasAttribute('inert')).toBe(true)
    act(() => vi.advanceTimersByTime(400))
    expect(bloco()).toBeNull()
  })

  it('o fim da própria vaga assenta antes do tempo, e o de uma transição de dentro não', () => {
    comMovimento()
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    })
    const { rerender } = render(
      <Desdobra aberto>
        <p>Grupo</p>
      </Desdobra>,
    )
    rerender(
      <Desdobra aberto={false}>
        <p>Grupo</p>
      </Desdobra>,
    )
    expect(fase()).toBe('fechado')

    fireEvent.transitionEnd(screen.getByText('Grupo'), { propertyName: 'grid-template-rows' })
    expect(fase()).toBe('fechado')

    fireEvent.transitionEnd(bloco() as HTMLElement, { propertyName: 'grid-template-rows' })
    expect(bloco()).toBeNull()
  })

  it('com "reduzir movimento", ou sem como saber, entra e sai na hora', () => {
    // Sem `matchMedia`, como no jsdom: `semMovimento` responde que sim.
    const { rerender } = render(
      <Desdobra aberto={false}>
        <p>Grupo</p>
      </Desdobra>,
    )
    rerender(
      <Desdobra aberto>
        <p>Grupo</p>
      </Desdobra>,
    )
    expect(fase()).toBe('aberto')

    rerender(
      <Desdobra aberto={false}>
        <p>Grupo</p>
      </Desdobra>,
    )
    expect(bloco()).toBeNull()
  })
})
