import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-7 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-bold no-underline')
const eyebrowBase = clsx('m-0 text-[13px] font-bold tracking-[0.14em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')
// A strip of masking tape across the top of a card, as if pinned to the studio wall.
const taped = clsx('before:absolute before:-top-3 before:left-1/2 before:z-1 before:w-24 before:h-6 before:-translate-x-1/2 before:-rotate-3 before:bg-tape')
// Paint swatches stacked behind a photo.
const swatches = clsx('[box-shadow:12px_12px_0_var(--color-mustard),24px_24px_0_var(--color-teal)]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.2]'),
  banner: clsx('grid overflow-hidden rounded-card bg-plum text-accent-ink min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14 [&>p:first-child]:text-tape'),
  bannerPicture: clsx('relative min-h-64 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[420px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[34px] leading-[1.1] min-[900px]:text-[48px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonCaramel: clsx(buttonShape, 'focus-visible:[outline:2px_solid_var(--color-surface)] focus-visible:outline-offset-[3px]', 'bg-surface text-plum hover:bg-mustard hover:text-ink'),
  buttonGhost: clsx(buttonShape, focus, 'border-2 border-ink text-ink hover:bg-ink hover:text-surface'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  eyebrowLight: clsx(eyebrowBase, 'text-accent'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCentre: clsx('flex flex-col items-center gap-y-2 text-center'),
  headCopy: clsx('flex flex-col gap-y-2'),
  heading: clsx(headingBase, 'text-[34px] leading-[1.1] min-[900px]:text-[48px]'),
  hero: clsx('bg-bg'),
  heroAccent: clsx('block italic text-accent'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-16 pt-8 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:min-h-[600px] min-[900px]:pt-0'),
  heroLead: clsx('m-0 max-w-[40ch] text-ink-soft text-[18px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx('relative box-border me-6 mb-6 aspect-[3/2] overflow-hidden rounded-card [background:var(--picture)]', swatches),
  heroTitle: clsx(headingBase, 'max-w-[13ch] text-[48px] leading-[1.02] min-[900px]:text-[80px]'),
  menu: clsx('p-0 m-0 grid list-none gap-8 pt-3 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))]'),
  menuBody: clsx('m-0 max-w-[32ch] text-muted text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu relative flex h-full flex-col items-start gap-y-2 p-4 pb-7 rounded-card bg-surface text-ink no-underline [box-shadow:0_8px_24px_var(--color-shade-0),0_1px_0_var(--color-line)] border border-line hover:-rotate-1 [transition:transform_200ms_ease] motion-reduce:[transition:none]', taped, focus),
  menuMore: clsx('mt-1 inline-flex items-center gap-x-2 text-accent text-[15px] font-bold underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative block w-full aspect-[4/3] overflow-hidden mb-2 [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'pt-1 text-[30px] leading-[1.1]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[15px] font-bold no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border-t-4 border-t-teal'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[21px] leading-[1.2]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-mustard text-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[34px] leading-[1.1] min-[900px]:text-[48px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/tile:scale-[1.05] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[4/5] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative m-4 py-2 px-4 rounded-full bg-surface text-ink font-heading text-[19px] leading-[1.2] wrap-anywhere min-[900px]:text-[22px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] min-[900px]:gap-6'),
}
