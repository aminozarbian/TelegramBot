const { Telegraf } = require('telegraf');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

let bot;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const FILE_SEND_MAX_ATTEMPTS = 5;
const FILE_SEND_RETRY_DELAY_MS = 60 * 1000;
const STICKER_SEND_MAX_ATTEMPTS = 5;
const DEFAULT_TELEGRAM_DOCUMENT_SEND_TIMEOUT_MS = 60000;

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

const initBot = () => {
    if (!bot && process.env.TELEGRAM_BOT_TOKEN) {
        bot = new Telegraf(process.env.TELEGRAM_BOT_TOKEN);
        logger.info('Telegram Bot initialized');
    }
};

const sendMessage = async (chatId, text) => {
    initBot();
    try {
        await bot.telegram.sendMessage(chatId, text, { parse_mode: 'Markdown' });
        logger.info(`Message sent to ${chatId}`);
    } catch (error) {
        logger.error(`Error sending message: ${error.message}`);
        throw error;
    }
};

const sendPhoto = async (chatId, photoPath, caption) => {
    initBot();
    if (!fs.existsSync(photoPath)) {
        throw new Error(`Photo not found at ${photoPath}`);
    }

    let attempt = 0;

    while (attempt < FILE_SEND_MAX_ATTEMPTS) {
        attempt += 1;
        try {
            await bot.telegram.sendPhoto(chatId, { source: photoPath }, { caption: caption, parse_mode: 'Markdown' });
            logger.info(`Photo sent to ${chatId}`);
            return;
        } catch (error) {
            logger.error(`Error sending photo (attempt ${attempt}): ${error.message}`);
            if (attempt >= FILE_SEND_MAX_ATTEMPTS) throw error;
            await sleep(FILE_SEND_RETRY_DELAY_MS);
        }
    }
};

const sendDocument = async (chatId, docPath, caption) => {
    initBot();
    if (!fs.existsSync(docPath)) {
        throw new Error(`Document not found at ${docPath}`);
    }

    let attempt = 0;
    while (attempt < FILE_SEND_MAX_ATTEMPTS) {
        attempt += 1;
        try {
            const timeoutMs = parseTimeoutMs(
                process.env.TELEGRAM_DOCUMENT_SEND_TIMEOUT_MS,
                DEFAULT_TELEGRAM_DOCUMENT_SEND_TIMEOUT_MS
            );
            await withTimeout(
                bot.telegram.sendDocument(chatId, { source: docPath }, { caption: caption, parse_mode: 'Markdown' }),
                timeoutMs,
                'Telegram sendDocument'
            );
            logger.info(`Document sent to ${chatId}`);
            return;
        } catch (error) {
            logger.error(`Error sending document (attempt ${attempt}): ${error.message}`);
            const isTimeout = /timed out/i.test(error.message);
            if (isTimeout) {
                // Telegram may have accepted the upload; retrying would duplicate the PDF.
                throw error;
            }
            if (attempt >= FILE_SEND_MAX_ATTEMPTS) throw error;
            await sleep(FILE_SEND_RETRY_DELAY_MS);
        }
    }
};

const sendSticker = async (chatId, stickerPath) => {
    initBot();
    const isLocalSticker = typeof stickerPath === 'string' && fs.existsSync(stickerPath);
    const isStickerFolderFile = isLocalSticker && stickerPath.includes(`${path.sep}sticker${path.sep}`);
    let attempt = 0;

    while (attempt < STICKER_SEND_MAX_ATTEMPTS) {
        attempt += 1;
        try {
            if (isLocalSticker) {
                // Local file
                await bot.telegram.sendSticker(chatId, { source: stickerPath });
            } else {
                // Might be a file_id or URL
                await bot.telegram.sendSticker(chatId, stickerPath);
            }
            logger.info(`Sticker sent to ${chatId}`);
            return;
        } catch (error) {
            logger.error(`Error sending sticker (attempt ${attempt}): ${error.message}`);

            // For local sticker assets, keep retrying until Telegram accepts the file.
            if (!isStickerFolderFile) {
                throw error;
            }
            if (attempt >= STICKER_SEND_MAX_ATTEMPTS) {
                throw error;
            }
            await sleep(2000);
        }
    }
};

module.exports = { sendMessage, sendPhoto, sendDocument, sendSticker };
