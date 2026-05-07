const mongoose = require('mongoose');

const CommandScheduleSchema = new mongoose.Schema({
    command_type: {
        type: String,
        required: true,
    },
    status: {
        type: Boolean,
        default: true,
    },
    day_of_week: {
        type: String,
    },
    start_date: {
        type: String,
    },
    end_date: {
        type: String,
    },
    search_type: {
        type: String,
    },
    telegram_items: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'TelegramItem'
    }],
    command_properties: [{
        type: mongoose.Schema.Types.ObjectId,
        ref: 'CommandProperty'
    }]
}, { timestamps: true });

module.exports = mongoose.model('CommandSchedule', CommandScheduleSchema);
