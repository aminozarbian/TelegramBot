const mongoose = require('mongoose');

const CommandPropertySchema = new mongoose.Schema({
    command_property_list_id: {
        type: Number,
        required: true,
    },
    sql_id: {
        type: Number,
    },
    value: {
        type: String,
    },
}, { timestamps: true });

module.exports = mongoose.model('CommandProperty', CommandPropertySchema);
