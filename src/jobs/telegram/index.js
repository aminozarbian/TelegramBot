/**
 * Telegram Jobs Index - wraps the existing sender service
 */
const { sendMessage, sendPhoto, sendDocument, sendSticker } = require('../../services/sender');

module.exports = {
    sendMessage,
    sendPhoto,
    sendDocument,
    sendSticker
};
