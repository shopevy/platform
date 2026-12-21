import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On burgundy the blue ring is too faint (WCAG 1.4.11), so those controls ring in cream.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-bg)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-7 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-semibold no-underline')
const eyebrowBase = clsx('m-0 font-heading text-[15px] italic')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')
// Notebook paper: faint blue rules under the text.
const ruled = clsx('[background-image:repeating-linear-gradient(to_bottom,var(--color-surface)_0_27px,var(--color-rule)_27px_28px)]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2]'),
  banner: clsx('grid overflow-hidden rounded-card bg-accent text-accent-ink min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]'),
  bannerBody: clsx('m-0 max-w-[40ch] text-[16px] leading-[1.7]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-64 overflow-hidden [background:var(--picture)] min-[900px]:min-h-[420px]'),
  bannerTitle: clsx(headingBase, 'max-w-[18ch] text-[30px] leading-[1.15] min-[900px]:text-[42px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-pen'),
  buttonCaramel: clsx(buttonShape, focusOnDark, 'bg-surface text-accent hover:bg-soft'),
  buttonGhost: clsx(buttonShape, focus, 'border-[1.5px] border-pen text-pen hover:bg-pen hover:text-surface'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  eyebrowLight: clsx(eyebrowBase, 'text-accent'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-b-line pb-4'),
  headCopy: clsx('flex flex-col gap-y-1.5'),
  headCentre: clsx('flex flex-col items-center gap-y-1.5 text-center'),
  heading: clsx(headingBase, 'text-[30px] leading-[1.15] min-[900px]:text-[42px]'),
  hero: clsx('bg-soft'),
  heroAccent: clsx('block italic text-accent'),
  heroCopy: clsx('flex flex-col items-start justify-center gap-y-5 py-12 [order:2] min-[900px]:[order:0] min-[900px]:py-20'),
  heroInner: clsx(sectionBase, 'grid items-center gap-x-16 pt-10 min-[900px]:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] min-[900px]:min-h-[600px] min-[900px]:pt-0'),
  heroLead: clsx('m-0 max-w-[40ch] text-ink-soft text-[18px] leading-[1.65] wrap-anywhere'),
  heroPicture: clsx(
    'relative box-border w-[min(100%,440px)] justify-self-center aspect-[3/4] overflow-hidden rounded-e-[10px] [background:var(--picture)]',
    'border-[10px] border-s-[18px] border-accent [box-shadow:10px_12px_0_var(--color-pen)]',
  ),
  heroTitle: clsx(headingBase, 'max-w-[14ch] text-[40px] leading-[1.1] min-[900px]:text-[62px]'),
  menu: clsx('p-0 m-0 grid list-none gap-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-8'),
  menuBody: clsx('m-0 max-w-[32ch] text-pen font-heading text-[15px] italic leading-[28px]'),
  menuItem: clsx('min-w-0'),
  menuLink: clsx('group/menu relative flex h-full flex-col gap-y-1 p-4 ps-12 pb-7 rounded-card border border-line text-ink no-underline [box-shadow:0_2px_0_var(--color-line)] hover:border-pen before:absolute before:inset-y-0 before:inset-s-8 before:w-px before:bg-margin', ruled, focus),
  menuMore: clsx('mt-2 inline-flex items-center gap-x-2 text-accent text-[15px] font-semibold underline-offset-[5px] group-hover/menu:underline'),
  menuPicture: clsx('relative block w-full aspect-[4/3] overflow-hidden mb-3 [background:var(--picture-alt)]'),
  menuTitle: clsx(headingBase, 'text-[26px] leading-[1.2]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[15px] font-semibold no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border border-line'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[19px] leading-[1.3]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-pen text-footer-ink text-center min-[900px]:py-20 [&_a]:bg-surface [&_a]:text-pen'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[30px] leading-[1.15] min-[900px]:text-[42px]'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_600ms_ease] group-hover/tile:scale-[1.05] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[4/5] items-end justify-center overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative mb-5 py-2.5 px-5 border-[1.5px] border-ink bg-surface text-ink font-heading text-[18px] italic leading-[1.2] text-center wrap-anywhere [box-shadow:0_0_0_4px_var(--color-surface)] min-[900px]:mb-6 min-[900px]:text-[21px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] min-[900px]:gap-6'),
}
