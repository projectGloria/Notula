import { createHighlighterCore, type LanguageInput, type ThemeRegistration } from '@shikijs/core'
import { createJavaScriptRegexEngine } from '@shikijs/engine-javascript'
import gloriaTheme from '../shared/gloria/gloria-color-theme.json'
import gloriaData from '../shared/gloria/presets.json'
import cs2 from '../shared/gloria/cs2-cfg.tmLanguage.json'
import { GLORIA_PRESETS } from '../shared/quicknoteTheme'

const languageGroups: [string, () => LanguageInput][] = [
  ['cfg', () => ({ ...cs2, name: 'cfg' })],
  ['js mjs cjs', () => import('@shikijs/langs/javascript')],
  ['ts mts cts', () => import('@shikijs/langs/typescript')],
  ['jsx', () => import('@shikijs/langs/jsx')],
  ['tsx', () => import('@shikijs/langs/tsx')],
  ['css', () => import('@shikijs/langs/css')],
  ['scss', () => import('@shikijs/langs/scss')],
  ['html htm xhtml', () => import('@shikijs/langs/html')],
  ['json', () => import('@shikijs/langs/json')],
  ['jsonc', () => import('@shikijs/langs/jsonc')],
  ['md markdown', () => import('@shikijs/langs/markdown')],
  ['py pyw', () => import('@shikijs/langs/python')],
  ['sh bash zsh', () => import('@shikijs/langs/shellscript')],
  ['ps1 psm1', () => import('@shikijs/langs/powershell')],
  ['yml yaml', () => import('@shikijs/langs/yaml')],
  ['xml svg plist', () => import('@shikijs/langs/xml')],
  ['toml', () => import('@shikijs/langs/toml')],
  ['ini editorconfig', () => import('@shikijs/langs/ini')],
  ['c h', () => import('@shikijs/langs/c')],
  ['cpp cc cxx hpp hh', () => import('@shikijs/langs/cpp')],
  ['cs', () => import('@shikijs/langs/csharp')],
  ['go', () => import('@shikijs/langs/go')],
  ['java', () => import('@shikijs/langs/java')],
  ['rs', () => import('@shikijs/langs/rust')],
  ['lua', () => import('@shikijs/langs/lua')],
  ['sql', () => import('@shikijs/langs/sql')]
]
const languages = new Map(languageGroups.flatMap(([extensions, load]) =>
  extensions.split(' ').map((extension) => [extension, load] as const)
))

const palettes = [...GLORIA_PRESETS].map(([name, preset]) => {
  const overrides = new Map<string, string>(Object.entries(preset.tokens))
  const glow: Record<string, string> = {}
  const settings = gloriaTheme.tokenColors.map((rule) => {
    const role = gloriaData.roles.find(({ ruleNames }) => ruleNames.includes(rule.name))
    const foreground = (role && overrides.get(role.id)) ?? rule.settings.foreground
    if (role?.glow && foreground) {
      const color = foreground.toLowerCase()
      const alpha = Math.floor(255 * preset.glow.brightness).toString(16).padStart(2, '0')
      const halo = (color === '#fdfdfd' ? '#ffffff' : color) + alpha
      glow[color] = role.glow === 'halo'
        ? `0 0 2px #393a33, 0 0 8px ${halo}, 0 0 ${preset.glow.whiteGlowRadius}px ${halo}`
        : `0 0 2px #000, 0 0 4px ${halo}, 0 0 ${role.glow === 'bracket' ? 8 : 6}px ${halo}`
    }
    return { ...rule, settings: { ...rule.settings, foreground } }
  })
  const theme: ThemeRegistration = { name, type: 'dark', colors: preset.colors, settings }
  return { theme, glow }
})

let highlighter: ReturnType<typeof createHighlighterCore> | undefined

self.onmessage = async ({ data }: MessageEvent<{ id: number; extension: string; text: string; theme: string }>) => {
  const { id, extension, text, theme } = data
  const load = languages.get(extension)
  const palette = palettes.find((entry) => entry.theme.name === theme)
  if (!load || !palette) {
    self.postMessage({ id })
    return
  }
  try {
    const core = await (highlighter ??= createHighlighterCore({
      engine: createJavaScriptRegexEngine({ forgiving: true }),
      themes: palettes.map((entry) => entry.theme),
      langs: []
    }))
    // Language bundles can include grammars for embedded code.
    const input = await load()
    await core.loadLanguage(input)
    const grammars = 'default' in input ? input.default : input
    const lang = (Array.isArray(grammars) ? grammars.at(-1)! : grammars).name
    const lines = core.codeToTokensBase(text, { lang, theme, tokenizeMaxLineLength: 2000, tokenizeTimeLimit: 1000 })
    self.postMessage({ id, lines, glow: palette.glow })
  } catch {
    self.postMessage({ id })
  }
}
