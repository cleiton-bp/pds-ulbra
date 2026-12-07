// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Modal } from '@/shared/components/Modal'
import { Toaster } from '@/shared/components/Toaster'
import { toast, useToastStore } from '@/shared/components/toastStore'

/**
 * O QUE ESTES TESTES TRAVAM: onde o aviso aparece, e como o leitor de tela o ouve.
 *
 * - **O aviso fica sempre no alto da pagina, a direita**, com dialogo aberto ou nao: dentro
 *   do dialogo ele mudava de lugar a cada um. E continua lido pelo leitor de tela com o
 *   dialogo aberto, que esconde o resto da pagina: a regiao tem `aria-live`, e a
 *   biblioteca que esconde respeita isso. O clique nele nao fecha o dialogo (`Modal`).
 * - **O erro e `alert`; a confirmacao, `status`.**
 * - **O aviso some sozinho em 5 s; o erro, em 10 s; com botao, fica 12 s**, e o botao roda
 *   e fecha. O ponteiro em cima para a contagem, e o X fecha antes.
 *   "Fechar aviso" tira so aquele.
 * - **Os avisos viram uma pilha**: fechada, so o mais novo aparece inteiro; com o ponteiro,
 *   ela abre e a contagem de todos para. **Arrastar para o lado fecha o aviso**; soltar antes
 *   do ponto o devolve ao lugar.
 */

/** O card aberto, e dentro dele um dialogo que abre por cima — o de pedir informacao. */
function DoisDialogos() {
  const [card, setCard] = useState(false)
  const [pergunta, setPergunta] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setCard(true)}>
        Abrir o card
      </button>
      <Modal open={card} onOpenChange={setCard} title="O card" closeButton>
        <button type="button" onClick={() => setPergunta(true)}>
          Pedir informação
        </button>
        <Modal open={pergunta} onOpenChange={setPergunta} title="A pergunta" closeButton>
          <p>dentro da pergunta</p>
        </Modal>
      </Modal>
      <Toaster />
    </>
  )
}

/** A regiao dos avisos, pelo aviso que esta nela. */
function regiaoDe(mensagem: string): HTMLElement {
  return screen.getByText(mensagem).closest('[data-toasts]') as HTMLElement
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  useToastStore.setState({ toasts: [] })
})

describe('onde o aviso aparece', () => {
  it('sempre no alto da pagina, com ou sem dialogo, e visivel ao leitor de tela', async () => {
    render(<DoisDialogos />)

    act(() => {
      toast.done('Sem dialogo.')
    })
    expect(regiaoDe('Sem dialogo.').closest('[role="dialog"]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir o card' }))
    const card = await screen.findByRole('dialog', { name: 'O card' })
    fireEvent.click(within(card).getByRole('button', { name: 'Pedir informação' }))
    await screen.findByRole('dialog', { name: 'A pergunta' })
    act(() => {
      toast.error('Não deu para pedir.')
    })

    const regiao = regiaoDe('Não deu para pedir.')
    // Fora dos dois dialogos, no canto fixo de sempre.
    expect(regiao.closest('[role="dialog"]')).toBeNull()
    expect(regiao.className).toContain('fixed')
    // O dialogo esconde o resto da pagina do leitor de tela, menos a regiao dos avisos.
    expect(regiao.getAttribute('aria-live')).toBe('off')
    expect(regiao.closest('[aria-hidden="true"]')).toBeNull()
    expect(screen.getByRole('alert').textContent).toContain('Não deu para pedir.')
  })
})

