import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { describe, expect, it } from 'vitest'
import { Button, type ButtonVariant } from '@/shared/components/Button'
import { cn, colorNames, fontSizeNames } from '@/shared/lib/cn'

/**
 * O SISTEMA DE COR, CONFERIDO POR TESTE
 * ============================================================================
 *
 *     primitivo  →  significado  →  @theme inline  →  utilitario  →  componente
 *     --slate-6     --border        --color-border    border-border
 *
 * `tokens.css` manda que primitivo nunca saia dele, mas comentario nao reprova
 * ninguem: quando este arquivo foi escrito a regra ja estava quebrada em quatro
 * pontos. Nenhum deles era descuido de revisao — `#fff` e `bg-black/45` sao codigo
 * valido, bonito e que funciona. So teste pega isso.
 *
 * Espacamento e raio arbitrarios (`w-[29px]`) seguem liberados: nao tem camada de
 * significado, entao nao ha substituto para exigir.
 */

const SOURCE_ROOT = fileURLToPath(new URL('..', import.meta.url))

/** Os unicos que podem escrever cor crua: a camada 1 e quem a republica. */
const COLOR_AUTHORITY = ['styles/tokens.css', 'styles/index.css']

/**
 * O carregador e a segunda excecao do projeto, pelo mesmo motivo do favicon: ele
 * **nao roda no nosso documento**. Ele manipula o DOM da pagina do cliente, onde
 * `var(--surface)` nao existe e nunca vai existir — nosso CSS esta dentro do
 * `iframe`, do outro lado da fronteira de origem.
 *
 * Como no favicon, a excecao e **conferida e nao isenta**: a auditoria logo
 * abaixo diz exatamente que cor ele pode escrever, e reprova qualquer outra.
 *
 * O mesmo vale para a camada de marcar a area da captura, que o carregador desenha
 * na pagina do cliente, e para a captura, que desenha a pagina dele — as duas com
 * auditoria propria —, e para o botao que o carregador desenha na pagina do cliente,
 * com a paleta declarada uma vez no topo de `launcherView.ts`.
 */
const FORA_DO_DOCUMENTO = [
  'loader/main.ts',
  'loader/areaPicker.ts',
  'loader/launcherView.ts',
  'capture/pageCapture.ts',
]

/**
 * A terceira excecao: as cores que o editor pinta **na imagem**. A seta vermelha sai
 * vermelha no arquivo, e quem abre o relato no painel claro ou escuro ve a mesma
 * imagem — um token que mudasse com o tema mudaria o print. A interface do editor
 * continua nos tokens; so esta lista escreve cor, e a auditoria abaixo a confere.
 */
const NA_IMAGEM = ['editor/palette.ts']

/**
 * A quarta excecao: as amostras de cor de O botão. A cor escolhida e **dado do
 * cliente**, gravada na configuracao e igual nos dois temas — um token que mudasse com
 * o tema do painel gravaria outra cor conforme a hora. A auditoria abaixo confere que
 * cada amostra e um primitivo do tema claro de `tokens.css`: dado, mas da paleta.
 */
const AMOSTRAS_DO_BOTAO = ['features/widgetSettings/buttonPalette.ts']

/** As 22 familias da paleta padrao do Tailwind, que este produto nao usa. */
const TAILWIND_PALETTE =
  'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'

const FORBIDDEN: Array<{ label: string; pattern: RegExp; instead: string }> = [
  {
    label: 'cor em hexadecimal',
    pattern: /#[0-9a-fA-F]{3,8}\b/g,
    instead: 'use o token de significado (`text-active-fg`, `bg-surface`) ou `currentColor`',
  },
  {
    label: 'cor em rgb()/rgba()/hsl()',
    pattern: /\b(?:rgba?|hsla?)\(/g,
    instead: 'declare o valor em `tokens.css` e publique como utilitario',
  },
  {
    label: 'paleta padrao do Tailwind',
    pattern: new RegExp(
      `\\b(?:bg|text|border|ring|fill|stroke|from|via|to|divide|outline|shadow|accent|caret|decoration|placeholder)-(?:${TAILWIND_PALETTE})-\\d{2,3}\\b`,
      'g',
    ),
    instead: 'a paleta do produto e a camada 2 de `tokens.css`, e nao a do Tailwind',
  },
  {
    label: 'preto ou branco direto',
    pattern:
      /\b(?:bg|text|border|ring|fill|stroke|divide|outline)-(?:black|white)(?:\/\d{1,3})?\b/g,
    instead: 'preto e branco tambem sao decisao de tema: veja `--overlay` e `--accent-fg`',
  },
  {
    label: 'cor escrita em atributo de estilo',
    pattern: /style=\{\{[^}]*(?:color|background|fill|stroke)/g,
    instead: 'estilo embutido escapa do tema: o valor nao muda no escuro',
  },
  {
    label: 'tamanho de fonte em pixel',
    pattern: /\btext-\[\d+px\](?![\w-])/g,
    instead: 'use o nome do papel: `text-detail`, `text-body`, `text-lead`, `text-screen`',
  },
  {
    label: 'z-index em numero',
    // `z-50` **funciona**, e por isso e perigoso: a classe existe, o elemento sobe
    // e a ordem de `index.css` deixa de valer sem nada quebrar.
    pattern: /\bz-\d+\b/g,
    instead: 'use a camada nomeada: `z-drawer`, `z-veil`, `z-dialog`, `z-toast`, `z-tip`',
  },
  {
    label: 'a escala de fonte do Tailwind',
    // `--text-*: initial` apagou essas classes: `text-sm` nao gera CSS e o texto
    // encolhe para o tamanho herdado, sem erro nenhum.
    pattern: /\btext-(?:xs|sm|base|lg|xl|[2-9]xl)\b/g,
    instead: 'a escala do produto e a de `index.css`; `text-sm` nao gera classe nenhuma',
  },
]

function listFiles(directory: string): string[] {
  const files: string[] = []

  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry)

    if (statSync(path).isDirectory()) {
      files.push(...listFiles(path))
      continue
    }

    // Teste nao e interface: este arquivo precisa escrever os padroes que procura.
    if (/\.(tsx?|css)$/.test(entry) && !entry.endsWith('.test.ts')) files.push(path)
  }

  return files
}

