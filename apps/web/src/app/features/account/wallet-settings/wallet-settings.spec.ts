import { TestBed } from '@angular/core/testing';
import type { Wallet } from '@ledger-ai/shared/models';
import { of } from 'rxjs';
import { WalletsApi } from '../../../core/data/wallets-api';
import { WalletSettings } from './wallet-settings';

class FakeWalletsApi {
  wallets: Wallet[] = [
    { id: 'b', source: 'monobank', currency: 'UAH', name: 'Mono Black' },
    { id: 'c', source: 'cash', currency: null, name: 'Cash' },
  ];
  list() {
    return of([...this.wallets]);
  }
  rename(id: string, name: string) {
    this.wallets = this.wallets.map((x) => (x.id === id ? { ...x, name } : x));
    return of(this.wallets.find((x) => x.id === id));
  }
  remove(id: string) {
    this.wallets = this.wallets.filter((x) => x.id !== id);
    return of(undefined);
  }
}

describe('WalletSettings', () => {
  let api: FakeWalletsApi;
  let el: HTMLElement;
  const settle = () => fixture.whenStable();
  let fixture: ReturnType<typeof TestBed.createComponent<WalletSettings>>;
  const button = (label: string) =>
    [...el.querySelectorAll('button')].find(
      (b) =>
        b.getAttribute('aria-label') === label ||
        b.textContent?.trim() === label,
    ) as HTMLButtonElement;

  beforeEach(async () => {
    api = new FakeWalletsApi();
    TestBed.configureTestingModule({
      providers: [{ provide: WalletsApi, useValue: api }],
    });
    fixture = TestBed.createComponent(WalletSettings);
    el = fixture.nativeElement;
    await settle();
  });

  it('lists the wallets with their bank and currency', () => {
    const rows = [...el.querySelectorAll('li .name')].map((name) =>
      [...name.children].map((c) => c.textContent?.trim()),
    );
    expect(rows).toEqual([
      ['Mono Black', 'Monobank · UAH'],
      ['Cash', 'Cash'],
    ]);
  });

  it('renames a wallet', async () => {
    button('Rename Mono Black').click();
    await settle();
    const input = el.querySelector('input') as HTMLInputElement;
    input.value = 'Black';
    input.dispatchEvent(new Event('input'));
    button('Save').click();
    await settle();
    expect(api.wallets[0].name).toBe('Black');
    expect(el.textContent).toContain('Black');
    expect(el.querySelector('input')).toBeNull();
  });

  it('deletes a wallet only after asking', async () => {
    button('Delete Cash').click();
    await settle();
    expect(api.wallets).toHaveLength(2);
    button('Yes, delete').click();
    await settle();
    expect(api.wallets.map((w) => w.id)).toEqual(['b']);
    expect(el.querySelectorAll('li')).toHaveLength(1);
  });
});
