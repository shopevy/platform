import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[4px]')
// The toy-block look: a thick ink edge and a hard shadow that presses in on hover.
const block = clsx('border-[3px] border-ink [box-shadow:5px_5px_0_var(--color-ink)]')
const press = clsx('[transition:transform_120ms_ease,box-shadow_120ms_ease] motion-reduce:[transition:none] hover:translate-x-0.5 hover:translate-y-0.5 hover:[box-shadow:2px_2px_0_var(--color-ink)]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button font-heading text-[18px] no-underline', block, press)
const eyebrowBase = clsx('m-0 self-start py-1 px-3 rounded-[8px] border-2 border-ink text-[13px] font-extrabold uppercase tracking-[0.06em]')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-4'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.8]'),
  banner: clsx('grid overflow-hidden rounded-card bg-sky text-sky-ink min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]', block),
  bannerBody: clsx('m-0 max-w-[40ch] text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-60 overflow-hidden border-t-[3px] border-ink [background:var(--picture)] min-[900px]:min-h-[420px] min-[900px]:border-t-0 min-[900px]:border-l-[3px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[34px] leading-[1.05] min-[900px]:text-[48px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink'),
  buttonCaramel: clsx(buttonShape, focus, 'bg-accent text-accent-ink'),
  buttonGhost: clsx(buttonShape, focus, 'bg-surface text-ink'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'bg-sun text-sun-ink'),
  eyebrowLight: clsx(eyebrowBase, 'bg-surface text-ink'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-3'),
  headCentre: clsx('flex flex-col items-center gap-y-3 text-center [&>p]:self-center'),
  heading: clsx(headingBase, 'text-[34px] leading-[1.05] min-[900px]:text-[48px]'),
  hero: clsx('bg-sun border-b-4 border-b-ink'),
  heroAccent: clsx('inline-block py-0 px-3 rounded-[12px] border-[3px] border-ink bg-accent text-accent-ink rotate-2'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-14 min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[900px]:min-h-[580px]'),
  heroLead: clsx('m-0 max-w-[38ch] text-ink-soft text-[18px] leading-[1.6] wrap-anywhere'),
  heroPicture: clsx('relative box-border mt-8 w-full aspect-[4/3] overflow-hidden rounded-card [background:var(--picture)] -rotate-2 min-[900px]:mt-0', block),
  heroTitle: clsx(headingBase, 'max-w-[12ch] text-[50px] leading-[1.02] text-ink min-[900px]:text-[84px]'),
  menu: clsx('p-0 m-0 grid list-none gap-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-8 [&>li:nth-child(1)>a]:bg-accent [&>li:nth-child(1)>a]:text-accent-ink [&>li:nth-child(2)>a]:bg-sky [&>li:nth-child(2)>a]:text-sky-ink [&>li:nth-child(3)>a]:bg-sun'),
  menuBody: clsx('m-0 max-w-[30ch] text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu flex h-full flex-col items-center gap-y-3 p-6 pb-8 rounded-card text-center text-ink no-underline', block, press, focus),
  menuMore: clsx('mt-1 inline-flex items-center gap-x-2 text-[15px] font-extrabold underline underline-offset-[5px]'),
  menuPicture: clsx('relative box-border w-full aspect-[4/3] overflow-hidden rounded-[10px] border-[3px] border-ink [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'pt-1 text-[32px] leading-[1.05]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[16px] font-extrabold no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface', block),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[22px] leading-[1.2]'),
  promises: clsx('p-0 m-0 grid list-none gap-5 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-leaf text-accent-ink text-center min-[900px]:py-20', block),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[34px] leading-[1.05] min-[900px]:text-[48px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover'),
  tileLink: clsx('group/tile relative flex aspect-[3/4] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', block, press, focus),
  tileName: clsx('relative w-full py-3 px-4 border-t-[3px] border-ink bg-surface text-ink font-heading text-[20px] leading-[1.2] wrap-anywhere min-[900px]:text-[24px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-5 min-[900px]:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] min-[900px]:gap-8'),
}
