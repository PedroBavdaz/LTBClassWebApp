/**
 * LearnToBot Analytics Telemetry Script
 * Tracks user engagement, including page views and video watch time.
 */

(function () {
    console.log('[Analytics] Initializing Telemetry...');

    // CONFIGURATION
    const HEARTBEAT_INTERVAL = 15000; // 15 seconds
    const GA_MEASUREMENT_ID = 'G-TCMVVPTM1B';
    const PRODUCTION_DOMAIN = 'portal.learntobot.com';

    let activeVideo = null;
    let heartbeatTimer = null;

    // ========================================================================
    // 0. GLOBAL ERROR LISTENER (New)
    // ========================================================================
    window.onerror = function (msg, url, lineNo, columnNo, error) {
        window.logAnalyticsEvent('client_error', {
            message: msg,
            source: url,
            lineno: lineNo,
            stack: error ? error.stack : null
        });
        return false;
    };

    // Helper for manual search logging
    window.trackSearch = function (query) {
        if (!query) return;
        window.logAnalyticsEvent('search_query', { query: query });
    };

    // ========================================================================
    // GOOGLE ANALYTICS INIT
    // ========================================================================
    function initGoogleAnalytics() {
        // Simple check to only run in production (or if forced via URL param ?analytics=true)
        const isProd = window.location.hostname === PRODUCTION_DOMAIN;
        const forceAnalytics = new URLSearchParams(window.location.search).has('analytics');

        if (isProd || forceAnalytics) {
            console.log(`[Analytics] Initializing Google Analytics (${GA_MEASUREMENT_ID})...`);

            // 1. Inject Script Tag
            const script = document.createElement('script');
            script.async = true;
            script.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
            document.head.appendChild(script);

            // 2. Initialize Data Layer
            window.dataLayer = window.dataLayer || [];
            function gtag() { dataLayer.push(arguments); }
            window.gtag = gtag;
            gtag('js', new Date());

            // 3. Config
            gtag('config', GA_MEASUREMENT_ID);
        } else {
            console.log('[Analytics] Skipping Google Analytics (Not on production domain)');
        }
    }

    // Initialize immediately
    initGoogleAnalytics();

    // ========================================================================
    // LOGGING FUNCTION
    // ========================================================================

    // ========================================================================
    // LOGGING FUNCTION
    // ========================================================================

    window.logAnalyticsEvent = (eventType, additionalData = {}) => {
        try {
            // Only track video events and login (login tracked server-side)
            if (!eventType.startsWith('video_')) {
                return; // Skip non-video events
            }

            // Simplified format: studentId, time, action
            const eventData = {
                studentId: localStorage.getItem('studentId') || 'anonymous',
                time: new Date().toISOString(),
                action: eventType,
                ...additionalData
            };

            // Use Beacon if available (more reliable on page unload)
            const endpoint = '/api/analytics/event';
            const blob = new Blob([JSON.stringify(eventData)], { type: 'application/json' });

            if (navigator.sendBeacon) {
                navigator.sendBeacon(endpoint, blob);
            } else {
                fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(eventData)
                }).catch(e => console.error('[Analytics] Upload Failed', e));
            }

        } catch (err) {
            console.error('[Analytics] Error logging event:', err);
        }
    };

    // ========================================================================
    // AUTO-TRACKERS
    // ========================================================================

    // Only tracking video events (page views removed)

    // Video Tracking (Heartbeats)
    // Listens for all 'play' and 'pause' events on the page (capturing)
    document.addEventListener('play', (e) => {
        if (e.target.tagName === 'VIDEO') {
            startHeartbeat(e.target);
        }
    }, true);

    document.addEventListener('pause', (e) => {
        if (e.target.tagName === 'VIDEO') {
            stopHeartbeat();
        }
    }, true);

    // [NEW] Video Completion
    document.addEventListener('ended', (e) => {
        if (e.target.tagName === 'VIDEO') {
            const videoEl = e.target;
            const videoTitle = videoEl.getAttribute('data-title') || videoEl.currentSrc.split('/').pop();
            window.logAnalyticsEvent('video_complete', {
                videoTitle: videoTitle,
                duration: videoEl.duration
            });
            stopHeartbeat();
        }
    }, true);

    // Also track regular timeupdate to detect seeking vs watching
    // (Optional: can add later if Heartbeat isn't enough)

    // Helper: Start Heartbeat
    function startHeartbeat(videoEl) {
        if (activeVideo === videoEl) return; // Already tracking
        stopHeartbeat(); // Stop any other

        activeVideo = videoEl;
        const videoTitle = videoEl.getAttribute('data-title') || videoEl.currentSrc.split('/').pop();

        // Log 'video_start'
        window.logAnalyticsEvent('video_start', {
            videoTitle: videoTitle,
            currentTime: videoEl.currentTime,
            duration: videoEl.duration
        });

        // Start Timer
        heartbeatTimer = setInterval(() => {
            if (!activeVideo || activeVideo.paused) {
                stopHeartbeat();
                return;
            }
            window.logAnalyticsEvent('video_heartbeat', {
                videoTitle: videoTitle,
                currentTime: activeVideo.currentTime,
                duration: activeVideo.duration
            });
        }, HEARTBEAT_INTERVAL);
    }

    // Helper: Stop Heartbeat
    function stopHeartbeat() {
        if (activeVideo) {
            const videoTitle = activeVideo.getAttribute('data-title') || activeVideo.currentSrc.split('/').pop();
            window.logAnalyticsEvent('video_pause', {
                videoTitle: videoTitle,
                currentTime: activeVideo.currentTime
            });
        }
        clearInterval(heartbeatTimer);
        activeVideo = null;
        heartbeatTimer = null;
    }

})();
