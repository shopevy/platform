import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1240px)] mx-auto px-4 min-[900px]:px-8')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On the harbour blue the blue ring is too faint (WCAG 1.4.11), so those buttons ring in sand.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-harbor-ink)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-semibold no-underline')
const eyebrowBase = clsx('m-0 text-[13px] font-semibold tracking-[0.08em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')
const gridBase = clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8')

export const home = {
  accent: clsx('text-accent'),
  actions: clsx('pt-2 flex flex-wrap items-center gap-x-5 gap-y-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:2]'),
  banner: clsx('relative grid overflow-hidden rounded-card bg-harbor text-harbor-ink min-[900px]:block min-[900px]:min-h-[520px]'),
  bannerBody: clsx('m-0 max-w-[38ch] text-harbor-muted text-[16px] leading-[1.65]'),
  bannerCard: clsx(
    'relative p-7 flex flex-col items-start gap-y-4 bg-harbor',
    'min-[900px]:absolute min-[900px]:top-1/2 min-[900px]:inset-s-10 min-[900px]:-translate-y-1/2 min-[900px]:w-[min(440px,42%)] min-[900px]:box-border min-[900px]:p-10 min-[900px]:rounded-card',
  ),
  bannerPicture: clsx('relative min-h-64 [background:var(--picture)] min-[900px]:absolute min-[900px]:inset-0'),
  bannerTitle: clsx(headingBase, 'text-harbor-ink text-[30px] leading-[1.1] min-[900px]:text-[40px]'),
  button: clsx(buttonShape, focus, 'bg-accent text-accent-ink hover:bg-ink'),
  buttonLight: clsx(buttonShape, focusOnDark, 'mt-1 bg-harbor-ink text-harbor hover:bg-surface'),
  cardImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_700ms_ease] group-hover/coll:scale-[1.04] motion-reduce:[transition:none]'),
  cardItem: clsx('min-w-0 h-64 min-[900px]:h-[400px] [&:nth-child(3):last-child]:min-[900px]:col-span-2'),
  cardLabel: clsx('absolute inset-s-4 bottom-4 inline-flex max-w-[calc(100%_-_32px)] box-border min-h-11 items-center gap-x-2 py-1 px-5 rounded-full bg-surface text-ink text-[16px] font-semibold wrap-anywhere min-[900px]:inset-s-6 min-[900px]:bottom-6'),
  cardLink: clsx('group/coll relative block h-full overflow-hidden rounded-card [background:var(--picture)] no-underline', focus),
  cards: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(2,minmax(0,1fr))] min-[900px]:gap-6'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  eyebrowLight: clsx(eyebrowBase, 'text-harbor-muted'),
  gridFour: clsx(gridBase, 'min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-10'),
  gridThree: clsx(gridBase, 'min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-x-7 min-[900px]:gap-y-12'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-2'),
  heading: clsx(headingBase, 'text-[30px] leading-[1.1] min-[900px]:text-[42px]'),
  hero: clsx(sectionBase, 'pt-6 grid items-center gap-y-8 gap-x-12 min-[900px]:pt-10 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]'),
  heroCopy: clsx('flex flex-col items-start gap-y-5 [order:2] min-[900px]:[order:0]'),
  heroPicture: clsx('relative w-full aspect-[4/3] overflow-hidden rounded-[28px] [background:var(--picture)] min-[900px]:aspect-[5/4]'),
  heroTitle: clsx(headingBase, 'text-[40px] leading-[1.04] min-[900px]:text-[60px]'),
  journey: clsx('min-w-0 flex flex-col items-start gap-y-3'),
  journeyBody: clsx('m-0 max-w-[36ch] text-muted text-[15px] leading-[1.6]'),
  journeyPicture: clsx('relative w-full aspect-[3/2] overflow-hidden rounded-card [background:var(--picture-alt)]'),
  journeyTitle: clsx(headingBase, 'pt-2 text-[22px] leading-[1.2]'),
  journeys: clsx('p-0 m-0 grid list-none gap-y-10 gap-x-6 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))]'),
  lead: clsx('m-0 max-w-[40ch] text-ink-soft text-[17px] leading-[1.65]'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-accent text-[15px] font-semibold no-underline hover:underline underline-offset-[6px]', focus),
  pill: clsx('m-0 py-1.5 px-4 rounded-full bg-sand text-sand-ink text-[13px] font-semibold'),
  promise: clsx('p-5 flex items-start gap-x-4 rounded-card bg-surface [box-shadow:0_10px_30px_var(--color-tone-1f2a33-14)]'),
  promiseBody: clsx('block text-muted text-[15px]'),
  promiseCopy: clsx('flex flex-col gap-y-1'),
  promiseNumber: clsx('inline-flex w-10 h-10 shrink-0 items-center justify-center rounded-full bg-tint text-accent font-heading text-[17px] font-bold'),
  promiseTitle: clsx('block font-heading text-[18px] font-bold'),
  promises: clsx('p-0 m-0 grid list-none gap-4 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))] min-[900px]:gap-6'),
  quiet: clsx('inline-flex min-h-12 items-center text-ink text-[15px] font-semibold underline underline-offset-[6px] decoration-1 hover:text-accent', focus),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-sand text-ink text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-ink-soft text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[30px] leading-[1.1] min-[900px]:text-[42px]'),
}
