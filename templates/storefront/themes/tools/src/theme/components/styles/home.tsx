import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On steel the blue ring is too faint (WCAG 1.4.11), so those controls ring in white.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-surface)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-7 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[14px] font-extrabold tracking-[0.12em] uppercase no-underline')
const eyebrowBase = clsx('m-0 text-[12px] font-extrabold tracking-[0.2em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] uppercase tracking-[var(--heading-spacing)] [text-wrap:balance]')
// Workshop pegboard: a grid of punched holes.
const pegboard = clsx('[background:radial-gradient(circle,var(--color-peg)_2.5px,var(--color-clear)_3px)_0_0/24px_24px,var(--color-board)]')
// A hanging tag's punched hole at the top of a card.
const punched = clsx('before:absolute before:top-3 before:left-1/2 before:z-1 before:w-4 before:h-4 before:-translate-x-1/2 before:rounded-full before:bg-board before:[box-shadow:inset_0_2px_3px_var(--color-shade-50)]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:square] [stroke-width:2.4]'),
  banner: clsx('grid overflow-hidden rounded-card bg-steel text-header-ink min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-footer-muted text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14 [&>p:first-child]:text-footer-muted'),
  bannerPicture: clsx('relative min-h-64 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[440px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[34px] leading-[1.05] min-[900px]:text-[50px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonCaramel: clsx(buttonShape, focusOnDark, 'bg-accent text-accent-ink hover:bg-surface hover:text-ink'),
  buttonGhost: clsx(buttonShape, focus, 'border-2 border-ink text-ink hover:bg-ink hover:text-surface'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'self-start py-1 px-2.5 bg-ink text-header-ink'),
  eyebrowLight: clsx(eyebrowBase, 'self-start py-1 px-2.5 bg-ink text-header-ink'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCentre: clsx('flex flex-col gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-3'),
  heading: clsx(headingBase, 'text-[36px] leading-[1.05] min-[900px]:text-[52px]'),
  hero: clsx(pegboard),
  heroAccent: clsx('block text-accent'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 my-10 p-6 rounded-card bg-surface [order:2] [box-shadow:0_10px_30px_var(--color-shade-50)] min-[900px]:[order:0] min-[900px]:p-10'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-14 pt-10 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:min-h-[600px] min-[900px]:pt-0'),
  heroLead: clsx('m-0 max-w-[40ch] text-ink-soft text-[17px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx('relative box-border aspect-[3/2] overflow-hidden rounded-card [background:var(--picture)] border-[6px] border-steel [box-shadow:0_14px_30px_var(--color-shade-50)]'),
  heroTitle: clsx(headingBase, 'max-w-[13ch] text-[46px] leading-[1] min-[900px]:text-[72px]'),
  menu: clsx('p-0 m-0 grid list-none gap-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-8'),
  menuBody: clsx('m-0 max-w-[32ch] px-5 text-muted text-[15px] leading-[1.6]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu relative flex h-full flex-col gap-y-2 pt-10 pb-7 rounded-card bg-surface text-ink no-underline border-l-[6px] border-l-accent [box-shadow:0_1px_0_var(--color-line)] hover:bg-soft', punched, focus),
  menuMore: clsx('mt-2 px-5 inline-flex items-center gap-x-2 text-accent text-[13px] font-extrabold tracking-[0.14em] uppercase underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative block w-full aspect-[4/3] overflow-hidden mb-2 [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'px-5 pt-1 text-[30px] leading-[1]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[13px] font-extrabold tracking-[0.14em] uppercase no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border-t-[6px] border-t-ink'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[20px] leading-[1.1]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-accent text-accent-ink text-center min-[900px]:py-20 [&_a]:bg-ink'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[36px] leading-[1.05] min-[900px]:text-[52px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/tile:scale-[1.05] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[4/3] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative py-2 px-4 bg-ink text-header-ink font-heading text-[20px] uppercase leading-[1.1] tracking-[0.04em] wrap-anywhere border-l-[6px] border-l-accent min-[900px]:text-[24px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] min-[900px]:gap-6'),
}
