// The colour themes a partner picks from (ui/platform/FIRST-RELEASE.md §8.1); each passes the API's
// contrast check (apps/api src/saas/partnerBranding/contrast.ts).
export const brandPresets = [
  { key: 'midnightViolet', primary: '#121226', accent: '#8B75FF' },
  { key: 'sapling', primary: '#274245', accent: '#DFD6AE' },
  { key: 'desertSun', primary: '#1E2640', accent: '#DC9750' },
  { key: 'aqua', primary: '#2F6E6C', accent: '#6BA9A7' },
] as const

export type BrandPreset = (typeof brandPresets)[number]

export const presetOf = (primary: string, accent: string): BrandPreset | undefined =>
  brandPresets.find((preset) => preset.primary.toUpperCase() === primary.toUpperCase() && preset.accent.toUpperCase() === accent.toUpperCase())
