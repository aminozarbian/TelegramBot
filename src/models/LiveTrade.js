/**
 * LiveTrade - stores live spot market trade data from GetTradesWithId API.
 */
const mongoose = require('mongoose');

const LiveTradeSchema = new mongoose.Schema({
    instrumentId: { type: String, required: true, index: true },
    instrumentName: String,
    instrumentSymbol: String,
    supplier: String,
    producer: String,
    qtySell: Number,
    totalBuyQty: Number,
    currentSellPrice: Number,
    matchOrdersPrice: Number,
    matchOrdersQty: Number,
    lowestMatchedPrice: Number,
    tradeStatus: Number,
    tradeStatusDesc: String,
    contractKind: String,
    deliveryDate: String,
    settleDate: String,
    deliveryPlace: String,
    unit: String,
    currency: String,
    percentageChangeInRate: Number,
    deliveryDetails: String,
    fullNameKala: String,
    raw_data: Object,
    properties: { type: Map, of: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

LiveTradeSchema.index({ instrumentId: 1, instrumentName: 1 });

module.exports = mongoose.model('LiveTrade', LiveTradeSchema);
