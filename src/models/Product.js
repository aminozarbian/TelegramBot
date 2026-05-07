const mongoose = require('mongoose');

/**
 * Category IDs match Laravel Category model scopes:
 * 116 = OnlineBoard, 117 = StockMarketAnnouncement, 118 = TransactionDataStockMarketAnnouncement
 * Used for whereHas-style deletes: only remove products of the category we're refilling.
 * For 118 (transaction data), same code can appear with different contractType (match Laravel).
 */
const ProductSchema = new mongoose.Schema({
    code: { type: String, index: true },
    name: String,
    symbol: String,
    producer: String,
    supplier: String,
    price: Number,
    supplyAmount: Number,
    minSupply: Number,
    contractType: String,
    settlementType: String,
    deliveryDate: String,
    offeringDate: String,
    raw_data: Object,
    categoryId: { type: Number, index: true }
}, { timestamps: true });

module.exports = mongoose.model('Product', ProductSchema);
