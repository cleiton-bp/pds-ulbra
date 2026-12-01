import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * A REGRA DE DEPENDENCIA, CONFERIDA POR TESTE
 * ============================================================================
 *
 *              app             monta as telas; ninguem importa dele
 *               ↓
 *            features         um assunto por pasta; nao se importam entre si
 *             ↓    ↓
 *          data    shared     data usa de shared apenas `lib/`
 *             ↓    ↓
 *           contracts         a base: nao depende de nada
 *
 * A regra no README nao impede ninguem de quebra-la, e o dia em que isso acontece
 * e um dia corrido. Aqui ela falha no `npm test`, com arquivo e linha.
 *
 * A mais importante e a primeira: **nenhuma tela alcanca o cliente HTTP**. Um
 * unico `import '@/data/api/...'` numa tela espalha o conhecimento de rota,
 * cabecalho e envelope pela interface, e trocar a implementacao deixa de ser
 * mexer num arquivo.
 */

const SOURCE_ROOT = fileURLToPath(new URL('..', import.meta.url))

interface Rule {
  /** Pasta a que a regra se aplica, relativa a `src/`. */
  folder: string
  /** Prefixos de import proibidos ali dentro. */
  forbidden: string[]
  why: string
}

const RULES: Rule[] = [
  {
    folder: 'features',
    forbidden: ['@/data/api'],
    why: 'tela fala com a interface do servico, nunca com o cliente HTTP',
  },
  {
    folder: 'features',
    forbidden: ['@/app'],
    why: 'a casca monta as telas; tela que importa da casca inverte a direcao da camada',
  },
  {
    folder: 'app',
    forbidden: ['@/data/api'],
    why: 'a casca tambem fala so com a interface do servico',
  },
  {
    folder: 'shared',
    forbidden: ['@/data/api', '@/features', '@/app'],
    why: 'o que e compartilhado nao pode depender de quem o usa, senao deixa de ser reaproveitavel',
  },
  {
    folder: 'contracts',
    forbidden: ['@/data', '@/features', '@/app', '@/shared'],
    why: 'contrato e a base de tudo e nao depende de nada',
  },
  {
    folder: 'embed',
    forbidden: ['@/data/api', '@/app', '@/features'],
    why: 'o quadro roda dentro do site de um cliente: casca, telas e cliente HTTP nao entram la',
  },
  {
    folder: 'tracking',
    forbidden: ['@/data/api', '@/app', '@/features'],
    why: 'a pagina publica de acompanhamento e aberta por um estranho: casca, telas e cliente HTTP nao entram la',
  },
  {
    folder: 'editor',
    forbidden: ['@/data', '@/app', '@/features', '@/embed', '@/tracking', '@/loader'],
    why: 'o editor abre no quadro e na pagina de acompanhamento: nao conhece nenhum dos dois, nem a API',
  },
  {
    folder: 'loader',
    forbidden: ['@/data', '@/app', '@/features', '@/shared', '@/contracts'],
    why: 'o carregador roda na pagina do cliente, fora do nosso documento: nada do painel pode alcancar ele',
  },
  {
    folder: 'data',
    forbidden: ['@/features', '@/app'],
    why: 'a camada de dados nao conhece tela',
  },
  {
    folder: 'data',
    forbidden: ['@/shared/components', '@/shared/hooks'],
    why: 'de shared, a camada de dados usa so `lib/` — componente e hook sao interface',
  },
]

/**
 * Os pontos de acesso a camada de dados. Sao **dois**, e a separacao e o que
 * mantem o codigo de sessao fora do que roda dentro do site de um cliente:
 * `data/index.ts` liga os servicos do painel e arrasta `sessionToken` junto;
 * `data/publicIndex.ts` liga so o que funciona sem sessao.
 *
 * Foi medido, e nao suposto: com o quadro importando `@/data`, o pacote de
 * `embed.html` continha a chave `pds.web.session`.
 */
const ACCESS_POINTS = ['data/index.ts', 'data/publicIndex.ts']

function listFiles(directory: string): string[] {
  const entries = readdirSync(directory)
  const files: string[] = []

  for (const entry of entries) {
    const path = join(directory, entry)

    if (statSync(path).isDirectory()) {
      files.push(...listFiles(path))
      continue
    }

    if (/\.tsx?$/.test(entry) && !entry.endsWith('.test.ts')) files.push(path)
  }

  return files
}

