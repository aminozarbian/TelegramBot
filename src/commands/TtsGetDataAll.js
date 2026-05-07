/**
 * TtsGetDataAll - The main live trading loop.
 * Fetches spot market trades via api-server, processes each instrument,
 * updates product data in DB, and dispatches Telegram notifications.
 *
 * Modified: Uses api-server proxy instead of direct dataapi.ime.co.ir calls.
 *
 * TradeStatus values:
 *   2, 4 → Success (trade matched) → dispatches message_success
 *   3    → Danger (trade failed)   → dispatches message_danger
 */
const crypto = require('crypto');
const moment = require('moment-jalaali');
const { fetchLiveTrades } = require('../services/apiClient');
const LiveTrade = require('../models/LiveTrade');
const CommandSchedule = require('../models/CommandSchedule');
const { dispatchMessage } = require('./SendTelegramTtsGetData');
const { shouldPersistLiveTrade } = require('../utils/liveTradeFilter');
const logger = require('../utils/logger');

/**
 * In-memory cache.
 */
const cache = {
    offerCodesToSkip: new Set(),
    itemHashes: new Map(),
};

let lastRunDate = null;

function dailyReset() {
    const today = new Date().toISOString().slice(0, 10);
    if (lastRunDate && lastRunDate !== today) {
        cache.offerCodesToSkip.clear();
        cache.itemHashes.clear();
    }
    lastRunDate = today;
}

function getJalaliDayName() {
    const jsDay = new Date().getDay();
    const daysMap = {
        6: 'شنبه',
        0: 'یکشنبه',
        1: 'دوشنبه',
        2: 'سه‌شنبه',
        3: 'چهارشنبه',
        4: 'پنجشنبه',
        5: 'جمعه'
    };
    return daysMap[jsDay];
}

async function getActiveSchedules() {
    const dayName = getJalaliDayName();
    const currentTime = moment().format('HH:mm:ss');

    const allSchedules = await CommandSchedule.find({
        command_type: 'App\\Console\\Commands\\SendTelegramTtsGetData',
        day_of_week: dayName,
        status: true,
    });

    const schedules = allSchedules.filter(s => {
        return currentTime >= s.start_date && currentTime <= s.end_date;
    });

    logger.info(`TtsGetDataAll.getActiveSchedules: found ${schedules.length} of ${allSchedules.length} TTS schedules for ${dayName} at ${currentTime}`);
    return schedules;
}

async function dispatchToAll(schedules, typeMessage, options = {}) {
    for (const schedule of schedules) {
        try {
            await dispatchMessage(schedule._id, typeMessage, options);
        } catch (e) {
            logger.warn(`TtsGetDataAll.dispatchToAll(${typeMessage}) failed for ${schedule._id}: ${e.message}`);
        }
    }
}

function calculateRateChange(basePrice, averagePrice) {
    if (!basePrice || basePrice === 0) return 0;
    const change = ((averagePrice - basePrice) / basePrice) * 100;
    const rounded = Math.round(change * 100) / 100;
    return rounded < 0 ? 0 : rounded;
}

