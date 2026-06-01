const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

const RUBIKA_API_BASE_URL = 'https://botapi.rubika.ir/v3';
const RUBIKA_FILE_TYPES = {
    photo: 'Image',
    document: 'File',
    sticker: 'Image',
};

const DEFAULT_RUBIKA_SEND_RETRY_DELAY_MS = 5000;
const DEFAULT_RUBIKA_SEND_RETRY_MAX_DELAY_MS = 60000;
const RUBIKA_MEDIA_SEND_MAX_ATTEMPTS = 5;
const RUBIKA_MEDIA_SEND_RETRY_DELAY_MS = 60 * 1000;
const DEFAULT_RUBIKA_DOCUMENT_SEND_TIMEOUT_MS = 60000;

function parseRetryNumber(value, fallback) {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseTimeoutMs(value, fallback) {
    if (value === undefined || value === null || value === '') {
        return fallback;
    }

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

function getRubikaSendRetryConfig() {
    return {
        maxAttempts: parseRetryNumber(process.env.RUBIKA_FILE_SEND_MAX_ATTEMPTS, 5),
        delayMs: parseRetryNumber(process.env.RUBIKA_FILE_SEND_RETRY_DELAY_MS, DEFAULT_RUBIKA_SEND_RETRY_DELAY_MS),
        maxDelayMs: parseRetryNumber(
            process.env.RUBIKA_FILE_SEND_RETRY_MAX_DELAY_MS,
            DEFAULT_RUBIKA_SEND_RETRY_MAX_DELAY_MS
        ),
    };
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function isStickerFolderLocalFile(mediaPath) {
    return (
        typeof mediaPath === 'string' &&
        fs.existsSync(mediaPath) &&
        mediaPath.includes(`${path.sep}sticker${path.sep}`)
    );
}

function shouldRetryRubikaFileSend(error) {
    const message = error && error.message ? error.message : '';
    const permanentErrorPatterns = [
        'RUBIKA_BOT_TOKEN is not configured',
        ' is required',
        ' must be a string',
        'are not supported by this service',
        'requestSendFile response is missing upload_url',
    ];

    return !permanentErrorPatterns.some(pattern => message.includes(pattern));
}

async function retryRubikaFileSend(operation, description) {
    const retryConfig = getRubikaSendRetryConfig();
    let attempt = 1;

    while (true) {
        try {
            return await operation(attempt);
        } catch (error) {
            if (!shouldRetryRubikaFileSend(error)) {
                throw error;
            }

            const maxAttemptsReached = retryConfig.maxAttempts > 0 && attempt >= retryConfig.maxAttempts;
            if (maxAttemptsReached) {
                logger.error(
                    `Rubika ${description} failed after ${attempt} attempt(s): ${error.message}`
                );
                throw error;
            }

            const delayMs = Math.min(
                retryConfig.delayMs * attempt,
                retryConfig.maxDelayMs
            );
            const maxAttemptsText = retryConfig.maxAttempts > 0 ? retryConfig.maxAttempts : 'unlimited';
            logger.warn(
                `Rubika ${description} attempt ${attempt}/${maxAttemptsText} failed: ${error.message}. ` +
                `Retrying in ${delayMs}ms`
            );
            await sleep(delayMs);
            attempt += 1;
        }
    }
}

async function retryRubikaFileSendUntilSuccess(
    operation,
    description,
    delayMs = DEFAULT_RUBIKA_SEND_RETRY_DELAY_MS,
    maxAttempts = 5
) {
    let attempt = 1;
    while (attempt <= maxAttempts) {
        try {
            return await operation(attempt);
        } catch (error) {
            if (!shouldRetryRubikaFileSend(error)) {
                throw error;
            }
            if (attempt >= maxAttempts) {
                logger.error(`Rubika ${description} failed after ${attempt} attempt(s): ${error.message}`);
                throw error;
            }
            logger.warn(
                `Rubika ${description} attempt ${attempt}/${maxAttempts} failed: ${error.message}. ` +
                `Retrying in ${delayMs}ms`
            );
            await sleep(delayMs);
            attempt += 1;
        }
    }
}

async function retryRubikaMediaWithLongPause(operation, description) {
    let attempt = 1;
    while (attempt <= RUBIKA_MEDIA_SEND_MAX_ATTEMPTS) {
        try {
            return await operation(attempt);
        } catch (error) {
            if (!shouldRetryRubikaFileSend(error)) {
                throw error;
            }

            if (attempt >= RUBIKA_MEDIA_SEND_MAX_ATTEMPTS) {
                logger.error(`Rubika ${description} failed after ${attempt} attempt(s): ${error.message}`);
                throw error;
            }
            logger.warn(
                `Rubika ${description} attempt ${attempt}/${RUBIKA_MEDIA_SEND_MAX_ATTEMPTS} failed: ${error.message}. ` +
                `Retrying in ${RUBIKA_MEDIA_SEND_RETRY_DELAY_MS}ms`
            );
            await sleep(RUBIKA_MEDIA_SEND_RETRY_DELAY_MS);
            attempt += 1;
        }
    }
}

class RubikaBot {
    constructor(token) {
        if (!token) {
            throw new Error('RUBIKA_BOT_TOKEN is not configured');
        }

        this.token = token;
        this.baseURL = RUBIKA_API_BASE_URL;
    }

    async request(method, payload = {}) {
        try {
            const response = await axios.post(
                `${this.baseURL}/${this.token}/${method}`,
                payload,
                {
                    headers: {
                        'Content-Type': 'application/json',
                    },
                }
            );

            const result = response.data;
            logger.info(`Rubika ${method} raw response: ${JSON.stringify(result)}`);

            if (!result || result.status !== 'OK') {
                throw new Error(`Rubika ${method} returned non-OK status: ${JSON.stringify(result)}`);
            }

            return result;
        } catch (error) {
            const apiError = error.response && error.response.data ? error.response.data : error.message;
            logger.error(`Rubika ${method} failed: ${JSON.stringify(apiError)}`);
            throw error;
        }
    }

    async requestSendFile(fileType) {
        return this.request('requestSendFile', { type: fileType });
    }

    async uploadFile(filePath, fileType) {
        if (!fs.existsSync(filePath)) {
            throw new Error(`File not found at ${filePath}`);
        }

        const fileInfo = await this.requestSendFile(fileType);
        logger.info(`Rubika requestSendFile raw response: ${JSON.stringify(fileInfo)}`);
        const uploadData = normalizeRubikaUploadResponse(fileInfo);
        const form = new FormData();
        form.append('file', fs.createReadStream(filePath));

        const finalUploadResponse = await axios.post(uploadData.uploadUrl, form, {
            headers: form.getHeaders(),
            maxContentLength: Infinity,
            maxBodyLength: Infinity,
        });

        logger.info(`Rubika upload raw response: ${JSON.stringify(finalUploadResponse && finalUploadResponse.data)}`);

        const uploadedFileId = extractRubikaFileId(
            finalUploadResponse && finalUploadResponse.data,
            uploadData.fileId
        );

        if (!uploadedFileId) {
            throw new Error('Rubika upload completed but no file_id was returned');
        }

        return uploadedFileId;
    }

    async sendMessage(chatId, text, options = {}) {
        return this.request('sendMessage', {
            chat_id: chatId,
            text,
            ...options,
        });
    }

    async sendFile(chatId, fileId, caption, options = {}) {
        return this.request('sendFile', {
            chat_id: chatId,
            file_id: fileId,
            ...(caption ? { text: caption } : {}),
            ...options,
        });
    }
}

function normalizeRubikaUploadResponse(response) {
    if (!response || typeof response !== 'object') {
        throw new Error('Rubika requestSendFile returned an invalid response');
    }

    const payload = response.data && typeof response.data === 'object' ? response.data : response;
    logger.info(`Rubika requestSendFile normalized payload keys: ${Object.keys(payload).join(',')}`);
    const uploadUrl = payload.upload_url || payload.uploadUrl || payload.url;
    const fileId = payload.file_id || payload.fileId || payload.id;
    const accessHashSend = payload.access_hash_send || payload.accessHashSend || payload.access_hash;

    if (!uploadUrl) {
        throw new Error(
            `Rubika requestSendFile response is missing upload_url. Keys: ${Object.keys(payload).join(',')}`
        );
    }

    return {
        uploadUrl,
        fileId,
        accessHashSend,
    };
}

function extractRubikaFileId(response, fallbackFileId) {
    if (fallbackFileId) {
        return fallbackFileId;
    }

    if (!response || typeof response !== 'object') {
        return null;
    }

    const candidates = [
        response.file_id,
        response.fileId,
        response.id,
        response.data && response.data.file_id,
        response.data && response.data.fileId,
        response.data && response.data.id,
        response.result && response.result.file_id,
        response.result && response.result.fileId,
        response.result && response.result.id,
    ];

    for (const candidate of candidates) {
        if (candidate) {
            return candidate;
        }
    }

    return null;
}

let bot;

const initBot = () => {
    if (!bot && process.env.RUBIKA_BOT_TOKEN) {
        bot = new RubikaBot(process.env.RUBIKA_BOT_TOKEN);
        logger.info('Rubika Bot initialized');
    }

    if (!bot) {
        throw new Error('RUBIKA_BOT_TOKEN is not configured');
    }
};

const resolveRubikaMedia = async (media, kind) => {
    if (!media) {
        throw new Error(`${kind} is required`);
    }

    if (typeof media !== 'string') {
        throw new Error(`${kind} must be a string`);
    }

    if (!fs.existsSync(media)) {
        return media;
    }

    const rubikaFileType = RUBIKA_FILE_TYPES[kind];
    if (!rubikaFileType) {
        throw new Error(
            `Rubika local ${kind} uploads are not supported by this service yet. Pass a Rubika media id instead.`
        );
    }

    const resolvedPath = path.resolve(media);
    logger.info(`Uploading Rubika ${kind} from ${resolvedPath}`);
    return bot.uploadFile(resolvedPath, rubikaFileType);
}

const sendMessage = async (chatId, text, options = {}) => {
    initBot();

    try {
        const response = await bot.sendMessage(chatId, text, options);
        if (!response || response.status !== 'OK') {
            throw new Error(`Rubika sendMessage failed: ${JSON.stringify(response)}`);
        }
        if (!response.data || !response.data.message_id) {
            logger.warn(`Rubika sendMessage returned OK without message_id: ${JSON.stringify(response)}`);
        }
        logger.info(`Rubika message sent to ${chatId}`);
        return response;
    } catch (error) {
        logger.error(`Error sending Rubika message: ${error.message}`);
        throw error;
    }
};

const sendPhoto = async (chatId, photo, caption, options = {}) => {
    initBot();

    try {
        const sendOperation = async attempt => {
            logger.info(`Rubika photo send attempt ${attempt} to ${chatId}`);
            const photoId = await resolveRubikaMedia(photo, 'photo');
            const response = await bot.sendFile(chatId, photoId, caption, options);
            if (!response.data || !response.data.message_id) {
                throw new Error(`Rubika sendFile(photo) did not return message_id: ${JSON.stringify(response)}`);
            }
            logger.info(`Rubika photo sent to ${chatId}`);
            return response;
        };

        return await retryRubikaMediaWithLongPause(sendOperation, 'photo send');
    } catch (error) {
        logger.error(`Error sending Rubika photo: ${error.message}`);
        throw error;
    }
};

const sendDocument = async (chatId, document, caption, options = {}) => {
    initBot();

    try {
        return await retryRubikaMediaWithLongPause(async attempt => {
            logger.info(`Rubika document send attempt ${attempt} to ${chatId}`);
            const documentId = await resolveRubikaMedia(document, 'document');
            const timeoutMs = parseTimeoutMs(
                process.env.RUBIKA_DOCUMENT_SEND_TIMEOUT_MS,
                DEFAULT_RUBIKA_DOCUMENT_SEND_TIMEOUT_MS
            );
            const response = await withTimeout(
                bot.sendFile(chatId, documentId, caption, options),
                timeoutMs,
                'Rubika sendDocument'
            );
            if (!response.data || !response.data.message_id) {
                throw new Error(`Rubika sendFile(document) did not return message_id: ${JSON.stringify(response)}`);
            }
            logger.info(`Rubika document sent to ${chatId}`);
            return response;
        }, 'document send');
    } catch (error) {
        logger.error(`Error sending Rubika document: ${error.message}`);
        throw error;
    }
};

const sendSticker = async (chatId, sticker, options = {}) => {
    initBot();

    try {
        const sendOperation = async attempt => {
            logger.info(`Rubika sticker send attempt ${attempt} to ${chatId}`);
            const stickerId = await resolveRubikaMedia(sticker, 'sticker');
            const response = await bot.sendFile(chatId, stickerId, null, options);
            if (!response.data || !response.data.message_id) {
                throw new Error(`Rubika sendFile(sticker) did not return message_id: ${JSON.stringify(response)}`);
            }
            logger.info(`Rubika sticker sent to ${chatId}`);
            return response;
        };

        return await retryRubikaMediaWithLongPause(sendOperation, 'sticker send');
    } catch (error) {
        logger.error(`Error sending Rubika sticker: ${error.message}`);
        throw error;
    }
};

module.exports = {
    RubikaBot,
    sendMessage,
    sendPhoto,
    sendDocument,
    sendSticker,
};
