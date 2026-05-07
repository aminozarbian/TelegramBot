const { Telegraf } = require('telegraf');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

let bot;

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
    try {
        if (!fs.existsSync(photoPath)) {
            throw new Error(`Photo not found at ${photoPath}`);
        }
        await bot.telegram.sendPhoto(chatId, { source: photoPath }, { caption: caption, parse_mode: 'Markdown' });
        logger.info(`Photo sent to ${chatId}`);
    } catch (error) {
        logger.error(`Error sending photo: ${error.message}`);
        throw error;
    }
};

const sendDocument = async (chatId, docPath, caption) => {
    initBot();
    try {
        if (!fs.existsSync(docPath)) {
            throw new Error(`Document not found at ${docPath}`);
        }
        await bot.telegram.sendDocument(chatId, { source: docPath }, { caption: caption, parse_mode: 'Markdown' });
        logger.info(`Document sent to ${chatId}`);
    } catch (error) {
        logger.error(`Error sending document: ${error.message}`);
        throw error;
    }
};

const sendSticker = async (chatId, stickerPath) => {
    initBot();
    try {
        if (fs.existsSync(stickerPath)) {
            // Local file
            await bot.telegram.sendSticker(chatId, { source: stickerPath });
        } else {
            // Might be a file_id or URL
            await bot.telegram.sendSticker(chatId, stickerPath);
        }
        logger.info(`Sticker sent to ${chatId}`);
    } catch (error) {
        logger.error(`Error sending sticker: ${error.message}`);
        throw error;
    }
};

module.exports = { sendMessage, sendPhoto, sendDocument, sendSticker };
