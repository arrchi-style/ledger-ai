import { NbuRateSource, RateSourceError } from './rate-source';

// The shape bank.gov.ua returns (checked 2026-12-19); public data, trimmed to a few entries.
const NBU_DAY = [
  {
    r030: 360,
    txt: 'Рупія',
    rate: 0.0024885,
    cc: 'IDR',
    exchangedate: '14.11.2026',
    special: null,
  },
  {
    r030: 840,
    txt: 'Долар США',
    rate: 45.3849,
    cc: 'USD',
    exchangedate: '14.11.2026',
    special: 'N',
  },
  {
    r030: 978,
    txt: 'Євро',
    rate: 50.3379,
    cc: 'EUR',
    exchangedate: '14.11.2026',
    special: null,
  },
];

function stubFetch(response: Response | Error) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
}

describe('NbuRateSource', () => {
  const source = new NbuRateSource();

  afterEach(() => vi.restoreAllMocks());

  it('asks for one day and reads every currency', async () => {
    const fetch = stubFetch(Response.json(NBU_DAY));
    const rates = await source.fetchDay('2026-11-14');
    expect(fetch.mock.calls[0][0]).toBe(
      'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?date=20261114&json',
    );
    expect(Object.fromEntries(rates)).toEqual({
      IDR: '0.0024885',
      USD: '45.3849',
      EUR: '50.3379',
    });
  });

  it('returns an empty map for a day not published yet', async () => {
    stubFetch(Response.json([]));
    expect((await source.fetchDay('2030-12-31')).size).toBe(0);
  });

  it('skips entries for another day or with a broken rate', async () => {
    stubFetch(
      Response.json([
        { ...NBU_DAY[1], exchangedate: '13.11.2026' },
        { ...NBU_DAY[2], rate: '50.33' },
        NBU_DAY[0],
      ]),
    );
    expect([...(await source.fetchDay('2026-11-14')).keys()]).toEqual(['IDR']);
  });

  it('fails with RateSourceError on an HTTP error, a network error or a strange body', async () => {
    stubFetch(new Response('oops', { status: 503 }));
    await expect(source.fetchDay('2026-11-14')).rejects.toThrow(
      RateSourceError,
    );

    vi.restoreAllMocks();
    stubFetch(new TypeError('fetch failed'));
    await expect(source.fetchDay('2026-11-14')).rejects.toThrow(
      RateSourceError,
    );

    vi.restoreAllMocks();
    stubFetch(Response.json({ error: 'no' }));
    await expect(source.fetchDay('2026-11-14')).rejects.toThrow(
      RateSourceError,
    );
  });

  describe('fetchRange', () => {
    // Range endpoint shape (checked 2026-12-19): `rate` is per `units`, `rate_per_unit` per 1.
    const entry = (
      cc: string,
      exchangedate: string,
      rate: number,
      units: number,
    ) => ({
      r030: 0,
      cc,
      txt: '',
      enname: '',
      exchangedate,
      calcdate: '',
      rate,
      units,
      rate_per_unit: rate / units,
      group: '1',
      special: null,
    });

    it('asks for the span and reads per-unit rates for every day', async () => {
      const fetch = stubFetch(
        Response.json([
          entry('USD', '05.12.2026', 45.3078, 1),
          entry('IDR', '05.12.2026', 2.4547, 1000),
          entry('USD', '06.12.2026', 45.3078, 1),
        ]),
      );
      const days = await source.fetchRange('2026-12-05', '2026-12-06');
      expect(fetch.mock.calls[0][0]).toBe(
        'https://bank.gov.ua/NBU_Exchange/exchange_site?start=20261205&end=20261206&sort=exchangedate&order=asc&json',
      );
      expect(Object.fromEntries(days.get('2026-12-05') ?? [])).toEqual({
        USD: '45.3078',
        IDR: '0.0024547', // not 2.4547: that is per 1000 rupiah
      });
      expect(Object.fromEntries(days.get('2026-12-06') ?? [])).toEqual({
        USD: '45.3078',
      });
    });

    it('skips entries outside the span, with broken numbers, or whose two rates disagree', async () => {
      stubFetch(
        Response.json([
          entry('USD', '04.12.2026', 45, 1),
          { ...entry('EUR', '05.12.2026', 50, 1), rate_per_unit: '50' },
          {
            ...entry('IDR', '05.12.2026', 2.4547, 1000),
            rate_per_unit: 2.4547,
          },
          { ...entry('VND', '05.12.2026', 1.7376, 1000), units: undefined },
          entry('HUF', '05.12.2026', 13.3233, 100),
        ]),
      );
      const days = await source.fetchRange('2026-12-05', '2026-12-05');
      expect([...days.keys()]).toEqual(['2026-12-05']);
      expect(Object.fromEntries(days.get('2026-12-05') ?? [])).toEqual({
        HUF: '0.133233',
      });
    });

    it('fails with RateSourceError when NBU fails', async () => {
      stubFetch(new Response('oops', { status: 500 }));
      await expect(
        source.fetchRange('2026-12-01', '2026-12-31'),
      ).rejects.toThrow(RateSourceError);
    });
  });
});
