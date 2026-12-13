/*
 * Search and filters over the token library: by name or type, family, size,
 * challenge band, and the order. Shared by the token library page and the
 * map's Tokens tab (compact: no size filter, one row of selects).
 */

import { CR_BANDS, FACTION_FAMILIES, FAMILIES, SIZES, type CrBand, type LibraryQuery } from '../library';

export function LibraryFilters({ query, onQuery, compact = false }: { query: LibraryQuery; onQuery(q: LibraryQuery): void; compact?: boolean }) {
  const set = (patch: Partial<LibraryQuery>) => onQuery({ ...query, ...patch });
  return (
    <div className={`library-filters${compact ? ' compact' : ''}`}>
      <input
        className="token-search"
        type="search"
        placeholder="Search by name or type…"
        aria-label="Search tokens"
        value={query.q}
        onChange={(e) => set({ q: e.currentTarget.value })}
      />
      <div className="library-selects">
        <select aria-label="Kind of creature" value={query.family ?? ''} onChange={(e) => set({ family: e.currentTarget.value || null })}>
          <option value="">All kinds</option>
          {FAMILIES.map((f) => (
            <option key={f} value={f}>
              {f[0]!.toUpperCase() + f.slice(1)}
            </option>
          ))}
          {FACTION_FAMILIES.map((f) => (
            <option key={f.value} value={f.value}>
              {f.label}
            </option>
          ))}
        </select>
        {!compact && (
          <select aria-label="Size" value={query.size ?? ''} onChange={(e) => set({ size: e.currentTarget.value || null })}>
            <option value="">All sizes</option>
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {s[0]!.toUpperCase() + s.slice(1)}
              </option>
            ))}
          </select>
        )}
        <select aria-label="Challenge" value={query.cr} onChange={(e) => set({ cr: e.currentTarget.value as CrBand })}>
          {CR_BANDS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <select aria-label="Order" value={query.sort} onChange={(e) => set({ sort: e.currentTarget.value as 'name' | 'cr' })}>
          <option value="name">A–Z</option>
          <option value="cr">By challenge</option>
        </select>
      </div>
    </div>
  );
}
