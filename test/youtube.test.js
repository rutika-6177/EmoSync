const test = require("node:test");
const assert = require("node:assert/strict");
const { createRateLimiter, createSearchCache } = require("../lib/search-cache");
const {
    decodeHtmlEntities,
    parseIso8601Duration,
    fetchYouTubeVideoDetails,
    searchYouTubeVideos
} = require("../lib/youtube");

test("createRateLimiter enforces maxRequests per window and resets after windowMs", () => {
    const allow = createRateLimiter(3, 60_000);
    assert.equal(allow("1.2.3.4", 1_000), true);
    assert.equal(allow("1.2.3.4", 2_000), true);
    assert.equal(allow("1.2.3.4", 3_000), true);
    assert.equal(allow("1.2.3.4", 4_000), false);
    assert.equal(allow("5.6.7.8", 4_000), true);
    assert.equal(allow("1.2.3.4", 62_000), true);
});

test("createSearchCache caches queries case-insensitively and deduplicates concurrent fetches", async () => {
    const cache = createSearchCache(60_000, 2);
    let calls = 0;

    const fetcher = async () => {
        calls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return [`res-${calls}`];
    };

    const [a, b] = await Promise.all([
        cache.getOrFetch("Kesariya", fetcher, 1_000),
        cache.getOrFetch(" kesariya ", fetcher, 1_000)
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(a.data, ["res-1"]);
    assert.deepEqual(b.data, ["res-1"]);

    const c = await cache.getOrFetch("KESARIYA", fetcher, 10_000);
    assert.equal(calls, 1);
    assert.equal(c.cached, true);

    await cache.getOrFetch("q2", async () => ["2"], 10_000);
    await cache.getOrFetch("q3", async () => ["3"], 10_000);
    assert.equal(cache.size(), 2);
});

test("searchYouTubeVideos uses Indian/Hindi embeddable params, validates IDs, and decodes entities", async () => {
    let seenUrl;
    const fakeFetch = async (url) => {
        seenUrl = new URL(String(url));
        return new Response(JSON.stringify({
            items: [
                {
                    id: { videoId: "BddP6PYo2gs" },
                    snippet: {
                        title: "Kesariya &amp; Brahmāstra",
                        channelTitle: "Sony Music India",
                        thumbnails: {
                            medium: { url: "https://i.ytimg.com/vi/BddP6PYo2gs/mqdefault.jpg" }
                        }
                    }
                },
                {
                    id: { videoId: "invalid-id" },
                    snippet: { title: "Should Drop", channelTitle: "Bad" }
                }
            ]
        }), { status: 200, headers: { "content-type": "application/json" } });
    };

    const results = await searchYouTubeVideos("kesariya", "fake-key", fakeFetch);
    assert.equal(seenUrl.searchParams.get("type"), "video");
    assert.equal(seenUrl.searchParams.get("videoEmbeddable"), "true");
    assert.equal(seenUrl.searchParams.get("regionCode"), "IN");
    assert.equal(seenUrl.searchParams.get("relevanceLanguage"), "hi");
    assert.equal(seenUrl.searchParams.get("maxResults"), "10");
    assert.equal(seenUrl.searchParams.get("key"), "fake-key");

    assert.deepEqual(results, [{
        id: "yt-BddP6PYo2gs",
        provider: "youtube",
        videoId: "BddP6PYo2gs",
        title: "Kesariya & Brahmāstra",
        artist: "Sony Music India",
        thumbnail: "https://i.ytimg.com/vi/BddP6PYo2gs/mqdefault.jpg"
    }]);
});

test("searchYouTubeVideos handles quota exhaustion and network errors without leaking API key", async () => {
    const quotaFetch = async () => new Response(JSON.stringify({
        error: { errors: [{ reason: "quotaExceeded" }] }
    }), { status: 403 });

    await assert.rejects(
        () => searchYouTubeVideos("tum hi ho", "SECRET_KEY_123", quotaFetch),
        (err) => {
            assert.equal(err.statusCode, 429);
            assert(!err.message.includes("SECRET_KEY_123"));
            return true;
        }
    );

    const netErrFetch = async (url) => {
        throw new Error(`connect failed for ${String(url)}`);
    };
    await assert.rejects(
        () => searchYouTubeVideos("tum hi ho", "SECRET_KEY_456", netErrFetch),
        (err) => {
            assert.equal(err.statusCode, 502);
            assert(!err.message.includes("SECRET_KEY_456"));
            assert.equal(err.reason, "NETWORK_ERROR");
            return true;
        }
    );
});

test("parseIso8601Duration and fetchYouTubeVideoDetails parse durations and embeddable status", async () => {
    assert.equal(parseIso8601Duration("PT4M28S"), 268);
    assert.equal(parseIso8601Duration("PT1H2M3S"), 3723);
    assert.equal(parseIso8601Duration("invalid"), null);

    const fakeFetch = async () => new Response(JSON.stringify({
        items: [{
            id: "BddP6PYo2gs",
            snippet: { title: "Kesariya", channelTitle: "Sony Music India" },
            contentDetails: { duration: "PT4M28S" },
            status: { embeddable: true }
        }]
    }), { status: 200 });

    const details = await fetchYouTubeVideoDetails(["BddP6PYo2gs", "bad"], "fake-key", fakeFetch);
    assert.equal(details.size, 1);
    assert.equal(details.get("BddP6PYo2gs").duration, 268);
    assert.equal(details.get("BddP6PYo2gs").embeddable, true);
});

test("decodeHtmlEntities decodes common entities safely", () => {
    assert.equal(decodeHtmlEntities("A &amp; B &quot;C&#39;s&quot;"), "A & B \"C's\"");
});
