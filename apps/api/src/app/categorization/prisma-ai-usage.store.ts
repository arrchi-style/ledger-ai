import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  type AiUsageDay,
  type AiUsageEntry,
  AiUsageStore,
  utcDay,
} from './ai-usage.store';

@Injectable()
export class PrismaAiUsageStore extends AiUsageStore {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async record(entry: AiUsageEntry, now = new Date()): Promise<void> {
    const day = utcDay(now);
    const failures = entry.ok ? 0 : 1;
    const promptTokens = entry.usage?.promptTokens ?? 0;
    const outputTokens = entry.usage?.outputTokens ?? 0;
    // One statement: two instances recording at once both add their numbers (no read-then-write).
    await this.prisma.$executeRaw`
      INSERT INTO ai_usage (day, provider, model, requests, failures, prompt_tokens, output_tokens)
      VALUES (${day}::date, ${entry.provider}, ${entry.model}, 1, ${failures}, ${promptTokens}, ${outputTokens})
      ON CONFLICT (day, provider, model) DO UPDATE SET
        requests = ai_usage.requests + 1,
        failures = ai_usage.failures + EXCLUDED.failures,
        prompt_tokens = ai_usage.prompt_tokens + EXCLUDED.prompt_tokens,
        output_tokens = ai_usage.output_tokens + EXCLUDED.output_tokens`;
  }

  async since(day: string): Promise<AiUsageDay[]> {
    const rows = await this.prisma.aiUsage.findMany({
      where: { day: { gte: new Date(`${day}T00:00:00.000Z`) } },
      orderBy: [{ day: 'desc' }, { provider: 'asc' }, { model: 'asc' }],
    });
    return rows.map((row) => ({
      day: utcDay(row.day),
      provider: row.provider,
      model: row.model,
      requests: row.requests,
      failures: row.failures,
      promptTokens: row.promptTokens,
      outputTokens: row.outputTokens,
    }));
  }
}
