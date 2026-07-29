/**
 * Helper utilities - mirrors Laravel's helper functions
 */
const fs = require('fs');
const path = require('path');
const CommandPropertyList = require('../models/CommandPropertyList');

const STICKER_DIR = path.join(__dirname, '../../stickers');

/**
 * Convert English/Arabic numerals to Persian (Farsi) numerals
 * @param {string|number} input 
 * @returns {string}
 */
const convertNumbersToFarsi = (input) => {
    const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    return String(input).replace(/[0-9]/g, (d) => persianDigits[parseInt(d)]);
};

/**
 * Strip HTML tags from a string (convert HTML to plain text)
 * @param {string} html 
 * @returns {string}
 */
const stripHtml = (html) => {
    if (!html) return '';
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>\s*<p>/gi, '\n')
        .replace(/<p>/gi, '')
        .replace(/<\/p>/gi, '\n')
        .replace(/&nbsp;/gi, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

/**
 * Format number with commas (thousands separator)
 * @param {number} num 
 * @returns {string}
 */
const numberFormat = (num) => {
    if (num === null || num === undefined || isNaN(num)) return '0';
    return Number(num).toLocaleString('en-US');
};

// Cache for property list alias -> sql_id mapping
let propertyListCache = null;

/**
 * Get property list alias mapping (sql_id -> alias)
 * @returns {Object} Map of sql_id -> alias
 */
const getPropertyListMap = async () => {
    if (propertyListCache) return propertyListCache;
    const lists = await CommandPropertyList.find({});
    propertyListCache = {};
    for (const list of lists) {
        propertyListCache[list.sql_id] = list.alias;
    }
    return propertyListCache;
};

/**
 * Clear the property list cache
 */
const clearPropertyListCache = () => {
    propertyListCache = null;
};

/**
 * Resolve a schedule's command properties into a map of alias -> value
 * @param {Array} commandProperties - Array of populated CommandProperty documents
 * @returns {Object} Map of { alias: value, ... }
 */
const resolveProperties = async (commandProperties) => {
    if (!commandProperties || commandProperties.length === 0) return {};

    const listMap = await getPropertyListMap();
    const result = {};

    for (const prop of commandProperties) {
        const listId = prop.command_property_list_id;
        const alias = listMap[listId];
        if (alias) {
            if (result[alias] !== undefined) {
                if (!Array.isArray(result[alias])) {
                    result[alias] = [result[alias]];
                }
                result[alias].push(prop.value);
            } else {
                result[alias] = prop.value;
            }
        }
    }

    return result;
};

/**
 * Get a single property value by alias from resolved properties
 * @param {Object} resolvedProps
 * @param {string} alias
 * @param {*} defaultValue
 * @returns {*}
 */
const getProperty = (resolvedProps, alias, defaultValue = null) => {
    const val = resolvedProps[alias];
    if (val === undefined || val === null) return defaultValue;
    if (Array.isArray(val)) return val[0];
    return val;
};

/**
 * Resolve a sticker property to a local file path when possible.
 * Supports absolute paths, stickers/start.webp, or bare names like start.webp / start.
 * @param {string} stickerValue
 * @returns {string}
 */
const resolveStickerPath = (stickerValue) => {
    if (!stickerValue || typeof stickerValue !== 'string') return stickerValue;

    const trimmed = stickerValue.trim();
    if (fs.existsSync(trimmed)) return trimmed;

    const basename = path.basename(trimmed);
    const candidates = [
        path.join(STICKER_DIR, trimmed),
        path.join(STICKER_DIR, basename),
    ];

    if (!basename.includes('.')) {
        candidates.push(path.join(STICKER_DIR, `${basename}.webp`));
    }

    for (const candidate of candidates) {
        if (fs.existsSync(candidate)) return candidate;
    }

    return trimmed;
};

/**
 * Telegram may accept a file upload but drop the connection before our client gets a response.
 */
const isAmbiguousTelegramUploadError = (message) => {
    if (!message) return false;
    return /timed out|ECONNRESET|ECONNREFUSED|socket hang up|EPIPE|ETIMEDOUT|network/i.test(String(message));
};

/**
 * Keep cache when upload outcome is uncertain so the scheduler does not send duplicate PDFs.
 */
const finalizeReportSendCache = (cache, cacheKey, result, context = {}) => {
    const { logPdfStep, logPdfSkipped } = require('./pdfSendDiagnostic');
    const cmd = context.command || 'report';
    const scheduleId = context.scheduleId;

    if (result && result.success && result.sent) {
        logPdfStep(cmd, 'Dispatch succeeded, cache kept 24h', { scheduleId, cacheKey, chatId: result.chatId });
        setTimeout(() => cache.delete(cacheKey), 24 * 60 * 60 * 1000);
        return;
    }

    if (result?.skipped) {
        logPdfSkipped(cmd, result.reason || 'Dispatch skipped by filter', { scheduleId, cacheKey, result });
        cache.delete(cacheKey);
        return;
    }

    if (isAmbiguousTelegramUploadError(result?.error)) {
        const logger = require('./logger');
        logger.warn(`Telegram upload outcome uncertain; keeping send cache to avoid duplicate PDF: ${result?.error}`);
        logPdfSkipped(cmd, `Upload uncertain (keeping cache): ${result?.error}`, { scheduleId, cacheKey });
        setTimeout(() => cache.delete(cacheKey), 24 * 60 * 60 * 1000);
        return;
    }

    logPdfSkipped(cmd, `Dispatch failed, cache cleared: ${result?.error || 'unknown'}`, {
        scheduleId, cacheKey, result,
    });
    cache.delete(cacheKey);
};

module.exports = {
    convertNumbersToFarsi,
    stripHtml,
    numberFormat,
    getPropertyListMap,
    clearPropertyListCache,
    resolveProperties,
    getProperty,
    resolveStickerPath,
    isAmbiguousTelegramUploadError,
    finalizeReportSendCache,
};
