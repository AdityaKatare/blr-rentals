import { randomUUID } from 'node:crypto';
import { DEDUPE_THRESHOLD, DEFAULT_DEDUPE_WEIGHTS, scoreCandidate, type DedupeWeights } from '@blr/core';
import type { Sql } from '../client';
import { chunks, inTransaction, pgArray } from '../sql';
import type { DedupeSummary } from '../types';

export interface DedupeOptions {
  listingIds?: readonly string[];
  threshold?: number;
  weights?: DedupeWeights;
}

interface TargetRow {
  id: string;
  property_id: string | null;
}

interface CandidateRow {
  target_id: string;
  id: string;
  property_id: string | null;
  distance_m: number | null;
  rent_ratio: number;
  area_ratio: number | null;
  society_similarity: number | null;
  floor_match: boolean | null;
  total_floors_match: boolean | null;
  bathrooms_match: boolean | null;
  furnishing_match: boolean;
  deposit_ratio: number | null;
}

interface Match {
  id: string;
  score: number;
}

export const DEDUPE_RADIUS_M = 250;
export const DEDUPE_RENT_TOLERANCE = 0.07;
export const DEDUPE_AREA_TOLERANCE = 0.12;
export const DEDUPE_SOCIETY_SIMILARITY = 0.6;
export const DEDUPE_BATCH = 200;

async function candidatesFor(tx: Sql, ids: readonly string[]): Promise<CandidateRow[]> {
  return tx<CandidateRow[]>`
    SELECT t.id AS target_id, c.id, c.property_id,
      CASE WHEN t.location IS NULL OR c.location IS NULL OR t.geo_accuracy IN ('locality_centroid', 'none')
                OR c.geo_accuracy IN ('locality_centroid', 'none')
           THEN NULL ELSE ST_Distance(t.location, c.location) END AS distance_m,
      LEAST(t.rent, c.rent)::float8 / GREATEST(t.rent, c.rent) AS rent_ratio,
      CASE WHEN t.area_sqft IS NULL OR c.area_sqft IS NULL THEN NULL
           ELSE LEAST(t.area_sqft, c.area_sqft)::float8 / GREATEST(t.area_sqft, c.area_sqft) END AS area_ratio,
      CASE WHEN t.society_name IS NULL OR c.society_name IS NULL THEN NULL
           ELSE similarity(lower(t.society_name), lower(c.society_name)) END AS society_similarity,
      CASE WHEN t.floor IS NULL OR c.floor IS NULL THEN NULL ELSE t.floor = c.floor END AS floor_match,
      CASE WHEN t.total_floors IS NULL OR c.total_floors IS NULL THEN NULL ELSE t.total_floors = c.total_floors END AS total_floors_match,
      CASE WHEN t.bathrooms IS NULL OR c.bathrooms IS NULL THEN NULL ELSE t.bathrooms = c.bathrooms END AS bathrooms_match,
      (t.furnishing = c.furnishing AND t.furnishing <> 'unknown') AS furnishing_match,
      CASE WHEN t.deposit IS NULL OR c.deposit IS NULL OR GREATEST(t.deposit, c.deposit) = 0 THEN NULL
           ELSE LEAST(t.deposit, c.deposit)::float8 / GREATEST(t.deposit, c.deposit) END AS deposit_ratio
    FROM listings t
    JOIN listings c ON c.id <> t.id
    WHERE t.id = ANY (${pgArray(ids)}::uuid[])
      AND c.status = 'active'
      AND c.bedrooms = t.bedrooms
      AND c.is_1rk = t.is_1rk
      AND abs(c.rent - t.rent) <= ${DEDUPE_RENT_TOLERANCE}::float8 * GREATEST(c.rent, t.rent)
      AND (t.area_sqft IS NULL OR c.area_sqft IS NULL
           OR abs(c.area_sqft - t.area_sqft) <= ${DEDUPE_AREA_TOLERANCE}::float8 * GREATEST(c.area_sqft, t.area_sqft))
      AND ((t.geo_accuracy IN ('exact', 'approximate') AND c.geo_accuracy IN ('exact', 'approximate')
            AND ST_DWithin(c.location, t.location, ${DEDUPE_RADIUS_M}::float8))
           OR (t.society_name IS NOT NULL AND c.society_name IS NOT NULL
               AND similarity(lower(t.society_name), lower(c.society_name)) > ${DEDUPE_SOCIETY_SIMILARITY}::float8))`;
}

export async function refreshProperties(tx: Sql, propertyIds: readonly string[]): Promise<number> {
  if (propertyIds.length === 0) return 0;
  const ids = pgArray(propertyIds);

  const removed = await tx`
    DELETE FROM properties p
    WHERE p.id = ANY (${ids}::uuid[]) AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.property_id = p.id)
    RETURNING p.id`;

  await tx`
    WITH members AS (
      SELECT l.property_id, l.id, l.location, l.bedrooms, l.area_sqft, l.rent, l.status,
             jsonb_array_length(l.images) AS image_count, COALESCE(l.source_updated_at, l.first_seen_at) AS fresh_at, s.slug
      FROM listings l
      JOIN sources s ON s.id = l.source_id
      WHERE l.property_id = ANY (${ids}::uuid[])
    ),
    canonical AS (
      SELECT DISTINCT ON (property_id) property_id, id, location, bedrooms, area_sqft
      FROM members
      ORDER BY property_id, (status = 'active') DESC, image_count DESC, (area_sqft IS NOT NULL) DESC, fresh_at DESC, id
    ),
    active AS (
      SELECT property_id, min(rent) AS rent_min, max(rent) AS rent_max, count(*) AS listing_count,
             array_agg(DISTINCT slug ORDER BY slug) AS sources
      FROM members
      WHERE status = 'active'
      GROUP BY property_id
    )
    UPDATE properties p SET
      canonical_listing_id = canonical.id,
      location = canonical.location,
      bedrooms = canonical.bedrooms,
      area_sqft = canonical.area_sqft,
      rent_min = active.rent_min,
      rent_max = active.rent_max,
      listing_count = COALESCE(active.listing_count, 0),
      sources = COALESCE(active.sources, '{}'::text[]),
      updated_at = now()
    FROM canonical
    LEFT JOIN active ON active.property_id = canonical.property_id
    WHERE p.id = canonical.property_id`;

  return removed.length;
}

