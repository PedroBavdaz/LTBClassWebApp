const fs = require('fs');
const path = require('path');
const os = require('os');

// Ensure data/analytics directory exists
const DATA_DIR = path.join(__dirname, 'data', 'analytics');
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Single master log file for all students
const MASTER_LOG_FILE = path.join(DATA_DIR, 'student_activity.jsonl');

/**
 * Analytics Service
 * Handles logging of telemetry events to local JSONL files.
 * Uses Hostname Partitioning to support distributed offline syncing.
 */
const analyticsService = {

    /**
     * Logs an event to the daily analytics file and/or Supabase.
     * @param {Object} eventData - The event data to log.
     */
    logEvent: async (eventData) => {
        try {
            // 1. SUPABASE LOGGING (Online Only)
            if (process.env.DEPLOYMENT_MODE === 'online') {
                const supabase = require('./supabase-client');
                if (supabase) {
                    try {
                        const { error } = await supabase
                            .from('analytics_logs')
                            .insert([
                                {
                                    student_id: eventData.studentId || 'anonymous',
                                    event_type: eventData.eventType,
                                    details: eventData, // Store full JSON payload
                                    page_url: eventData.url, // Explicit column for easier querying
                                    created_at: new Date().toISOString()
                                }
                            ]);

                        if (error) {
                            console.error('[Supabase] Analytics Insert Error:', error.message);
                        }
                    } catch (sbError) {
                        console.error('[Supabase] Unexpected Error:', sbError);
                    }
                }
            }

            // 2. FILESYSTEM LOGGING (Check if enabled to save storage)
            const activityLoggingEnabled = process.env.ENABLE_ACTIVITY_LOGGING !== 'false';

            if (activityLoggingEnabled) {
                const hostname = os.hostname().replace(/[^a-zA-Z0-9.-]/g, '_');
                const date = new Date();

                // Add server-side metadata
                const entry = {
                    ...eventData,
                    serverTimestamp: date.toISOString(),
                    serverHostname: hostname
                };

                // Append to single master log file (JSONL format: one JSON object per line)
                const line = JSON.stringify(entry) + '\n';

                fs.appendFile(MASTER_LOG_FILE, line, (err) => {
                    if (err) console.error('Error writing to analytics file:', err);
                });
            }

        } catch (error) {
            console.error('Error in logEvent:', error);
        }
    },

    /**
     * Reads all events from the master log file for a given date.
     * @param {string} dateStr - Date string in YYYY-MM-DD format.
     * @returns {Array} - Array of event objects for that date.
     */
    getDailyLogs: (dateStr) => {
        try {
            if (!fs.existsSync(MASTER_LOG_FILE)) return [];

            const content = fs.readFileSync(MASTER_LOG_FILE, 'utf8');
            let allEvents = [];

            // Split by newlines and parse each line
            content.split('\n').forEach(line => {
                if (line.trim()) {
                    try {
                        const event = JSON.parse(line);
                        // Filter events by date
                        const eventDate = (event.serverTimestamp || event.timestamp || '').split('T')[0];
                        if (eventDate === dateStr) {
                            allEvents.push(event);
                        }
                    } catch (e) {
                        // Skip malformed lines
                    }
                }
            });

            return allEvents;

        } catch (error) {
            console.error('Error in getDailyLogs:', error);
            return [];
        }
    },

    /**
     * Helper: Get logs for a date range (Inclusive)
     */
    getLogsForRange: (startDate, endDate) => {
        try {
            if (!fs.existsSync(MASTER_LOG_FILE)) return [];

            const content = fs.readFileSync(MASTER_LOG_FILE, 'utf8');
            let allEvents = [];

            const start = new Date(startDate);
            const end = new Date(endDate);

            // Read all events and filter by date range
            content.split('\n').forEach(line => {
                if (line.trim()) {
                    try {
                        const event = JSON.parse(line);
                        const eventDate = new Date((event.serverTimestamp || event.timestamp || '').split('T')[0]);

                        // Check if event is within date range
                        if (eventDate >= start && eventDate <= end) {
                            allEvents.push(event);
                        }
                    } catch (e) {
                        // Skip malformed lines
                    }
                }
            });

            return allEvents;

        } catch (error) {
            console.error('Error in getLogsForRange:', error);
            return [];
        }
    },

    /**
     * Aggregates stats for a given time range.
     * @param {string} scope - 'today', 'week', 'month', 'year'
     * @returns {Object} - Aggregated stats object.
     */
    getAggregatedStats: (scope = 'today') => {
        const stats = {
            pageViews: {},
            topVideos: {},
            recentActivity: [],
            heatmap: Array(24).fill(0),
            totalEvents: 0,
            scope: scope
        };

        try {
            const today = new Date();
            let startDate = new Date(today);

            // Determine Start Date
            switch (scope) {
                case 'week':
                    startDate.setDate(today.getDate() - 7);
                    break;
                case 'month':
                    startDate.setDate(today.getDate() - 30);
                    break;
                case 'year':
                    startDate.setDate(today.getDate() - 365);
                    break;
                case 'today':
                default:
                    startDate = new Date(today); // Start is today
                    break;
            }

            const events = analyticsService.getLogsForRange(startDate, today);
            stats.totalEvents = events.length;

            events.forEach(e => {
                // 1. Page Views
                if (e.eventType === 'page_view') {
                    const url = e.url || '/';
                    stats.pageViews[url] = (stats.pageViews[url] || 0) + 1;
                }

                // 2. Heatmap (Hour of Day)
                if (e.timestamp) {
                    const hour = new Date(e.timestamp).getHours();
                    if (hour >= 0 && hour < 24) {
                        stats.heatmap[hour]++;
                    }
                }

                // 3. Video Engagement
                if (e.eventType === 'video_heartbeat' || e.eventType === 'video_start') {
                    const title = e.videoTitle || 'Unknown Video';
                    if (!stats.topVideos[title]) {
                        stats.topVideos[title] = { views: 0, watchTime: 0 };
                    }
                    if (e.eventType === 'video_start') {
                        stats.topVideos[title].views++;
                    }
                    // Estimate watch time: each heartbeat is ~15s
                    if (e.eventType === 'video_heartbeat') {
                        stats.topVideos[title].watchTime += 15;
                    }
                }
            });

            // Sort and slice recent activity (newest first)
            stats.recentActivity = events
                .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
                .slice(0, 50);

            return stats;

        } catch (error) {
            console.error('Error in getAggregatedStats:', error);
            return stats;
        }
    }
};

module.exports = analyticsService;

