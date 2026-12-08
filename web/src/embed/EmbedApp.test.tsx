// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  CreatedReportViewModel,
  ReporterCodeReportsViewModel,
  WidgetSettingsViewModel,
} from '@/contracts'
import { EmbedApp } from '@/embed/EmbedApp'
import { ATUALIZAR_A_CADA_MS } from '@/embed/MyReports'
import { DEFAULT_WIDGET_SETTINGS } from '@/embed/settings'

/**
 * O QUE ESTES TESTES TRAVAM.
 *
 * O quadro tem dois modos e a diferenca entre eles nao e estetica: dentro de uma
 * pagina ele comeca **recolhido**, porque quem visita o site do cliente nao pediu
 * um formulario no meio da tela. Aberto direto, comeca no formulario, que e como
 * ele se demonstra sem carregador.
 *
 * E o token de acompanhamento **nao aparece como texto, e existe dentro do
 * link**. As duas metades importam. O link serve porque existe a pagina de
 * acompanhamento, e continua nao podendo ser lido na tela — ninguem decora 43
 * caracteres, e imprimir segredo ensina quem le a tratar segredo como enfeite.
 *
 * A metade nova e a **forma do endereco**: o token depois do `#`, o protocolo
 * antes. Trocar a ordem dos dois argumentos de `buildTrackingLink` continuaria
 * abrindo a pagina — o link funciona igual — e poria o segredo na parte do
 * endereco que viaja para o servidor. Por isso a asserticao e sobre o `href`, e
 * nao sobre a tela.
 */
const dublê = vi.hoisted(() => ({ criar: vi.fn(), listar: vi.fn() }))

vi.mock('@/data/publicIndex', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/data/publicIndex')>()
  return {
    ...real,
    reportService: { createReport: dublê.criar, listByReporterCode: dublê.listar },
  }
})

const config = {
  key: 'pk_DEMO',
  route: '/checkout',
  origin: 'loja.exemplo.com',
  viewport: '1280x800',
}
const pagina = {
  init: null,
  show: vi.fn(),
  expand: vi.fn(),
  collapse: vi.fn(),
  enlarge: vi.fn(),
  place: vi.fn(),
  canCapture: false,
  capture: vi.fn(),
  stop: vi.fn(),
}

/**
 * Os tipos de fabrica como a API os manda, com identificador de verdade. Os de
 * `DEFAULT_WIDGET_SETTINGS` sao os de reserva do quadro: enviar com eles le a
 * configuracao de novo para achar o de verdade, e estes testes nao sao sobre isso.
 */
const TIPOS = DEFAULT_WIDGET_SETTINGS.Types.map((tipo, indice) => ({
  ...tipo,
  PublicId: `tipo-${indice}`,
}))
const PADRAO: WidgetSettingsViewModel = { ...DEFAULT_WIDGET_SETTINGS, Types: TIPOS }

/** O Defeito vem marcado, e pergunta: a primeira pergunta e onde se comeca a escrever. */
const PERGUNTAS = TIPOS[0]?.Questions ?? []
const PRIMEIRA = PERGUNTAS[0] ?? ''

/** As respostas como vao na API: uma por pergunta, a pulada em branco. */
function respostas(primeira: string): string[] {
  return PERGUNTAS.map((_, indice) => (indice === 0 ? primeira : ''))
}

function comSettings(mudanca: Partial<WidgetSettingsViewModel>): WidgetSettingsViewModel {
  return { ...PADRAO, ...mudanca }
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('o quadro dentro de uma pagina', () => {
  it('comeca recolhido, mostrando so o gatilho', () => {
    render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)

    expect(screen.getByRole('button', { name: 'Relatar' })).toBeDefined()
    expect(screen.queryByRole('textbox', { name: PRIMEIRA })).toBeNull()
  })

  it('abrir o gatilho pede o tamanho maior a pagina', () => {
    render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)
    fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))

    expect(pagina.expand).toHaveBeenCalledOnce()
    expect(screen.getByRole('textbox', { name: PRIMEIRA })).toBeDefined()
  })

  it('o rotulo do gatilho vem da configuracao', () => {
    render(
      <EmbedApp
        settings={comSettings({ LauncherLabel: 'Fale com a gente' })}
        config={config}
        host={pagina}
      />,
    )

    expect(screen.getByRole('button', { name: 'Fale com a gente' })).toBeDefined()
  })
})

