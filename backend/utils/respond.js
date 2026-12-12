export const ok = (res, data, meta) => res.status(200).json(meta ? { success: true, data, meta } : { success: true, data });
export const created = (res, data) => res.status(201).json({ success: true, data });

/** Parses ?page & ?limit safely and returns mongoose skip/limit plus a meta builder. */
export function paginate(query, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit));
  return {
    page,
    limit,
    skip: (page - 1) * limit,
    meta: (total) => ({ page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) })
  };
}

/** Escape user text for use inside a RegExp (search boxes). */
export const escapeRegex = (s = '') => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100);
