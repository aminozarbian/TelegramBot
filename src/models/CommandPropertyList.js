const mongoose = require('mongoose');

const CommandPropertyListSchema = new mongoose.Schema({
    sql_id: {
        type: Number,
        required: true,
        unique: true,
    },
    name: {
        type: String,
        required: true,
    },
    alias: {
        type: String,
        required: true,
    },
    type: {
        type: String,
        default: 'text',
    },
}, { timestamps: true });

module.exports = mongoose.model('CommandPropertyList', CommandPropertyListSchema);