describe('o quadro aberto direto, sem pagina', () => {
  it('ja nasce no formulario', () => {
    render(<EmbedApp settings={PADRAO} config={config} />)

    expect(screen.getByRole('textbox', { name: PRIMEIRA })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Fechar' })).toBeNull()
  })
})

describe('o formulario', () => {
  it('nao envia vazio: o botao so libera com texto', () => {
    render(<EmbedApp settings={PADRAO} config={config} />)
    const enviar = screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement

    expect(enviar.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: '   ' },
    })
    expect(enviar.disabled).toBe(true)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'algo quebrou' },
    })
    expect(enviar.disabled).toBe(false)
  })

  it('esconde o seletor de tipo quando a configuracao manda, e envia o tipo padrao', async () => {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-IJKL',
      AccessToken: 'token-secreto',
      CreatedAt: '2026-09-12T00:00:00Z',
      // Nulo: estes testes rodam em projeto no modo protocolo, que nao entrega codigo.
      ReporterCode: null,
      Identified: null,
    })

    render(
      <EmbedApp
        settings={comSettings({ ShowsTypeField: false, DefaultReportType: 'tipo-2' })}
        config={config}
      />,
    )

    // A Duvida pre-marcada: sem perguntas, so a caixa, com o texto dela dentro.
    expect(screen.queryByRole('button', { name: 'Defeito' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: PRIMEIRA })).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: TIPOS[2]?.TextBoxPrompt ?? '' }), {
      target: { value: 'como faço isso?' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(dublê.criar).toHaveBeenCalledOnce())
    expect(dublê.criar.mock.calls[0]?.[0]).toMatchObject({
      TypeId: 'tipo-2',
      Text: 'como faço isso?',
      Answers: [],
      Questions: [],
      Route: '/checkout',
    })
  })

  describe('a pergunta do titulo', () => {
    const criado = {
      TrackingCode: 'ABCD-EFGH-IJKL',
      AccessToken: 'token-secreto',
      CreatedAt: '2026-09-12T00:00:00Z',
      ReporterCode: null,
      Identified: null,
    }
    const texto = () => screen.getByRole('textbox', { name: PRIMEIRA })
    const titulo = () =>
      screen.getByRole('textbox', { name: /Em poucas palavras, o que aconteceu\?/ })
    const enviar = () => screen.getByRole('button', { name: 'Enviar' })

    it('opcional, o padrao: vai sem titulo, e com titulo vai o que a pessoa escreveu, aparado', async () => {
      dublê.criar.mockResolvedValue(criado)
      render(<EmbedApp settings={PADRAO} config={config} />)

      expect(titulo().getAttribute('required')).toBeNull()
      expect(screen.getByText(/\(opcional\)/)).toBeTruthy()
      fireEvent.change(titulo(), { target: { value: '  Tela branca no carrinho  ' } })
      fireEvent.change(texto(), { target: { value: 'Depois de escolher o frete.' } })
      fireEvent.click(enviar())

      await waitFor(() => expect(dublê.criar).toHaveBeenCalledOnce())
      expect(dublê.criar.mock.calls[0]?.[0]).toMatchObject({
        Title: 'Tela branca no carrinho',
        // O Defeito nao tem caixa: o que a pessoa escreveu vai como resposta.
        Answers: respostas('Depois de escolher o frete.'),
        Questions: PERGUNTAS,
        Text: null,
      })
    })

    it('opcional e em branco: o titulo vai nulo, e nao vazio', async () => {
      dublê.criar.mockResolvedValue(criado)
      render(<EmbedApp settings={PADRAO} config={config} />)

      fireEvent.change(titulo(), { target: { value: '   ' } })
      fireEvent.change(texto(), { target: { value: 'Algo deu errado.' } })
      fireEvent.click(enviar())

      await waitFor(() => expect(dublê.criar).toHaveBeenCalledOnce())
      expect(dublê.criar.mock.calls[0]?.[0]).toMatchObject({ Title: null })
    })

    it('obrigatoria: sem titulo o botao nao libera, nem com o texto escrito', () => {
      render(<EmbedApp settings={comSettings({ ReportTitleMode: 'Required' })} config={config} />)

      fireEvent.change(texto(), { target: { value: 'Algo deu errado.' } })
      expect(enviar().hasAttribute('disabled')).toBe(true)
      expect(screen.queryByText(/\(opcional\)/)).toBeNull()
      // O asterisco vermelho diz, antes de tentar enviar, que o titulo e preciso.
      const rotulo = document.querySelector(`label[for="${titulo().id}"]`)
      expect(rotulo?.querySelector('[aria-hidden="true"]')?.textContent).toBe('*')
      expect(titulo().hasAttribute('required')).toBe(true)

      fireEvent.change(titulo(), { target: { value: 'Erro no login' } })
      expect(enviar().hasAttribute('disabled')).toBe(false)
    })

    it('escondida: nao pergunta, e nao manda titulo nenhum', async () => {
      dublê.criar.mockResolvedValue(criado)
      render(<EmbedApp settings={comSettings({ ReportTitleMode: 'Hidden' })} config={config} />)

      expect(screen.queryByRole('textbox', { name: /Em poucas palavras/ })).toBeNull()
      fireEvent.change(texto(), { target: { value: 'Algo deu errado.' } })
      fireEvent.click(enviar())

      await waitFor(() => expect(dublê.criar).toHaveBeenCalledOnce())
      expect(dublê.criar.mock.calls[0]?.[0]).toMatchObject({ Title: null })
    })
  })

  it('mostra o protocolo, e o token so dentro do link, nunca como texto', async () => {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-IJKL',
      AccessToken: 'token-secreto-que-nao-pode-vazar',
      CreatedAt: '2026-09-12T00:00:00Z',
      // Nulo: estes testes rodam em projeto no modo protocolo, que nao entrega codigo.
      ReporterCode: null,
      Identified: null,
    })

    render(<EmbedApp settings={PADRAO} config={config} />)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'algo quebrou' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(screen.getByText('ABCD-EFGH-IJKL')).toBeDefined())
    expect(document.body.textContent).not.toContain('token-secreto-que-nao-pode-vazar')

    // `textContent` nao ve atributo, entao a asserticao acima ficaria verde com o
    // token no `href` de qualquer forma. Esta e a que olha o endereco.
    const link = screen.getByRole('link', { name: 'Acompanhar este relato' })
    const endereco = link.getAttribute('href') ?? ''
    const [antesDoFragmento, fragmento] = endereco.split('#')

    expect(antesDoFragmento).toContain('c=ABCD-EFGH-IJKL')
    expect(antesDoFragmento).not.toContain('token-secreto-que-nao-pode-vazar')
    expect(fragmento).toBe('t=token-secreto-que-nao-pode-vazar')
  })

  /**
   * O quadro vive o tempo da pagina. Numa aplicacao de pagina unica isso sao
   * horas, e `created` ficava gravado o tempo todo: quem relatava, fechava e
   * abria de novo reencontrava o protocolo antigo, sem caminho de volta para
   * escrever. So recarregando a pagina dava para relatar de novo.
   */
  it('depois de enviar da para relatar outra coisa, sem recarregar', async () => {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-IJKL',
      AccessToken: 'x',
      CreatedAt: '2026-09-12T00:00:00Z',
      // Nulo: estes testes rodam em projeto no modo protocolo, que nao entrega codigo.
      ReporterCode: null,
      Identified: null,
    })

    render(<EmbedApp settings={PADRAO} config={config} />)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'algo quebrou' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(screen.getByText('ABCD-EFGH-IJKL')).toBeDefined())
    fireEvent.click(screen.getByRole('button', { name: 'Relatar outra coisa' }))

    // Formulario de volta, e vazio: nada do relato anterior sobra.
    expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe('')
    expect(screen.queryByText('ABCD-EFGH-IJKL')).toBeNull()
  })

  it('fechar o quadro limpa o relato enviado, e reabrir mostra o formulario', async () => {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-IJKL',
      AccessToken: 'x',
      CreatedAt: '2026-09-12T00:00:00Z',
      // Nulo: estes testes rodam em projeto no modo protocolo, que nao entrega codigo.
      ReporterCode: null,
      Identified: null,
    })

    render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)
    fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'algo quebrou' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(screen.getByText('ABCD-EFGH-IJKL')).toBeDefined())
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))

    expect(screen.getByRole('textbox', { name: PRIMEIRA })).toBeDefined()
    expect(screen.queryByText('ABCD-EFGH-IJKL')).toBeNull()
  })

  /**
   * As tres corridas que a revisao encontrou depois da primeira correcao. Todas
   * tem a mesma causa: fechar o quadro **com o envio em voo**. O pedido ja saiu
   * e o relato existe no servidor; o que nao pode e a resposta voltar para a
   * tela de quem desistiu.
   */
  describe('fechar com o envio em voo', () => {
    /** Uma promessa que so resolve quando o teste mandar. */
    function emVoo<T>() {
      let entregar: (valor: T) => void = () => {}
      let falhar: (erro: unknown) => void = () => {}
      const promessa = new Promise<T>((ok, erro) => {
        entregar = ok
        falhar = erro
      })
      return { promessa, entregar, falhar }
    }

    /**
     * Fechar nao apaga nada (o rascunho fica para a proxima abertura), e o envio que
     * estava a caminho segue: o relato existe no servidor, e o protocolo dele nao pode
     * sumir porque a pessoa fechou o quadro antes da resposta.
     */
    it('o sucesso que chega depois de fechar aparece ao reabrir: o protocolo nao se perde', async () => {
      const voo = emVoo<CreatedReportViewModel>()
      dublê.criar.mockReturnValue(voo.promessa)

      render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)
      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
        target: { value: 'algo quebrou' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
      voo.entregar({
        TrackingCode: 'NOVO-NOVO-NOVO',
        AccessToken: 'x',
        CreatedAt: '2026-09-12T00:00:00Z',
        // Nulo: estes testes rodam em projeto no modo protocolo, que nao entrega codigo.
        ReporterCode: null,
        Identified: null,
      })
      await waitFor(() => expect(dublê.criar).toHaveBeenCalledOnce())

      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      expect(await screen.findByText('NOVO-NOVO-NOVO')).toBeDefined()
      expect(dublê.criar).toHaveBeenCalledOnce()
    })

    it('o erro que chega depois de fechar aparece ao reabrir, com o texto escrito', async () => {
      const voo = emVoo<CreatedReportViewModel>()
      dublê.criar.mockReturnValue(voo.promessa)

      render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)
      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
        target: { value: 'algo quebrou' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
      voo.falhar(new Error('caiu'))
      await waitFor(() => expect(dublê.criar).toHaveBeenCalledOnce())

      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      expect(await screen.findByRole('alert')).toBeDefined()
      expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
        'algo quebrou',
      )
    })

    it('fechar e reabrir no meio do envio nao manda de novo', async () => {
      const voo = emVoo<CreatedReportViewModel>()
      dublê.criar.mockReturnValue(voo.promessa)

      render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)
      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
        target: { value: 'primeiro' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      // Ainda enviando: o botao continua travado, e o texto e o que foi mandado.
      expect(
        (screen.getByRole('button', { name: 'Enviando…' }) as HTMLButtonElement).disabled,
      ).toBe(true)
      expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
        'primeiro',
      )

      voo.entregar({
        TrackingCode: 'NOVO-NOVO-NOVO',
        AccessToken: 'x',
        CreatedAt: '2026-09-12T00:00:00Z',
        ReporterCode: null,
        Identified: null,
      })
      expect(await screen.findByText('NOVO-NOVO-NOVO')).toBeDefined()
      expect(dublê.criar).toHaveBeenCalledOnce()
    })
  })

  describe('fechar guarda o rascunho', () => {
    /** A pagina que desenha o botao: o quadro nasce aberto, e o Esc fecha. */
    function paginaComBotao() {
      let abrir: () => void = () => {}
      const host = {
        ...pagina,
        close: vi.fn(),
        hostDrawsLauncher: true,
        onOpen: (ouvinte: () => void) => {
          abrir = ouvinte
          return () => {}
        },
      }
      return { host, reabrir: () => abrir() }
    }

    it('o Esc fecha sem apagar o que foi escrito', () => {
      const { host } = paginaComBotao()
      render(<EmbedApp settings={PADRAO} config={config} host={host} />)
      fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
        target: { value: 'meio escrito' },
      })

      fireEvent.keyDown(document, { key: 'Escape' })

      expect(host.close).toHaveBeenCalledOnce()
      expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
        'meio escrito',
      )
    })

    it('o botao Fechar tambem guarda o rascunho; o relato enviado e o que limpa', async () => {
      dublê.criar.mockResolvedValue({
        TrackingCode: 'NOVO-NOVO-NOVO',
        AccessToken: 'x',
        CreatedAt: '2026-09-12T00:00:00Z',
        ReporterCode: null,
        Identified: null,
      })
      render(<EmbedApp settings={PADRAO} config={config} host={pagina} />)
      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
        target: { value: 'meio escrito' },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
      fireEvent.click(screen.getByRole('button', { name: 'Relatar' }))
      expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
        'meio escrito',
      )

      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))
      await screen.findByText('NOVO-NOVO-NOVO')
      fireEvent.click(screen.getByRole('button', { name: 'Relatar outra coisa' }))
      expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
        '',
      )
    })

    it('o Esc no meio do envio nao fecha', () => {
      dublê.criar.mockReturnValue(new Promise(() => {}))
      const { host } = paginaComBotao()
      render(<EmbedApp settings={PADRAO} config={config} host={host} />)
      fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
        target: { value: 'algo quebrou' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

      fireEvent.keyDown(document, { key: 'Escape' })

      expect(host.close).not.toHaveBeenCalled()
    })

    it('o Esc da composicao de um caractere nao fecha', () => {
      const { host } = paginaComBotao()
      render(<EmbedApp settings={PADRAO} config={config} host={host} />)

      fireEvent.keyDown(document, { key: 'Escape', isComposing: true })

      expect(host.close).not.toHaveBeenCalled()
    })
  })

  /**
   * O defeito era o `Button` do painel: toda variante dele traz
   * `enabled:hover:bg-surface-sunken`, o `cn` nao descarta esse conflito (o
   * prefixo de variante e outro eixo) e no hover a cor do cliente sumia. O
   * conserto foi abandonar o `Button` no quadro — e a causa raiz continua no
   * `cn`, entao so um teste impede alguem de voltar a usa-lo aqui.
   */
  it('nenhum controle com a cor do cliente carrega hover de superficie', () => {
    render(<EmbedApp settings={PADRAO} config={config} />)

    const comACorDoCliente = [...document.querySelectorAll('*')].filter((elemento) =>
      elemento.className?.toString().includes('--widget-accent'),
    )

    expect(comACorDoCliente.length).toBeGreaterThan(0)

    const infratores = comACorDoCliente
      .map((elemento) => elemento.className.toString())
      .filter((classes) => /(?:hover|focus|active):bg-(?!\[var)/.test(classes))

    expect(infratores).toEqual([])
  })

  /**
   * A caixa de texto ocupa o que sobra do quadro, **com piso**. Sem piso ela encolhia ate
   * sobrar so a borda quando o resto passava da altura (o nome perguntado, o aviso
   * publico): o texto de exemplo vazava e a caixa de baixo subia por cima dela. Com o
   * piso, o formulario rola e o "Enviar" continua alcancavel rolando. jsdom nao faz
   * layout, entao o que da para travar aqui e a **causa**: o piso no bloco, o rodape que
   * nao encolhe e a rolagem.
   */
  it('a caixa de texto tem piso, o botao nao encolhe e o formulario rola', () => {
    // A Melhoria: a caixa sozinha, que e o caso em que ela ocupa o quadro.
    render(<EmbedApp settings={comSettings({ DefaultReportType: 'tipo-1' })} config={config} />)
    const textarea = screen.getByRole('textbox', { name: TIPOS[1]?.TextBoxPrompt ?? '' })

    // O bloco tem piso; a caixa preenche o bloco.
    expect(textarea.parentElement?.className).toMatch(/\bmin-h-24\b/)
    expect(textarea.className).toMatch(/\bflex-1\b/)

    const enviar = screen.getByRole('button', { name: 'Enviar' }).className
    expect(enviar).toMatch(/\bshrink-0\b/)

    const formulario = textarea.closest('form')
    expect(formulario?.className).toMatch(/\boverflow-y-auto\b/)
  })

  it('falha de envio vira aviso na tela, e o texto escrito nao se perde', async () => {
    dublê.criar.mockRejectedValue(new Error('caiu'))

    render(<EmbedApp settings={PADRAO} config={config} />)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'algo quebrou' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(screen.getByRole('alert')).toBeDefined())
    expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
      'algo quebrou',
    )
  })

  // A frase da rede caida vem do painel (`describeError`), compartilhado com o lado
  // de quem relata. Ela diz "nada se perdeu" — verdade aqui porque o texto fica na
  // caixa — e nao fala a lingua do time: quem relata nao sabe o que e card ou coluna.
  it('sem conexão ao enviar: diz o que conferir, que nada se perdeu, e o texto fica', async () => {
    const { PanelError } = await import('@/data/publicIndex')
    dublê.criar.mockRejectedValue(new PanelError('Falha de rede ao enviar o relato.', 0))

    render(<EmbedApp settings={PADRAO} config={config} />)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'algo quebrou' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    const aviso = await screen.findByRole('alert')
    expect(aviso.textContent).toContain(
      'Sem conexão com o servidor agora. Confira a internet e tente de novo, porque nada se perdeu.',
    )
    expect(aviso.textContent).not.toMatch(/\b(card|cards|time|coluna|quadro|API)\b/i)
    expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe(
      'algo quebrou',
    )
    expect((screen.getByRole('button', { name: 'Enviar' }) as HTMLButtonElement).disabled).toBe(
      false,
    )
    // O erro e do envio, e nao do texto: a caixa nao fica vermelha nem e anunciada como
    // invalida.
    const caixa = screen.getByRole('textbox', { name: PRIMEIRA })
    expect(caixa.getAttribute('aria-invalid')).toBeNull()
    expect(caixa.className).not.toContain('border-error-border')
  })
})

