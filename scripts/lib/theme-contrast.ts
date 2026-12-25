/**
 * scripts/lib/theme-contrast.ts
 *
 * Theme schema validation and WCAG AA contrast gate for BBeBee themes.
 * Supports dark and/or light modes under `tokens`.
 */

export interface Rgb {
  r: number
  g: number
  b: number
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

export function isValidHex(color: string): boolean {
  return typeof color === 'string' && HEX_COLOR.test(color.trim())
}

/** `#rgb`, `#rrggbb` or `#rrggbbaa`. Alpha is parsed and ignored for contrast. */
export function parseHex(hex: string): Rgb {
  const trimmed = hex.trim()
  if (!HEX_COLOR.test(trimmed)) {
    throw new Error(`not a valid #hex colour: ${JSON.stringify(hex)}`)
  }
  const value = trimmed.replace(/^#/, '')
  const expand = value.length === 3 || value.length === 4
  const pairs = expand
    ? [...value.slice(0, 3)].map((c) => c + c)
    : [value.slice(0, 2), value.slice(2, 4), value.slice(4, 6)]

  const [r, g, b] = pairs.map((p) => Number.parseInt(p, 16)) as [number, number, number]
  return { r, g, b }
}

/** Relative luminance, per WCAG 2.1. */
export function luminance(color: Rgb | string): number {
  const { r, g, b } = typeof color === 'string' ? parseHex(color) : color
  const channel = (v: number): number => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** WCAG contrast ratio, 1 (identical) to 21 (black on white). */
export function contrastRatio(a: Rgb | string, b: Rgb | string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const [light, dark] = la > lb ? [la, lb] : [lb, la]
  return (light + 0.05) / (dark + 0.05)
}

/** WCAG AA: 4.5 for body text, 3 for large text and UI boundaries. */
export const AA_TEXT = 4.5
export const AA_LARGE = 3

export type Scheme = 'light' | 'dark'

export interface ContrastIssue {
  scheme: Scheme
  pair: string
  ratio: number
  required: number
}

export const KNOWN_TOKEN_PATHS = new Set<string>([
  'bg.app', 'bg.primary', 'bg.secondary', 'bg.tertiary',
  'surface.s1', 'surface.s2', 'surface.s3', 'surface.hover', 'surface.active', 'surface.selected',
  'brand.primary', 'brand.primaryActive', 'brand.primaryHover', 'brand.accent', 'brand.accentHover',
  'gradient.brand', 'gradient.progress', 'gradient.spectrum',
  'text.primary', 'text.secondary', 'text.tertiary', 'text.muted', 'text.disabled', 'text.placeholder',
  'border.subtle', 'border.default', 'border.hover', 'border.active', 'border.focus',
  'semantic.success', 'semantic.warning', 'semantic.error', 'semantic.info',
  'music.playing', 'music.lyrics', 'music.lyricsActive', 'music.lyricsHighlight', 'music.waveform', 'music.waveformActive',
  'glow.xs', 'glow.sm', 'glow.md', 'glow.lg',
  'glow.brandSm', 'glow.brandMd',
])
// NOTE: the legacy token paths `gradient.blueViolet`, `gradient.ice`,
// `glow.blueXs/Sm/Md` and `glow.purpleXs/Sm/Md` were removed from this set
// when BBeBee deprecated them (protocol, Nov 2026): packs must use the
// canonical `gradient.brand`/`progress` and `glow.brandSm`/`brandMd`
// (falling back to `glow.xs`/`sm`/`md`). A pack still carrying a legacy
// path fails here with "unknown token path".

const CHECKED_PAIRS: { pair: string; fg: string; bg: string; large?: boolean }[] = [
  { pair: 'text.primary on bg.app', fg: 'text.primary', bg: 'bg.app' },
  { pair: 'text.primary on bg.primary', fg: 'text.primary', bg: 'bg.primary' },
  { pair: 'text.primary on surface.s1', fg: 'text.primary', bg: 'surface.s1' },
  { pair: 'text.primary on surface.s2', fg: 'text.primary', bg: 'surface.s2' },
  { pair: 'text.secondary on bg.primary', fg: 'text.secondary', bg: 'bg.primary' },
  { pair: 'text.secondary on surface.s1', fg: 'text.secondary', bg: 'surface.s1' },
  { pair: 'brand.primary on bg.primary', fg: 'brand.primary', bg: 'bg.primary', large: true },
  { pair: 'semantic.error on bg.primary', fg: 'semantic.error', bg: 'bg.primary' },
  { pair: 'semantic.success on bg.primary', fg: 'semantic.success', bg: 'bg.primary' },
]

export function getTokenValue(tokensObj: Record<string, unknown>, path: string): string | undefined {
  if (path in tokensObj && typeof tokensObj[path] === 'string') {
    return tokensObj[path] as string
  }
  const [group, key] = path.split('.')
  if (group && key && tokensObj[group] && typeof tokensObj[group] === 'object') {
    const sub = (tokensObj[group] as Record<string, unknown>)[key]
    if (typeof sub === 'string') return sub
  }
  return undefined
}

export const THEME_ALLOWED_FIELDS = ['id', 'name', 'version', 'author', 'description', 'tokens'] as const
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

/* ── Theme packs (format v2) ──────────────────────────────────────────────
 *
 * A pack document is `{ id, name, version, author, description, variants }`
 * where each variant is a runtime ThemeDefinition (`isDark` + grouped
 * `ColorTokens`, optional `lightTokens`). This is the distribution shape
 * for multi-variant themes (e.g. Catppuccin's four flavours in one pack);
 * the legacy single-theme document (`tokens: { dark, light }`) stays
 * valid and is validated by the original path below.
 */

export const THEME_PACK_ALLOWED_FIELDS = [
  'id', 'name', 'version', 'author', 'description', 'defaultVariants', 'variants',
] as const

const VARIANT_ALLOWED_FIELDS = [
  'id', 'name', 'description', 'version', 'author', 'isDark', 'appearance',
  'tokens', 'lightTokens', 'cssVariables', 'lightCssVariables', 'effects',
] as const

const VALID_APPEARANCES = new Set<string>(['dark', 'light', 'both'])
const SAFE_VARIANT_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/
const PACK_SUFFIX_RE = /(?:[-_](?:pack|theme|themes|suite))$/

export function isAllowedPackVariantId(packId: string, variantId: string): boolean {
  if (!SAFE_VARIANT_SLUG_RE.test(variantId) || variantId.includes('..')) return false
  if (
    variantId === packId ||
    variantId.startsWith(`${packId}-`) ||
    variantId.startsWith(`${packId}_`) ||
    variantId.startsWith(`${packId}:`) ||
    variantId.startsWith(`${packId}.`)
  ) {
    return true
  }
  const foldedPack = packId.replace(/[-_]+/g, '-')
  const foldedVariant = variantId.replace(/[-_]+/g, '-')
  if (foldedVariant.startsWith(`${foldedPack}-`)) return true
  const trimmedPack = packId.replace(PACK_SUFFIX_RE, '')
  if (
    trimmedPack &&
    trimmedPack !== packId &&
    (variantId === trimmedPack ||
      variantId.startsWith(`${trimmedPack}-`) ||
      variantId.startsWith(`${trimmedPack}_`) ||
      variantId.startsWith(`${trimmedPack}:`))
  ) {
    return true
  }
  return false
}

/** Token groups whose values are not colours (CSS gradients / shadows). */
const NON_COLOR_GROUPS = new Set(['gradient', 'glow'])

/** Component CSS variable prefixes generated from ColorTokens by the host.
 * A theme's cssVariables must not re-declare these (see themePackIssues). */
const MECHANICAL_CSS_PREFIXES = [
  '--button-primary-',
  '--player-',
  '--slider-',
  '--waveform-',
  '--lyrics-',
  '--sidebar-',
  '--tab-',
  '--card-',
  '--settings-card-',
  '--playing-item-',
] as const

/** Token paths a runtime variant must carry in full. */
const REQUIRED_TOKEN_PATHS = [
  'bg.app', 'bg.primary', 'bg.secondary', 'bg.tertiary',
  'surface.s1', 'surface.s2', 'surface.s3', 'surface.hover', 'surface.active', 'surface.selected',
  'brand.primary', 'brand.primaryActive', 'brand.primaryHover', 'brand.accent', 'brand.accentHover',
  'gradient.brand', 'gradient.progress',
  'text.primary', 'text.secondary', 'text.tertiary', 'text.muted', 'text.disabled', 'text.placeholder',
  'border.subtle', 'border.default', 'border.hover', 'border.active', 'border.focus',
  'semantic.success', 'semantic.warning', 'semantic.error', 'semantic.info',
  'music.playing', 'music.lyrics', 'music.lyricsActive', 'music.lyricsHighlight', 'music.waveform', 'music.waveformActive',
  'glow.xs', 'glow.sm', 'glow.md', 'glow.lg',
] as const

/** Validates one runtime token set; `label` prefixes every issue. */
function runtimeTokenIssues(tokensObj: Record<string, unknown>, label: string): string[] {
  const issues: string[] = []
  const walk = (obj: Record<string, unknown>, prefix = '') => {
    for (const [k, v] of Object.entries(obj)) {
      const fullKey = prefix ? `${prefix}.${k}` : k
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        walk(v as Record<string, unknown>, fullKey)
      } else if (typeof v === 'string') {
        if (!KNOWN_TOKEN_PATHS.has(fullKey)) {
          issues.push(`${label}.${fullKey}: unknown token path`)
          continue
        }
        const group = fullKey.split('.')[0]!
        if (!NON_COLOR_GROUPS.has(group) && !isValidHex(v)) {
          issues.push(`${label}.${fullKey}: must be a valid #hex colour (#rrggbb, #rrggbbaa, or #rgb), got ${JSON.stringify(v)}`)
        }
      } else {
        issues.push(`${label}.${fullKey}: value must be a string`)
      }
    }
  }
  walk(tokensObj)
  for (const path of REQUIRED_TOKEN_PATHS) {
    if (getTokenValue(tokensObj, path) === undefined) {
      issues.push(`${label}: missing required token "${path}"`)
    }
  }
  for (const check of CHECKED_PAIRS) {
    const fg = getTokenValue(tokensObj, check.fg)
    const bg = getTokenValue(tokensObj, check.bg)
    if (!fg || !bg || !isValidHex(fg) || !isValidHex(bg)) continue
    const ratio = Math.round(contrastRatio(fg, bg) * 100) / 100
    const required = check.large ? AA_LARGE : AA_TEXT
    if (ratio < required) {
      issues.push(`contrast (${label}) ${check.pair} — ${ratio} < ${required} (WCAG AA)`)
    }
  }
  return issues
}

/** The variant ids a document declares (pack docs only; [] otherwise). */
export function themeVariantIds(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const variants = (value as Record<string, unknown>).variants
  if (!Array.isArray(variants)) return []
  const ids: string[] = []
  for (const v of variants) {
    if (v && typeof v === 'object' && typeof (v as Record<string, unknown>).id === 'string') {
      ids.push((v as Record<string, unknown>).id as string)
    }
  }
  return ids
}

/** Validates a pack document (the `variants` form of theme.json). */
export function themePackIssues(theme: Record<string, unknown>): string[] {
  const issues: string[] = []
  for (const key of Object.keys(theme)) {
    if (!(THEME_PACK_ALLOWED_FIELDS as readonly string[]).includes(key)) {
      issues.push(`theme.json: unknown field "${key}"`)
    }
  }
  if (typeof theme.id !== 'string' || !theme.id.trim()) {
    issues.push('id: required')
  } else if (!SLUG.test(theme.id)) {
    issues.push('id: must be lowercase letters/digits separated by single hyphens')
  }
  if (typeof theme.name !== 'string' || !theme.name.trim()) issues.push('name: required')
  if (typeof theme.version !== 'string' || !SEMVER.test(theme.version)) {
    issues.push('version: required, semver (e.g. "1.0.0")')
  }
  if (typeof theme.author !== 'string' || !theme.author.trim()) issues.push('author: required')
  if (typeof theme.description !== 'string' || !theme.description.trim()) issues.push('description: required')

  if (!Array.isArray(theme.variants) || theme.variants.length === 0) {
    issues.push('variants: required non-empty array of theme variants')
    return issues
  }

  const packId = typeof theme.id === 'string' && SLUG.test(theme.id) ? theme.id : undefined
  const seenVariantIds = new Set<string>()
  const variantAppearances = new Map<string, 'dark' | 'light' | 'both'>()
  theme.variants.forEach((rawVariant, index) => {
    const label = `variants[${index}]`
    if (!rawVariant || typeof rawVariant !== 'object' || Array.isArray(rawVariant)) {
      issues.push(`${label}: must be an object`)
      return
    }
    const variant = rawVariant as Record<string, unknown>
    for (const key of Object.keys(variant)) {
      if (!(VARIANT_ALLOWED_FIELDS as readonly string[]).includes(key)) {
        issues.push(`${label}: unknown field "${key}"`)
      }
    }
    if (typeof variant.id !== 'string' || !variant.id.trim()) {
      issues.push(`${label}.id: required`)
    } else {
      if (!SLUG.test(variant.id)) {
        issues.push(`${label}.id: must be lowercase letters/digits separated by single hyphens`)
      } else if (packId && !isAllowedPackVariantId(packId, variant.id)) {
        issues.push(`${label}.id: variant "${variant.id}" escapes theme pack "${packId}" namespace`)
      }
      if (seenVariantIds.has(variant.id)) {
        issues.push(`${label}.id: duplicate variant id "${variant.id}" in pack`)
      }
      seenVariantIds.add(variant.id)
    }
    if (typeof variant.name !== 'string' || !variant.name.trim()) issues.push(`${label}.name: required`)
    if (typeof variant.isDark !== 'boolean') issues.push(`${label}.isDark: required boolean`)
    const hasLightTokens = variant.lightTokens !== undefined
    let resolvedAppearance: 'dark' | 'light' | 'both' = hasLightTokens
      ? 'both'
      : variant.isDark === false
        ? 'light'
        : 'dark'
    if (variant.appearance !== undefined) {
      if (typeof variant.appearance !== 'string' || !VALID_APPEARANCES.has(variant.appearance)) {
        issues.push(`${label}.appearance: must be "dark", "light", or "both"`)
      } else {
        resolvedAppearance = variant.appearance as 'dark' | 'light' | 'both'
        if (resolvedAppearance === 'dark') {
          if (variant.isDark === false) {
            issues.push(`${label}.appearance: "dark" requires isDark: true`)
          }
          if (hasLightTokens) {
            issues.push(`${label}.appearance: "dark" must not declare lightTokens`)
          }
        } else if (resolvedAppearance === 'light') {
          if (variant.isDark === true) {
            issues.push(`${label}.appearance: "light" requires isDark: false`)
          }
          if (hasLightTokens) {
            issues.push(`${label}.appearance: "light" must not declare lightTokens`)
          }
        } else if (resolvedAppearance === 'both' && !hasLightTokens) {
          issues.push(`${label}.appearance: "both" requires lightTokens`)
        }
      }
    }
    if (typeof variant.id === 'string' && variant.id.trim()) {
      variantAppearances.set(variant.id, resolvedAppearance)
    }
    if (!variant.tokens || typeof variant.tokens !== 'object' || Array.isArray(variant.tokens)) {
      issues.push(`${label}.tokens: required object (runtime ColorTokens)`)
    } else {
      issues.push(...runtimeTokenIssues(variant.tokens as Record<string, unknown>, `${label}.tokens`))
    }
    if (variant.lightTokens !== undefined) {
      if (!variant.lightTokens || typeof variant.lightTokens !== 'object' || Array.isArray(variant.lightTokens)) {
        issues.push(`${label}.lightTokens: must be an object (runtime ColorTokens)`)
      } else {
        issues.push(...runtimeTokenIssues(variant.lightTokens as Record<string, unknown>, `${label}.lightTokens`))
      }
    }
    // cssVariables is reserved for theme-unique overrides (e.g. a theme's
    // own palette variables, radius). Component variables are generated
    // from ColorTokens by the host (`themeToCssVariables`) and must not
    // be duplicated here — BBeBee stopped accepting that boilerplate in
    // theme files when it unified the token architecture (Nov 2026).
    for (const field of ['cssVariables', 'lightCssVariables'] as const) {
      const vars = variant[field]
      if (vars === undefined) continue
      if (!vars || typeof vars !== 'object' || Array.isArray(vars)) {
        issues.push(`${label}.${field}: must be an object of CSS variable overrides`)
        continue
      }
      for (const key of Object.keys(vars as Record<string, unknown>)) {
        if (MECHANICAL_CSS_PREFIXES.some((p) => key.startsWith(p))) {
          issues.push(`${label}.${field}: "${key}" duplicates a component variable generated from ColorTokens — cssVariables is only for theme-unique overrides`)
        }
      }
    }
  })

  if (theme.defaultVariants !== undefined) {
    if (
      !theme.defaultVariants ||
      typeof theme.defaultVariants !== 'object' ||
      Array.isArray(theme.defaultVariants)
    ) {
      issues.push('defaultVariants: must be an object with optional "dark" and/or "light" variant ids')
    } else {
      const defaults = theme.defaultVariants as Record<string, unknown>
      for (const key of Object.keys(defaults)) {
        if (key !== 'dark' && key !== 'light') {
          issues.push(`defaultVariants: unknown key "${key}" (only "dark" and "light" allowed)`)
        }
      }
      for (const scheme of ['dark', 'light'] as const) {
        const val = defaults[scheme]
        if (val === undefined) continue
        if (typeof val !== 'string' || !val.trim()) {
          issues.push(`defaultVariants.${scheme}: must be a non-empty variant id`)
          continue
        }
        const appearance = variantAppearances.get(val)
        if (!appearance) {
          issues.push(`defaultVariants.${scheme}: references unknown variant "${val}"`)
        } else if (appearance !== 'both' && appearance !== scheme) {
          issues.push(`defaultVariants.${scheme}: variant "${val}" does not support ${scheme} mode`)
        }
      }
    }
  }

  return issues
}

export function themeValidationIssues(value: unknown): string[] {
  const issues: string[] = []
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return ['theme.json: must be a JSON object']
  }
  const theme = value as Record<string, unknown>

  // Pack documents (format v2) validate on their own path.
  if (Array.isArray(theme.variants)) {
    return themePackIssues(theme)
  }

  // Unknown fields check
  for (const key of Object.keys(theme)) {
    if (!(THEME_ALLOWED_FIELDS as readonly string[]).includes(key)) {
      issues.push(`theme.json: unknown field "${key}"`)
    }
  }

  // Required fields
  if (typeof theme.id !== 'string' || !theme.id.trim()) {
    issues.push('id: required')
  } else if (!SLUG.test(theme.id)) {
    issues.push('id: must be lowercase letters/digits separated by single hyphens')
  }

  if (typeof theme.name !== 'string' || !theme.name.trim()) issues.push('name: required')
  if (typeof theme.version !== 'string' || !SEMVER.test(theme.version)) {
    issues.push('version: required, semver (e.g. "1.0.0")')
  }
  if (typeof theme.author !== 'string' || !theme.author.trim()) issues.push('author: required')
  if (typeof theme.description !== 'string' || !theme.description.trim()) issues.push('description: required')

  if (theme.tokens === null || typeof theme.tokens !== 'object' || Array.isArray(theme.tokens)) {
    issues.push('tokens: required object containing dark and/or light tokens')
    return issues
  }

  const tokens = theme.tokens as Record<string, unknown>
  for (const k of Object.keys(tokens)) {
    if (k !== 'dark' && k !== 'light') {
      issues.push(`tokens: unknown field "${k}" (only dark and/or light allowed)`)
    }
  }

  const hasDark = tokens.dark !== undefined
  const hasLight = tokens.light !== undefined
  if (!hasDark && !hasLight) {
    issues.push('tokens: must contain at least one mode ("dark" and/or "light")')
    return issues
  }

  for (const scheme of ['dark', 'light'] as const) {
    if (tokens[scheme] === undefined) continue
    const modeVal = tokens[scheme]
    if (modeVal === null || typeof modeVal !== 'object' || Array.isArray(modeVal)) {
      issues.push(`tokens.${scheme}: must be an object of color mappings`)
      continue
    }

    const modeObj = modeVal as Record<string, unknown>
    // Validate all color leaves are valid #hex and check for unknown tokens
    const validateEntries = (obj: Record<string, unknown>, prefix = '') => {
      for (const [k, v] of Object.entries(obj)) {
        const fullKey = prefix ? `${prefix}.${k}` : k
        if (v && typeof v === 'object' && !Array.isArray(v)) {
          validateEntries(v as Record<string, unknown>, fullKey)
        } else if (typeof v === 'string') {
          if (!KNOWN_TOKEN_PATHS.has(fullKey)) {
            issues.push(`tokens.${scheme}.${fullKey}: unknown token path`)
          }
          if (!isValidHex(v)) {
            issues.push(`tokens.${scheme}.${fullKey}: must be a valid #hex colour (#rrggbb, #rrggbbaa, or #rgb), got ${JSON.stringify(v)}`)
          }
        } else {
          issues.push(`tokens.${scheme}.${fullKey}: value must be a #hex colour string`)
        }
      }
    }
    validateEntries(modeObj)

    // Contrast checking for this scheme
    for (const check of CHECKED_PAIRS) {
      const fg = getTokenValue(modeObj, check.fg)
      const bg = getTokenValue(modeObj, check.bg)
      if (!fg) {
        issues.push(`tokens.${scheme}: missing required token "${check.fg}" for contrast check`)
        continue
      }
      if (!bg) {
        issues.push(`tokens.${scheme}: missing required token "${check.bg}" for contrast check`)
        continue
      }
      if (!isValidHex(fg) || !isValidHex(bg)) continue
      try {
        const ratio = contrastRatio(fg, bg)
        const required = check.large ? AA_LARGE : AA_TEXT
        const rounded = Math.round(ratio * 100) / 100
        if (rounded < required) {
          issues.push(`contrast (${scheme}) ${check.pair} — ${rounded} < ${required} (WCAG AA)`)
        }
      } catch (err) {
        issues.push(`contrast (${scheme}) ${check.pair}: error calculating contrast — ${err instanceof Error ? err.message : String(err)}`)
      }
    }
  }

  return issues
}