describe('o aviso', () => {
  it('o erro e alerta e a confirmacao e status; "Fechar aviso" tira so aquele', () => {
    render(<Toaster />)
    act(() => {
      toast.done('Comentário apagado.')
      toast.error('Não deu para mover o card.')
    })

    const erro = screen.getByRole('alert')
    expect(erro.textContent).toContain('Não deu para mover o card.')
    expect(screen.getByRole('status').textContent).toContain('Comentário apagado.')

    fireEvent.click(within(erro).getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText('Comentário apagado.')).toBeTruthy()
  })

  it('some sozinho em 5 s; com botao, fica 12 s, e o botao roda e fecha o aviso', () => {
    vi.useFakeTimers()
    const desfazer = vi.fn()
    render(<Toaster />)
    act(() => {
      toast.done('#12 movido.')
      toast.done('#13 movido.', { action: { label: 'Desfazer', run: desfazer } })
    })

    act(() => vi.advanceTimersByTime(4999))
    expect(screen.getByText('#12 movido.')).toBeTruthy()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('#12 movido.')).toBeNull()
    // Quem tem botao continua: ninguem acha e clica um botao em cinco segundos.
    act(() => vi.advanceTimersByTime(6000))
    expect(screen.getByText('#13 movido.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }))
    expect(desfazer).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('#13 movido.')).toBeNull()
  })

  it('o aviso com botao que ninguem clicou sai aos 12 s', () => {
    vi.useFakeTimers()
    render(<Toaster />)
    act(() => {
      toast.done('#13 movido.', { action: { label: 'Desfazer', run: vi.fn() } })
    })
    act(() => vi.advanceTimersByTime(11_999))
    expect(screen.getByText('#13 movido.')).toBeTruthy()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('#13 movido.')).toBeNull()
  })

  it('o erro fica mais tempo, 10 s, e sai sozinho; o X fecha antes', () => {
    vi.useFakeTimers()
    render(<Toaster />)
    act(() => {
      toast.error('Não deu para salvar agora.')
    })
    act(() => vi.advanceTimersByTime(9999))
    expect(screen.getByText('Não deu para salvar agora.')).toBeTruthy()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('Não deu para salvar agora.')).toBeNull()

    act(() => {
      toast.error('Não deu para arquivar agora.')
    })
    fireEvent.click(screen.getByRole('button', { name: 'Fechar aviso' }))
    expect(screen.queryByText('Não deu para arquivar agora.')).toBeNull()
  })

  it('o ponteiro em cima para a contagem, e sair retoma de onde parou', () => {
    vi.useFakeTimers()
    render(<Toaster />)
    act(() => {
      toast.done('#14 movido.')
    })
    act(() => vi.advanceTimersByTime(3000))
    const pilha = screen.getByRole('status').closest('[data-toasts]') as HTMLElement
    fireEvent.pointerEnter(pilha)
    act(() => vi.advanceTimersByTime(10_000))
    expect(screen.getByText('#14 movido.')).toBeTruthy()
    fireEvent.pointerLeave(pilha)
    act(() => vi.advanceTimersByTime(1999))
    expect(screen.getByText('#14 movido.')).toBeTruthy()
    act(() => vi.advanceTimersByTime(1))
    expect(screen.queryByText('#14 movido.')).toBeNull()
  })
})

describe('a pilha de avisos', () => {
  it('fechada, so o mais novo aparece inteiro; com o ponteiro, ela abre e todos param', () => {
    vi.useFakeTimers()
    render(<Toaster />)
    act(() => {
      toast.done('Primeiro.')
      toast.done('Segundo.')
      toast.done('Terceiro.')
    })
    const conteudoDe = (texto: string) =>
      screen.getByText(texto).closest('[data-aviso-conteudo]') as HTMLElement
    expect(conteudoDe('Terceiro.').className).toContain('opacity-100')
    expect(conteudoDe('Primeiro.').className).toContain('opacity-0')

    const pilha = screen.getByText('Terceiro.').closest('[data-toasts]') as HTMLElement
    fireEvent.pointerEnter(pilha)
    expect(conteudoDe('Primeiro.').className).toContain('opacity-100')
    act(() => vi.advanceTimersByTime(20_000))
    expect(screen.getAllByRole('status')).toHaveLength(3)
    fireEvent.pointerLeave(pilha)
    act(() => vi.advanceTimersByTime(5000))
    expect(screen.queryAllByRole('status')).toHaveLength(0)
  })

  it('arrastar para o lado fecha o aviso; soltar antes do ponto devolve ao lugar', () => {
    render(<Toaster />)
    act(() => {
      toast.done('#21 arquivado.')
    })
    const aviso = screen.getByRole('status')
    const arrastar = (ate: number) => {
      fireEvent.pointerDown(aviso, { clientX: 100, pointerId: 1, button: 0, pointerType: 'mouse' })
      fireEvent.pointerMove(aviso, { clientX: 100 + ate / 2, pointerId: 1 })
      fireEvent.pointerMove(aviso, { clientX: 100 + ate, pointerId: 1 })
      fireEvent.pointerUp(aviso, { clientX: 100 + ate, pointerId: 1 })
    }
    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(1000)
    arrastar(40)
    expect(screen.getByText('#21 arquivado.')).toBeTruthy()
    expect(aviso.style.transform).toContain('translateX(0px)')

    vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(1000)
    arrastar(140)
    expect(screen.queryByText('#21 arquivado.')).toBeNull()
  })
})
