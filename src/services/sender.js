const { Telegraf } = require('telegraf');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

let bot;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const FILE_SEND_MAX_ATTEMPTS = 5;
const FILE_SEND_RETRY_DELAY_MS = 60 * 1000;
const FILE_SEND_WAIT_AFTER_MAX_ATTEMPTS_MS = 10 * 60 * 1000;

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

    while (true) {
        attempt += 1;
        try {
            await bot.telegram.sendPhoto(chatId, { source: photoPath }, { caption: caption, parse_mode: 'Markdown' });
            logger.info(`Photo sent to ${chatId}`);
            return;
        } catch (error) {
            logger.error(`Error sending photo (attempt ${attempt}): ${error.message}`);
            if (attempt % FILE_SEND_MAX_ATTEMPTS === 0) {
                logger.warn(
                    `Photo send failed ${FILE_SEND_MAX_ATTEMPTS} times. Waiting ${FILE_SEND_WAIT_AFTER_MAX_ATTEMPTS_MS}ms before retrying.`
                );
                await sleep(FILE_SEND_WAIT_AFTER_MAX_ATTEMPTS_MS);
            } else {
                await sleep(FILE_SEND_RETRY_DELAY_MS);
            }
        }
    }
};

const sendDocument = async (chatId, docPath, caption) => {
    initBot();
    if (!fs.existsSync(docPath)) {
        throw new Error(`Document not found at ${docPath}`);
    }

    let attempt = 0;
    while (true) {
        attempt += 1;
        try {
            await bot.telegram.sendDocument(chatId, { source: docPath }, { caption: caption, parse_mode: 'Markdown' });
            logger.info(`Document sent to ${chatId}`);
            return;
        } catch (error) {
            logger.error(`Error sending document (attempt ${attempt}): ${error.message}`);
            if (attempt % FILE_SEND_MAX_ATTEMPTS === 0) {
                logger.warn(
                    `Document send failed ${FILE_SEND_MAX_ATTEMPTS} times. Waiting ${FILE_SEND_WAIT_AFTER_MAX_ATTEMPTS_MS}ms before retrying.`
                );
                await sleep(FILE_SEND_WAIT_AFTER_MAX_ATTEMPTS_MS);
            } else {
                await sleep(FILE_SEND_RETRY_DELAY_MS);
            }
        }
    }
};

const sendSticker = async (chatId, stickerPath) => {
    initBot();
    const isLocalSticker = typeof stickerPath === 'string' && fs.existsSync(stickerPath);
    const isStickerFolderFile = isLocalSticker && stickerPath.includes(`${path.sep}sticker${path.sep}`);
    let attempt = 0;

    while (true) {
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
            await sleep(2000);
        }
    }
};

module.exports = { sendMessage, sendPhoto, sendDocument, sendSticker };
