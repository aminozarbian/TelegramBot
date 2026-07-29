/**
 * Structured diagnostics for PDF/report send flow.
 * Writes to pdf-send.log (all steps) and error.log (skips/failures).
 */
const fs = require('fs');
const path = require('path');
const logger = require('./logger');

const LOG_DIR = path.join(__dirname, '../../logs');
const PDF_SEND_LOG = path.join(LOG_DIR, 'pdf-send.log');

function ensureLogDir() {
    if (!fs.existsSync(LOG_DIR)) {
        fs.mkdirSync(LOG_DIR, { recursive: true });
    }
}

function formatDetails(details) {
    if (!details || typeof details !== 'object') return '';
    try {
        return JSON.stringify(details);
    } catch {
        return String(details);
    }
}

function writePdfSendLog(level, message, details = {}) {
    ensureLogDir();
    const entry = {
        timestamp: new Date().toISOString(),
        level,
        message,
        ...details,
    };

    const line = JSON.stringify(entry) + '\n';
    fs.appendFile(PDF_SEND_LOG, line, () => {});

    const human = details.scheduleId
        ? `[PDF] [${details.command || 'unknown'}] [schedule=${details.scheduleId}] ${message} ${formatDetails(details)}`
        : `[PDF] ${message} ${formatDetails(details)}`;

    if (level === 'error') {
        logger.error(human);
    } else if (level === 'warn') {
        logger.warn(human);
    } else {
        logger.info(human);
    }
}

function logPdfStep(command, step, details = {}) {
    writePdfSendLog('info', step, { command, ...details });
}

function logPdfSkipped(command, reason, details = {}) {
    writePdfSendLog('warn', `SKIPPED: ${reason}`, { command, reason, ...details });
}

function logPdfError(command, step, error, details = {}) {
    const errMsg = error?.message || String(error);
    const stack = error?.stack || undefined;
    writePdfSendLog('error', `FAILED at ${step}: ${errMsg}`, {
        command,
        step,
        error: errMsg,
        stack,
        ...details,
    });
}

function logPdfSent(command, details = {}) {
    writePdfSendLog('info', 'PDF sent successfully', { command, outcome: 'sent', ...details });
}

function logSchedulerCheck(details = {}) {
    writePdfSendLog('info', 'Scheduler check', { command: 'scheduler', ...details });
}

function logDispatchStep(step, details = {}) {
    writePdfSendLog('info', step, { command: 'dispatchMessage', ...details });
}

function logDispatchSkipped(reason, details = {}) {
    writePdfSendLog('warn', `DISPATCH SKIPPED: ${reason}`, { command: 'dispatchMessage', reason, ...details });
}

function logDispatchError(step, error, details = {}) {
    logPdfError('dispatchMessage', step, error, details);
}

module.exports = {
    logPdfStep,
    logPdfSkipped,
    logPdfError,
    logPdfSent,
    logSchedulerCheck,
    logDispatchStep,
    logDispatchError,
    logDispatchSkipped,
    PDF_SEND_LOG,
};
