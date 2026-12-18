/** One page of a list endpoint. Shared: the API returns it, the web client reads it. */
export interface Paginated<T> {
  readonly items: T[];
  /** All matching rows, not just this page. */
  readonly total: number;
  /** 1-based. */
  readonly page: number;
  readonly limit: number;
}
