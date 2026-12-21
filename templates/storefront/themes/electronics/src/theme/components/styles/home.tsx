import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
// The header's column (layout.bar), so every section lines up with the logo and the footer.
const sectionBase = clsx('box-border w-[min(100%,1240px)] mx-auto px-4 min-[900px]:px-8')
const buttonShape = clsx('py-0 px-5.5 border inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-semibold no-underline [transition:background-color_160ms_ease]')
const buttonBase = clsx(buttonShape, 'focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]')
// On the dark stage the blue ring is too faint (WCAG 1.4.11), so those buttons ring in volt.
const buttonOnDark = clsx(buttonShape, 'focus-visible:[outline:2px_solid_var(--color-volt)] focus-visible:outline-offset-[2px]')
const monoBase = clsx('m-0 font-mono text-[12px] font-medium tracking-[0.12em] uppercase')

export const home = {
  section: clsx(sectionBase, 'pt-14 flex flex-col gap-y-6 min-[900px]:pt-20 min-[900px]:gap-y-8'),
  head: clsx('flex flex-wrap items-end justify-between gap-y-3 gap-x-6'),
  headCopy: clsx('flex min-w-0 flex-col gap-y-2'),
  eyebrow: clsx(monoBase, 'flex items-center gap-x-2 text-accent'),
  dot: clsx('inline-block w-2 h-2 rounded-full bg-accent'),
  heading: clsx('m-0 font-heading text-[28px] font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.1] [text-wrap:balance] min-[900px]:text-[40px]'),
  viewAll: clsx('inline-flex min-h-11 items-center gap-x-2 text-ink text-[14px] font-semibold no-underline border-b border-b-ink hover:text-accent hover:border-b-accent focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-width:1.8] [stroke-linecap:round] [stroke-linejoin:round]'),

  hero: clsx('relative overflow-hidden bg-stage text-stage-ink [background-image:var(--glow)]'),
  heroInner: clsx(sectionBase, 'py-12 grid grid-cols-[minmax(0,1fr)] items-center gap-y-10 gap-x-12 min-[900px]:py-20 min-[900px]:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]'),
  heroCopy: clsx('flex min-w-0 flex-col items-start gap-y-6'),
  heroEyebrow: clsx(monoBase, 'py-1.5 px-3 border border-stage-line inline-flex items-center gap-x-2 rounded-full text-stage-ink'),
  heroDot: clsx('inline-block w-2 h-2 rounded-full bg-volt'),
  heroTitle: clsx('m-0 font-heading text-[44px] font-[var(--heading-weight)] tracking-[-0.04em] leading-[0.98] [text-wrap:balance] min-[900px]:text-[76px]'),
  heroAccent: clsx('block text-volt'),
  heroLead: clsx('m-0 max-w-[46ch] text-stage-muted text-[17px] leading-[1.6]'),
  actions: clsx('flex flex-wrap gap-y-3 gap-x-3'),
  volt: clsx(buttonOnDark, 'border-volt bg-volt text-volt-ink hover:bg-stage-ink hover:border-stage-ink'),
  ghostDark: clsx(buttonOnDark, 'border-stage-line bg-transparent text-stage-ink hover:bg-stage-raised'),
  heroStage: clsx('relative overflow-hidden aspect-square min-[900px]:aspect-[4/5] rounded-[20px] border border-stage-line bg-stage max-w-[520px] w-full justify-self-center min-[900px]:justify-self-end'),
  heroImage: clsx('block w-full h-full object-cover object-[50%_88%]'),
  tag: clsx('py-3 px-4 absolute top-4 inset-s-4 inset-e-4 flex items-center justify-between gap-x-3 rounded-[12px] border border-stage-line bg-[var(--color-shade-72)] [backdrop-filter:blur(10px)] text-stage-ink no-underline focus-visible:[outline:2px_solid_var(--color-volt)] focus-visible:outline-offset-[2px]'),
  tagCopy: clsx('flex min-w-0 flex-col gap-y-0.5'),
  tagLabel: clsx(monoBase, 'text-[10px] text-volt'),
  tagName: clsx('m-0 text-[14px] font-semibold overflow-hidden text-ellipsis whitespace-nowrap'),
  tagPrice: clsx('shrink-0 [--df-price-size:14px] [--df-sealed-size:11px] [--df-sealed-color:var(--color-stage-muted)] [&::part(amount)]:font-bold [&::part(amount)]:text-stage-ink [&::part(was)]:ms-1 [&::part(was)]:text-stage-muted [&::part(tax)]:block [&::part(tax)]:text-stage-muted'),

  categories: clsx('p-0 m-0 grid list-none gap-3 grid-cols-[repeat(2,minmax(0,1fr))] min-[640px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[1100px]:grid-cols-[repeat(6,minmax(0,1fr))]'),
  category: clsx('group/home-category relative flex flex-col aspect-square overflow-hidden rounded-card border border-line bg-surface text-ink no-underline [transition:border-color_200ms_ease] hover:border-ink focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]'),
  categoryPicture: clsx('relative flex-1 overflow-hidden bg-soft'),
  categoryImage: clsx('block w-full h-full object-cover [transition:transform_400ms_ease] group-hover/home-category:scale-[1.04] motion-reduce:group-hover/home-category:scale-100'),
  categoryFoot: clsx('py-3 px-3.5 flex items-center justify-between gap-x-2'),
  categoryName: clsx('min-w-0 text-[14px] font-semibold leading-[1.25] wrap-anywhere'),
  categoryArrow: clsx('flex w-7 h-7 shrink-0 items-center justify-center rounded-full bg-soft text-ink [transition:background-color_200ms_ease] group-hover/home-category:bg-volt'),
  allTile: clsx('flex flex-col aspect-square justify-between p-4 rounded-card bg-stage text-stage-ink no-underline [transition:background-color_200ms_ease] hover:bg-stage-raised focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]'),
  allName: clsx('font-heading text-[20px] font-semibold tracking-[var(--heading-spacing)] leading-[1.1]'),
  allArrow: clsx('flex w-10 h-10 items-center justify-center rounded-full bg-volt text-volt-ink'),

  spotlightWrap: clsx(sectionBase, 'pt-14 min-[900px]:pt-20'),
  spotlight: clsx('overflow-hidden grid grid-cols-[minmax(0,1fr)] rounded-[24px] bg-stage text-stage-ink min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  spotlightStage: clsx('relative flex items-center justify-center p-8 bg-stage-raised [background-image:var(--glow-volt)] min-[900px]:p-12'),
  spotlightFrame: clsx('overflow-hidden w-full max-w-[440px] aspect-square rounded-[18px] bg-stage'),
  spotlightImage: clsx('block w-full h-full object-cover'),
  spotlightCopy: clsx('py-10 px-6 flex flex-col items-start justify-center gap-y-5 min-[900px]:py-14 min-[900px]:px-14'),
  spotlightEyebrow: clsx(monoBase, 'text-volt'),
  spotlightName: clsx('m-0 font-heading text-[30px] font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.08] [text-wrap:balance] wrap-anywhere min-[900px]:text-[44px]'),
  spotlightBody: clsx('m-0 max-w-[44ch] text-stage-muted text-[16px] leading-[1.6]'),
  spotlightPrice: clsx('[--df-price-size:26px] [--df-sealed-size:13px] [--df-sealed-color:var(--color-stage-muted)] [&::part(amount)]:font-bold [&::part(amount)]:text-stage-ink [&::part(was)]:ms-2 [&::part(was)]:text-stage-muted [&::part(tax)]:text-stage-muted'),

  promos: clsx(sectionBase, 'pt-14 grid grid-cols-[minmax(0,1fr)] gap-4 min-[900px]:pt-20 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  promoLight: clsx('relative overflow-hidden grid min-h-80 grid-cols-[minmax(0,1fr)] rounded-[20px] border border-line bg-surface text-ink min-[640px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[900px]:min-h-96'),
  promoDark: clsx('relative overflow-hidden flex min-h-80 rounded-[20px] bg-stage text-stage-ink min-[900px]:min-h-96'),
  promoCopy: clsx('relative z-1 p-7 flex flex-col items-start justify-end gap-y-4 min-[900px]:p-10'),
  promoEyebrow: clsx(monoBase, 'text-accent'),
  promoEyebrowDark: clsx(monoBase, 'text-volt'),
  promoTitle: clsx('m-0 max-w-[14ch] font-heading text-[30px] font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.05] [text-wrap:balance] min-[900px]:text-[38px]'),
  promoSoundPicture: clsx('overflow-hidden min-h-56 bg-surface'),
  promoLightPicture: clsx('absolute inset-0 overflow-hidden bg-stage'),
  promoImage: clsx('block w-full h-full object-cover'),
  promoShade: clsx('absolute inset-0 bg-[linear-gradient(0deg,var(--color-shade-92),var(--color-shade-20)_65%)]'),
  button: clsx(buttonBase, 'border-ink bg-ink text-bg hover:bg-ink-soft'),

  promisesBand: clsx('mt-14 bg-stage text-stage-ink min-[900px]:mt-20'),
  promises: clsx(sectionBase, 'py-10 m-0 grid list-none gap-y-8 gap-x-6 grid-cols-[repeat(2,minmax(0,1fr))] min-[900px]:py-12 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))]'),
  promise: clsx('flex min-w-0 flex-col items-start gap-y-3 min-[900px]:flex-row min-[900px]:gap-x-4'),
  promiseIcon: clsx('flex w-11 h-11 shrink-0 items-center justify-center rounded-[12px] border border-stage-line bg-stage-raised text-volt'),
  promiseSvg: clsx('w-5.5 h-5.5 [fill:none] [stroke:currentcolor] [stroke-width:1.6] [stroke-linecap:round] [stroke-linejoin:round]'),
  promiseTitle: clsx('m-0 text-[15px] font-semibold'),
  promiseBody: clsx('mt-1 mb-0 text-stage-muted text-[14px] leading-[1.5]'),

  signupWrap: clsx(sectionBase, 'pt-14 min-[900px]:pt-20'),
  signup: clsx('p-7 grid grid-cols-[minmax(0,1fr)] items-center gap-6 rounded-[24px] border border-line bg-surface [background-image:var(--grid-lines)] [background-size:28px_28px] min-[900px]:p-12 min-[900px]:grid-cols-[minmax(0,1fr)_auto]'),
  signupCopy: clsx('flex min-w-0 flex-col gap-y-3'),
  signupTitle: clsx('m-0 max-w-[28ch] font-heading text-[26px] font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.15] [text-wrap:balance] min-[900px]:text-[32px]'),
  signupBody: clsx('m-0 text-muted text-[16px]'),
  primary: clsx(buttonBase, 'border-accent bg-accent text-accent-ink hover:bg-ink hover:border-ink'),
}
