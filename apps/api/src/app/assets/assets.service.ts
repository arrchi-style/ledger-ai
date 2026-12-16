import { Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Asset } from './entities/asset.entity';
import { CreateAssetDto } from './dto/create-asset.dto';
import { UpdateAssetDto } from './dto/update-asset.dto';
import { ListAssetsQuery } from './dto/list-assets.query';

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

/**
 * Business logic. In-memory for now; after the PostgreSQL topic
 * the Map is replaced by a repository (Prisma/TypeORM). The controller stays the same.
 * Default scope = singleton: one instance per app, so the Map lives while the process lives.
 */
@Injectable()
export class AssetsService {
  private readonly assets = new Map<string, Asset>();

  create(dto: CreateAssetDto): Asset {
    const asset: Asset = { id: randomUUID(), createdAt: new Date(), ...dto };
    this.assets.set(asset.id, asset);
    return asset;
  }

  findAll({ page, limit, type }: ListAssetsQuery): Paginated<Asset> {
    const filtered = [...this.assets.values()]
      .filter((a) => !type || a.type === type)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const start = (page - 1) * limit;
    return { items: filtered.slice(start, start + limit), total: filtered.length, page, limit };
  }

  findOne(id: string): Asset {
    const asset = this.assets.get(id);
    if (!asset) throw new NotFoundException(`Asset ${id} not found`); // → 404
    return asset;
  }

  update(id: string, dto: UpdateAssetDto): Asset {
    const current = this.findOne(id);
    const updated: Asset = {
      ...current,
      ...dto,
      // PATCH on a nested object: merge, do not replace the whole address
      address: dto.address ? { ...current.address, ...dto.address } : current.address,
    };
    this.assets.set(id, updated);
    return updated;
  }

  remove(id: string): void {
    this.findOne(id);
    this.assets.delete(id);
  }
}
