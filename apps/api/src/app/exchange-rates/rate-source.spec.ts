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
});
