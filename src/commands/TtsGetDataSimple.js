/**
 * TtsGetDataSimple - Fetches live spot market trade data via api-server
 * and saves products/properties to DB WITH cache deduplication.
 *
 * Modified: Uses api-server proxy instead of direct dataapi.ime.co.ir calls.
 */
const crypto = require('crypto');
const { fetchLiveTrades } = require('../services/apiClient');
const LiveTrade = require('../models/LiveTrade');
const { shouldPersistLiveTrade } = require('../utils/liveTradeFilter');
const logger = require('../utils/logger');

/**
 * The property fields we extract from the API response.
 */
const PROPERTY_FIELDS = [
    { name: 'کد عرضه', alias: 'InstrumentId' },
    { name: 'عرضه کننده', alias: 'Supplier' },
    { name: 'نام کالا', alias: 'InstrumentName' },
    { name: 'مقدار عرضه', alias: 'QtySell' },
    { name: 'مقدار تقاضا', alias: 'TotalBuyQty' },
    { name: 'قیمت فروشنده', alias: 'CurrentSellPrice' },
    { name: 'وضعیت عرضه', alias: 'TradeStatus' },
];

const FIELD_ALIASES = PROPERTY_FIELDS.map(f => f.alias);

/**
 * In-memory cache.
 */
const cache = {
    startBorsConfig: false,
    instrumentHashes: new Map(),
};

let lastRunDate = null;

function dailyReset() {
    const today = new Date().toISOString().slice(0, 10);
    if (lastRunDate && lastRunDate !== today) {
        cache.startBorsConfig = false;
        cache.instrumentHashes.clear();
    }
    lastRunDate = today;
}

/**
 * Execute the command - fetch live trades via api-server and save with dedup.
 * @param {object} [schedule] - Optional schedule object
 */
const execute = async (schedule) => {
    logger.info('Executing TtsGetDataSimple');
    dailyReset();

    try {
        // Fetch live trades via api-server
        const apiResponse = await fetchLiveTrades();

        if (!apiResponse || !apiResponse.success) {
            logger.warn('No data received from api-server for live trades');
            return { success: true, count: 0 };
        }

        // First run of the day: remove previous days' LiveTrades so we start fresh
        if (!cache.startBorsConfig) {
            try {
                const todayStart = new Date();
                todayStart.setHours(0, 0, 0, 0);
                const result = await LiveTrade.deleteMany({ createdAt: { $lt: todayStart } });
                cache.startBorsConfig = true;
                if (result.deletedCount > 0) {
                    logger.info(`TtsGetDataSimple: cleaned up ${result.deletedCount} stale trades from previous days`);
                }
            } catch (e) {
                logger.error(`TtsGetDataSimple: cleanup failed: ${e.message}`);
            }
        }

        const data = apiResponse.data;

        if (!data || !Array.isArray(data) || data.length === 0) {
            logger.info('TtsGetDataSimple: No data in api-server response');
            return { success: true, count: 0 };
        }

        // Clean up incomplete trades
        await LiveTrade.deleteMany({
            $or: [
                { properties: { $exists: false } },
                { instrumentId: { $exists: false } },
            ]
        });

        let count = 0;

        for (const item of data) {
            if (!shouldPersistLiveTrade(item.InstrumentName)) {
                continue;
            }

            const instrumentId = String(item.InstrumentId);
            const hash = crypto.createHash('md5').update(JSON.stringify(instrumentId)).digest('hex');

            if (cache.instrumentHashes.has(hash)) {
                continue;
            }

            const instrumentName = item.InstrumentName;

            const filtered = {};
            for (const alias of FIELD_ALIASES) {
                if (item[alias] !== undefined) {
                    filtered[alias] = item[alias];
                }
            }

            const properties = {};
            for (const [key, value] of Object.entries(filtered)) {
                if (key !== 'CurrentSellPrice') {
                    properties[key] = value;
                }
            }

            await LiveTrade.findOneAndUpdate(
                { instrumentId, instrumentName },
                {
                    instrumentId,
                    instrumentName,
                    supplier: item.Supplier,
                    currentSellPrice: item.CurrentSellPrice,
                    qtySell: item.QtySell,
                    totalBuyQty: item.TotalBuyQty,
                    tradeStatus: item.TradeStatus,
                    properties,
                    raw_data: item,
                },
                { upsert: true, new: true }
            );

            cache.instrumentHashes.set(hash, true);
            count++;
        }

        logger.info(`TtsGetDataSimple: processed ${count} new trades`);
        return { success: true, count };

    } catch (error) {
        logger.error(`TtsGetDataSimple failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

const getCache = () => cache;

module.exports = { execute, getCache };
