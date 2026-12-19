import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { DayRates, ExchangeRatesRepository } from './exchange-rates.repository';
import type { IsoDate } from './uah';

/** "2026-11-14" ↔ a DATE column. Prisma maps DATE to a Date at UTC midnight. */
const toDate = (day: IsoDate) => new Date(`${day}T00:00:00.000Z`);
const toDay = (date: Date): IsoDate => date.toISOString().slice(0, 10);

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

  async saveDay(day: IsoDate, rates: DayRates) {
    // One statement, so the day lands whole; skipDuplicates makes a concurrent save a no-op.
    await this.prisma.exchangeRate.createMany({
      data: [...rates].map(([currency, rate]) => ({
        date: toDate(day),
        currency,
        rate,
      })),
      skipDuplicates: true,
    });
  }
}
