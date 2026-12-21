import { clsx } from 'clsx'

// A policy's text as the policy page draws it from content (storefront ARCHITECTURE §3.4 "Classes").
export const policy = {
  article: clsx('flex max-w-[72ch] flex-col gap-y-3 gap-x-3 text-ink-soft text-[16px] leading-[1.7] wrap-anywhere'),
  heading: clsx('mt-4 mx-0 mb-0 text-ink font-heading text-[20px] font-[var(--heading-weight)] [text-transform:var(--heading-case)]'),
  list: clsx('m-0 pl-5 flex flex-col gap-y-1.5 gap-x-1.5'),
  paragraph: clsx('m-0'),
}
