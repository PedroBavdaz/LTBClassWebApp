const fs = require('fs');
const path = require('path');
const os = require('os');

// Service log file location
const LOG_DIR = path.join(__dirname, 'data', 'logs');
const SERVICE_LOG_FILE = path.join(LOG_DIR, 'service.jsonl');

// Ensure directory exists
if (!fs.existsSync(LOG_DIR)) {
    fs.mkdirSync(LOG_DIR, { recursive: true });
}

/**
 * Service Logger
 * Logs system-level events (WiFi status, queue processing, server events)
 * Separate from student activity logs
 */
const serviceLogger = {

    /**
     * Log a service event
     * @param {string} eventType - Type of event (e.g., 'wifi_connected', 'queue_processed', 'server_error')
     * @param {Object} data - Additional event data
     */
    log: (eventType, data = {}) => {
        try {
            // Always log to console
            const prefix = '[SERVICE-LOG]';
            if (eventType.includes('error')) {
                console.error(prefix, eventType, data);
            } else if (eventType.includes('warn')) {
                console.warn(prefix, eventType, data);
            } else {
                console.log(prefix, eventType, data);
            }

            // Only write to file if logging is enabled (check environment variable)
            const loggingEnabled = process.env.ENABLE_SERVICE_LOGGING !== 'false';
            if (!loggingEnabled) {
                return; // Skip file writing to save storage
            }

            const entry = {
                timestamp: new Date().toISOString(),
                eventType: eventType,
                hostname: os.hostname(),
                ...data
            };

            const line = JSON.stringify(entry) + '\n';

            fs.appendFile(SERVICE_LOG_FILE, line, (err) => {
                if (err) console.error('[SERVICE-LOG] Error writing to service log:', err);
            });

        } catch (error) {
            console.error('[SERVICE-LOG] Failed to log event:', error);
        }
    },

    /**
     * Log WiFi/network status change
     */
    logNetworkStatus: (isOnline, details = {}) => {
        serviceLogger.log(isOnline ? 'network_online' : 'network_offline', {
            online: isOnline,
            ...details
        });
    },

    /**
     * Log queue processing event
     */
    logQueueEvent: (action, stats = {}) => {
        serviceLogger.log('queue_' + action, stats);
    },

    /**
     * Log server startup
     */
    logServerStart: (port, mode) => {
        serviceLogger.log('server_started', {
            port: port,
            deploymentMode: mode,
            nodeVersion: process.version,
            platform: process.platform
        });
    },

    /**
     * Log server error
     */
    logError: (errorType, error) => {
        serviceLogger.log('server_error', {
            errorType: errorType,
            message: error.message,
            stack: error.stack
        });
    },

    /**
     * Get service logs for a date range
     */
    getLogs: (startDate, endDate) => {
        try {
            if (!fs.existsSync(SERVICE_LOG_FILE)) return [];

            const content = fs.readFileSync(SERVICE_LOG_FILE, 'utf8');
            let logs = [];

            const start = new Date(startDate);
            const end = new Date(endDate);

            content.split('\n').forEach(line => {
                if (line.trim()) {
                    try {
                        const entry = JSON.parse(line);
                        const entryDate = new Date(entry.timestamp.split('T')[0]);

                        if (entryDate >= start && entryDate <= end) {
                            logs.push(entry);
                        }
                    } catch (e) {
                        // Skip malformed lines
                    }
                }
            });

            return logs;

        } catch (error) {
            console.error('[SERVICE-LOG] Error reading logs:', error);
            return [];
        }
    }
};

module.exports = serviceLogger;
