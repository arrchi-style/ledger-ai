import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DayRates, ExchangeRatesRepository } from './exchange-rates.repository';
import type { IsoDate } from './uah';

/** "2026-11-14" ↔ a DATE column. Prisma maps DATE to a Date at UTC midnight. */
const toDate = (day: IsoDate) => new Date(`${day}T00:00:00.000Z`);
const toDay = (date: Date): IsoDate => date.toISOString().slice(0, 10);
const ROWS_PER_STATEMENT = 5_000;

@Injectable()
export class PrismaExchangeRatesRepository extends ExchangeRatesRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async findDays(days: readonly IsoDate[]) {
    const found = new Map<IsoDate, Map<string, string>>();
    if (days.length === 0) return found;
    const rows = await this.prisma.exchangeRate.findMany({
      where: { date: { in: days.map(toDate) } },
    });
    for (const row of rows) {
      const day = toDay(row.date);
      if (!found.has(day)) found.set(day, new Map());
      // toFixed(): plain notation; toString() would give "2.5e-7" for a tiny rate.
      found.get(day)?.set(row.currency, row.rate.toFixed());
    }
    return found;
  }

  async saveDays(days: ReadonlyMap<IsoDate, DayRates>) {
    // Whole days per statement, so a day is stored whole or not at all; skipDuplicates makes a
    // concurrent save a no-op. Batches keep a statement far below Postgres's 65 535 parameters:
    // a year of all currencies is ~16 000 rows × 3 values.
    let batch: { date: Date; currency: string; rate: string }[] = [];
    const flush = async () => {
      if (batch.length > 0)
        await this.prisma.exchangeRate.createMany({
          data: batch,
          skipDuplicates: true,
        });
      batch = [];
    };
    for (const [day, rates] of days) {
      for (const [currency, rate] of rates)
        batch.push({ date: toDate(day), currency, rate });
      if (batch.length >= ROWS_PER_STATEMENT) await flush();
    }
    await flush();
  }
}