describe('valores de cor fora do sistema de tokens', () => {
  for (const rule of FORBIDDEN) {
    it(`nenhum arquivo escreve ${rule.label}, ${rule.instead}`, () => {
      const violations: string[] = []

      for (const file of listFiles(SOURCE_ROOT)) {
        const relativePath = relative(SOURCE_ROOT, file)
        if (COLOR_AUTHORITY.includes(relativePath)) continue
        if (FORA_DO_DOCUMENTO.includes(relativePath)) continue
        if (NA_IMAGEM.includes(relativePath)) continue
        if (AMOSTRAS_DO_BOTAO.includes(relativePath)) continue

        const lines = readFileSync(file, 'utf8').split('\n')

        lines.forEach((line, index) => {
          // Regex global sobrevive entre chamadas: sem zerar, `lastIndex` pula ocorrencia.
          rule.pattern.lastIndex = 0
          const found = line.match(rule.pattern)
          if (found) violations.push(`${relativePath}:${index + 1}, ${found.join(', ')}`)
        })
      }

      expect(violations).toEqual([])
    })
  }

  /**
   * Token sem consumidor nao e sobra inofensiva: quem precisa da cor nao acha o
   * token e escreve o valor cru ao lado.
   */
  const ESCALAS_PUBLICADAS = [
    { rotulo: 'cor', padrao: /--color-([a-z-]+):/g, prefixo: '-' },
    { rotulo: 'tamanho de texto', padrao: /--text-([a-z-]+):(?!\s*initial)/g, prefixo: 'text-' },
    { rotulo: 'camada', padrao: /@utility (z-[a-z-]+)/g, prefixo: '' },
  ]

  for (const escala of ESCALAS_PUBLICADAS) {
    it(`todo token de ${escala.rotulo} tem pelo menos um consumidor`, () => {
      const css = readFileSync(join(SOURCE_ROOT, 'styles/index.css'), 'utf8')
      const published = [...css.matchAll(escala.padrao)]
        .map((match) => match[1] ?? '')
        // `--text-body--line-height` acompanha `--text-body`; nao e token proprio.
        .filter((token) => !token.endsWith('--line-height'))

      const sources = listFiles(SOURCE_ROOT)
        .filter((file) => file.endsWith('.tsx'))
        .map((file) => readFileSync(file, 'utf8'))
        .join('\n')

      const orphans = published.filter(
        (token) => !new RegExp(`\\b${escala.prefixo}${token}\\b(?!-)`).test(sources),
      )

      expect(orphans).toEqual([])
    })
  }
})

/**
 * CLASSE DE COR QUE NAO EXISTE NAO REPROVA NADA — ELA SO NAO PINTA
 * ============================================================================
 * As regras acima pegam cor **fora** do sistema: hexadecimal, paleta do Tailwind,
 * preto cru. Nenhuma delas pega o contrario — um nome que **parece** do sistema e
 * nao esta nele. `text-danger` era isto: o produto nunca teve `--color-danger`, a
 * classe nao gerava CSS, e a mensagem de erro da tela de jornada saia na cor
 * herdada. Nada quebrava, nada avisava, e o teste de contraste media um par que a
 * tela nao usava.
 *
 * E o mesmo defeito que `--text-*: initial` ja tinha criado com `text-sm`, no
 * outro eixo. Aqui o alfabeto e fechado: as cores sao as de `cn.ts` — conferidas
 * contra o `index.css` logo acima —, os tamanhos sao os mesmos, e o resto e uma
 * lista curta de utilitarios do Tailwind que o projeto usa de verdade.
 */
