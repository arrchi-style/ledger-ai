import { categoryFor } from './mcc-category';

describe('categoryFor', () => {
  it.each([
    [5411, 'groceries'],
    [5814, 'restaurants'],
    [4121, 'transport'],
    [4814, 'utilities'],
    [4899, 'subscriptions'], // streaming
    [5912, 'health'],
    [7011, 'travel'], // hotels; Airbnb
    [4722, 'travel'], // Booking.com, Agoda: travel agencies
    [6513, 'housing'], // rent
    [3058, 'travel'], // a specific airline code
    [3640, 'travel'], // a specific hotel chain code
    [5999, 'shopping'],
    [5262, 'shopping'], // marketplace
    [7997, 'sport'],
    [7941, 'sport'],
    [7298, 'beauty'],
    [7230, 'beauty'],
    [6011, 'atm'], // ATM withdrawal: spending, not a transfer
    [6010, 'atm'],
    [8398, 'other'], // charity: no category of its own
    [1234, 'other'],
  ] as const)('MCC %i → %s', (mcc, category) => {
    expect(categoryFor(mcc, -10_000)).toBe(category);
  });

  it('treats money in as income', () => {
    expect(categoryFor(5411, 10_000)).toBe('income');
  });

  it('marks card-to-card transfers in both directions', () => {
    expect(categoryFor(4829, -10_000)).toBe('transfers');
    expect(categoryFor(4829, 10_000)).toBe('transfers');
  });

  it('falls back to other without an MCC', () => {
    expect(categoryFor(null, -10_000)).toBe('other');
  });
});
