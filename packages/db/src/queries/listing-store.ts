import { createHash } from 'node:crypto';
import type { NormalizedListing, SourceSlug } from '@blr/core';
import type { Sql } from '../client';
import { chunks, inTransaction, pgArray } from '../sql';
import type { ListingStore, UpsertSummary } from '../types';
import { refreshListingNearby } from './listing-nearby';
import { resolveSourceId } from './sources';

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function listingHash(listing: NormalizedListing): string {
  const { raw: _raw, ...content } = listing;
  return createHash('sha256').update(stableStringify(content)).digest('hex');
}

interface ExistingRow {
  id: string;
  raw_hash: string;
  rent: number;
  deposit: number | null;
  available_from: string | null;
  status: 'active' | 'stale' | 'removed';
}

interface LockedRow extends ExistingRow {
  source_id: number;
  source_listing_id: string;
}

type Change = { field: string; old: unknown; new: unknown };

export function trackedChanges(existing: ExistingRow, next: NormalizedListing): Change[] {
  const changes: Change[] = [];
  if (existing.rent !== next.rent) changes.push({ field: 'rent', old: existing.rent, new: next.rent });
  if (existing.deposit !== next.deposit) changes.push({ field: 'deposit', old: existing.deposit, new: next.deposit });
  if (existing.available_from !== next.availableFrom) {
    changes.push({ field: 'available_from', old: existing.available_from, new: next.availableFrom });
  }
  if (existing.status !== 'active') changes.push({ field: 'status', old: existing.status, new: 'active' });
  return changes;
}

export const LISTING_WRITE_CHUNK = 500;

type Field = readonly [column: string, type: string, value: (l: NormalizedListing) => unknown];

const FIELDS: readonly Field[] = [
  ['source_listing_id', 'text', (l) => l.sourceListingId],
  ['source_url', 'text', (l) => l.sourceUrl],
  ['title', 'text', (l) => l.title],
  ['description', 'text', (l) => l.description],
  ['property_type', 'property_type', (l) => l.propertyType],
  ['bedrooms', 'smallint', (l) => l.bedrooms],
  ['is_1rk', 'boolean', (l) => l.is1rk],
  ['bedrooms_plus', 'boolean', (l) => l.bedroomsPlus],
  ['bathrooms', 'smallint', (l) => l.bathrooms],
  ['balconies', 'smallint', (l) => l.balconies],
  ['rent', 'integer', (l) => l.rent],
  ['deposit', 'integer', (l) => l.deposit],
  ['maintenance', 'integer', (l) => l.maintenance],
  ['maintenance_included', 'boolean', (l) => l.maintenanceIncluded],
  ['area_sqft', 'integer', (l) => l.areaSqft],
  ['carpet_area_sqft', 'integer', (l) => l.carpetAreaSqft],
  ['floor', 'smallint', (l) => l.floor],
  ['total_floors', 'smallint', (l) => l.totalFloors],
  ['furnishing', 'furnishing', (l) => l.furnishing],
  ['parking', 'parking', (l) => l.parking],
  ['tenant_preference', 'tenant_preference', (l) => l.tenantPreference],
  ['listed_by', 'listed_by', (l) => l.listedBy],
  ['locality', 'text', (l) => l.locality],
  ['sub_locality', 'text', (l) => l.subLocality],
  ['city', 'text', (l) => l.city],
  ['pincode', 'text', (l) => l.pincode],
  ['society_name', 'text', (l) => l.societyName],
  ['location', 'geography', (l) => (l.lat !== null && l.lng !== null ? `SRID=4326;POINT(${l.lng} ${l.lat})` : null)],
  ['geo_accuracy', 'geo_accuracy', (l) => l.geoAccuracy],
  ['amenities', 'text[]', (l) => l.amenities],
  ['images', 'jsonb', (l) => l.images],
  ['is_verified', 'boolean', (l) => l.isVerified],
  ['is_sponsored', 'boolean', (l) => l.isSponsored],
  ['available_from', 'date', (l) => l.availableFrom],
  ['posted_at', 'timestamptz', (l) => l.postedAt],
  ['source_updated_at', 'timestamptz', (l) => l.sourceUpdatedAt],
  ['raw', 'jsonb', (l) => l.raw],
];

const COLUMN_NAMES = ['source_id', ...FIELDS.map(([column]) => column), 'raw_hash'];
const COLUMNS = COLUMN_NAMES.join(', ');
const VALUES = COLUMN_NAMES.map((column) => `r.${column}`).join(', ');
const RECORD = ['id uuid', 'source_id smallint', ...FIELDS.map(([column, type]) => `${column} ${type}`), 'raw_hash text'].join(', ');

interface Incoming {
  key: string;
  sourceId: number;
  hash: string;
  listing: NormalizedListing;
}

