/**
 * SendTelegramTtsGetData - Central dispatcher for all Telegram message sending.
 * Reads platform config, resolves command properties by alias,
 * does template placeholder replacement, and sends via the appropriate method.
 * 
 * This file is unchanged from original - it handles Telegram sending logic
 * which runs on the outside-Iran server.
 */
const CommandSchedule = require('../models/CommandSchedule');
const platformConfig = require('../config/platform');
const { getPlatformSender } = require('../jobs/platform');
const { resolveProperties, getProperty, stripHtml } = require('../utils/helpers');
const logger = require('../utils/logger');
const DEFAULT_SEND_TIMEOUT_MS = 20000;
const DEFAULT_FILE_SEND_TIMEOUT_MS = 120000;

function getSendTimeoutMs(typeMessage) {
    if (typeMessage && (typeMessage.type === 'document' || typeMessage.type === 'file')) {
        return parseTimeoutMs(process.env.PLATFORM_FILE_SEND_TIMEOUT_MS, DEFAULT_FILE_SEND_TIMEOUT_MS);
    }
    return parseTimeoutMs(process.env.PLATFORM_SEND_TIMEOUT_MS, DEFAULT_SEND_TIMEOUT_MS);
}

function parseTimeoutMs(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function withTimeout(promise, timeoutMs, label) {
    return Promise.race([
        promise,
        new Promise((_, reject) => {
            setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
        }),
    ]);
}

/**
 * Escape Telegram Markdown special characters.
 */
function escapeMarkdown(text) {
    if (!text) return '';
    return text.replace(/([_*`\[])/g, '\\$1');
}

/**
 * Send methods map
 */
const sendMethods = {
    sendMessage: async (sender, params, platform) => {
        const baseText = stripHtml(params.text);
        const text = platform === 'Telegram' ? escapeMarkdown(baseText) : baseText;
        await sender.sendMessage(params.chatId, text);
    },
    sendSticker: async (sender, params) => {
        await sender.sendSticker(params.chatId, params.sticker);
    },
    sendPhoto: async (sender, params, platform) => {
        const rawCaption = stripHtml(params.text || '');
        const caption = platform === 'Telegram' ? escapeMarkdown(rawCaption) : rawCaption;
        if (params.path) {
            const filePath = Array.isArray(params.path) ? params.path[0] : params.path;
            await sender.sendPhoto(params.chatId, filePath, caption);
        } else {
            await sender.sendMessage(params.chatId, caption);
        }
    },
    sendDocument: async (sender, params, platform) => {
        const rawCaption = stripHtml(params.text || '');
        const caption = platform === 'Telegram' ? escapeMarkdown(rawCaption) : rawCaption;
        if (params.path) {
            const filePath = Array.isArray(params.path) ? params.path[0] : params.path;
            await sender.sendDocument(params.chatId, filePath, caption);
        } else {
            await sender.sendMessage(params.chatId, caption);
        }
    },
};

/**
 * Dispatch a message via Telegram based on platform config and schedule properties.
 */
const dispatchMessage = async (scheduleId, typeMessageName, options = {}) => {
    const { data = [], path = null, nameKala = null } = options;

    try {
        logger.info(`dispatchMessage: schedule=${scheduleId}, type=${typeMessageName}, nameKala=${nameKala || 'none'}`);

        const typeMessage = platformConfig.tts_type[typeMessageName];
        if (!typeMessage) {
            logger.error(`Invalid type_message: ${typeMessageName}`);
            return { success: false, error: `Invalid type_message: ${typeMessageName}` };
        }

        const commandName = typeMessage.command_name || typeMessageName;

        const schedule = await CommandSchedule.findById(scheduleId)
            .populate('command_properties');

        if (!schedule) {
            logger.error(`Schedule ${scheduleId} not found for dispatchMessage`);
            return { success: false, error: 'Schedule not found' };
        }

        const props = await resolveProperties(schedule.command_properties);
        logger.info(`dispatchMessage: resolved ${Object.keys(props).length} properties`);

        // Handle filter
        if (typeMessage.filter && nameKala) {
            const showValues = getProperty(props, 'show');
            const searchType = schedule.search_type;

            if (showValues && showValues !== 'همه' && searchType !== 'همه') {
                const showList = Array.isArray(showValues) ? showValues : [showValues];
                const matchesFilter = showList.some(s => 
                    new RegExp(`.*${s}.*`, 'i').test(nameKala)
                );

                if (searchType === 'بجز') {
                    if (matchesFilter) {
                        return { success: true, skipped: true, reason: 'Filtered out (بجز mode)' };
                    }
                } else {
                    if (!matchesFilter) {
                        return { success: true, skipped: true, reason: 'Filtered out (not matching show filter)' };
                    }
                }
            }
        }

        // Build data message from type_message.arg using property aliases
        const dataMessage = {};
        for (const [paramName, propAlias] of Object.entries(typeMessage.arg)) {
            dataMessage[paramName] = getProperty(props, propAlias) || null;
        }

        const platform = dataMessage.platform || 'Telegram';
        delete dataMessage.platform;

        // Format chatId for Telegram usernames/channels, but preserve Rubika ids as-is.
        if (dataMessage.chatId && platform === 'Telegram') {
            const id = String(dataMessage.chatId).trim();
            const isNumericId = /^-?\d+$/.test(id);
            if (!dataMessage.chatId.toString().startsWith('@') && !isNumericId) {
                dataMessage.chatId = '@' + id;
            } else if (isNumericId) {
                dataMessage.chatId = id;
            }
        }

        // Do search/replace on text template
        if (typeMessage.search && data.length > 0 && dataMessage.text) {
            const searchPatterns = typeMessage.search;
            let text = dataMessage.text;
            for (let i = 0; i < Math.min(searchPatterns.length, data.length); i++) {
                text = text.replace(new RegExp(searchPatterns[i], 'g'), data[i]);
            }
            dataMessage.text = text;
        }

        if (path) {
            dataMessage.path = path;
        }

        const platformMethods = platformConfig.platforms[platform];
        if (!platformMethods) {
            logger.error(`Unknown platform: ${platform}`);
            return { success: false, error: `Unknown platform: ${platform}` };
        }

        const sendMethodName = platformMethods[typeMessage.type];
        const sendFn = sendMethods[sendMethodName];
        if (!sendFn) {
            logger.error(`Unknown send method: ${sendMethodName}`);
            return { success: false, error: `Unknown send method: ${sendMethodName}` };
        }

        const sender = getPlatformSender(platform);
        if (!sender) {
            logger.error(`No sender registered for platform: ${platform}`);
            return { success: false, error: `No sender registered for platform: ${platform}` };
        }

        logger.info(`Dispatching ${typeMessage.type} to ${dataMessage.chatId} via ${sendMethodName}`);
        const sendTimeoutMs = getSendTimeoutMs(typeMessage);
        await withTimeout(
            sendFn(sender, dataMessage, platform),
            sendTimeoutMs,
            `${platform} ${sendMethodName} (${typeMessage.type})`
        );

        return { success: true, sent: true, type: typeMessage.type, chatId: dataMessage.chatId };

    } catch (error) {
        logger.error(`SendTelegramTtsGetData.dispatchMessage failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

const execute = async (schedule) => {
    logger.info('SendTelegramTtsGetData: config schedule loaded (no direct execution needed)');
    return { success: true, sent: false, note: 'Config container - dispatched by other commands via dispatchMessage()' };
};

module.exports = { execute, dispatchMessage };