/** Todo import do arquivo, inclusive o de efeito colateral, sem `from`. */
/**
 * Todo import do arquivo: estatico, de efeito colateral (sem `from`) e
 * **dinamico**.
 *
 * A versao anterior exigia aspas simples e um espaco depois de `import`, e
 * deixava passar tres formas que compilam igual: `from "@/data"`, e sobretudo
 * `await import('@/data')` — que nao so passava no teste como gerava um pedaco
 * separado, buscado em tempo de execucao pelo pacote do quadro. Aspas simples e
 * convencao do formatador, nao garantia: `npm test` nao roda o Biome.
 */
function importsOf(content: string): string[] {
  const estaticos = content.matchAll(/(?:from|^\s*import)\s+['"]([^'"]+)['"]/gm)
  const dinamicos = content.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g)

  return [...estaticos, ...dinamicos].map((match) => match[1] ?? '')
}

describe('regra de dependencia entre as pastas', () => {
  for (const rule of RULES) {
    it(`${rule.folder}/ não importa ${rule.forbidden.join(', ')} — ${rule.why}`, () => {
      const violations: string[] = []

      for (const file of listFiles(join(SOURCE_ROOT, rule.folder))) {
        for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
          if (rule.forbidden.some((prefix) => specifier.startsWith(prefix))) {
            violations.push(`${relative(SOURCE_ROOT, file)} importa ${specifier}`)
          }
        }
      }

      expect(violations).toEqual([])
    })
  }

  /**
   * A lista nao existe para autorizar: existe para **obrigar a escrever o motivo**.
   * Quando um import entre features incomoda, a pergunta costuma ser "isso e mesmo
   * desta feature?" — foi assim que `useCurrentProject` e `Brand` foram para
   * `shared/` e deixaram de precisar de excecao.
   */
  const CROSS_FEATURE_ALLOWED: Array<{ from: string; to: string; why: string }> = [
    {
      from: 'features/projects/ProjectsHubScreen.tsx',
      to: '@/features/auth/sessionStore',
      why: 'a saudacao "Ola, Caio" precisa de quem esta logado, e sessao e assunto de auth',
    },
    {
      from: 'features/profile/ProfileDialog.tsx',
      to: '@/features/auth/sessionStore',
      why: 'o perfil mostra o nome, o e-mail e a conta de quem esta logado, e sessao e assunto de auth',
    },
    {
      from: 'features/profile/DeleteAccountDialog.tsx',
      to: '@/features/auth/sessionStore',
      why: 'excluir a conta encerra a sessao e leva a entrada o prazo e o caminho de desfazer, e sessao e assunto de auth',
    },
    {
      from: 'features/reports/ReportsScreen.tsx',
      to: '@/features/auth/sessionStore',
      why: 'as vistas salvas do Trabalho sao de quem esta logado — duas pessoas no mesmo navegador nao veem as da outra —, e sessao e assunto de auth',
    },
    {
      from: 'features/projects/DomainsSection.tsx',
      to: '@/features/reports/DeleteBlockedOriginDialog',
      why: 'apagar os relatos de um endereco bloqueado e a mesma confirmacao no quadro e em Dominios, e o que ela apaga sao cards do Trabalho',
    },
    {
      from: 'features/projects/DomainsSection.tsx',
      to: '@/features/reports/useWorkFilters',
      why: 'o "Revisar na lista" so muda o filtro do Trabalho pelo lugar em que a tela de Trabalho lembra os filtros, e ela ainda nao esta montada',
    },
    {
      from: 'features/cycle/CycleSettingsScreen.tsx',
      to: '@/features/projectStates/ProjectStatesScreen',
      why: 'o "?" da reabertura leva a Colunas com o nome da coluna nova ja escrito, e o formato desse recado e o que a tela de Colunas le',
    },
  ]

  it('uma feature nao importa de outra, fora das excecoes escritas', () => {
    const violations: string[] = []

    for (const file of listFiles(join(SOURCE_ROOT, 'features'))) {
      const path = relative(SOURCE_ROOT, file)
      const owner = path.split('/')[1] ?? ''

      for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
        if (!specifier.startsWith('@/features/')) continue
        if (specifier.startsWith(`@/features/${owner}/`)) continue

        const allowed = CROSS_FEATURE_ALLOWED.some(
          (item) => item.from === path && item.to === specifier,
        )
        if (!allowed) violations.push(`${path} importa ${specifier}`)
      }
    }

    expect(violations).toEqual([])
  })

  it('nenhuma excecao entre features sobrou na lista sem ser usada', () => {
    // Excecao que ninguem exerce vira precedente para a proxima.
    const stale = CROSS_FEATURE_ALLOWED.filter(
      (item) => !readFileSync(join(SOURCE_ROOT, item.from), 'utf8').includes(`'${item.to}'`),
    ).map((item) => `${item.from} nao importa mais ${item.to}`)

    expect(stale).toEqual([])
  })

  /**
   * Interface sem implementacao e promessa; implementacao que ninguem exporta no
   * `index.ts` e codigo que a tela nao alcanca. Quando Relatos, Membros e Uso
   * chegarem, cada um entra como servico proprio e passa por aqui.
   */
  it('todo servico tem implementacao de API e sai pelo ponto de acesso', () => {
    const problemas: string[] = []
    const acesso = ACCESS_POINTS.map((nome) => readFileSync(join(SOURCE_ROOT, nome), 'utf8')).join(
      '\n',
    )

    for (const file of listFiles(join(SOURCE_ROOT, 'data'))) {
      const nome = relative(SOURCE_ROOT, file)
      const match = /^data\/(\w+)Service\.ts$/.exec(nome)
      if (!match) continue

      const recurso = match[1] ?? ''
      const maiuscula = recurso.charAt(0).toUpperCase() + recurso.slice(1)

      if (!existsSync(join(SOURCE_ROOT, 'data', 'api', `api${maiuscula}Service.ts`))) {
        problemas.push(`${nome} nao tem implementacao em data/api/api${maiuscula}Service.ts`)
      }

      if (!acesso.includes(`api${maiuscula}Service`)) {
        problemas.push(`data/index.ts nao exporta ${recurso}Service`)
      }
    }

    expect(problemas).toEqual([])
  })

  /**
   * O carregador e a unica coisa nossa que roda no documento do cliente. Cada
   * import que ele ganha vira peso e superficie na pagina de outra pessoa — por
   * isso a lista do que ele pode conhecer e **uma linha**, e nao um prefixo.
   */
  /**
   * **O que o navegador baixa, e nao so o primeiro salto** — o mesmo motivo do fecho
   * transitivo logo abaixo. Anda o grafo a partir de `loader/main.ts`, pelos imports
   * que ficam no pacote: `import type` some no build, e nao conta. Um import relativo,
   * ou um que passe por um arquivo permitido, entraria do mesmo jeito — e foi assim
   * que a biblioteca da captura chegou a caber no carregador sem teste nenhum
   * reprovar (conferido de proposito).
   */
  it('o carregador so leva o protocolo e as pecas da captura — nem por tabela', () => {
    // O protocolo com o quadro; as duas pecas da captura, que sao dele mesmo; o botao
    // que ele desenha, com as contas, os desenhos e a cor que o quadro tambem usa; e o
    // combinado com o arquivo da captura — um tipo e o nome global, e nada que pese. E a
    // conta do movimento do quadro ao abrir e fechar, que a previa do painel tambem usa. E a
    // camada de cima, que poe o quadro e o botao acima de um modal do site. E o lugar que quem
    // visita escolheu para o botao, guardado no navegador dela.
    const PERMITIDO = new Set(
      [
        'loader/main.ts',
        'loader/areaPicker.ts',
        'loader/captureFlow.ts',
        'loader/launcherView.ts',
        'loader/launcherSpot.ts',
        'loader/topLayer.ts',
        'embed/protocol.ts',
        'embed/launcher.ts',
        'embed/launcherIcons.ts',
        'embed/appearance.ts',
        'embed/frameMotion.ts',
        'capture/area.ts',
      ].map((arquivo) => join(SOURCE_ROOT, arquivo)),
    )

    /** Os imports que ficam no pacote: `import type ... from` e apagado antes. */
    const importsReais = (conteudo: string) =>
      importsOf(conteudo.replace(/^\s*(?:import|export)\s+type\s[^;]*?from\s*['"][^'"]+['"]/gm, ''))

    const resolver = (specifier: string, deArquivo: string): string | null => {
      const base = specifier.startsWith('@/')
        ? join(SOURCE_ROOT, specifier.slice(2))
        : join(dirname(deArquivo), specifier)
      for (const candidato of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
        if (existsSync(candidato) && statSync(candidato).isFile()) return candidato
      }
      return null
    }

    const offenders: string[] = []
    const vistos = new Set<string>()
    const fila = [join(SOURCE_ROOT, 'loader', 'main.ts')]

    while (fila.length > 0) {
      const atual = fila.shift() as string
      if (vistos.has(atual)) continue
      vistos.add(atual)

      if (!PERMITIDO.has(atual)) {
        offenders.push(`o carregador leva ${relative(SOURCE_ROOT, atual)}`)
        continue
      }

      for (const specifier of importsReais(readFileSync(atual, 'utf8'))) {
        // **Pacote nenhum.** A biblioteca que redesenha a pagina pesa oitenta vezes o
        // carregador, e mora no arquivo da captura, baixado so no clique: importada
        // aqui por engano, iria para toda visita de todo site de cliente.
        if (!specifier.startsWith('@/') && !specifier.startsWith('.')) {
          offenders.push(`${relative(SOURCE_ROOT, atual)} importa o pacote ${specifier}`)
          continue
        }

        const alvo = resolver(specifier, atual)
        if (alvo) fila.push(alvo)
        else offenders.push(`${relative(SOURCE_ROOT, atual)} importa ${specifier}, que nao existe`)
      }
    }

    expect(offenders).toEqual([])
  })

  /**
   * `@/data` compila e funciona dentro do quadro — por isso precisa de teste. O
   * que ele traz junto nao aparece em revisao nenhuma: aparece no pacote.
   */
  /**
   * O FECHO TRANSITIVO, e nao o primeiro salto.
   *
   * A versao anterior deste teste varria so os arquivos de `src/embed/` e
   * passava com o defeito no lugar: `EmbedApp` importa de `shared/`, e a regra
   * de `shared/` proibe `@/data/api` mas **nao** `@/data`. Bastava um
   * `import { describeError } from '@/data'` dentro de `CopyButton` para o
   * pacote do quadro voltar a carregar `sessionToken` — e os 17 testes passavam.
   * Foi conferido assim, acrescentando o import de proposito.
   *
   * O que importa nao e de quem o quadro importa: e o que o navegador acaba
   * baixando. Entao o teste anda o grafo inteiro a partir da entrada.
   */
  function transitiveImports(entry: string): Map<string, string> {
    /** modulo -> quem o puxou primeiro, para a mensagem de falha ter o caminho. */
    const seen = new Map<string, string>([[entry, 'a entrada']])
    const queue = [entry]

    /**
     * Resolve o especificador para um arquivo. Trata o apelido `@/` **e o
     * caminho relativo**: ignorar `../../data` deixava o furo aberto com uma
     * unica linha de import que o TypeScript, o Biome e o teste aceitavam — e o
     * pacote do quadro voltava a carregar a chave de sessao.
     */
    const resolve = (specifier: string, fromFile: string): string | null => {
      const base = specifier.startsWith('@/')
        ? join(SOURCE_ROOT, specifier.slice(2))
        : specifier.startsWith('.')
          ? join(dirname(fromFile), specifier)
          : null

      if (base === null) return null

      for (const candidate of [
        base,
        `${base}.ts`,
        `${base}.tsx`,
        join(base, 'index.ts'),
        join(base, 'index.tsx'),
      ]) {
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
      }

      return null
    }

    while (queue.length > 0) {
      const current = queue.shift() as string
      if (!/\.tsx?$/.test(current)) continue

      for (const specifier of importsOf(readFileSync(current, 'utf8'))) {
        const target = resolve(specifier, current)
        if (!target || seen.has(target)) continue
        seen.set(target, relative(SOURCE_ROOT, current))
        queue.push(target)
      }
    }

    return seen
  }

  /**
   * **Os dois documentos publicos, e nao so o quadro.** Enquanto havia um, a
   * entrada estava escrita aqui direto; com `tracking.html`, e por uma revisao, ele
   * passou a ter apenas a regra de primeiro salto — a mesma
   * que o comentario logo acima demonstra ser insuficiente. A lista existe para a
   * pergunta "quantos documentos abre um estranho?" ter uma resposta so.
   *
   * `index.html` fica de fora de proposito: e o painel, e la a sessao **deve**
   * entrar.
   */
  const DOCUMENTOS_PUBLICOS = [
    {
      documento: 'embed.html',
      entrada: join(SOURCE_ROOT, 'embed', 'main.tsx'),
      marco: join(SOURCE_ROOT, 'embed', 'EmbedApp.tsx'),
    },
    {
      documento: 'tracking.html',
      entrada: join(SOURCE_ROOT, 'tracking', 'main.tsx'),
      marco: join(SOURCE_ROOT, 'tracking', 'TrackingPage.tsx'),
    },
  ]

  /** O que nunca pode entrar num documento aberto por quem nao tem conta aqui. */
  const PROIBIDOS = ['data/index.ts', 'data/sessionToken.ts', 'data/api/httpClient.ts']

  for (const { documento, entrada, marco } of DOCUMENTOS_PUBLICOS) {
    it(`nada do pacote de ${documento} alcanca a sessao do painel`, () => {
      const alcancados = transitiveImports(entrada)

      const offenders = PROIBIDOS.filter((proibido) =>
        alcancados.has(join(SOURCE_ROOT, proibido)),
      ).map(
        (proibido) =>
          `${proibido} entra no pacote de ${documento}, puxado por ${alcancados.get(join(SOURCE_ROOT, proibido))}`,
      )

      expect(offenders).toEqual([])
    })

    /** Sem isto, um erro de resolucao deixaria o teste acima verde e vazio. */
    it(`o grafo de ${documento} foi mesmo percorrido, e nao parou na entrada`, () => {
      const alcancados = transitiveImports(entrada)

      expect(alcancados.size).toBeGreaterThan(8)
      expect(alcancados.has(marco)).toBe(true)
      // Prova que ele atravessa pasta: `shared/` so e alcancado pela tela.
      expect(alcancados.has(join(SOURCE_ROOT, 'shared', 'components', 'CopyButton.tsx'))).toBe(true)
      expect(alcancados.has(join(SOURCE_ROOT, 'data', 'publicIndex.ts'))).toBe(true)
    })
  }

  it('somente os pontos de acesso importam de data/api', () => {
    const injectionPoints = ACCESS_POINTS.map((nome) => join(SOURCE_ROOT, nome))
    const offenders: string[] = []

    for (const file of listFiles(join(SOURCE_ROOT, 'data'))) {
      if (injectionPoints.includes(file)) continue

      // Dentro de `data/api` os arquivos se importam a vontade; o que nao pode e
      // o resto da camada alcancar o cliente HTTP por fora do ponto de acesso.
      const insideApi = file.includes('/data/api/')

      for (const specifier of importsOf(readFileSync(file, 'utf8'))) {
        if (specifier.startsWith('@/data/api') && !insideApi) {
          offenders.push(`${relative(SOURCE_ROOT, file)} importa ${specifier}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })
})

/** Duas decisoes deliberadas e incomuns — do tipo que alguem "conserta" de boa-fe. */
describe('convencoes que o codigo declara e ninguem conferia', () => {
  /**
   * `contracts/` espelha os view models em C#, que sao `PascalCase`. Um campo em
   * `camelCase` **compila e passa no lint**, le uma chave que o JSON nao tem e
   * entrega `undefined` — a tela mostra vazio sem erro nenhum.
   */
  it('todo campo de contrato comeca em maiuscula, como o C#', () => {
    const violations: string[] = []

    for (const file of listFiles(join(SOURCE_ROOT, 'contracts'))) {
      const path = relative(SOURCE_ROOT, file)
      if (path.endsWith('index.ts')) continue

      const content = readFileSync(file, 'utf8')

      for (const [, body] of content.matchAll(/export interface \w+[^{]*\{([^}]*)\}/g)) {
        for (const [, field] of (body ?? '').matchAll(/^\s{2}(\w+)\??:/gm)) {
          if (field && field[0] !== field[0]?.toUpperCase()) {
            violations.push(`${path}: campo \`${field}\` deveria ser PascalCase`)
          }
        }
      }
    }

    expect(violations).toEqual([])
  })

  /**
   * **Nao existe variante vermelha de botao** (o motivo esta no `Button.tsx`).
   * Quase todo sistema de design tem `danger`, e quem chega tende a achar que aqui
   * falta. Olha so os dois arquivos que desenham botao: o `bg-error-fg` do ponto
   * do `Toaster` e legitimo.
   */
  it('nenhum botao de acao usa a cor de erro', () => {
    const violations: string[] = []

    for (const name of ['shared/components/Button.tsx', 'shared/components/ConfirmDialog.tsx']) {
      const content = readFileSync(join(SOURCE_ROOT, name), 'utf8')

      for (const [match] of content.matchAll(/\b(?:bg|border|text)-error-[\w-]+/g)) {
        violations.push(`${name} usa \`${match}\``)
      }

      for (const [match] of content.matchAll(/'(danger|destructive|delete|remove)'/g)) {
        violations.push(`${name} declara a variante ${match}`)
      }
    }

    expect(violations).toEqual([])
  })
})
