import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
const lift = clsx('[transition:transform_200ms_ease] motion-reduce:[transition:none]')
const buttonShape = clsx('py-0 px-7 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[16px] font-extrabold no-underline hover:-translate-y-0.5', lift)
const eyebrowBase = clsx('m-0 self-start py-1 px-3 rounded-full text-[13px] font-extrabold')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.6]'),
  banner: clsx('grid overflow-hidden rounded-card bg-sky text-ink min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-ink-soft text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-60 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[420px] min-[900px]:rounded-l-[160px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[32px] leading-[1.1] min-[900px]:text-[44px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink'),
  buttonCaramel: clsx(buttonShape, focus, 'bg-accent text-accent-ink'),
  buttonGhost: clsx(buttonShape, focus, 'border-2 border-ink bg-surface text-ink'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'bg-sun text-ink'),
  eyebrowLight: clsx(eyebrowBase, 'bg-surface text-ink'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-3'),
  headCentre: clsx('flex flex-col items-center gap-y-3 text-center [&>p]:self-center'),
  heading: clsx(headingBase, 'text-[32px] leading-[1.1] min-[900px]:text-[44px]'),
  hero: clsx('box-border pt-6 px-4 min-[900px]:pt-10 min-[900px]:px-10'),
  heroAccent: clsx('text-accent'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-10 [order:2] min-[900px]:[order:0] min-[900px]:py-16'),
  heroInner: clsx('box-border w-[min(100%,1240px)] mx-auto px-5 grid items-center gap-x-12 rounded-card bg-lilac min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[900px]:min-h-[560px] min-[900px]:px-14'),
  heroLead: clsx('m-0 max-w-[38ch] text-ink-soft text-[18px] leading-[1.6] wrap-anywhere'),
  heroPicture: clsx('relative box-border mt-6 w-full aspect-[1/1] overflow-hidden rounded-[46%_54%_42%_58%/52%_44%_56%_48%] border-[8px] border-surface [background:var(--picture)] min-[900px]:mt-0'),
  heroTitle: clsx(headingBase, 'max-w-[13ch] text-[44px] leading-[1.04] min-[900px]:text-[72px]'),
  menu: clsx('p-0 m-0 grid list-none gap-5 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6 [&>li:nth-child(1)>a]:bg-peach [&>li:nth-child(2)>a]:bg-mint [&>li:nth-child(3)>a]:bg-sun'),
  menuBody: clsx('m-0 max-w-[30ch] text-ink-soft text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu flex h-full flex-col items-center gap-y-3 p-6 pb-8 rounded-card text-center text-ink no-underline hover:-translate-y-1', lift, focus),
  menuMore: clsx('mt-1 inline-flex items-center gap-x-2 text-ink text-[15px] font-extrabold underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative box-border w-[min(100%,200px)] aspect-[1/1] overflow-hidden rounded-full border-[6px] border-surface [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'pt-1 text-[30px] leading-[1.1]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[15px] font-extrabold no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card border-2 border-dashed border-line bg-surface'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[22px] leading-[1.2]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-mint text-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-ink-soft text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[32px] leading-[1.1] min-[900px]:text-[44px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_500ms_ease] group-hover/tile:scale-[1.06] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile flex flex-col items-center gap-y-3 text-ink no-underline', focus),
  tileName: clsx('font-heading text-[19px] font-[var(--heading-weight)] leading-[1.2] text-center wrap-anywhere group-hover/tile:text-accent min-[900px]:text-[22px]'),
  tilePicture: clsx('relative box-border block w-full aspect-[1/1] overflow-hidden rounded-full border-[6px] border-sun [background:var(--picture)]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] min-[900px]:gap-6'),
}
