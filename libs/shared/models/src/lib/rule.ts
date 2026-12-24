import type { CategoryId } from './category';

/**
 * "Every transaction with this exact description gets this category and/or is an own transfer."
 * Applied to the user's existing rows when saved and to every later import. Exact match keeps
 * it predictable: a rule never catches a row the user did not mean.
 */
export interface TransactionRule {
  readonly id: string;
  readonly description: string;
  /** Null: the rule leaves the category alone. */
  readonly category: CategoryId | null;
  /** Null: the rule leaves the own-transfer flag alone. */
  readonly isTransfer: boolean | null;
  readonly createdAt: string;
}

/** What a rule changes. At least one field is set. */
export interface RuleEffect {
  readonly category?: CategoryId;
  readonly isTransfer?: boolean;
}

export interface SaveRuleRequest extends RuleEffect {
  readonly description: string;
}

export interface SaveRuleResult {
  readonly rule: TransactionRule;
  /** Existing transactions the rule changed (including the one being edited). */
  readonly updated: number;
}

/** Most rules one batch may save: an "accept all" of AI suggestions is at most 50. */
export const MAX_RULES_PER_BATCH = 100;

/** Several rules in one request ("accept all" AI suggestions). */
export interface SaveRulesRequest {
  readonly rules: readonly SaveRuleRequest[];
}

export interface SaveRulesResult {
  readonly rules: readonly TransactionRule[];
  /** Existing transactions the rules changed, all together. */
  readonly updated: number;
}

/**
 * Applies the rule with this description, if any, to an imported row. Pure: used by the API.
 * A returned payment keeps its flag: it nets to zero, so a "spending" rule for the shop must not
 * count it (once as spending and again as income). The category still follows the rule.
 */
export function applyRules<
  T extends {
    description: string;
    category: CategoryId;
    isTransfer: boolean;
    returned?: boolean;
  },
>(row: T, rules: ReadonlyMap<string, TransactionRule>): T {
  const rule = rules.get(row.description);
  if (!rule) return row;
  return {
    ...row,
    category: rule.category ?? row.category,
    isTransfer: row.returned
      ? row.isTransfer
      : (rule.isTransfer ?? row.isTransfer),
  };
}
