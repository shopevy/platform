import { clsx } from 'clsx'

const focus = 'focus-visible:[outline:2px_solid_var(--color-focus)] focus-visible:outline-offset-[2px]'

// A product's A+ modules as core's `ProductStory` draws them (#1351). A class styles only its own element and what is
// inside it (storefront ARCHITECTURE §3.4), so each kind's look hangs off the module's `data-kind`.
export const story = {
  root: clsx('py-8 px-0 flex flex-col gap-y-7 gap-x-7 min-[900px]:py-14 min-[900px]:gap-y-12 min-[900px]:gap-x-12'),
  module: clsx(
    'grid min-w-0 gap-y-4.5 gap-x-4.5',
    'data-[kind=imageText]:items-center data-[kind=brand]:items-center',
    'min-[900px]:data-[kind=imageText]:gap-x-10 min-[900px]:data-[kind=imageText]:grid-cols-[repeat(2,minmax(0,1fr))] min-[900px]:data-[kind=brand]:gap-x-10 min-[900px]:data-[kind=brand]:grid-cols-[repeat(2,minmax(0,1fr))]',
    'min-[900px]:data-[side=right]:[&>:first-child]:order-2',
    'data-[kind=features]:[&_li]:flex data-[kind=features]:[&_li]:flex-col data-[kind=features]:[&_li]:gap-y-1.5 data-[kind=features]:[&_li]:p-4.5 data-[kind=features]:[&_li]:rounded-card data-[kind=features]:[&_li]:bg-soft',
    'min-[900px]:data-[kind=features]:[&_ul]:grid-cols-[repeat(3,minmax(0,1fr))]',
    'data-[kind=box]:[&_li]:py-3 data-[kind=box]:[&_li]:border-b data-[kind=box]:[&_li]:border-b-line',
    'data-[kind=compare]:[&_li]:flex data-[kind=compare]:[&_li]:flex-col data-[kind=compare]:[&_li]:gap-y-2',
    'min-[900px]:data-[kind=gallery]:[&_ul]:grid-cols-[repeat(4,minmax(0,1fr))] min-[900px]:data-[kind=compare]:[&_ul]:grid-cols-[repeat(4,minmax(0,1fr))]',
    'data-[kind=specs]:[&_dl>div]:grid data-[kind=specs]:[&_dl>div]:grid-cols-[minmax(110px,40%)_1fr] data-[kind=specs]:[&_dl>div]:gap-y-1.5 data-[kind=specs]:[&_dl>div]:gap-x-3 data-[kind=specs]:[&_dl>div]:py-2.5 data-[kind=specs]:[&_dl>div]:border-b data-[kind=specs]:[&_dl>div]:border-b-line',
    'data-[kind=specs]:[&_dt]:text-muted data-[kind=specs]:[&_dt]:text-[14px] data-[kind=specs]:[&_dd]:m-0 data-[kind=specs]:[&_dd]:wrap-anywhere',
    'data-[kind=faq]:[&>div]:border-b data-[kind=faq]:[&>div]:border-b-line',
  ),
  heading: clsx('m-0 font-heading text-[24px] font-[var(--heading-weight)] tracking-[var(--heading-spacing)] leading-[1.2] wrap-anywhere [text-transform:var(--heading-case)] min-[900px]:text-[28px]'),
  text: clsx('flex min-w-0 flex-col gap-y-2.5 gap-x-2.5 text-ink-soft wrap-anywhere [&_p]:m-0 [&_p]:max-w-[60ch]'),
  picture: clsx('block w-full h-auto rounded-card object-cover [background:var(--picture-alt)]'),
  list: clsx('m-0 p-0 grid gap-y-4 gap-x-4 list-none'),
  grid: clsx('m-0 p-0 grid grid-cols-[repeat(2,minmax(0,1fr))] gap-y-4 gap-x-4 list-none'),
  item: clsx('[&_p]:m-0 [&_p]:max-w-[60ch]'),
  itemTitle: clsx('m-0 text-ink text-[16px] font-bold'),
  link: clsx('text-ink font-semibold underline', focus),
  table: clsx('m-0 grid'),
  question: clsx(
    'p-0 border-0 flex w-full min-h-11 items-center justify-between gap-y-3 gap-x-3 bg-transparent text-ink [font:inherit] font-semibold text-start cursor-pointer',
    "after:content-[''] after:w-2 after:h-2 after:flex-none after:border-r-2 after:border-b-2 after:border-current after:rotate-45 aria-expanded:after:-rotate-[135deg]",
    focus,
  ),
  answer: clsx('max-w-[60ch] pb-3.5 text-ink-soft wrap-anywhere [&[hidden]]:hidden'),
  video: clsx('block w-full max-h-[560px] rounded-card [background:var(--picture-alt)]'),
}