/**
 * A ESCOLHA DE QUEM RELATA.
 *
 * **E dela, e nao do projeto** — o projeto so decide como a caixa comeca. Prometer
 * resposta a quem nao vai responder deixa o relato pendurado esperando, e e esse o
 * problema que este campo existe para nao criar.
 *
 * O que apodrece em silencio aqui e o valor **nao sair junto do relato**: a caixa
 * desenha, a pessoa desmarca, e o envio manda o padrao assim mesmo. A tela fica
 * perfeita e a escolha se perde.
 */
describe('aceitar responder dúvidas', () => {
  function abrir(settings = PADRAO) {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-JKLM',
      AccessToken: 'tok',
      CreatedAt: '2026-09-18T12:00:00.000Z',
      // Nulo: estes testes rodam em projeto no modo protocolo, que nao entrega codigo.
      ReporterCode: null,
      Identified: null,
    } satisfies CreatedReportViewModel)

    render(<EmbedApp settings={settings} config={config} host={null} />)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'O botão não responde.' },
    })
  }

  const caixa = () => screen.getByRole('checkbox', { name: /Pode me perguntar algo/ })

  it('a caixa começa marcada, porque é o padrão de fábrica', () => {
    abrir()
    expect((caixa() as HTMLInputElement).checked).toBe(true)
  })

  it('o projeto pode fazê-la começar desmarcada', () => {
    abrir(comSettings({ AcceptsQuestionsDefault: false }))
    expect((caixa() as HTMLInputElement).checked).toBe(false)
  })

  it('desmarcar viaja junto do relato', async () => {
    abrir()
    fireEvent.click(caixa())
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    // **O ponto do teste.** Desenhar a caixa e não mandar o valor deixa a tela
    // perfeita e a escolha perdida — e ninguém descobre, porque o relato entra.
    await waitFor(() =>
      expect(dublê.criar).toHaveBeenCalledWith(
        expect.objectContaining({ AcceptsQuestions: false }),
      ),
    )
  })

  it('e o padrão do projeto vale quando ninguém mexe na caixa', async () => {
    abrir(comSettings({ AcceptsQuestionsDefault: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() =>
      expect(dublê.criar).toHaveBeenCalledWith(
        expect.objectContaining({ AcceptsQuestions: false }),
      ),
    )
  })

  it('relatar de novo devolve a caixa ao padrão do projeto', async () => {
    abrir(comSettings({ AcceptsQuestionsDefault: true }))
    fireEvent.click(caixa())
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await screen.findByText('ABCD-EFGH-JKLM')
    fireEvent.click(screen.getByRole('button', { name: 'Relatar outra coisa' }))

    // Sem isto, a escolha do relato anterior contaminaria o próximo — e a pessoa
    // não teria como saber que respondeu por engano a mesma coisa duas vezes.
    expect((caixa() as HTMLInputElement).checked).toBe(true)
  })

  it('com o pedido de informação desligado, a caixa não aparece, e o relato vai sem resposta', async () => {
    abrir(comSettings({ InfoRequestEnabled: false }))
    expect(screen.queryByRole('checkbox', { name: /Pode me perguntar algo/ })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))
    // Nulo e "ninguem perguntou": a API aplica o padrao do projeto.
    await waitFor(() =>
      expect(dublê.criar).toHaveBeenCalledWith(expect.objectContaining({ AcceptsQuestions: null })),
    )
  })

  it('a API de antes do campo não o manda, e a caixa aparece como sempre', () => {
    const { InfoRequestEnabled: _, ...semOCampo } = PADRAO
    abrir(semOCampo as typeof PADRAO)
    expect((caixa() as HTMLInputElement).checked).toBe(true)
  })
})
describe('o código pessoal', () => {
  afterEach(() => {
    cleanup()
    window.localStorage.clear()
  })

  const comCodigo = comSettings({ IdentityMode: 'PersonalCode' })

  async function relatar(resposta: Partial<CreatedReportViewModel> = {}) {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-JKLM',
      AccessToken: 'tok',
      CreatedAt: '2026-09-19T12:00:00.000Z',
      ReporterCode: 'H7QK-3M2X-P9WD',
      ...resposta,
      Identified: resposta.Identified ?? null,
    } satisfies CreatedReportViewModel)

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'O botão não responde.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await screen.findByText('ABCD-EFGH-JKLM')
  }

  it('a confirmação mostra o código, e diz para que ele serve', async () => {
    await relatar()

    expect(screen.getByText('H7QK-3M2X-P9WD')).toBeTruthy()
    // **Para que serve, em palavras de quem relata**: outro aparelho. E que neste
    // navegador ele já ficou salvo, para ninguém sair anotando o que não precisa.
    expect(screen.getByText(/em outro celular, computador ou navegador/i)).toBeTruthy()
    expect(screen.getByText(/Neste navegador ele já ficou salvo/i)).toBeTruthy()
    // O protocolo e o link continuam, como detalhe deste relato.
    expect(screen.getByText('Detalhes deste relato')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Acompanhar este relato' })).toBeTruthy()
  })

  // A confirmação é só o aviso de que chegou: o relato já está na lista, e voltar dela
  // para o aviso deixava a pessoa sem caminho para escrever outro.
  it('da confirmação, "Ver os meus relatos" leva à lista e voltar abre o formulário limpo', async () => {
    dublê.listar.mockResolvedValue({ Reports: [], HasMore: false })
    await relatar()

    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))
    expect(await screen.findByRole('heading', { name: 'Os seus relatos' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Voltar ao formulário/ }))
    expect(await screen.findByRole('button', { name: 'Enviar' })).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Relato enviado' })).toBeNull()
    expect((screen.getByRole('textbox', { name: PRIMEIRA }) as HTMLTextAreaElement).value).toBe('')
    // O código continua neste navegador: a lista segue a um clique.
    expect(window.localStorage.getItem('pds.reporter-code.pk_DEMO')).toBe('H7QK-3M2X-P9WD')
  })

  it('guarda o que a API confirmou, e não o que foi mandado', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'VELHO-VELHO-VELH')

    // A API não reconheceu o antigo e devolveu outro: insistir no antigo deixaria
    // este navegador pedindo para sempre um código que não existe.
    await relatar({ ReporterCode: 'NOVO-NOVO-NOVO' })

    expect(window.localStorage.getItem('pds.reporter-code.pk_DEMO')).toBe('NOVO-NOVO-NOVO')
  })

  it('manda o código guardado no relato seguinte', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'H7QK-3M2X-P9WD')
    await relatar()

    expect(dublê.criar.mock.calls[0]?.[0]).toMatchObject({ ReporterCode: 'H7QK-3M2X-P9WD' })
  })

  it('sem código guardado, não manda o campo', async () => {
    await relatar()

    expect(dublê.criar.mock.calls[0]?.[0].ReporterCode).toBeUndefined()
  })

  it('no modo protocolo não há código nem entrada para a lista', async () => {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-JKLM',
      AccessToken: 'tok',
      CreatedAt: '2026-09-19T12:00:00.000Z',
      ReporterCode: null,
      Identified: null,
    } satisfies CreatedReportViewModel)

    render(
      <EmbedApp settings={comSettings({ IdentityMode: 'Protocol' })} config={config} host={null} />,
    )
    expect(screen.queryByRole('button', { name: 'Ver os meus relatos' })).toBeNull()
  })

  it('o código pessoal é o de fábrica: a entrada para a lista já vem no padrão', () => {
    render(<EmbedApp settings={PADRAO} config={config} host={null} />)
    expect(screen.getByRole('button', { name: 'Ver os meus relatos' })).toBeTruthy()
  })

  it('a entrada para a lista aparece mesmo sem código guardado', async () => {
    // Quem trocou de navegador não tem nada guardado — e é justamente quem mais
    // precisa da entrada, porque é lá dentro que ela digita o código.
    render(<EmbedApp settings={comCodigo} config={config} host={null} />)

    expect(screen.getByRole('button', { name: 'Ver os meus relatos' })).toBeTruthy()
  })

  it('a lista busca sozinha quando o navegador já tem o código', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'H7QK-3M2X-P9WD')
    dublê.listar.mockResolvedValue({
      Reports: [
        {
          TrackingCode: 'ABCD-EFGH-JKLM',
          TypeName: 'Defeito',
          Title: null,
          Excerpt: 'O botão não responde.',
          StageLabel: 'Em análise',
          IsClosed: false,
          CreatedAt: '2026-09-19T12:00:00.000Z',
        },
      ],
      HasMore: false,
      // `satisfies` e o que faz o compilador cobrar a resposta inteira: sem ele,
      // um campo novo no contrato passa em branco por aqui e o teste segue verde
      // exercitando uma resposta que a API nao devolve mais.
    } satisfies ReporterCodeReportsViewModel)

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))

    await waitFor(() => expect(dublê.listar).toHaveBeenCalledTimes(1))
    expect(dublê.listar).toHaveBeenCalledWith({ Key: 'pk_DEMO', Code: 'H7QK-3M2X-P9WD' })

    // O relato abre aqui dentro, pelo cartão inteiro; a página de sempre fica em
    // "Abrir em nova guia", com o código **no fragmento**, nunca na busca.
    fireEvent.click(await screen.findByRole('button', { name: /ABCD-EFGH-JKLM/ }))
    const abrir = await screen.findByRole('link', { name: 'Abrir em nova guia' })
    const href = abrir.getAttribute('href') ?? ''
    expect(abrir.getAttribute('target')).toBe('_blank')
    expect(href.split('#')[0]).not.toContain('H7QK')
    expect(href.split('#')[1]).toContain('H7QK-3M2X-P9WD')

    // Voltar devolve a lista.
    fireEvent.click(screen.getByRole('button', { name: 'Voltar aos seus relatos' }))
    expect(await screen.findByRole('button', { name: /ABCD-EFGH-JKLM/ })).toBeTruthy()
  })

  // O time move o card e a lista acompanha, sem a pessoa buscar de novo: antes ela era
  // lida uma vez só, e continuava dizendo a etapa antiga.
  it('a lista na tela se atualiza sozinha, e ao voltar de um relato aberto', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'H7QK-3M2X-P9WD')
    const relato = (StageLabel: string) =>
      ({
        Reports: [
          {
            TrackingCode: 'ABCD-EFGH-JKLM',
            TypeName: 'Defeito',
            Title: null,
            Excerpt: 'O botão não responde.',
            StageLabel,
            IsClosed: false,
            CreatedAt: '2026-09-19T12:00:00.000Z',
          },
        ],
        HasMore: false,
      }) satisfies ReporterCodeReportsViewModel
    dublê.listar.mockResolvedValue(relato('Recebido'))

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))
    expect(await screen.findByText('Recebido')).toBeTruthy()

    dublê.listar.mockResolvedValue(relato('Em desenvolvimento'))
    await act(async () => {
      vi.advanceTimersByTime(ATUALIZAR_A_CADA_MS)
    })
    expect(await screen.findByText('Em desenvolvimento')).toBeTruthy()
    expect(screen.queryByText('Recebido')).toBeNull()

    // Voltando de um relato aberto, a lista le de novo na hora, sem esperar o relogio.
    fireEvent.click(screen.getByRole('button', { name: /ABCD-EFGH-JKLM/ }))
    dublê.listar.mockResolvedValue(relato('Em teste'))
    fireEvent.click(await screen.findByRole('button', { name: 'Voltar aos seus relatos' }))
    expect(await screen.findByText('Em teste')).toBeTruthy()
    vi.useRealTimers()
  })

  it('na lista, o relato com titulo mostra o titulo que a pessoa escreveu acima do comeco', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'H7QK-3M2X-P9WD')
    dublê.listar.mockResolvedValue({
      Reports: [
        {
          TrackingCode: 'ABCD-EFGH-JKLM',
          TypeName: 'Defeito',
          Title: 'Tela branca no carrinho',
          Excerpt: 'Depois de escolher o frete, a página fica em branco.',
          StageLabel: 'Em análise',
          IsClosed: false,
          CreatedAt: '2026-09-19T12:00:00.000Z',
        },
      ],
      HasMore: false,
    } satisfies ReporterCodeReportsViewModel)

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))

    expect(await screen.findByText('Tela branca no carrinho')).toBeTruthy()
    expect(screen.getByText('Depois de escolher o frete, a página fica em branco.')).toBeTruthy()
  })

  it('lista vazia não diz "código não encontrado"', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'ZZZZ-ZZZZ-ZZZZ')
    dublê.listar.mockResolvedValue({
      Reports: [],
      HasMore: false,
    } satisfies ReporterCodeReportsViewModel)

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))

    // A API responde igual para código errado e código sem relato, de propósito.
    // A frase da tela precisa servir aos dois casos sem mentir em nenhum.
    expect(await screen.findByText(/Nenhum relato com esse código/i)).toBeTruthy()
    expect(screen.queryByText(/não encontrado/i)).toBeNull()
  })

  it('o link de abrir leva o código que trouxe a lista, e não o que está no campo', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'H7QK-3M2X-P9WD')
    dublê.listar.mockResolvedValue({
      Reports: [
        {
          TrackingCode: 'ABCD-EFGH-JKLM',
          TypeName: 'Defeito',
          Title: null,
          Excerpt: 'O botão não responde.',
          StageLabel: 'Em análise',
          IsClosed: false,
          CreatedAt: '2026-09-19T12:00:00.000Z',
        },
      ],
      HasMore: false,
    } satisfies ReporterCodeReportsViewModel)

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))
    const cartao = await screen.findByRole('button', { name: /ABCD-EFGH-JKLM/ })

    // Digitar outro código **sem buscar** não pode mexer no relato já na tela:
    // ele é do código que o listou, e abrir com o do campo apontaria para uma
    // credencial que nunca o listou.
    fireEvent.change(screen.getByLabelText('O seu código'), {
      target: { value: 'ZZZZ-ZZZZ-ZZZZ' },
    })
    fireEvent.click(cartao)

    const href =
      (await screen.findByRole('link', { name: 'Abrir em nova guia' })).getAttribute('href') ?? ''
    expect(href).toContain('H7QK-3M2X-P9WD')
    expect(href).not.toContain('ZZZZ')
  })

  it('num projeto público, o aviso aparece ANTES de a pessoa escrever', async () => {
    render(
      <EmbedApp
        settings={comSettings({ Visibility: 'PublicAnonymous' })}
        config={config}
        host={null}
      />,
    )

    const aviso = screen.getByText(/pode virar público/i)
    expect(aviso).toBeTruthy()

    // **A posição é o requisito, e não a existência.** Avisar com o texto já
    // escrito seria avisar tarde: quem descobrisse ali teria de apagar o que
    // escreveu. `compareDocumentPosition` diz quem vem antes no documento.
    // O primeiro lugar em que se escreve: a primeira pergunta do Defeito.
    const caixa = screen.getByRole('textbox', { name: PRIMEIRA })
    expect(aviso.compareDocumentPosition(caixa) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('e diz que o nome nunca aparece quando o projeto é público anônimo', async () => {
    render(
      <EmbedApp
        settings={comSettings({ Visibility: 'PublicAnonymous' })}
        config={config}
        host={null}
      />,
    )

    expect(screen.getByText(/O seu nome nunca aparece/i)).toBeTruthy()
  })

  it('num projeto privado não há aviso nenhum, porque não há o que avisar', async () => {
    render(<EmbedApp settings={PADRAO} config={config} host={null} />)

    expect(screen.queryByText(/pode virar público/i)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Ver o que já foi relatado' })).toBeNull()
  })

  it('o campo de nome só existe quando o projeto pergunta', async () => {
    render(<EmbedApp settings={PADRAO} config={config} host={null} />)
    expect(screen.queryByLabelText(/Como podemos te chamar/i)).toBeNull()

    cleanup()
    render(<EmbedApp settings={comSettings({ AsksForName: true })} config={config} host={null} />)
    expect(screen.getByLabelText(/Como podemos te chamar/i)).toBeTruthy()
  })

  it('a caixa de assinar só existe onde o nome poderia aparecer', async () => {
    render(
      <EmbedApp
        settings={comSettings({ AsksForName: true, Visibility: 'PublicAnonymous' })}
        config={config}
        host={null}
      />,
    )

    // Público anônimo: o nome não sai de jeito nenhum, então oferecer "quero
    // assinar" prometeria uma vitrine que não existe.
    expect(screen.queryByLabelText(/meu nome apareça/i)).toBeNull()

    cleanup()
    render(
      <EmbedApp
        settings={comSettings({ AsksForName: true, Visibility: 'PublicIdentified' })}
        config={config}
        host={null}
      />,
    )
    expect(screen.getByLabelText(/meu nome apareça/i)).toBeTruthy()
  })

  it('sem nome escrito, não dá para marcar que quer assinar', async () => {
    render(
      <EmbedApp
        settings={comSettings({ AsksForName: true, Visibility: 'PublicIdentified' })}
        config={config}
        host={null}
      />,
    )

    const assinar = screen.getByLabelText(/meu nome apareça/i) as HTMLInputElement
    expect(assinar.disabled).toBe(true)

    fireEvent.change(screen.getByLabelText(/Como podemos te chamar/i), {
      target: { value: 'Ana' },
    })
    expect((screen.getByLabelText(/meu nome apareça/i) as HTMLInputElement).disabled).toBe(false)
  })

  it('manda o nome e a escolha de assinar', async () => {
    dublê.criar.mockResolvedValue({
      TrackingCode: 'ABCD-EFGH-JKLM',
      AccessToken: 'tok',
      CreatedAt: '2026-09-19T12:00:00.000Z',
      ReporterCode: null,
      Identified: null,
    } satisfies CreatedReportViewModel)

    render(
      <EmbedApp
        settings={comSettings({ AsksForName: true, Visibility: 'PublicIdentified' })}
        config={config}
        host={null}
      />,
    )

    fireEvent.change(screen.getByLabelText(/Como podemos te chamar/i), {
      target: { value: '  Ana  ' },
    })
    fireEvent.click(screen.getByLabelText(/meu nome apareça/i))
    // Com o campo de nome na tela ha mais de um `textbox`; o relato e a primeira
    // pergunta do Defeito.
    fireEvent.change(screen.getByRole('textbox', { name: PRIMEIRA }), {
      target: { value: 'O botão não responde.' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }))

    await waitFor(() => expect(dublê.criar).toHaveBeenCalledTimes(1))
    expect(dublê.criar.mock.calls[0]?.[0]).toMatchObject({
      ReporterName: 'Ana',
      ReporterNameIsPublic: true,
    })
  })

  it('num projeto que não pergunta o nome, nada de nome é enviado', async () => {
    await relatar()

    expect(dublê.criar.mock.calls[0]?.[0].ReporterName).toBeUndefined()
    expect(dublê.criar.mock.calls[0]?.[0].ReporterNameIsPublic).toBe(false)
  })

  it('quando há mais do que coube, avisa, e não diz quantos', async () => {
    window.localStorage.setItem('pds.reporter-code.pk_DEMO', 'H7QK-3M2X-P9WD')
    dublê.listar.mockResolvedValue({
      Reports: [
        {
          TrackingCode: 'ABCD-EFGH-JKLM',
          TypeName: 'Defeito',
          Title: null,
          Excerpt: 'O botão não responde.',
          StageLabel: null,
          IsClosed: false,
          CreatedAt: '2026-09-19T12:00:00.000Z',
        },
      ],
      HasMore: true,
    } satisfies ReporterCodeReportsViewModel)

    render(<EmbedApp settings={comCodigo} config={config} host={null} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver os meus relatos' }))

    // O aviso existe porque a lista tem teto — e esconder relato sem dizer seria
    // a tela mentindo por omissão. O total fica de fora de propósito: ele é
    // informação sobre o tamanho da lista de outra pessoa.
    const aviso = await screen.findByText(/Estes são os mais recentes/i)
    expect(aviso.textContent).not.toMatch(/\d/)
  })
})
