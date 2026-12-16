export const ASSET_TYPES = ['office', 'retail', 'residential', 'industrial'] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export interface Address {
  city: string;
  street: string;
  zip?: string;
}

/** Domain model. Later it becomes a DB entity (Prisma/TypeORM). */
export interface Asset {
  id: string;
  name: string;
  type: AssetType;
  address: Address;
  areaSqm: number;
  purchasePrice: number;
  createdAt: Date;
}
