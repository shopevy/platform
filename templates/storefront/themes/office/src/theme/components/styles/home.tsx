import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-semibold no-underline')
const eyebrowBase = clsx('m-0 text-[13px] font-semibold tracking-[0.06em]')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')
// Graph paper: a fine grid, and a bolder line every fifth square.
const graph = clsx('[background:linear-gradient(var(--color-grid)_1px,var(--color-clear)_1px)_0_0/20px_20px,linear-gradient(90deg,var(--color-grid)_1px,var(--color-clear)_1px)_0_0/20px_20px,var(--color-surface)]')
// A folder tab above a card.
const tab = clsx('before:absolute before:-top-4 before:inset-s-5 before:h-4 before:w-24 before:rounded-t-[8px] before:bg-tab-bg')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.2]'),
  banner: clsx('grid overflow-hidden rounded-card bg-accent text-accent-ink min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14 [&>p:first-child]:text-tint'),
  bannerPicture: clsx('relative min-h-64 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[420px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[32px] leading-[1.1] min-[900px]:text-[44px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonCaramel: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonGhost: clsx(buttonShape, focus, 'border border-line bg-surface text-ink hover:border-accent hover:text-accent'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  eyebrowLight: clsx(eyebrowBase, 'self-start py-1 px-2.5 rounded-[5px] bg-tint text-accent'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-b-line pb-4'),
  headCentre: clsx('flex flex-col gap-y-2 border-b border-b-line pb-4'),
  headCopy: clsx('flex flex-col gap-y-2'),
  heading: clsx(headingBase, 'text-[32px] leading-[1.1] min-[900px]:text-[44px]'),
  hero: clsx(graph, 'border-b border-b-line'),
  heroAccent: clsx('block text-accent'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-16 pt-12 min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] min-[900px]:min-h-[580px] min-[900px]:pt-0'),
  heroLead: clsx('m-0 max-w-[40ch] text-ink-soft text-[18px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx('relative box-border aspect-[4/3] rounded-card border-[12px] border-t-[34px] border-ink [background:var(--picture)] [box-shadow:0_20px_40px_var(--color-shade-50)] before:absolute before:-top-[46px] before:left-1/2 before:z-1 before:w-28 before:h-8 before:-translate-x-1/2 before:rounded-[6px] before:bg-line before:border-2 before:border-muted'),
  heroTitle: clsx(headingBase, 'max-w-[14ch] text-[44px] leading-[1.05] min-[900px]:text-[68px]'),
  menu: clsx('p-0 m-0 grid list-none gap-x-6 gap-y-10 pt-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))]'),
  menuBody: clsx('m-0 max-w-[32ch] px-5 text-muted text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu relative flex h-full flex-col gap-y-2 pt-4 pb-6 rounded-card rounded-ss-none bg-tab-bg text-ink no-underline hover:bg-tint', tab, focus),
  menuMore: clsx('mt-2 px-5 inline-flex items-center gap-x-2 text-accent text-[15px] font-semibold underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative block mx-4 aspect-[4/3] overflow-hidden rounded-[6px] mb-2 [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'px-5 pt-1 text-[24px] leading-[1.15]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[15px] font-semibold no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border border-line'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[18px] leading-[1.3]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card text-ink text-center border border-line min-[900px]:py-20', graph),
  signupBody: clsx('m-0 max-w-[50ch] text-ink-soft text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[32px] leading-[1.1] min-[900px]:text-[44px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/tile:scale-[1.04] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[4/3] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative m-3 py-1.5 px-3 rounded-[6px] bg-surface text-ink font-heading text-[17px] font-[var(--heading-weight)] leading-[1.2] wrap-anywhere min-[900px]:m-4 min-[900px]:text-[20px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] min-[900px]:gap-6'),
}
