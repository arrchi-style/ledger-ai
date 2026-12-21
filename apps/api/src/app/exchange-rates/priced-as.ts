/**
 * NBU publishes no crypto rates. Dollar stablecoins are valued as 1 USD: the market price
 * stays within a fraction of a percent of that, far below what matters for a spending summary.
 */
const PRICED_AS: Readonly<Record<string, string>> = {
  USDT: 'USD',
  USDC: 'USD',
};

/** The NBU currency an amount in `currency` is priced in: USDT → USD, IDR → IDR. */
export function pricedAs(currency: string): string {
  return PRICED_AS[currency] ?? currency;
}

/** Every code priced as `currency`, itself first: USD → USD, USDT, USDC. */
export function codesPricedAs(currency: string): string[] {
  return [
    currency,
    ...Object.keys(PRICED_AS).filter((code) => PRICED_AS[code] === currency),
  ];
}
