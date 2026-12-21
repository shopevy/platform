import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On black the blue ring is too faint (WCAG 1.4.11), so those controls ring in white.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-stage-ink)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-7 inline-flex min-h-12 items-center justify-center gap-x-2 -skew-x-12 rounded-button font-heading text-[19px] font-bold italic uppercase tracking-[0.04em] no-underline')
const eyebrowBase = clsx('m-0 self-start py-1 px-3 -skew-x-12 font-heading text-[15px] font-bold italic uppercase tracking-[0.08em]')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] italic uppercase tracking-[var(--heading-spacing)] [text-wrap:balance]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-4'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.6]'),
  banner: clsx('grid overflow-hidden rounded-card bg-stage text-stage-ink min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-stage-muted text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-64 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[440px] min-[900px]:[clip-path:polygon(12%_0,100%_0,100%_100%,0_100%)] min-[900px]:rtl:[clip-path:polygon(0_0,88%_0,100%_100%,0_100%)]'),
  bannerTitle: clsx(headingBase, 'max-w-[16ch] text-[40px] leading-[0.95] min-[900px]:text-[58px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonCaramel: clsx(buttonShape, focusOnDark, 'bg-accent text-accent-ink hover:bg-stage-ink hover:text-ink'),
  buttonGhost: clsx(buttonShape, focusOnDark, 'border-2 border-stage-ink text-stage-ink hover:bg-stage-ink hover:text-ink'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'bg-ink text-stage-ink'),
  eyebrowLight: clsx(eyebrowBase, 'bg-accent text-accent-ink'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-3'),
  headCentre: clsx('flex flex-col gap-y-3'),
  heading: clsx(headingBase, 'text-[40px] leading-[0.95] min-[900px]:text-[60px]'),
  hero: clsx('bg-stage text-stage-ink overflow-hidden'),
  heroAccent: clsx('text-accent'),
  heroCopy: clsx('relative z-1 flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-stretch min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:min-h-[620px]'),
  heroLead: clsx('m-0 max-w-[38ch] text-stage-muted text-[17px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx('relative box-border -mx-4 min-h-80 overflow-hidden [background:var(--picture)] [clip-path:polygon(0_0,100%_0,100%_100%,0_88%)] rtl:[clip-path:polygon(0_0,100%_0,100%_88%,0_100%)] min-[900px]:mx-0 min-[900px]:me-[min(-40px,calc((1320px_-_100vw)/2_-_40px))] min-[900px]:[clip-path:polygon(18%_0,100%_0,100%_100%,0_100%)] min-[900px]:rtl:[clip-path:polygon(0_0,82%_0,100%_100%,0_100%)]'),
  heroTitle: clsx(headingBase, 'max-w-[12ch] text-[60px] leading-[0.9] min-[900px]:text-[104px]'),
  menu: clsx('p-0 m-0 grid list-none gap-5 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  menuBody: clsx('m-0 max-w-[32ch] px-5 text-muted text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu flex h-full flex-col gap-y-2 pb-6 overflow-hidden rounded-card bg-surface text-ink no-underline border-b-4 border-b-ink hover:border-b-accent', focus),
  menuMore: clsx('mt-2 px-5 inline-flex items-center gap-x-2 text-accent font-heading text-[17px] font-bold italic uppercase underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative block w-full aspect-[4/3] overflow-hidden mb-2 [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'px-5 pt-1 text-[34px] leading-[1]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent font-heading text-[18px] font-bold italic uppercase no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border-s-4 border-s-accent'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[22px] leading-[1.1]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-accent text-accent-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[40px] leading-[0.95] min-[900px]:text-[60px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/tile:scale-[1.06] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[4/5] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative m-4 py-1.5 px-3 -skew-x-12 bg-accent text-accent-ink font-heading text-[22px] font-bold italic uppercase leading-[1.1] wrap-anywhere min-[900px]:m-5 min-[900px]:text-[26px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] min-[900px]:gap-6'),
}
