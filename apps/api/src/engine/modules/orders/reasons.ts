// Why a return is asked for (migration 0072): the store's Start return and a shopper's request (checkout) take the same list.
export const returnReasons = ['doesnt_fit', 'changed_mind', 'damaged', 'wrong_item', 'not_as_described'] as const
export type ReturnReason = (typeof returnReasons)[number]