const record = (row: Incoming, id: string | null): Record<string, unknown> => ({
  id,
  source_id: row.sourceId,
  raw_hash: row.hash,
  ...Object.fromEntries(FIELDS.map(([column, , value]) => [column, value(row.listing)])),
});

export function createListingStore(sql: Sql): ListingStore {
  const sourceIds = new Map<SourceSlug, number>();

  return {
    async upsertMany(listings) {
      const summary: UpsertSummary = { inserted: 0, updated: 0, unchanged: 0, changes: 0, touchedIds: [] };

      const unique = [...new Map(listings.map((l) => [`${l.source}:${l.sourceListingId}`, l])).values()];

      for (const slug of new Set(unique.map((l) => l.source))) {
        if (!sourceIds.has(slug)) sourceIds.set(slug, await resolveSourceId(sql, slug));
      }

      const incoming: Incoming[] = unique.map((listing) => {
        const sourceId = sourceIds.get(listing.source)!;
        return { key: `${sourceId}:${listing.sourceListingId}`, sourceId, hash: listingHash(listing), listing };
      });
      const touched = new Map<string, string>();

      await inTransaction(sql, async (tx) => {
        const existing = new Map<string, ExistingRow>();
        for (const chunk of chunks(incoming, LISTING_WRITE_CHUNK)) {
          const keys = chunk.map((row) => ({ source_id: row.sourceId, source_listing_id: row.listing.sourceListingId }));
          const rows = await tx<LockedRow[]>`
            SELECT l.id, l.source_id, l.source_listing_id, l.raw_hash, l.rent, l.deposit,
                   l.available_from::text AS available_from, l.status
            FROM listings l
            JOIN jsonb_to_recordset(${JSON.stringify(keys)}::jsonb) AS k(source_id smallint, source_listing_id text)
              ON k.source_id = l.source_id AND k.source_listing_id = l.source_listing_id
            FOR UPDATE OF l`;
          for (const row of rows) existing.set(`${row.source_id}:${row.source_listing_id}`, row);
        }

        const inserts: Incoming[] = [];
        const updates: Record<string, unknown>[] = [];
        const unchanged: string[] = [];
        const changes: { listing_id: string; field: string; old_value: string; new_value: string }[] = [];

        for (const row of incoming) {
          const before = existing.get(row.key);
          if (!before) {
            inserts.push(row);
          } else if (before.raw_hash === row.hash && before.status === 'active') {
            unchanged.push(before.id);
          } else {
            updates.push(record(row, before.id));
            touched.set(row.key, before.id);
            for (const c of trackedChanges(before, row.listing)) {
              changes.push({ listing_id: before.id, field: c.field, old_value: JSON.stringify(c.old), new_value: JSON.stringify(c.new) });
            }
          }
        }

        for (const chunk of chunks(inserts, LISTING_WRITE_CHUNK)) {
          const rows = await tx<{ id: string; source_id: number; source_listing_id: string }[]>`
            INSERT INTO listings (${tx.unsafe(COLUMNS)})
            SELECT ${tx.unsafe(VALUES)}
            FROM jsonb_to_recordset(${JSON.stringify(chunk.map((row) => record(row, null)))}::jsonb) AS r(${tx.unsafe(RECORD)})
            RETURNING id, source_id, source_listing_id`;
          for (const row of rows) touched.set(`${row.source_id}:${row.source_listing_id}`, row.id);
        }

        for (const chunk of chunks(updates, LISTING_WRITE_CHUNK)) {
          await tx`
            UPDATE listings l
            SET (${tx.unsafe(COLUMNS)}) = (${tx.unsafe(VALUES)}),
                status = 'active', removed_at = NULL, last_seen_at = now(), updated_at = now()
            FROM jsonb_to_recordset(${JSON.stringify(chunk)}::jsonb) AS r(${tx.unsafe(RECORD)})
            WHERE l.id = r.id`;
        }

        if (changes.length > 0) {
          await tx`
            INSERT INTO listing_changes (listing_id, field, old_value, new_value)
            SELECT r.listing_id, r.field, r.old_value::jsonb, r.new_value::jsonb
            FROM jsonb_to_recordset(${JSON.stringify(changes)}::jsonb)
              AS r(listing_id uuid, field text, old_value text, new_value text)`;
        }

        if (unchanged.length > 0) {
          await tx`UPDATE listings SET last_seen_at = now() WHERE id = ANY (${pgArray(unchanged)}::uuid[])`;
        }

        summary.inserted = inserts.length;
        summary.updated = updates.length;
        summary.unchanged = unchanged.length;
        summary.changes = changes.length;
      });

      summary.touchedIds = incoming.flatMap((row) => touched.get(row.key) ?? []);
      await refreshListingNearby(sql, { listingIds: summary.touchedIds });
      return summary;
    },
  };
}