describe('nome de cor que nao existe no sistema', () => {
  /** Utilitarios do Tailwind que nao sao cor, e que este projeto usa. */
  const NAO_E_COR: Record<string, readonly string[]> = {
    text: ['left', 'center', 'right', 'ellipsis', 'transparent', 'balance'],
    bg: ['transparent'],
    border: [
      'transparent',
      'dashed',
      'separate',
      'collapse',
      'spacing',
      'b',
      't',
      'l',
      'r',
      'x',
      'y',
    ],
  }

  for (const [prefixo, extras] of Object.entries(NAO_E_COR)) {
    it(`todo \`${prefixo}-\` aponta para um token publicado`, () => {
      const permitidos = new Set([
        ...colorNames,
        ...(prefixo === 'text' ? fontSizeNames : []),
        ...extras,
      ])

      const violations: string[] = []

      for (const file of listFiles(SOURCE_ROOT)) {
        // So `.tsx`: `className` mora aqui. Em `.css` e `.ts` os mesmos padroes
        // aparecem como nome de propriedade (`border-radius`) e nao como classe.
        if (!file.endsWith('.tsx')) continue

        const relativePath = relative(SOURCE_ROOT, file)
        const lines = readFileSync(file, 'utf8').split('\n')

        lines.forEach((line, index) => {
          // O nome nao pode terminar em `-`, senao `border-l-2` viraria `l-` e a
          // lista de permitidos nunca bateria.
          for (const [, nome] of line.matchAll(
            new RegExp(`\\b${prefixo}-([a-z]+(?:-[a-z]+)*)\\b`, 'g'),
          )) {
            if (nome === undefined || permitidos.has(nome)) continue
            violations.push(`${relativePath}:${index + 1}, ${prefixo}-${nome}`)
          }
        })
      }

      expect(violations).toEqual([])
    })
  }
})

/**
 * CONTRASTE — a auditoria virando guarda
 * ============================================================================
 * Os numeros foram medidos um por um, nos dois temas. Nao provam que o painel e
 * acessivel: impedem que uma edicao futura piore o que ja foi medido.
 *
 * DOIS PARES FICAM ABAIXO DE 4,5:1, com o numero a vista. `warn-fg` sobre
 * `warn-surface` da 4,25 — e o par que o proprio Radix recomenda, e corrigir faria
 * a tela divergir da prancheta. `fg-placeholder` da 3,60, pelo motivo escrito em
 * `tokens.css`.
 *
 * Os pontos de status ficam fora da lista de proposito: sao `aria-hidden` e nunca
 * aparecem sozinhos, e cor que nao carrega informacao sozinha nao precisa alcancar
 * o limiar de informacao.
 */
function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '')
  const full = value.length === 3 ? [...value].map((c) => c + c).join('') : value
  const channels = [0, 2, 4].map((i) => Number.parseInt(full.slice(i, i + 2), 16) / 255)
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * (linear[0] ?? 0) + 0.7152 * (linear[1] ?? 0) + 0.0722 * (linear[2] ?? 0)
}

function contrast(a: string, b: string): number {
  const [x, y] = [relativeLuminance(a), relativeLuminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Le `tokens.css` e resolve a cadeia de `var()` ate o hexadecimal. */
function resolveTokens(dark: boolean): Record<string, string> {
  const css = readFileSync(join(SOURCE_ROOT, 'styles/tokens.css'), 'utf8')
  const darkStart = css.indexOf(':root[data-theme="dark"]')
  const sources = dark ? [css.slice(0, darkStart), css.slice(darkStart)] : [css.slice(0, darkStart)]

  const raw: Record<string, string> = {}
  for (const source of sources) {
    for (const [, name, value] of source.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
      if (name && value) raw[name] = value.trim()
    }
  }

  const resolve = (value: string, depth = 0): string => {
    const reference = /^var\(--([\w-]+)\)$/.exec(value)
    const next = reference?.[1] === undefined ? undefined : raw[reference[1]]
    return next !== undefined && depth < 8 ? resolve(next, depth + 1) : value
  }

  return Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, resolve(value)]))
}

