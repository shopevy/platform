import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On forest green the blue ring is too faint (WCAG 1.4.11), so those controls ring in linen.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-bg)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-bold no-underline')
const eyebrowBase = clsx('m-0 text-[12px] font-extrabold tracking-[0.16em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2.2]'),
  banner: clsx('grid overflow-hidden rounded-card bg-accent text-accent-ink min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]'),
  bannerBody: clsx('m-0 max-w-[38ch] text-footer-muted text-[16px] leading-[1.65]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 [order:2] min-[900px]:p-12 min-[900px]:[order:0]'),
  bannerPicture: clsx('relative min-h-60 [background:var(--picture)] min-[900px]:min-h-[420px]'),
  bannerTitle: clsx(headingBase, 'text-[28px] leading-[1.2] min-[900px]:text-[38px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonLight: clsx(buttonShape, focusOnDark, 'bg-bg text-accent hover:bg-moss'),
  buttonOutline: clsx(buttonShape, focus, 'border-2 border-accent text-accent hover:bg-accent hover:text-accent-ink'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-terra'),
  eyebrowLight: clsx(eyebrowBase, 'text-moss'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-2'),
  heading: clsx(headingBase, 'text-[28px] leading-[1.2] min-[900px]:text-[38px]'),
  hero: clsx('grid min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[900px]:min-h-[560px]'),
  heroCopy: clsx('box-border px-4 py-10 flex flex-col items-start justify-center gap-y-5 [order:2] min-[900px]:[order:0] min-[900px]:py-16 min-[900px]:pe-14 min-[900px]:ps-[max(40px,calc((100vw_-_1320px)/2_+_40px))]'),
  heroPicture: clsx('relative min-h-72 [background:var(--picture)] min-[900px]:min-h-0'),
  heroTitle: clsx(headingBase, 'text-[38px] leading-[1.12] min-[900px]:text-[54px]'),
  lead: clsx('m-0 max-w-[40ch] text-ink-soft text-[17px] leading-[1.65]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[15px] font-bold no-underline hover:underline underline-offset-[6px]', focus),
  promise: clsx('p-6 flex flex-col gap-y-1 rounded-card bg-surface border-s-[6px] border-s-accent'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[19px] leading-[1.3]'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-moss text-moss-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[28px] leading-[1.2] min-[900px]:text-[38px]'),
  step: clsx('min-w-0 flex flex-col gap-y-2'),
  stepBody: clsx('m-0 max-w-[34ch] text-muted text-[15px] leading-[1.6]'),
  stepNumber: clsx('absolute top-3 inset-s-3 inline-flex w-10 h-10 items-center justify-center rounded-full bg-bg text-accent font-heading text-[18px] font-black'),
  stepPicture: clsx('relative w-full aspect-[5/4] overflow-hidden rounded-card [background:var(--picture-alt)]'),
  stepTitle: clsx(headingBase, 'pt-2 text-[21px] leading-[1.25]'),
  steps: clsx('p-0 m-0 grid list-none gap-y-10 gap-x-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))]'),
  tag: clsx('m-0 py-2 px-4 border-2 border-dashed border-terra rounded-[6px] text-terra text-[13px] font-extrabold tracking-[0.12em] uppercase'),
  tile: clsx('min-w-0'),
  tileImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_700ms_ease] group-hover/tile:scale-[1.05] motion-reduce:[transition:none]'),
  tileLink: clsx('group/tile relative flex aspect-[1/1] items-end overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  tileName: clsx('relative m-3 py-2 px-4 rounded-button bg-moss text-moss-ink font-heading text-[16px] font-bold leading-[1.2] wrap-anywhere min-[900px]:m-4 min-[900px]:text-[18px]'),
  tiles: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-3 min-[900px]:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] min-[900px]:gap-6'),
}
