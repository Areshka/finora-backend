/** An address without its query, which may quote what a person typed. */
export const withoutQuery = <T extends string | undefined>(url: T): T => url?.split('?')[0] as T