/** `minimo` e o piso medido, e nao a nota que se quer tirar. Ver a nota acima. */
const PARES: Array<{ fg: string; bg: string; onde: string; minimo: number }> = [
  { fg: 'fg', bg: 'surface', onde: 'texto principal', minimo: 4.5 },
  { fg: 'fg', bg: 'surface-raised', onde: 'texto em cartao', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'surface', onde: 'texto de apoio', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'surface-raised', onde: 'apoio em cartao', minimo: 4.5 },
  { fg: 'error-fg', bg: 'surface-raised', onde: 'texto de campo invalido', minimo: 4.5 },
  { fg: 'accent-fg', bg: 'accent', onde: 'botao primario', minimo: 4.5 },
  // O editor de codigo: o texto, os comentarios e cada cor da sintaxe sobre o fundo dele.
  { fg: 'code-fg', bg: 'code-surface', onde: 'texto do codigo', minimo: 4.5 },
  { fg: 'code-muted', bg: 'code-surface', onde: 'comentario e numero da linha', minimo: 4.5 },
  { fg: 'code-keyword', bg: 'code-surface', onde: 'palavra reservada', minimo: 4.5 },
  { fg: 'code-string', bg: 'code-surface', onde: 'texto entre aspas', minimo: 4.5 },
  { fg: 'code-number', bg: 'code-surface', onde: 'numero no codigo', minimo: 4.5 },
  { fg: 'code-name', bg: 'code-surface', onde: 'nome de funcao', minimo: 4.5 },
  { fg: 'code-tag', bg: 'code-surface', onde: 'etiqueta e atributo', minimo: 4.5 },
  { fg: 'code-fg', bg: 'code-bar', onde: 'aba do editor', minimo: 4.5 },
  { fg: 'code-added-fg', bg: 'code-added', onde: 'o + da linha nova', minimo: 4.5 },
  // O desenho de cada linguagem na barra do editor: grafico, 3:1. O amarelo do Python e a
  // segunda cor dele, e fica de fora (a parte azul segura o desenho).
  { fg: 'lang-node', bg: 'code-bar', onde: 'desenho do Node', minimo: 3 },
  { fg: 'lang-php', bg: 'code-bar', onde: 'desenho do PHP', minimo: 3 },
  { fg: 'lang-python', bg: 'code-bar', onde: 'desenho do Python', minimo: 3 },
  { fg: 'lang-csharp', bg: 'code-bar', onde: 'desenho do C#', minimo: 3 },
  { fg: 'lang-java', bg: 'code-bar', onde: 'desenho do Java', minimo: 3 },
  { fg: 'lang-java-accent', bg: 'code-bar', onde: 'vapor do Java', minimo: 3 },
  { fg: 'lang-go', bg: 'code-bar', onde: 'desenho do Go', minimo: 3 },
  { fg: 'active-fg', bg: 'active', onde: 'check do passo concluido', minimo: 3 },
  { fg: 'warn-fg', bg: 'warn-surface', onde: 'painel da chave secreta', minimo: 4.2 },
  { fg: 'fg-placeholder', bg: 'surface-raised', onde: 'exemplo em campo vazio', minimo: 3.5 },
  { fg: 'chip-gray-fg', bg: 'chip-gray-surface', onde: 'etiqueta gray', minimo: 4.5 },
  { fg: 'chip-blue-fg', bg: 'chip-blue-surface', onde: 'etiqueta blue', minimo: 4.5 },
  { fg: 'chip-green-fg', bg: 'chip-green-surface', onde: 'etiqueta green', minimo: 4.5 },
  { fg: 'chip-yellow-fg', bg: 'chip-yellow-surface', onde: 'etiqueta yellow', minimo: 4.5 },
  { fg: 'chip-orange-fg', bg: 'chip-orange-surface', onde: 'etiqueta orange', minimo: 4.5 },
  { fg: 'chip-red-fg', bg: 'chip-red-surface', onde: 'etiqueta red', minimo: 4.5 },
  { fg: 'chip-purple-fg', bg: 'chip-purple-surface', onde: 'etiqueta purple', minimo: 4.5 },
  { fg: 'chip-pink-fg', bg: 'chip-pink-surface', onde: 'etiqueta pink', minimo: 4.5 },
  // O chat do card: o texto e a hora (apoio) sobre cada balao, sem borda.
  { fg: 'fg', bg: 'chat-mine', onde: 'texto no seu balao', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'chat-mine', onde: 'hora no seu balao', minimo: 4.5 },
  { fg: 'fg', bg: 'chat-theirs', onde: 'texto no balao dos outros', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'chat-theirs', onde: 'hora no balao dos outros', minimo: 4.5 },
  { fg: 'fg', bg: 'chat-outward', onde: 'texto no balao para quem relatou', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'chat-outward', onde: 'hora no balao para quem relatou', minimo: 4.5 },
  // A pagina de entrada: a mesa da maquete (e do fecho) e a loja de exemplo.
  { fg: 'fg', bg: 'landing-mat', onde: 'titulo sobre a mesa', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'landing-mat', onde: 'dica sobre a mesa', minimo: 4.5 },
  { fg: 'landing-mat-fg', bg: 'landing-mat', onde: 'botao de experimentar', minimo: 4.5 },
  { fg: 'landing-mat-fg', bg: 'landing-mat-strong', onde: 'experimentar no hover', minimo: 4.5 },
  { fg: 'fg-muted', bg: 'landing-mat-strong', onde: 'seletor do celular', minimo: 4.5 },
  { fg: 'landing-done', bg: 'landing-mat', onde: 'passo feito sobre a mesa', minimo: 3 },
  { fg: 'landing-store-fg', bg: 'landing-store', onde: 'botao da loja de exemplo', minimo: 4.5 },
  { fg: 'landing-store', bg: 'surface-raised', onde: 'botao da loja contra a janela', minimo: 3 },
  { fg: 'landing-store', bg: 'surface-lifted', onde: 'botao da loja no formulario', minimo: 3 },
]