export async function dedupeListings(sql: Sql, opts: DedupeOptions = {}): Promise<DedupeSummary> {
  const threshold = opts.threshold ?? DEDUPE_THRESHOLD;
  const weights = opts.weights ?? DEFAULT_DEDUPE_WEIGHTS;
  const summary: DedupeSummary = { examined: 0, grouped: 0, created: 0, moved: 0, unchanged: 0, propertiesRemoved: 0 };

  const ids =
    opts.listingIds ??
    (await sql<{ id: string }[]>`SELECT id FROM listings WHERE status = 'active' ORDER BY first_seen_at, id`).map((r) => r.id);

  for (const batch of chunks(ids, DEDUPE_BATCH)) {
    await inTransaction(sql, async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(hashtext('blr-rentals:dedupe'))`;
      const targets = await tx<TargetRow[]>`
        SELECT id, property_id FROM listings
        WHERE id = ANY (${pgArray(batch)}::uuid[]) AND status = 'active'
        FOR UPDATE`;
      if (targets.length === 0) return;

      const propertyOf = new Map<string, string | null>(targets.map((t) => [t.id, t.property_id]));
      const matchesOf = new Map<string, Match[]>();
      for (const c of await candidatesFor(tx, targets.map((t) => t.id))) {
        const score = scoreCandidate(
          {
            distanceM: c.distance_m,
            rentRatio: c.rent_ratio,
            areaRatio: c.area_ratio,
            societySimilarity: c.society_similarity,
            floorMatch: c.floor_match,
            totalFloorsMatch: c.total_floors_match,
            bathroomsMatch: c.bathrooms_match,
            furnishingMatch: c.furnishing_match,
            depositRatio: c.deposit_ratio,
          },
          weights,
        );
        if (score < threshold) continue;
        if (!propertyOf.has(c.id)) propertyOf.set(c.id, c.property_id);
        matchesOf.set(c.target_id, [...(matchesOf.get(c.target_id) ?? []), { id: c.id, score }]);
      }
      for (const matches of matchesOf.values()) matches.sort((a, b) => b.score - a.score || (a.id < b.id ? -1 : 1));

      const stored = new Map(propertyOf);
      const known = [...new Set([...stored.values()].filter((p): p is string => p !== null))];
      const sizes = new Map<string, number>(
        known.length === 0
          ? []
          : (
              await tx<{ property_id: string; n: number }[]>`
                SELECT property_id, count(*)::int AS n FROM listings
                WHERE property_id = ANY (${pgArray(known)}::uuid[])
                GROUP BY property_id`
            ).map((r) => [r.property_id, r.n]),
      );

      const created = new Set<string>();
      const touched = new Set<string>();
      const size = (property: string) => sizes.get(property) ?? 0;
      const createProperty = () => {
        const property = randomUUID();
        created.add(property);
        summary.created += 1;
        return property;
      };
      const assign = (listing: string, property: string) => {
        const from = propertyOf.get(listing) ?? null;
        if (from) sizes.set(from, size(from) - 1);
        sizes.set(property, size(property) + 1);
        propertyOf.set(listing, property);
      };

      const active = new Set(targets.map((t) => t.id));
      for (const id of batch) {
        if (!active.has(id)) continue;
        summary.examined += 1;

        const matches = matchesOf.get(id) ?? [];
        const current = propertyOf.get(id) ?? null;
        let next: string;

        if (matches.length > 0) {
          const best = propertyOf.get(matches[0]!.id) ?? null;
          if (current && matches.some((m) => propertyOf.get(m.id) === current)) {
            next = current;
          } else if (best) {
            next = best;
          } else {
            next = createProperty();
            assign(matches[0]!.id, next);
          }
          summary.grouped += 1;
        } else if (current && size(current) === 1) {
          next = current;
        } else {
          next = createProperty();
        }

        if (next === current) {
          summary.unchanged += 1;
        } else {
          assign(id, next);
          if (current) {
            summary.moved += 1;
            touched.add(current);
            if (size(current) === 0) summary.propertiesRemoved += 1;
          }
        }
        touched.add(next);
      }

      const inserted = [...created].filter((p) => size(p) > 0);
      if (inserted.length > 0) {
        await tx`INSERT INTO properties (id) SELECT unnest(${pgArray(inserted)}::uuid[])`;
      }

      const moves = [...propertyOf]
        .filter(([listing, property]) => property !== stored.get(listing))
        .map(([id, property_id]) => ({ id, property_id }));
      if (moves.length > 0) {
        await tx`
          UPDATE listings l SET property_id = r.property_id
          FROM jsonb_to_recordset(${JSON.stringify(moves)}::jsonb) AS r(id uuid, property_id uuid)
          WHERE l.id = r.id`;
      }

      await refreshProperties(tx, [...touched].filter((p) => !created.has(p) || size(p) > 0));
    });
  }

  return summary;
}
