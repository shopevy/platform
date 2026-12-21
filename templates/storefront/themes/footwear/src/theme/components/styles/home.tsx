import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1240px)] mx-auto px-4 min-[900px]:px-8')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On the black court and over photos the blue ring is too faint (WCAG 1.4.11), so those ring in white.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-court-ink)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[14px] font-bold tracking-[0.08em] uppercase no-underline')
const eyebrowBase = clsx('m-0 text-[12px] font-bold tracking-[0.18em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-transform:var(--heading-case)] [text-wrap:balance]')
const tileShade = clsx('bg-[linear-gradient(0deg,var(--color-shade-80),var(--color-shade-40)_45%,var(--color-shade-0))]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-x-4 gap-y-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:square] [stroke-width:2.2]'),
  banner: clsx('relative overflow-hidden min-h-90 rounded-card [background:var(--picture)] min-[900px]:min-h-[480px]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-[16px] leading-[1.6]'),
  bannerCopy: clsx('absolute inset-x-0 bottom-0 p-6 flex flex-col items-start gap-y-3 text-on-photo min-[900px]:p-12'),
  bannerShade: clsx('absolute inset-0', tileShade),
  bannerTitle: clsx(headingBase, 'text-[40px] leading-[0.95] min-[900px]:text-[72px]'),
  buttonDark: clsx(buttonShape, focus, 'mt-2 bg-ink text-bg hover:bg-ink-soft'),
  buttonLight: clsx(buttonShape, focusOnDark, 'mt-1 bg-on-photo text-ink hover:bg-pop'),
  buttonPop: clsx(buttonShape, focusOnDark, 'bg-pop text-pop-ink hover:bg-on-photo'),
  cell: clsx('min-w-0'),
  court: clsx('mt-16 bg-court text-court-ink min-[900px]:mt-24'),
  courtBody: clsx('m-0 max-w-[44ch] text-court-muted text-[16px] leading-[1.7]'),
  courtCopy: clsx('flex flex-col items-start gap-y-4'),
  courtEyebrow: clsx(eyebrowBase, 'text-pop'),
  courtInner: clsx(sectionBase, 'py-14 grid items-center gap-y-10 gap-x-14 min-[900px]:py-20 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  courtLink: clsx('inline-flex min-h-12 items-center text-court-ink text-[14px] font-bold tracking-[0.08em] uppercase underline underline-offset-[6px] hover:text-pop', focusOnDark),
  courtPicture: clsx('relative w-full aspect-[3/2] overflow-hidden rounded-card [background:var(--picture)]'),
  courtTitle: clsx(headingBase, 'text-[40px] leading-[0.95] min-[900px]:text-[64px]'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  duo: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(2,minmax(0,1fr))] min-[900px]:gap-6'),
  duoCopy: clsx('absolute inset-x-0 bottom-0 pt-20 pb-5 px-5 flex items-end justify-between gap-x-4 text-on-photo min-[900px]:px-8 min-[900px]:pb-7', tileShade),
  duoImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_700ms_ease] group-hover/duo:scale-[1.04] motion-reduce:[transition:none]'),
  duoItem: clsx('min-w-0 h-64 min-[900px]:h-[420px]'),
  duoLink: clsx('group/duo relative block h-full overflow-hidden rounded-card [background:var(--picture)] text-on-photo no-underline', focus),
  duoMore: clsx('inline-flex items-center gap-x-2 text-[13px] font-bold tracking-[0.12em] uppercase'),
  duoTitle: clsx(headingBase, 'text-[32px] leading-[0.95] min-[900px]:text-[48px]'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-3 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-5 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-1'),
  heading: clsx(headingBase, 'text-[36px] leading-[0.95] min-[900px]:text-[56px]'),
  hero: clsx('bg-studio overflow-hidden'),
  heroLead: clsx('m-0 max-w-[40ch] text-ink-soft text-[17px] leading-[1.6]'),
  heroPicture: clsx('relative w-full aspect-[3/2] min-[900px]:-me-10'),
  heroTitle: clsx('m-0 font-heading font-[var(--heading-weight)] [text-transform:var(--heading-case)] text-ink text-[64px] leading-[0.9] tracking-[-0.01em] min-[900px]:text-[112px]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-ink text-[13px] font-bold tracking-[0.1em] uppercase underline underline-offset-[6px] decoration-2 hover:text-accent', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border-s-4 border-s-accent'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[24px] leading-[1.05]'),
  promises: clsx('p-0 m-0 grid list-none gap-3 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-5'),
  section: clsx(sectionBase, 'pt-14 flex flex-col gap-y-7 min-[900px]:pt-20 min-[900px]:gap-y-9'),
  signup: clsx('py-12 px-6 flex flex-col items-center gap-y-3 rounded-card bg-pop text-pop-ink text-center min-[900px]:py-16'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.6]'),
  signupTitle: clsx(headingBase, 'text-[36px] leading-[0.95] min-[900px]:text-[56px]'),
  style: clsx('min-w-[68%] snap-start min-[600px]:min-w-[40%] min-[900px]:min-w-0'),
  styleImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/style:scale-[1.05] motion-reduce:[transition:none]'),
  styleLink: clsx('group/style relative flex aspect-[3/4] items-end overflow-hidden rounded-card [background:var(--picture)] text-on-photo no-underline min-[900px]:aspect-[4/3] focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]'),
  styleName: clsx(headingBase, 'relative w-full box-border pt-16 pb-4 px-4 text-[26px] leading-[1] wrap-anywhere min-[900px]:text-[32px]', tileShade),
  styles: clsx(
    'p-0 m-0 flex list-none gap-3 overflow-x-auto snap-x snap-mandatory [scrollbar-width:none]',
    'min-[900px]:grid min-[900px]:grid-cols-[repeat(auto-fit,minmax(0,1fr))] min-[900px]:gap-5 min-[900px]:overflow-visible',
  ),
  heroInner: clsx('box-border w-[min(100%,1320px)] mx-auto px-4 pt-10 pb-6 grid items-center gap-y-4 min-[900px]:px-10 min-[900px]:py-0 min-[900px]:min-h-[620px] min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[900px]:gap-x-8'),
  heroCopy: clsx('relative z-1 flex flex-col items-start gap-y-5'),
  heroAccent: clsx('block text-accent italic'),
  heroShoe: clsx('absolute inset-0 block w-full h-full object-contain [mask-image:radial-gradient(closest-side,black_62%,transparent)] [-webkit-mask-image:radial-gradient(closest-side,black_62%,transparent)]'),
  buttonSolid: clsx('py-0 px-8 inline-flex min-h-13 items-center justify-center rounded-button bg-ink text-bg text-[14px] font-bold tracking-[0.1em] uppercase no-underline hover:bg-accent focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]'),
  buttonOutline: clsx('py-0 px-8 inline-flex min-h-13 items-center justify-center rounded-button border-2 border-ink text-ink text-[14px] font-bold tracking-[0.1em] uppercase no-underline hover:bg-ink hover:text-bg focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]'),
}