describe('contraste dos pares de cor', () => {
  for (const tema of ['claro', 'escuro'] as const) {
    const tokens = resolveTokens(tema === 'escuro')

    for (const par of PARES) {
      it(`${tema}: ${par.onde} tem ao menos ${par.minimo}:1`, () => {
        const fg = tokens[par.fg]
        const bg = tokens[par.bg]
        expect(fg, `--${par.fg} nao resolveu para hexadecimal`).toMatch(/^#[0-9a-f]{3,8}$/i)
        expect(bg, `--${par.bg} nao resolveu para hexadecimal`).toMatch(/^#[0-9a-f]{3,8}$/i)

        expect(contrast(fg ?? '#000', bg ?? '#fff')).toBeGreaterThanOrEqual(par.minimo)
      })
    }
  }
})

/**
 * **O aviso se le com qualquer coisa atras, e com a cor dele.** O cartao do aviso e quase
 * opaco, com o que passa atras so insinuado; a cor do aviso (o verde do que deu certo, o
 * vermelho do erro) cobre a parte da esquerda, cheia ate o meio. No claro ela e a cor viva
 * sobre o branco; no escuro, a cor viva sobre o fundo do chip da mesma cor. Duas contas por
 * tema, para o titulo (`fg`) e para a mensagem (`fg-muted`):
 *
 * - **sobre o vidro**: o veu do cartao por cima do pior caso atras (preto no claro; branco ja
 *   escurecido pelo `brightness` no escuro), canal a canal, como o navegador compoe;
 * - **sobre a cor**: a parte cheia do degrade, que e opaca, misturada em OKLab como o
 *   `color-mix` do navegador.
 */
const CORES_DO_AVISO = [
  { onde: 'verde, do que deu certo', cor: 'chip-green-glyph', fundo: 'chip-green-surface' },
  { onde: 'vermelho, do erro', cor: 'chip-red-glyph', fundo: 'chip-red-surface' },
]
const TEXTOS_DO_AVISO = [
  { onde: 'titulo', token: 'fg' },
  { onde: 'mensagem', token: 'fg-muted' },
]

/**
 * O cartao do aviso num tema: o veu (token e opacidade), o brilho de tras e a tinta (a forca da
 * cor e o fundo onde ela entra, que e `aviso-fundo` quando sai do chip da cor).
 */
function cartaoDoAviso(escuro: boolean) {
  const css = readFileSync(join(SOURCE_ROOT, 'styles/index.css'), 'utf8')
  const vidro = css.slice(css.indexOf('@utility vidro'), css.indexOf('@keyframes aviso-entra'))
  const tema = escuro
    ? vidro.slice(vidro.indexOf('@variant dark'))
    : vidro.slice(0, vidro.indexOf('@variant dark'))
  const comDesfoque = tema.slice(tema.indexOf('@supports (backdrop-filter'))
  const veu = /var\(--([\w-]+)\) (\d+)%, transparent/.exec(comDesfoque)
  const tinta =
    /--aviso-tinta:\s*color-mix\(\s*in oklab,\s*var\(--aviso-cor, var\(--[\w-]+\)\) (\d+)%,\s*var\(--([\w-]+)/.exec(
      tema,
    )
  expect(veu, 'o veu do cartao sumiu').not.toBeNull()
  expect(tinta, 'a tinta do aviso (--aviso-tinta) sumiu').not.toBeNull()
  expect(vidro, 'a cor do aviso deixou de entrar pela esquerda').toMatch(
    /background-image:[^;]*var\(--aviso-tinta\)/,
  )
  const brilho = escuro ? Number(/brightness\(([\d.]+)\)/.exec(comDesfoque)?.[1]) : 0
  if (escuro) expect(brilho, 'o fundo escurecido (brightness) sumiu do escuro').toBeGreaterThan(0)
  return {
    veu: veu?.[1] ?? '',
    opacidade: Number(veu?.[2]) / 100,
    brilho,
    forca: Number(tinta?.[1]) / 100,
    base: tinta?.[2] ?? '',
  }
}

const canais = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
const emHex = (rgb: number[]) =>
  `#${rgb
    .map((c) =>
      Math.round(Math.min(1, Math.max(0, c)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const gama = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)

/** De `#rrggbb` para OKLab, e de volta: a mistura do `color-mix(in oklab, ...)`. */
function paraOklab(hex: string): number[] {
  const [r = 0, g = 0, b = 0] = canais(hex).map(linear)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
function deOklab([L = 0, a = 0, b = 0]: number[]): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return emHex(
    [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map(gama),
  )
}
const misturaOklab = (a: string, b: string, parteDeA: number) => {
  const [oa, ob] = [paraOklab(a), paraOklab(b)]
  return deOklab(oa.map((v, i) => parteDeA * v + (1 - parteDeA) * (ob[i] ?? 0)))
}

for (const escuro of [false, true]) {
  const tema = escuro ? 'escuro' : 'claro'
  describe(`o aviso no ${tema}`, () => {
    for (const texto of TEXTOS_DO_AVISO) {
      it(`a ${texto.onde} passa de 4,5:1 sobre o vidro, mesmo com ${escuro ? 'branco' : 'preto'} puro atras`, () => {
        const { veu, opacidade, brilho } = cartaoDoAviso(escuro)
        const tokens = resolveTokens(escuro)
        const corDoVeu = tokens[veu] ?? ''
        expect(corDoVeu).toMatch(/^#[0-9a-f]{6}$/i)
        const atras = emHex(canais(corDoVeu).map((c) => opacidade * c + (1 - opacidade) * brilho))
        expect(contrast(tokens[texto.token] ?? '#000', atras)).toBeGreaterThanOrEqual(4.5)
      })
      for (const cor of CORES_DO_AVISO) {
        it(`a ${texto.onde} passa de 4,5:1 na parte cheia do ${cor.onde}`, () => {
          const { base, forca } = cartaoDoAviso(escuro)
          const tokens = resolveTokens(escuro)
          const [corDoAviso = '', fundo = ''] = [
            tokens[cor.cor],
            tokens[base === 'aviso-fundo' ? cor.fundo : base],
          ]
          expect(corDoAviso).toMatch(/^#[0-9a-f]{6}$/i)
          expect(fundo).toMatch(/^#[0-9a-f]{6}$/i)
          const ponta = misturaOklab(corDoAviso, fundo, forca)
          expect(contrast(tokens[texto.token] ?? '#000', ponta)).toBeGreaterThanOrEqual(4.5)
        })
      }
    }
  })
}

/**
 * O favicon (`public/marca.svg`) e carregado como **documento proprio**, sem acesso
 * ao CSS da aplicacao: os dois valores precisam estar escritos dentro dele. E a unica
 * excecao do projeto — e por isso ela e **conferida**, nao isenta. Antes deste
 * teste a marca da aba estava em duas cores que nao existem na paleta.
 */
describe('a marca na aba do navegador', () => {
  const PUBLICO = join(SOURCE_ROOT, '..', 'public')
  const favicon = readFileSync(join(PUBLICO, 'marca.svg'), 'utf8')

  /**
   * **Cada icone que a pagina declara existe de verdade.** Sem o arquivo, o servidor
   * do painel responde a pagina inteira no lugar do icone, com 200, e a aba fica sem
   * marca sem nenhum erro aparecer.
   */
  it('os icones declarados no index.html existem em public', () => {
    const pagina = readFileSync(join(SOURCE_ROOT, '..', 'index.html'), 'utf8')
    const declarados = [
      ...pagina.matchAll(/<link\s+rel="(?:icon|apple-touch-icon)"[^>]*\shref="\/([^"]+)"/g),
    ].map((achado) => achado[1] ?? '')

    expect(declarados).toEqual(['favicon.ico', 'marca.svg', 'apple-touch-icon.png'])
    for (const arquivo of declarados)
      expect(statSync(join(PUBLICO, arquivo)).size, `${arquivo} vazio`).toBeGreaterThan(0)
  })

  /**
   * **A aba e o cabecalho desenham a mesma marca.** O desenho existe em duas copias
   * feitas a mao, o `Logo` em JSX e o SVG da aba; se uma mudar sozinha, o produto
   * passa a ter duas marcas.
   */
  it('o icone da aba tem os mesmos caminhos do Logo do cabecalho', () => {
    const logo = readFileSync(join(SOURCE_ROOT, 'shared', 'components', 'Logo.tsx'), 'utf8')
    const desenho = (texto: string) => ({
      caminhos: [...texto.matchAll(/\sd="([^"]+)"/g)].map((achado) => achado[1]),
      pontos: [...texto.matchAll(/<circle[^>]*\scx="(\d+)"[^>]*\scy="(\d+)"[^>]*\sr="(\d+)"/g)].map(
        (achado) => `${achado[1]} ${achado[2]} ${achado[3]}`,
      ),
    })

    expect(desenho(favicon).caminhos.length).toBeGreaterThan(0)
    expect(desenho(favicon)).toEqual(desenho(logo))
  })

  /** O que o SVG pinta em cada tema: fora do `@media`, e dentro dele. */
  function coresDoFavicon(dark: boolean): string[] {
    const inicioDark = favicon.indexOf('@media (prefers-color-scheme: dark)')
    const trecho = dark ? favicon.slice(inicioDark) : favicon.slice(0, inicioDark)
    return [...new Set([...trecho.matchAll(/#[0-9a-f]{6}/gi)].map((m) => m[0].toLowerCase()))]
  }

  /**
   * **O navegador le o icone como XML, e XML nao perdoa.** Um comentario que citava
   * o nome de uma variavel do CSS, com os dois hifens dela, deixou o arquivo invalido:
   * o navegador recusava o icone inteiro sem avisar, e a aba ficava sem a marca. Os
   * testes de cor acima leem o arquivo como texto, e por isso passavam.
   */
  it('a marca da aba e um XML que o navegador aceita', () => {
    const { DOMParser } = new JSDOM('').window
    const documento = new DOMParser().parseFromString(favicon, 'image/svg+xml')
    const erro = documento.getElementsByTagName('parsererror')[0]

    expect(erro?.textContent ?? null, 'o SVG do icone nao e um XML valido').toBeNull()
    expect(documento.documentElement.nodeName).toBe('svg')
  })

  for (const tema of ['claro', 'escuro'] as const) {
    it(`${tema}: a marca da aba usa a mesma cor da marca do cabecalho`, () => {
      const escala = resolveTokens(tema === 'escuro')
      const marcaDaTela = escala.fg?.toLowerCase()
      const cores = coresDoFavicon(tema === 'escuro')

      // `--fg` e o que o `Logo` herda por `currentColor` no cabecalho do painel.
      expect(marcaDaTela).toMatch(/^#[0-9a-f]{6}$/)
      expect(cores.length, `esperava uma cor so no tema ${tema}, achei ${cores.join(', ')}`).toBe(1)
      expect(cores[0]).toBe(marcaDaTela)
    })
  }
})

/**
 * A auditoria da excecao do carregador. Ele desenha **um** elemento na pagina de
 * outra pessoa, o `iframe`, e as unicas cores que isso justifica sao as que o
 * descolam do fundo: a sombra, para a pagina clara, e o fio cinza, para a escura.
 * Cor de marca, cor de fundo e cor de texto pertencem ao que esta dentro do quadro,
 * onde os tokens valem.
 */
describe('as cores que o carregador escreve na pagina do cliente', () => {
  const loader = readFileSync(join(SOURCE_ROOT, 'loader/main.ts'), 'utf8')

  it('so escreve a sombra em preto neutro e o fio cinza que descola o quadro de pagina escura', () => {
    const cores = [...loader.matchAll(/\b(?:rgba?|hsla?)\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g)].map(
      (match) => match[0],
    )

    expect(cores).toEqual(['rgb(0 0 0 / 18%)', 'rgb(128 128 128 / 28%)'])
  })

  it('nao pinta fundo nem texto: isso e assunto de dentro do quadro', () => {
    const proibidos = ['backgroundColor', 'color =', 'borderColor', 'background =']
      .filter((propriedade) => loader.includes(propriedade))
      .map((propriedade) => `o carregador escreve ${propriedade}`)

    expect(proibidos).toEqual([])
  })
})

/**
 * A auditoria da camada de marcar a area. Ela aparece por cima da pagina do
 * cliente so enquanto a pessoa captura, e tem **paleta propria e neutra**,
 * declarada uma vez: o veu que escurece, a barra escura com texto branco e as
 * linhas finas. Cor nova so entra mudando esta lista — que e a revisao.
 */
describe('as cores da captura na pagina do cliente', () => {
  const cores = (arquivo: string) =>
    [
      ...readFileSync(join(SOURCE_ROOT, arquivo), 'utf8').matchAll(
        /\b(?:rgba?|hsla?)\([^)]*\)|#[0-9a-fA-F]{3,8}\b/g,
      ),
    ].map((match) => match[0])

  it('a camada de marcar declara a paleta uma vez, e so ela', () => {
    expect(cores('loader/areaPicker.ts')).toEqual([
      'rgb(15 23 42 / 0.35)',
      '#111827',
      '#ffffff',
      'rgb(0 0 0 / 0.5)',
      'rgb(0 0 0 / 0.3)',
      'rgb(255 255 255 / 0.35)',
      'rgb(255 255 255 / 0.1)',
    ])
  })

  // Nao pinta nada: compara com o transparente, e cai no branco quando a pagina nao
  // tem fundo — que e o que o navegador mostra nesse caso.
  it('a captura so conhece o transparente e o branco de reserva', () => {
    expect(cores('capture/pageCapture.ts')).toEqual(['rgba(0, 0, 0, 0)', '#ffffff'])
  })

  // Cada amostra do botao e um primitivo do tema claro: cor de dado, mas da paleta.
  it('as amostras de O botão sao primitivos do tema claro de tokens.css', () => {
    const css = readFileSync(join(SOURCE_ROOT, 'styles/tokens.css'), 'utf8')
    const claro = css.slice(0, css.indexOf(':root[data-theme="dark"]'))
    const primitivos = new Set(
      [...claro.matchAll(/--[\w-]+:\s*(#[0-9a-f]{6});/gi)].map((match) => match[1]?.toLowerCase()),
    )
    const amostras = cores(AMOSTRAS_DO_BOTAO[0] ?? '')

    expect(amostras.length).toBeGreaterThan(0)
    expect(amostras.filter((cor) => !primitivos.has(cor.toLowerCase()))).toEqual([])
  })

  // O preto e o branco puros sao o contorno e a tarja; as seis cores de marcar sao as
  // que um print costuma pedir. O veu do recorte so aparece na tela.
  it('o editor pinta so a paleta dele, declarada num lugar', () => {
    expect(cores('editor/palette.ts')).toEqual([
      '#000000',
      '#ffffff',
      '#e5484d',
      '#ffc53d',
      '#30a46c',
      '#0090ff',
      '#1c2024',
      'rgb(0 0 0 / 0.55)',
    ])
  })
})

/**
 * O HOVER PRECISA SER UM PASSO, NAO UMA COR NOVA
 * ============================================================================
 * Dois defeitos reais, opostos e com a mesma causa — **quanto o hover deve
 * mudar?**: o acento saltava 27 pontos (o rotulo caia de 16:1 para 6:1) e o ambar,
 * por `brightness(0.97)`, rendia 0,2 ponto no tema escuro. A faixa abaixo separa
 * uma coisa da outra, medida na luminosidade HSL.
 */
function lightness(hex: string): number {
  const value = hex.replace('#', '')
  const [r = 0, g = 0, b = 0] = [0, 2, 4].map(
    (i) => Number.parseInt(value.slice(i, i + 2), 16) / 255,
  )
  return ((Math.max(r, g, b) + Math.min(r, g, b)) / 2) * 100
}

/** Menos que isto ninguem percebe; mais que isto ja e outra cor. */
const PASSO_MINIMO = 3
const PASSO_MAXIMO = 12

const HOVERS: Array<{ repouso: string; hover: string; onde: string }> = [
  { repouso: 'accent', hover: 'accent-hover', onde: 'botao primario' },
  { repouso: 'warn-surface', hover: 'warn-surface-hover', onde: 'botao de gerar chave' },
  { repouso: 'surface', hover: 'surface-sunken', onde: 'botao secundario' },
  { repouso: 'landing-mat', hover: 'landing-mat-strong', onde: 'botao de experimentar' },
]

describe('o passo do hover', () => {
  for (const tema of ['claro', 'escuro'] as const) {
    const tokens = resolveTokens(tema === 'escuro')

    for (const par of HOVERS) {
      it(`${tema}: o ${par.onde} muda o suficiente, e nao demais`, () => {
        const repouso = tokens[par.repouso] ?? ''
        const hover = tokens[par.hover] ?? ''
        expect(repouso).toMatch(/^#[0-9a-f]{6}$/i)
        expect(hover).toMatch(/^#[0-9a-f]{6}$/i)

        const passo = Math.abs(lightness(hover) - lightness(repouso))
        expect(passo).toBeGreaterThanOrEqual(PASSO_MINIMO)
        expect(passo).toBeLessThanOrEqual(PASSO_MAXIMO)
      })
    }
  }

  /**
   * Vale para **superficie**, e nao para todo botao: o acento e invertido no tema
   * escuro (quase branco), entao o hover dele tem de escurecer. Regra boa aplicada
   * onde nao cabe vira teste que obriga a piorar o codigo.
   */
  it('no tema escuro, o hover de superficie clareia', () => {
    const tokens = resolveTokens(true)
    const superficies = HOVERS.filter((par) => par.repouso !== 'accent')

    const errados = superficies
      .filter(
        (par) => lightness(tokens[par.hover] ?? '#000') < lightness(tokens[par.repouso] ?? '#000'),
      )
      .map((par) => `${par.onde}: o hover escurece`)

    expect(errados).toEqual([])
  })
})

/**
 * O `cn` PRECISA CONHECER A ESCALA
 * ============================================================================
 * A auditoria de contraste mede **token contra token**, e nunca se a classe que
 * carrega o token chega ao elemento — dava para passar em todos os pares com o
 * rotulo do botao invisivel na tela, e foi o que aconteceu: o `twMerge`
 * descartava `text-accent-fg` por nao distinguir cor de tamanho.
 *
 * Os tres testes abaixo cobrem pontos diferentes da mesma cadeia: a lista, a
 * funcao e o componente.
 */
describe('o cn contra a escala do projeto', () => {
  const cssIndex = () => readFileSync(join(SOURCE_ROOT, 'styles/index.css'), 'utf8')

  const nomesPublicados = (padrao: RegExp) =>
    [...cssIndex().matchAll(padrao)]
      .map((match) => match[1] ?? '')
      .filter((token) => !token.endsWith('--line-height'))

  /** A copia e inevitavel (fonte em CSS, consumidor em TS); o que da para garantir
   *  e que ela nao envelheca calada. */
  it('a lista de tamanhos do cn.ts e a mesma do index.css', () => {
    expect([...fontSizeNames].sort()).toEqual(
      nomesPublicados(/--text-([a-z-]+):(?!\s*initial)/g).sort(),
    )
  })

  it('a lista de cores do cn.ts e a mesma do index.css', () => {
    expect([...colorNames].sort()).toEqual(nomesPublicados(/--color-([a-z-]+):/g).sort())
  })

  /** Cor e tamanho sao eixos independentes: juntar um de cada nunca descarta. */
  it('juntar cor com tamanho nunca descarta nenhum dos dois', () => {
    const perdas: string[] = []

    for (const size of fontSizeNames) {
      for (const color of colorNames) {
        for (const [a, b] of [
          [`text-${size}`, `text-${color}`],
          [`text-${color}`, `text-${size}`],
        ]) {
          const saida = cn(a, b).split(' ')
          if (!saida.includes(a ?? '') || !saida.includes(b ?? '')) perdas.push(`${a} + ${b}`)
        }
      }
    }

    expect(perdas).toEqual([])
  })

  /**
   * O mesmo defeito conferido onde apareceu. `Button` e funcao pura: da para
   * chama-la e ler o `className`, sem navegador. A asserticao e sobre o **par** —
   * variante nova que esquecer a cor tambem reprova.
   */
  const VARIANTES: ButtonVariant[] = ['primary', 'secondary', 'ghost', 'quiet', 'warn']

  for (const variant of VARIANTES) {
    for (const size of ['md', 'sm'] as const) {
      it(`o botao ${variant}/${size} sai com cor de texto e tamanho de texto`, () => {
        const classes = String(Button({ variant, size }).props.className).split(' ')

        expect(classes.filter((c) => colorNames.some((n) => c === `text-${n}`))).toHaveLength(1)
        expect(classes.filter((c) => fontSizeNames.some((n) => c === `text-${n}`))).toHaveLength(1)
      })
    }
  }
})
