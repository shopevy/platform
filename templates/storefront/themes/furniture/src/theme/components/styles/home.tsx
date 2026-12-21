import { clsx } from 'clsx'

// The home styles' Tailwind classes, by the names the theme's markup uses (storefront ARCHITECTURE §3.4 "Classes").
const sectionBase = clsx('box-border w-[min(100%,1320px)] mx-auto px-4 min-[900px]:px-10')
const focus = clsx('focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[3px]')
// On walnut the blue ring is too faint (WCAG 1.4.11), so those controls ring in cream.
const focusOnDark = clsx('focus-visible:[outline:2px_solid_var(--color-walnut-ink)] focus-visible:outline-offset-[3px]')
const buttonShape = clsx('py-0 px-6 inline-flex min-h-12 items-center justify-center gap-x-2 rounded-button text-[15px] font-medium no-underline')
const eyebrowBase = clsx('m-0 text-[12px] font-semibold tracking-[0.18em] uppercase')
const headingBase = clsx('m-0 font-heading font-[var(--heading-weight)] tracking-[var(--heading-spacing)] [text-wrap:balance]')

export const home = {
  actions: clsx('pt-2 flex flex-wrap items-center gap-x-5 gap-y-3'),
  arrow: clsx('w-4 h-4 shrink-0 [fill:none] [stroke:currentcolor] [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8]'),
  banner: clsx('grid overflow-hidden rounded-card bg-walnut text-walnut-ink min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]'),
  bannerBody: clsx('m-0 max-w-[38ch] text-walnut-muted text-[16px] leading-[1.7]'),
  bannerCopy: clsx('p-8 flex flex-col items-start justify-center gap-y-4 min-[900px]:p-14'),
  bannerPicture: clsx('relative min-h-64 [background:var(--picture)] min-[900px]:min-h-[460px]'),
  bannerTitle: clsx(headingBase, 'text-[30px] leading-[1.15] min-[900px]:text-[40px]'),
  button: clsx(buttonShape, focus, 'mt-2 bg-walnut text-walnut-ink hover:bg-accent'),
  buttonLight: clsx(buttonShape, focusOnDark, 'bg-walnut-ink text-walnut hover:bg-surface'),
  cell: clsx('min-w-0'),
  cover: clsx('absolute inset-0 block w-full h-full object-cover'),
  eyebrow: clsx(eyebrowBase, 'text-accent'),
  eyebrowLight: clsx(eyebrowBase, 'text-walnut-muted'),
  grid: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-9 min-[900px]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:gap-x-6 min-[900px]:gap-y-12'),
  head: clsx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3'),
  headCopy: clsx('flex flex-col gap-y-2'),
  heading: clsx(headingBase, 'text-[30px] leading-[1.15] min-[900px]:text-[40px]'),
  hero: clsx('relative'),
  heroCard: clsx(
    'relative z-1 -mt-16 mx-4 p-6 flex flex-col items-start gap-y-4 rounded-card bg-walnut text-walnut-ink',
    'min-[900px]:absolute min-[900px]:mt-0 min-[900px]:mx-0 min-[900px]:bottom-12 min-[900px]:inset-s-[max(40px,calc((100%_-_1320px)/2_+_40px))] min-[900px]:w-[min(460px,40%)] min-[900px]:box-border min-[900px]:p-10',
  ),
  heroLead: clsx('m-0 max-w-[40ch] text-walnut-muted text-[16px] leading-[1.65]'),
  heroPicture: clsx('relative w-full h-[56vh] min-h-80 max-h-[540px] overflow-hidden [background:var(--picture)] min-[900px]:h-[min(80vh,760px)] min-[900px]:min-h-[540px] min-[900px]:max-h-none'),
  heroTitle: clsx(headingBase, 'text-[34px] leading-[1.1] min-[900px]:text-[48px]'),
  linkLight: clsx('inline-flex min-h-12 items-center text-walnut-ink text-[15px] font-medium underline underline-offset-[6px] hover:text-walnut-muted', focusOnDark),
  lookCaption: clsx('m-0 pt-3 text-muted text-[14px] italic font-heading'),
  lookItem: clsx('m-0 min-w-0'),
  lookMain: clsx('m-0 min-w-0'),
  lookMainPicture: clsx('relative w-full aspect-[2/3] overflow-hidden rounded-card [background:var(--picture)] min-[900px]:aspect-[4/5]'),
  lookNote: clsx('p-7 flex flex-col items-start gap-y-4 rounded-card bg-soft'),
  lookNoteBody: clsx('m-0 max-w-[40ch] text-ink-soft font-heading text-[19px] leading-[1.6]'),
  lookPicture: clsx('relative w-full aspect-[3/2] overflow-hidden rounded-card [background:var(--picture-alt)]'),
  lookSide: clsx('flex min-w-0 flex-col gap-6'),
  lookbook: clsx('grid gap-6 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:gap-8 min-[900px]:items-start'),
  more: clsx('inline-flex min-h-11 items-center gap-x-2 text-ink text-[14px] font-medium underline underline-offset-[6px] hover:text-accent', focus),
  promise: clsx('py-6 flex flex-col gap-y-1 border-t-2 border-walnut'),
  promiseBody: clsx('m-0 text-muted text-[15px]'),
  promiseTitle: clsx(headingBase, 'text-[20px] leading-[1.25]'),
  promises: clsx('p-0 m-0 grid list-none gap-x-8 min-[900px]:grid-cols-[repeat(3,minmax(0,1fr))]'),
  room: clsx('min-w-0'),
  roomImage: clsx('absolute inset-0 block w-full h-full object-cover [transition:transform_700ms_ease] group-hover/room:scale-[1.04] motion-reduce:[transition:none]'),
  roomLink: clsx('group/room flex flex-col gap-y-3 text-ink no-underline', focus),
  roomName: clsx('inline-flex items-center gap-x-2 font-heading text-[19px] leading-[1.25] wrap-anywhere group-hover/room:text-accent min-[900px]:text-[22px]'),
  roomPicture: clsx('relative block w-full aspect-[5/4] overflow-hidden rounded-card [background:var(--picture-alt)]'),
  rooms: clsx('p-0 m-0 grid list-none grid-cols-[repeat(2,minmax(0,1fr))] gap-x-4 gap-y-8 min-[900px]:grid-cols-[repeat(auto-fit,minmax(240px,1fr))] min-[900px]:gap-x-6'),
  section: clsx(sectionBase, 'pt-16 flex flex-col gap-y-8 min-[900px]:pt-24 min-[900px]:gap-y-10'),
  signup: clsx('py-14 px-6 flex flex-col items-center gap-y-4 rounded-card bg-soft text-center min-[900px]:py-20'),
  signupBody: clsx('m-0 max-w-[50ch] text-ink-soft text-[16px] leading-[1.65]'),
  signupTitle: clsx(headingBase, 'text-[30px] leading-[1.15] min-[900px]:text-[40px]'),
}
