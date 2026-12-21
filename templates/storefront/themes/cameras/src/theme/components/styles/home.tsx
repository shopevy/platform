import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On charcoal the blue ring is too faint (WCAG 1.4.11), so those controls ring in paper.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-bg)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button font-mono text-[13px] font-medium tracking-[0.12em] uppercase no-underline')
const eyebrowBase = clsx('m-0 font-mono text-[12px] font-medium tracking-[0.18em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')
// Viewfinder corner marks over a photo: a frame masked down to its four corners.
const viewfinder = clsx(
  'after:absolute after:inset-4 after:border-2 after:border-on-photo after:pointer-events-none',
  'after:[mask:linear-gradient(var(--color-ink)_0_0)_top_left/28px_28px_no-repeat,linear-gradient(var(--color-ink)_0_0)_top_right/28px_28px_no-repeat,linear-gradient(var(--color-ink)_0_0)_bottom_left/28px_28px_no-repeat,linear-gradient(var(--color-ink)_0_0)_bottom_right/28px_28px_no-repeat]',
)

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:square] [stroke-width:2]'),
  banner: clsx('grid overflow-hidden rounded-card bg-stage text-stage-ink min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-stage-muted text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-72 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[480px]', viewfinder),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[32px] leading-[1.05] min-[900px]:text-[46px]'),
  button: clsx(buttonShape, focus, 'bg-ink text-stage-ink hover:bg-accent'),
  buttonCaramel: clsx(buttonShape, focusOnDark, 'bg-accent text-accent-ink hover:bg-stage-ink hover:text-ink'),
  buttonGhost: clsx(buttonShape, focusOnDark, 'border border-stage-ink text-stage-ink hover:bg-stage-ink hover:text-ink'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  eyebrowLight: clsx(eyebrowBase, 'text-stage-muted'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-b-line pb-4'),
  headCopy: clsx('flex flex-col gap-y-2'),
  headCentre: clsx('flex flex-col gap-y-2 border-b border-b-line pb-4'),
  heading: clsx(headingBase, 'text-[32px] leading-[1.05] min-[900px]:text-[46px]'),
  hero: clsx('bg-stage text-stage-ink'),
  heroAccent: clsx('text-stage-muted'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-14 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[900px]:min-h-[600px]'),
  heroLead: clsx('m-0 max-w-[40ch] text-stage-muted text-[17px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx(
    'relative box-border mt-8 w-full aspect-[3/2] overflow-hidden [background:var(--picture)] min-[900px]:mt-0',
    'before:absolute before:top-7 before:inset-s-7 before:z-1 before:w-3 before:h-3 before:rounded-full before:bg-accent',
    viewfinder,
  ),
  heroTitle: clsx(headingBase, 'max-w-[13ch] text-[46px] leading-[1] min-[900px]:text-[76px]'),
  menu: clsx('p-0 m-0 grid list-none gap-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  menuBody: clsx('m-0 max-w-[32ch] text-stage-muted text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu flex h-full flex-col gap-y-2 p-3 pb-6 rounded-card bg-stage text-stage-ink no-underline', focusOnDark),
  menuMore: clsx('mt-2 inline-flex items-center gap-x-2 px-3 font-mono text-[12px] font-medium tracking-[0.14em] uppercase underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative block w-full aspect-[4/3] overflow-hidden mb-2 [background:var(--picture)]', viewfinder),
  menuTitle: clsx(headingBase, 'px-3 pt-1 text-[24px] leading-[1.1]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-ink font-mono text-[13px] font-medium tracking-[0.12em] uppercase no-underline hover:text-accent', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card border border-line bg-surface'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx('m-0 font-mono text-[13px] font-medium tracking-[0.12em] uppercase'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-accent text-accent-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[32px] leading-[1.05] min-[900px]:text-[46px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [filter:grayscale(1)] group-hover/tile:[filter:grayscale(0)] [transition:filter_400ms_ease] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[1/1] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative m-3 py-1.5 px-2.5 bg-ink text-stage-ink font-mono text-[12px] font-medium tracking-[0.12em] uppercase wrap-anywhere min-[900px]:m-4 min-[900px]:text-[13px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] min-[900px]:gap-6'),
}
