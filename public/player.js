// Unified playback abstraction supporting HTMLAudioElement (local/Jamendo)
// and the official YouTube IFrame Player API (youtube).
(function attachEmoSyncPlayer(global) {
    const YT_IFRAME_API_SRC = "https://www.youtube.com/iframe_api";
    let ytApiPromise = null;

    function loadYouTubeIframeApi() {
        if (global.YT && typeof global.YT.Player === "function") {
            return Promise.resolve(global.YT);
        }
        if (ytApiPromise) return ytApiPromise;

        ytApiPromise = new Promise((resolve, reject) => {
            let settled = false;
            const timeout = setTimeout(() => {
                if (settled) return;
                settled = true;
                ytApiPromise = null;
                reject(new Error("YouTube IFrame API timed out. If using Brave, check Brave Shields settings."));
            }, 10000);

            const previousReady = global.onYouTubeIframeAPIReady;
            global.onYouTubeIframeAPIReady = () => {
                clearTimeout(timeout);
                if (typeof previousReady === "function") previousReady();
                if (!settled) {
                    settled = true;
                    resolve(global.YT);
                }
            };

            // Reuse existing <script> tag if a prior load attempt timed out, preventing duplicates.
            let script = document.querySelector(`script[src="${YT_IFRAME_API_SRC}"]`);
            if (!script) {
                script = document.createElement("script");
                script.src = YT_IFRAME_API_SRC;
                script.async = true;
                document.head.appendChild(script);
            } else if (global.YT && typeof global.YT.Player === "function") {
                clearTimeout(timeout);
                settled = true;
                resolve(global.YT);
                return;
            }

            script.addEventListener("error", () => {
                if (settled) return;
                settled = true;
                clearTimeout(timeout);
                ytApiPromise = null;
                script.remove();
                reject(new Error("YouTube IFrame API was blocked or failed to load. If using Brave, check Brave Shields settings."));
            }, { once: true });
        });

        return ytApiPromise;
    }

    function youtubeErrorMessage(code) {
        switch (code) {
            case 101:
            case 150:
                return "This YouTube video does not allow embedded playback. Choose another result.";
            case 100:
                return "This YouTube video is unavailable or private.";
            case 2:
            case 5:
            default:
                return "YouTube player failed to load this video. If using Brave, check Brave Shields settings.";
        }
    }

    function createUnifiedPlayer(options) {
        const {
            audioEl,
            youtubeWrapEl,
            youtubeHostEl,
            getTargetPosition,
            onTimeUpdate,
            onEnded,
            onStatus,
            onAutoplayBlocked,
            onError,
            onYouTubePlaying
        } = options;

        let activeProvider = "local";
        let currentTrack = null;
        let ytPlayer = null;
        let ytReady = false;
        let ytInitPromise = null;
        let ytPollTimer = null;
        let ytAutoplayTimer = null;
        let pendingYouTubeVideoId = null;
        let ytCuePending = false;
        let pendingSeek = null;
        let pendingPlay = false;
        let hasError = false;
        let isBuffering = false;
        let desiredPlaying = false;

        function clearYouTubeTimers() {
            clearInterval(ytPollTimer);
            ytPollTimer = null;
            clearTimeout(ytAutoplayTimer);
            ytAutoplayTimer = null;
        }

        function destroyYouTubePlayer() {
            clearYouTubeTimers();
            if (ytPlayer) {
                try { ytPlayer.destroy?.(); } catch {}
                ytPlayer = null;
            }
            ytReady = false;
            ytInitPromise = null;
            ytCuePending = false;
            youtubeHostEl.replaceChildren();
        }

        function startYouTubePolling() {
            clearInterval(ytPollTimer);
            ytPollTimer = setInterval(() => {
                if (activeProvider !== "youtube" || !ytPlayer || !ytReady) return;
                const cur = Number(ytPlayer.getCurrentTime?.()) || 0;
                const dur = Number(ytPlayer.getDuration?.()) || 0;
                onTimeUpdate?.(cur, dur);
            }, 250);
        }

        function liveTargetPosition() {
            if (typeof getTargetPosition === "function") {
                const live = getTargetPosition();
                if (Number.isFinite(live) && live >= 0) return live;
            }
            return pendingSeek;
        }

        async function ensureYouTubePlayer(initialVideoId) {
            if (ytPlayer && ytReady) return ytPlayer;
            if (ytInitPromise) return ytInitPromise;

            ytInitPromise = (async () => {
                const YT = await loadYouTubeIframeApi();
                return new Promise((resolve, reject) => {
                    let settled = false;
                    const readyTimeout = setTimeout(() => {
                        if (settled) return;
                        settled = true;
                        destroyYouTubePlayer();
                        reject(new Error("YouTube player initialization timed out. Check Brave Shields or network."));
                    }, 12000);

                    destroyYouTubePlayer();
                    const mount = document.createElement("div");
                    mount.id = "ytPlayerMount";
                    youtubeHostEl.appendChild(mount);

                    ytPlayer = new YT.Player(mount, {
                        videoId: initialVideoId,
                        width: "100%",
                        height: "100%",
                        playerVars: {
                            controls: 1,
                            rel: 0,
                            playsinline: 1,
                            enablejsapi: 1,
                            origin: global.location.origin
                        },
                        events: {
                            onReady: () => {
                                clearTimeout(readyTimeout);
                                ytReady = true;
                                hasError = false;
                                if (!settled) {
                                    settled = true;
                                    resolve(ytPlayer);
                                }
                                // Apply latest track/position/play once player is ready.
                                if (pendingYouTubeVideoId && pendingYouTubeVideoId !== initialVideoId) {
                                    ytCuePending = true;
                                    if (pendingPlay || desiredPlaying) {
                                        const startSeconds = liveTargetPosition() || 0;
                                        pendingPlay = false;
                                        pendingSeek = null;
                                        ytCuePending = false;
                                        ytPlayer.loadVideoById({ videoId: pendingYouTubeVideoId, startSeconds });
                                        armYouTubeAutoplayCheck();
                                    } else {
                                        ytPlayer.cueVideoById(pendingYouTubeVideoId);
                                    }
                                    startYouTubePolling();
                                    return;
                                }

                                const target = desiredPlaying ? liveTargetPosition() : pendingSeek;
                                if (pendingPlay || desiredPlaying) {
                                    pendingPlay = false;
                                    pendingSeek = null;
                                    if (Number.isFinite(target) && target > 0) {
                                        ytPlayer.seekTo(target, true);
                                    }
                                    triggerYouTubePlay();
                                } else if (Number.isFinite(target) && target >= 0) {
                                    pendingSeek = null;
                                    ytPlayer.seekTo(target, true);
                                }
                                startYouTubePolling();
                            },
                            onStateChange: (event) => {
                                const state = event.data;
                                if (state === YT.PlayerState.BUFFERING) {
                                    isBuffering = true;
                                    if (desiredPlaying) onStatus?.("Playback: Buffering YouTube...");
                                } else if (state === YT.PlayerState.PLAYING) {
                                    isBuffering = false;
                                    hasError = false;
                                    ytCuePending = false;
                                    clearTimeout(ytAutoplayTimer);
                                    onStatus?.("Playback: Playing");
                                    onYouTubePlaying?.();
                                } else if (state === YT.PlayerState.PAUSED) {
                                    isBuffering = false;
                                    if (!desiredPlaying) onStatus?.("Playback: Paused");
                                } else if (state === YT.PlayerState.ENDED) {
                                    isBuffering = false;
                                    desiredPlaying = false;
                                    clearTimeout(ytAutoplayTimer);
                                    onEnded?.();
                                } else if (state === YT.PlayerState.CUED) {
                                    isBuffering = false;
                                    ytCuePending = false;
                                    if (pendingPlay || desiredPlaying) {
                                        const startSeconds = liveTargetPosition() || 0;
                                        pendingPlay = false;
                                        pendingSeek = null;
                                        if (startSeconds > 0) ytPlayer.seekTo(startSeconds, true);
                                        triggerYouTubePlay();
                                    } else if (pendingSeek !== null) {
                                        const s = pendingSeek;
                                        pendingSeek = null;
                                        ytPlayer.seekTo(s, true);
                                    }
                                    const cur = Number(ytPlayer?.getCurrentTime?.()) || 0;
                                    const dur = Number(ytPlayer?.getDuration?.()) || 0;
                                    onTimeUpdate?.(cur, dur);
                                }
                            },
                            onError: (event) => {
                                clearTimeout(readyTimeout);
                                clearTimeout(ytAutoplayTimer);
                                hasError = true;
                                isBuffering = false;
                                ytCuePending = false;
                                const msg = youtubeErrorMessage(event.data);
                                if (!settled) {
                                    settled = true;
                                    destroyYouTubePlayer();
                                    reject(new Error(msg));
                                }
                                onError?.(msg);
                            }
                        }
                    });
                });
            })();

            return ytInitPromise;
        }

        function armYouTubeAutoplayCheck() {
            clearTimeout(ytAutoplayTimer);
            ytAutoplayTimer = setTimeout(() => {
                if (activeProvider !== "youtube" || !desiredPlaying || hasError) return;
                const state = ytPlayer?.getPlayerState?.();
                if (state !== 1 && state !== 3) {
                    onAutoplayBlocked?.("youtube");
                }
            }, 1500);
        }

        function triggerYouTubePlay() {
            if (!ytPlayer || !ytReady || hasError) return;
            ytPlayer.playVideo();
            armYouTubeAutoplayCheck();
        }

        // HTMLAudioElement listeners
        audioEl.addEventListener("loadedmetadata", () => {
            if (activeProvider === "youtube") return;
            const target = desiredPlaying ? liveTargetPosition() : pendingSeek;
            if (Number.isFinite(target) && target > 0) {
                audioEl.currentTime = target;
            }
            pendingSeek = null;
            onTimeUpdate?.(audioEl.currentTime || 0, audioEl.duration || 0);
        });
        audioEl.addEventListener("timeupdate", () => {
            if (activeProvider === "youtube") return;
            onTimeUpdate?.(audioEl.currentTime || 0, audioEl.duration || 0);
        });
        audioEl.addEventListener("waiting", () => {
            if (activeProvider === "youtube") return;
            isBuffering = true;
            if (desiredPlaying) onStatus?.("Playback: Buffering audio...");
        });
        audioEl.addEventListener("playing", () => {
            if (activeProvider === "youtube") return;
            isBuffering = false;
            hasError = false;
            if (desiredPlaying) onStatus?.("Playback: Playing");
        });
        audioEl.addEventListener("ended", () => {
            if (activeProvider === "youtube") return;
            isBuffering = false;
            desiredPlaying = false;
            onEnded?.();
        });
        audioEl.addEventListener("error", () => {
            if (activeProvider === "youtube" || !audioEl.getAttribute("src")) return;
            hasError = true;
            isBuffering = false;
            onError?.("Could not load this audio track. Try another song.");
        });

        async function setTrack(track) {
            if (!track) return;
            // Allow retrying the same track if a previous load errored.
            if (track.id === currentTrack?.id && !hasError) return;

            currentTrack = track;
            activeProvider = track.provider || (track.videoId ? "youtube" : "local");
            hasError = false;
            isBuffering = false;
            pendingSeek = null;
            pendingPlay = false;
            clearTimeout(ytAutoplayTimer);

            if (activeProvider === "youtube") {
                audioEl.pause();
                audioEl.removeAttribute("src");
                audioEl.load();
                youtubeWrapEl.classList.remove("hidden");
                pendingYouTubeVideoId = track.videoId;

                try {
                    if (ytPlayer && ytReady) {
                        ytCuePending = true;
                        ytPlayer.cueVideoById(track.videoId);
                        startYouTubePolling();
                    } else {
                        await ensureYouTubePlayer(track.videoId);
                    }
                } catch (err) {
                    hasError = true;
                    onError?.(err.message);
                }
            } else {
                clearYouTubeTimers();
                pendingYouTubeVideoId = null;
                ytCuePending = false;
                if (ytPlayer && ytReady) {
                    try { ytPlayer.pauseVideo(); } catch {}
                }
                youtubeWrapEl.classList.add("hidden");
                audioEl.src = track.url;
                audioEl.load();
                onTimeUpdate?.(0, 0);
            }
        }

        function play() {
            desiredPlaying = true;
            if (hasError) return;

            if (activeProvider === "youtube") {
                if (!ytPlayer || !ytReady) {
                    pendingPlay = true;
                    onStatus?.("Playback: Loading YouTube player...");
                    return;
                }
                if (ytCuePending && pendingYouTubeVideoId) {
                    const startSeconds = liveTargetPosition() || 0;
                    pendingPlay = false;
                    pendingSeek = null;
                    ytCuePending = false;
                    ytPlayer.loadVideoById({ videoId: pendingYouTubeVideoId, startSeconds });
                    armYouTubeAutoplayCheck();
                    return;
                }
                triggerYouTubePlay();
            } else {
                audioEl.play()
                    .then(() => {
                        hasError = false;
                        onStatus?.("Playback: Playing");
                    })
                    .catch(() => {
                        onAutoplayBlocked?.("audio");
                    });
            }
        }

        function pause() {
            desiredPlaying = false;
            pendingPlay = false;
            clearTimeout(ytAutoplayTimer);
            if (activeProvider === "youtube") {
                if (ytPlayer && ytReady) {
                    try { ytPlayer.pauseVideo(); } catch {}
                }
            } else {
                audioEl.pause();
            }
            if (!hasError) onStatus?.("Playback: Paused");
        }

        function seek(seconds) {
            if (!Number.isFinite(seconds) || seconds < 0) return;
            if (activeProvider === "youtube") {
                if (!ytPlayer || !ytReady || ytCuePending) {
                    pendingSeek = seconds;
                    return;
                }
                ytPlayer.seekTo(seconds, true);
            } else {
                if (audioEl.readyState < 1) {
                    pendingSeek = seconds;
                } else {
                    audioEl.currentTime = seconds;
                }
            }
        }

        function getCurrentTime() {
            if (activeProvider === "youtube") {
                return ytPlayer && ytReady ? (Number(ytPlayer.getCurrentTime?.()) || 0) : 0;
            }
            return Number(audioEl.currentTime) || 0;
        }

        function getDuration() {
            if (activeProvider === "youtube") {
                return ytPlayer && ytReady ? (Number(ytPlayer.getDuration?.()) || 0) : 0;
            }
            return Number.isFinite(audioEl.duration) ? audioEl.duration : 0;
        }

        function isPlaying() {
            if (activeProvider === "youtube") {
                return Boolean(ytPlayer && ytReady && ytPlayer.getPlayerState?.() === 1);
            }
            return !audioEl.paused;
        }

        function unlockAudioGesture() {
            if (activeProvider !== "youtube") {
                audioEl.muted = false;
            }
        }

        return {
            setTrack,
            play,
            pause,
            seek,
            getCurrentTime,
            getDuration,
            isPlaying,
            unlockAudioGesture,
            destroyYouTubePlayer,
            getProvider: () => activeProvider,
            hasError: () => hasError,
            isBuffering: () => isBuffering
        };
    }

    global.createUnifiedPlayer = createUnifiedPlayer;
})(window);
