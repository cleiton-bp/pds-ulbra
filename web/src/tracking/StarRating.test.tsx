// @vitest-environment jsdom

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StarRating } from '@/tracking/StarRating'

/**
 * O QUE ESTES TESTES TRAVAM.
 *
 * **Clicar numa estrela nao rola a tela.** Cada estrela tem um radio invisivel por baixo
 * (`sr-only`, que e posicao absoluta). Sem um rotulo posicionado em volta, o radio escapava
 * da caixa que rola (o painel do botao, a pagina do acompanhamento) e ia parar no fim da
 * pagina; clicar focava o radio, e o navegador rolava tudo para mostra-lo, deixando um vazio
 * embaixo das estrelas. O jsdom nao desenha, entao os testes travam a causa: todo campo
 * invisivel do painel mora num rotulo com `relative`, e a regra do index.css cobre quem
 * esquecer.
 */

afterEach(cleanup)

const SRC = join(__dirname, '..')

function arquivosTsx(pasta: string): string[] {
  return readdirSync(pasta).flatMap((nome) => {
    const caminho = join(pasta, nome)
    if (statSync(caminho).isDirectory()) return arquivosTsx(caminho)
    return nome.endsWith('.tsx') && !nome.includes('.test.') ? [caminho] : []
  })
}

/** O fim da tag que comeca em `inicio`, pulando as chaves do JSX (`onChange={() => ...}`). */
function fimDaTag(texto: string, inicio: number): number {
  let chaves = 0
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i]
    if (c === '{') chaves++
    else if (c === '}') chaves--
    else if (chaves === 0 && c === '>' && texto[i - 1] !== '=') return i + 1
  }
  return texto.length
}

describe('as estrelas da nota', () => {
  it('cada radio invisivel fica dentro de um rotulo posicionado', () => {
    render(<StarRating value={null} onChange={() => {}} />)
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(5)
    for (const radio of radios) {
      expect(radio.className).toContain('sr-only')
      expect(radio.closest('label')?.className).toMatch(/\brelative\b/)
    }
  })

  it('clicar na estrela escolhe a nota', () => {
    const escolher = vi.fn()
    render(<StarRating value={null} onChange={escolher} />)
    fireEvent.click(screen.getByRole('radio', { name: 'Nota 4' }))
    expect(escolher).toHaveBeenCalledWith(4)
  })
})

describe('nenhum campo invisivel escapa do rotulo', () => {
  it('em todo o painel, o input sr-only esta num rotulo com relative', () => {
    const soltos: string[] = []
    for (const arquivo of arquivosTsx(SRC)) {
      const texto = readFileSync(arquivo, 'utf8')
      for (let i = texto.indexOf('<input'); i >= 0; i = texto.indexOf('<input', i + 1)) {
        const tag = texto.slice(i, fimDaTag(texto, i + 6))
        if (!/\bsr-only\b/.test(tag)) continue
        const rotulo = texto.lastIndexOf('<label', i)
        const entre = rotulo >= 0 ? texto.slice(rotulo, i) : ''
        if (!/\brelative\b/.test(entre)) {
          const linha = texto.slice(0, i).split('\n').length
          soltos.push(`${arquivo.slice(SRC.length + 1)}:${linha}`)
        }
      }
    }
    expect(soltos).toEqual([])
  })

  it('as areas que rolam no painel do botao seguram tudo o que e invisivel dentro delas', () => {
    const css = readFileSync(join(SRC, 'styles', 'index.css'), 'utf8')
    const utilidade = css.slice(css.indexOf('@utility rolagem-do-quadro'))
    expect(utilidade.slice(0, utilidade.indexOf('&::'))).toMatch(/position:\s*relative;/)
  })

  it('a regra do index.css segura o campo invisivel no rotulo, para quem esquecer', () => {
    const css = readFileSync(join(SRC, 'styles', 'index.css'), 'utf8')
    expect(css).toMatch(/label:has\(> input\.sr-only\)\s*\{\s*position:\s*relative;/)
  })
})
