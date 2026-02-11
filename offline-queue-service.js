const fs = require('fs');
const path = require('path');
const serviceLogger = require('./service-logger');

// Queue file location
const QUEUE_DIR = path.join(__dirname, 'data', 'queue');
const QUEUE_FILE = path.join(QUEUE_DIR, 'attendance_queue.json');

// Ensure directory exists
if (!fs.existsSync(QUEUE_DIR)) {
    fs.mkdirSync(QUEUE_DIR, { recursive: true });
}

// Load queue from file
function loadQueue() {
    try {
        if (fs.existsSync(QUEUE_FILE)) {
            const content = fs.readFileSync(QUEUE_FILE, 'utf8');
            return JSON.parse(content);
        }
    } catch (err) {
        console.error('[QUEUE] Error loading queue:', err);
    }
    return [];
}

// Save queue to file
function saveQueue(queue) {
    try {
        fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue, null, 2), 'utf8');
    } catch (err) {
        console.error('[QUEUE] Error saving queue:', err);
    }
}

const offlineQueueService = {

    // Add attendance check-in to queue
    addToQueue: async (studentId, date) => {
        const queue = loadQueue();

        // Generate unique ID
        const id = `${Date.now()}_checkin_${studentId}`;

        // Check for duplicates (same student + date within last hour)
        const oneHourAgo = Date.now() - (60 * 60 * 1000);
        const duplicate = queue.find(item =>
            item.studentId === studentId &&
            item.date === date &&
            new Date(item.timestamp).getTime() > oneHourAgo
        );

        if (duplicate) {
            console.log('[QUEUE] Duplicate check-in detected, not adding');
            return false;
        }

        // Add to queue
        queue.push({
            id: id,
            studentId: studentId,
            date: date,
            timestamp: new Date().toISOString(),
            retryCount: 0,
            status: 'pending'
        });

        saveQueue(queue);
        console.log(`[QUEUE] Added check-in to queue: ${studentId}`);

        // Log to service log
        serviceLogger.logQueueEvent('item_added', {
            studentId: studentId,
            date: date,
            queueSize: queue.length
        });

        return true;
    },

    // Process all pending check-ins
    processQueue: async () => {
        const queue = loadQueue();
        const pendingOps = queue.filter(op => op.status === 'pending');

        if (pendingOps.length === 0) {
            return { processed: 0, successful: 0, failed: 0, pending: 0 };
        }

        console.log(`[QUEUE] Processing ${pendingOps.length} pending check-ins...`);

        // Log queue processing start
        serviceLogger.logQueueEvent('processing_started', {
            pendingCount: pendingOps.length
        });

        let successful = 0;
        let failed = 0;

        for (const op of pendingOps) {
            try {
                const googleSheetsService = require('./google-sheets-service');
                const result = await googleSheetsService.markAttendanceByStudentId(op.studentId);

                if (result === true) {
                    // Remove from queue
                    const index = queue.findIndex(item => item.id === op.id);
                    if (index !== -1) {
                        queue.splice(index, 1);
                    }
                    successful++;
                    console.log(`[QUEUE] Successfully processed check-in for ${op.studentId}`);
                } else {
                    // Increment retry count
                    op.retryCount++;
                    if (op.retryCount > 10) {
                        op.status = 'failed';
                        console.log(`[QUEUE] Max retries reached for ${op.id}`);
                    }
                    failed++;
                }

            } catch (error) {
                op.retryCount++;
                failed++;
                console.error(`[QUEUE] Error processing ${op.id}:`, error.message);
            }
        }

        saveQueue(queue);

        const result = {
            processed: pendingOps.length,
            successful: successful,
            failed: failed,
            pending: queue.filter(op => op.status === 'pending').length
        };

        // Log queue processing completion
        serviceLogger.logQueueEvent('processing_completed', result);

        return result;
    },

    // Get queue statistics
    getQueueStatus: async () => {
        const queue = loadQueue();

        return {
            total: queue.length,
            pending: queue.filter(op => op.status === 'pending').length,
            failed: queue.filter(op => op.status === 'failed').length,
            operations: queue.map(op => ({
                id: op.id,
                studentId: op.studentId,
                date: op.date,
                timestamp: op.timestamp,
                retryCount: op.retryCount,
                status: op.status
            }))
        };
    }
};

module.exports = offlineQueueService;
