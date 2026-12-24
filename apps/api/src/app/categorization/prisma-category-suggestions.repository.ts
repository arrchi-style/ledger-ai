import {
  isSuggestibleCategory,
  type CategorySuggestion,
} from '@ledger-ai/shared/models';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CategorySuggestionsRepository,
  type SuggestionAnswer,
} from './category-suggestions.repository';

@Injectable()
export class PrismaCategorySuggestionsRepository extends CategorySuggestionsRepository {
  constructor(private readonly prisma: PrismaService) {
    super();
  }

  async known(
    userId: string,
    descriptions: readonly string[],
  ): Promise<Set<string>> {
    if (descriptions.length === 0) return new Set();
    const rows = await this.prisma.categorySuggestion.findMany({
      where: { userId, description: { in: [...descriptions] } },
      select: { description: true },
    });
    return new Set(rows.map((r) => r.description));
  }

  async shown(
    userId: string,
    descriptions: readonly string[],
  ): Promise<CategorySuggestion[]> {
    if (descriptions.length === 0) return [];
    const rows = await this.prisma.categorySuggestion.findMany({
      where: {
        userId,
        description: { in: [...descriptions] },
        category: { not: null },
        dismissedAt: null,
      },
      select: { description: true, category: true },
    });
    return rows.flatMap(({ description, category }) =>
      category && isSuggestibleCategory(category)
        ? [{ description, category }]
        : [],
    );
  }

  async save(
    userId: string,
    answers: readonly SuggestionAnswer[],
  ): Promise<void> {
    if (answers.length === 0) return;
    // skipDuplicates: two requests answering the same name at once both succeed, the first wins.
    await this.prisma.categorySuggestion.createMany({
      data: answers.map(({ description, category }) => ({
        userId,
        description,
        category,
      })),
      skipDuplicates: true,
    });
  }

  async dismiss(userId: string, description: string): Promise<void> {
    await this.prisma.categorySuggestion.updateMany({
      where: { userId, description, dismissedAt: null },
      data: { dismissedAt: new Date() },
    });
  }
}