function formatNumber(number) {
    if (number % 1 !== 0) {
        return Number(number).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return Number(number).toLocaleString('en-US');
}

const EXTENDED_PROPERTIES = [
    { name: 'نام کامل کالا', alias: 'FullNameKala' },
    { name: 'تولید کننده', alias: 'Producer' },
    { name: 'محل تحویل', alias: 'DeliveryPlace' },
    { name: 'تاریخ تحویل', alias: 'DeliveryDate' },
    { name: 'تاریخ تسویه حساب', alias: 'SettleDate' },
    { name: 'جزئیات تحویل', alias: 'DeliveryDetails' },
    { name: 'قیمت خریدار 1', alias: 'SumBuy1' },
    { name: 'مقدار تقاضای 1', alias: 'QtyBuy1' },
    { name: 'قیمت خریدار 2', alias: 'SumBuy2' },
    { name: 'مقدار تقاضای 2', alias: 'QtyBuy2' },
    { name: 'قیمت خریدار 3', alias: 'SumBuy3' },
    { name: 'مقدار تقاضای 3', alias: 'QtyBuy3' },
    { name: 'قیمت خریدار 4', alias: 'SumBuy4' },
    { name: 'مقدار تقاضای 4', alias: 'QtyBuy4' },
    { name: 'قیمت خریدار 5', alias: 'SumBuy5' },
    { name: 'مقدار تقاضای 5', alias: 'QtyBuy5' },
    { name: 'میزان سفارش', alias: 'OrderAmount' },
    { name: 'کمترین قیمت مچ شده', alias: 'LowestMatchedPrice' },
    { name: 'میزان مچ شده', alias: 'MatchOrdersQty' },
    { name: 'قیمت میانگین', alias: 'MatchOrdersPrice' },
    { name: 'درصد تغییر نرخ', alias: 'PercentageChangeInRate' },
    { name: 'نماد وضعیت عرضه', alias: 'SupplyStatusIcon' },
    { name: 'کل تقاضای قیمت پایه پذیرش', alias: 'TotalReceptionBasePriceDemand' },
    { name: 'نماد کالا', alias: 'InstrumentSymbol' },
    { name: 'نوع قرارداد', alias: 'ContractKind' },
    { name: 'واحد', alias: 'Unit' },
    { name: 'ارز', alias: 'Currency' },
    { name: 'توصیف وضعیت عرضه', alias: 'TradeStatusDesc' },
];

const EXTENDED_ALIASES = EXTENDED_PROPERTIES.map(p => p.alias);

/**
 * Execute the command - fetch live trades via api-server, process, and dispatch notifications.
 * @param {object} [schedule] - Optional schedule object
 * @param {Array} [activeSchedules] - Pre-fetched active TTS schedules
 */
const execute = async (schedule, activeSchedules) => {
    logger.info('Executing TtsGetDataAll');
    dailyReset();

    try {
        // Fetch live trades via api-server (retry once on timeout/failure so one slow response doesn't miss an update)
        const MAX_FETCH_ATTEMPTS = 2;
        let apiResponse = null;
        for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt++) {
            apiResponse = await fetchLiveTrades();
            if (apiResponse && apiResponse.success) break;
            if (attempt < MAX_FETCH_ATTEMPTS) {
                logger.warn(`TtsGetDataAll: fetch attempt ${attempt} failed, retrying...`);
            }
        }

        if (!apiResponse || !apiResponse.success) {
            logger.info('TtsGetDataAll: No data received from api-server (after retries)');
            return { success: true, processed: 0 };
        }

        const data = apiResponse.data;

        if (!data || !Array.isArray(data) || data.length === 0) {
            logger.info('TtsGetDataAll: No trade data in api-server response');
            return { success: true, processed: 0 };
        }

        const commandsSchedule = activeSchedules || await getActiveSchedules();
        logger.info(`TtsGetDataAll: ${commandsSchedule.length} active TTS schedule(s) found`);

        let processed = 0;

        for (const item of data) {
            if (!shouldPersistLiveTrade(item.InstrumentName)) {
                continue;
            }

            const id = String(item.InstrumentId);

            if (cache.offerCodesToSkip.has(id)) {
                continue;
            }

            const idHash = crypto.createHash('md5').update(JSON.stringify(id)).digest('hex');

            if (!cache.itemHashes.has(idHash)) {
                const { execute: runGetDataSimple } = require('./TtsGetDataSimple');
                await runGetDataSimple();
                cache.itemHashes.set(idHash, true);
                continue;
            }

            const existingTrade = await LiveTrade.findOne({
                instrumentId: id,
                instrumentName: item.InstrumentName,
            });

            if (!existingTrade) {
                const { execute: runGetDataSimple } = require('./TtsGetDataSimple');
                await runGetDataSimple();
                continue;
            }

            const tradeStatus = item.TradeStatus;
            if (tradeStatus === 2 || tradeStatus === 3 || tradeStatus === 4) {
                item.DeliveryDetails = (item.ContractKind || '') + ' - تحویل' + (item.DeliveryDate || '');
                item.FullNameKala = (item.InstrumentName || '') + ' ' + (item.InstrumentSymbol || '');
                item.PercentageChangeInRate = calculateRateChange(item.CurrentSellPrice, item.MatchOrdersPrice);
                item.OrderAmount = item.TotalBuyQty;

                const nameKala = item.InstrumentName;
                const nameSupplier = item.Supplier;

                let replace = null;
                if (tradeStatus === 2 || tradeStatus === 4) {
                    replace = [
                        item.InstrumentName || '',
                        item.Supplier || '',
                        formatNumber(item.QtySell || 0),
                        formatNumber(item.TotalBuyQty || 0),
                        formatNumber(item.MatchOrdersPrice || 0),
                        String(item.PercentageChangeInRate) + ' %',
                        formatNumber(item.MatchOrdersQty || 0),
                        item.DeliveryDetails || '',
                    ];
                }

                const extendedData = {};
                for (const alias of EXTENDED_ALIASES) {
                    if (item[alias] !== undefined) {
                        extendedData[alias] = item[alias];
                    }
                }

                const dataHash = crypto.createHash('md5').update(JSON.stringify(extendedData)).digest('hex') + id;

                if (!cache.itemHashes.has(dataHash)) {
                    await LiveTrade.findOneAndUpdate(
                        { instrumentId: id, instrumentName: item.InstrumentName },
                        {
                            tradeStatus,
                            matchOrdersPrice: item.MatchOrdersPrice,
                            matchOrdersQty: item.MatchOrdersQty,
                            lowestMatchedPrice: item.LowestMatchedPrice,
                            totalBuyQty: item.TotalBuyQty,
                            qtySell: item.QtySell,
                            currentSellPrice: item.CurrentSellPrice,
                            percentageChangeInRate: item.PercentageChangeInRate,
                            deliveryDetails: item.DeliveryDetails,
                            fullNameKala: item.FullNameKala,
                            contractKind: item.ContractKind,
                            deliveryDate: item.DeliveryDate,
                            settleDate: item.SettleDate,
                            deliveryPlace: item.DeliveryPlace,
                            supplier: item.Supplier,
                            producer: item.Producer,
                            instrumentSymbol: item.InstrumentSymbol,
                            tradeStatusDesc: item.TradeStatusDesc,
                            unit: item.Unit,
                            currency: item.Currency,
                            properties: extendedData,
                            raw_data: item,
                        },
                        { new: true }
                    );

                    cache.itemHashes.set(dataHash, true);

                    if (tradeStatus === 2 || tradeStatus === 4) {
                        logger.info(`TtsGetDataAll: Trade SUCCESS for ${nameKala} (${nameSupplier})`);
                        await dispatchToAll(commandsSchedule, 'message_success', {
                            data: replace,
                            nameKala,
                        });
                    } else {
                        logger.info(`TtsGetDataAll: Trade DANGER for ${nameKala} (${nameSupplier})`);
                        await dispatchToAll(commandsSchedule, 'message_danger', {
                            data: [nameKala, nameSupplier],
                            nameKala,
                        });
                    }

                    cache.offerCodesToSkip.add(id);
                    processed++;
                }
            }
            // When TradeStatus is not 2/3/4 (e.g. 1), continue to next item.
            // Do not break after processing one item — process all items in the API response
            // so that when the API returns multiple trades (e.g. 6), all are updated and dispatched.
        }

        logger.info(`TtsGetDataAll: processed ${processed} trade notifications`);
        return { success: true, processed };

    } catch (error) {
        logger.error(`TtsGetDataAll failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

/**
 * Final sweep: fetch live trades once and update every LiveTrade with status 2/3/4.
 * Used right after market end to catch last-second matches (e.g. matched at 13:13:35
 * after our 13:12 run already processed 0).
 * @param {Array} [activeSchedules] - Pre-fetched TTS schedules for dispatch
 * @returns {Promise<{ success: boolean, updated: number }>}
 */
const runFinalSweep = async (activeSchedules) => {
    logger.info('TtsGetDataAll: running final sweep after market end');
    try {
        let apiResponse = await fetchLiveTrades();
        if (!apiResponse || !apiResponse.success) {
            apiResponse = await fetchLiveTrades();
        }
        if (!apiResponse || !apiResponse.success) {
            logger.warn('TtsGetDataAll: final sweep - no data from api-server');
            return { success: true, updated: 0 };
        }
        const data = apiResponse.data;
        if (!data || !Array.isArray(data) || data.length === 0) {
            return { success: true, updated: 0 };
        }
        const commandsSchedule = activeSchedules || await getActiveSchedules();
        let updated = 0;
        for (const item of data) {
            if (!shouldPersistLiveTrade(item.InstrumentName)) {
                continue;
            }

            const tradeStatus = item.TradeStatus;
            if (tradeStatus !== 2 && tradeStatus !== 3 && tradeStatus !== 4) continue;
            const id = String(item.InstrumentId);
            const existingTrade = await LiveTrade.findOne({
                instrumentId: id,
                instrumentName: item.InstrumentName,
            });
            if (!existingTrade) continue;
            item.DeliveryDetails = (item.ContractKind || '') + ' - تحویل' + (item.DeliveryDate || '');
            item.FullNameKala = (item.InstrumentName || '') + ' ' + (item.InstrumentSymbol || '');
            item.PercentageChangeInRate = calculateRateChange(item.CurrentSellPrice, item.MatchOrdersPrice);
            item.OrderAmount = item.TotalBuyQty;
            const extendedData = {};
            for (const alias of EXTENDED_ALIASES) {
                if (item[alias] !== undefined) extendedData[alias] = item[alias];
            }
            await LiveTrade.findOneAndUpdate(
                { instrumentId: id, instrumentName: item.InstrumentName },
                {
                    tradeStatus,
                    matchOrdersPrice: item.MatchOrdersPrice,
                    matchOrdersQty: item.MatchOrdersQty,
                    lowestMatchedPrice: item.LowestMatchedPrice,
                    totalBuyQty: item.TotalBuyQty,
                    qtySell: item.QtySell,
                    currentSellPrice: item.CurrentSellPrice,
                    percentageChangeInRate: item.PercentageChangeInRate,
                    deliveryDetails: item.DeliveryDetails,
                    fullNameKala: item.FullNameKala,
                    contractKind: item.ContractKind,
                    deliveryDate: item.DeliveryDate,
                    settleDate: item.SettleDate,
                    deliveryPlace: item.DeliveryPlace,
                    supplier: item.Supplier,
                    producer: item.Producer,
                    instrumentSymbol: item.InstrumentSymbol,
                    tradeStatusDesc: item.TradeStatusDesc,
                    unit: item.Unit,
                    currency: item.Currency,
                    properties: extendedData,
                    raw_data: item,
                },
                { new: true }
            );
            updated++;
            if (!cache.offerCodesToSkip.has(id)) {
                const nameKala = item.InstrumentName;
                const nameSupplier = item.Supplier;
                if (tradeStatus === 2 || tradeStatus === 4) {
                    const replace = [
                        item.InstrumentName || '',
                        item.Supplier || '',
                        formatNumber(item.QtySell || 0),
                        formatNumber(item.TotalBuyQty || 0),
                        formatNumber(item.MatchOrdersPrice || 0),
                        String(item.PercentageChangeInRate) + ' %',
                        formatNumber(item.MatchOrdersQty || 0),
                        item.DeliveryDetails || '',
                    ];
                    logger.info(`TtsGetDataAll (final sweep): Trade SUCCESS for ${nameKala} (${nameSupplier})`);
                    await dispatchToAll(commandsSchedule, 'message_success', { data: replace, nameKala });
                } else {
                    logger.info(`TtsGetDataAll (final sweep): Trade DANGER for ${nameKala} (${nameSupplier})`);
                    await dispatchToAll(commandsSchedule, 'message_danger', {
                        data: [nameKala, nameSupplier],
                        nameKala,
                    });
                }
            }
        }
        if (updated > 0) {
            logger.info(`TtsGetDataAll: final sweep updated ${updated} trade(s)`);
        }
        return { success: true, updated };
    } catch (error) {
        logger.error(`TtsGetDataAll runFinalSweep failed: ${error.message}`);
        return { success: false, updated: 0 };
    }
};

module.exports = { execute, runFinalSweep };
