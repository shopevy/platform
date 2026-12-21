import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On charcoal the blue ring is too faint (WCAG 1.4.11), so those controls ring in yellow.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-accent)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-7 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[13px] font-extrabold tracking-[0.16em] uppercase no-underline')
const eyebrowBase = clsx('m-0 text-[12px] font-extrabold tracking-[0.2em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] uppercase tracking-[var(--heading-spacing)] [text-wrap:balance]')
// A hard yellow block offset behind a photo, like a racing livery stripe.
const framed = clsx('[box-shadow:12px_12px_0_var(--color-accent)]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:square] [stroke-width:2.4]'),
  banner: clsx('grid overflow-hidden rounded-card bg-stage text-stage-ink border-t-8 border-t-accent min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-stage-muted text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-72 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[460px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[28px] leading-[1.05] min-[900px]:text-[40px]'),
  button: clsx(buttonShape, focus, 'bg-ink text-stage-ink hover:bg-accent hover:text-accent-ink'),
  buttonCaramel: clsx(buttonShape, focusOnDark, 'bg-accent text-accent-ink hover:bg-stage-ink'),
  buttonGhost: clsx(buttonShape, focusOnDark, 'border-2 border-stage-ink text-stage-ink hover:bg-stage-ink hover:text-ink'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'self-start py-1 px-2.5 bg-accent text-accent-ink'),
  eyebrowLight: clsx(eyebrowBase, 'text-accent'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-3'),
  headCentre: clsx('flex flex-col gap-y-3'),
  heading: clsx(headingBase, 'text-[30px] leading-[1.05] min-[900px]:text-[44px]'),
  hero: clsx('bg-stage text-stage-ink'),
  heroAccent: clsx('block text-accent'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-16 pt-8 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[900px]:min-h-[600px] min-[900px]:pt-0'),
  heroLead: clsx('m-0 max-w-[40ch] text-stage-muted text-[17px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx('relative box-border me-3 aspect-[3/2] [background:var(--picture)]', framed),
  heroTitle: clsx(headingBase, 'max-w-[14ch] text-[42px] leading-[1] min-[900px]:text-[66px]'),
  menu: clsx('p-0 m-0 grid list-none gap-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  menuBody: clsx('m-0 max-w-[32ch] px-5 text-muted text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu flex h-full flex-col gap-y-2 pb-6 rounded-card bg-surface text-ink no-underline border-t-8 border-t-accent hover:bg-soft', focus),
  menuMore: clsx('mt-2 px-5 inline-flex items-center gap-x-2 text-ink text-[13px] font-extrabold tracking-[0.14em] uppercase underline decoration-accent decoration-[3px] underline-offset-[6px]'),
  menuPicture: clsx('relative block w-full aspect-[4/3] overflow-hidden mb-2 [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'px-5 pt-1 text-[26px] leading-[1.05]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-ink text-[13px] font-extrabold tracking-[0.14em] uppercase no-underline border-b-[3px] border-b-accent hover:bg-accent', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border-s-8 border-s-ink'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[17px] leading-[1.2]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-accent text-accent-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[30px] leading-[1.05] min-[900px]:text-[44px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/tile:scale-[1.05] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[4/3] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative py-2.5 px-4 bg-accent text-accent-ink font-heading text-[17px] uppercase leading-[1.15] tracking-[0.04em] wrap-anywhere min-[900px]:text-[20px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] min-[900px]:gap-6'),
}
