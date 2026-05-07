const mongoose = require('mongoose');

const TelegramItemSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true,
    },
    alias: {
        type: String,
    },
    telegram_id: {
        type: String,
        required: true,
    },
}, { timestamps: true });

module.exports = mongoose.model('TelegramItem', TelegramItemSchema);
