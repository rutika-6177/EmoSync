/**
 * Creates an in-memory per-key fixed-window rate limiter.
 */
function createRateLimiter(maxRequests, windowMs) {
    const hits = new Map();
    return function allowRequest(key, now = Date.now()) {
        const entry = hits.get(key);
        if (!entry || now > entry.reset) {
            hits.set(key, { count: 1, reset: now + windowMs });
            if (hits.size > 10_000) {
                for (const [k, v] of hits) {
                    if (now > v.reset) hits.delete(k);
                }
            }
            return true;
        }
        entry.count += 1;
        return entry.count <= maxRequests;
    };
}

/**
 * Creates a bounded TTL cache with concurrent in-flight request deduplication.
 */
function createSearchCache(ttlMs, maxEntries = 200) {
    const entries = new Map();
    const inFlight = new Map();

    async function getOrFetch(rawKey, fetcher, now = Date.now()) {
        const key = String(rawKey).trim().toLowerCase();
        const cached = entries.get(key);
        if (cached && now - cached.at < ttlMs) {
            return { data: cached.data, cached: true };
        }

        if (inFlight.has(key)) {
            const data = await inFlight.get(key);
            return { data, cached: true };
        }

        const promise = (async () => {
            const data = await fetcher();
            entries.set(key, { at: Date.now(), data });
            if (entries.size > maxEntries) {
                entries.delete(entries.keys().next().value);
            }
            return data;
        })();

        inFlight.set(key, promise);
        try {
            const data = await promise;
            return { data, cached: false };
        } finally {
            inFlight.delete(key);
        }
    }

    return { getOrFetch, size: () => entries.size, clear: () => entries.clear() };
}

module.exports = {
    createRateLimiter,
    createSearchCache
};
