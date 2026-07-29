/**
 * SendNextStatisticsTts - "آمار معاملات بعد بورس"
 *
 * Fetches last week's transaction stats, today's supply (Product) and today's TTS (LiveTrade),
 * builds a PDF/image report, computes summary (عرضه، معاملات امروز، میانگین امروز/گذشته، درصد تغییر),
 * and sends to Telegram. Mirrors Laravel SendNextStatisticsTts.
 */
const moment = require('moment-jalaali');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Product = require('../models/Product');
const LiveTrade = require('../models/LiveTrade');
const { getTransactionDataRaw } = require('../services/fetcher');
const { generateImage, generatePdf } = require('../services/generator');
const { dispatchMessage } = require('./SendTelegramTtsGetData');
const { resolveProperties, getProperty, convertNumbersToFarsi, numberFormat, finalizeReportSendCache } = require('../utils/helpers');
const logger = require('../utils/logger');
const { logPdfStep, logPdfSkipped, logPdfError } = require('../utils/pdfSendDiagnostic');

const COMMAND = 'SendNextStatisticsTts';

const cache = new Map();

// Document header (reversed for RTL doc) - same as Laravel
const HEADER = [
    'نام کالا',
    'نوع قرارداد',
    'قیمت پایانی میانگین موزون',
    'ارزش معامله (هزار ریال)',
    'قیمت پایه عرضه',
    'حجم عرضه',
    'حجم قرارداد',
    'عرضه کننده',
    'نوع تسویه',
    'کد عرضه'
];

function parseNum(val) {
    if (val === null || val === undefined) return 0;
    const n = parseFloat(String(val).replace(/,/g, ''));
    return isNaN(n) ? 0 : n;
}

function percentChange(newVal, oldVal, decimals = 2) {
    const n = parseFloat(newVal);
    const o = parseFloat(oldVal);
    if (o === 0 && n > 0) return 100;
    return Math.round(((n - o) / o) * 100 * Math.pow(10, decimals)) / Math.pow(10, decimals);
}

/**
 * Last week's transaction data (amareMoamelat) - 10 cols, filtered by show_searches
 */
async function getDataTransaction(dateStr, searchName) {
    const items = await getTransactionDataRaw(dateStr);
    const rows = [];
    for (const item of items) {
        if (/بریکت/i.test(item.GoodsName || '')) continue;
        const row = [
            item.arzehPk || '',
            item.Tasvieh || '',
            item.ArzehKonandeh || '',
            parseNum(item.Quantity),
            parseNum(item.arze),
            parseNum(item.ArzeBasePrice || item.Price),
            parseNum(item.TotalPrice),
            parseNum(item.Price),
            item.ContractType || '',
            item.GoodsName || ''
        ];
        if (searchName && !new RegExp(`.*${searchName}.*`, 'i').test(row[9])) continue;
        rows.push(row);
    }
    return rows;
}

/**
 * Today's supply/etelai from Product - for sumArze and for merging into tts
 */
function getEtelaiFilter(products, searchName) {
    const filterAndShow = searchName ? searchName.split(';') : [];
    const search = (filterAndShow[0] || '').trim();
    const rows = [];
    for (const p of products) {
        const raw = p.raw_data || {};
        const name = raw.GoodsName || p.name || '';
        if (/بریکت/i.test(name)) continue;
        if (search && !new RegExp(`.*${search}.*`, 'i').test(name)) continue;
        const supplyAmount = parseNum(raw.arze || p.supplyAmount);
        const basePrice = parseNum(raw.ArzeBasePrice || raw.Price || p.price);
        rows.push({
            code: raw.arzehPk || p.code,
            name,
            supplyAmount,
            basePrice,
            settlementType: raw.Tasvieh || p.settlementType || '',
            valueProduct: basePrice * supplyAmount
        });
    }
    return rows;
}

/**
 * Today's TTS: LiveTrade (matched today) merged with Product/etelai, 12 cols, filtered by show_searches
 */
async function getTts(etelaiFilter, searchName) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const amarByCode = {};
    for (const r of etelaiFilter) {
        amarByCode[r.code] = r;
    }

    const trades = await LiveTrade.find({
        createdAt: { $gte: today },
        updatedAt: { $gte: today }
    });

    const filterAndShow = searchName ? searchName.split(';') : [];
    const search = (filterAndShow[0] || '').trim();
    const rows = [];

    for (const t of trades) {
        const code = t.instrumentId;
        const amar = amarByCode[code] || {};
        const name = t.instrumentName || amar.name || '';
        if (search && !new RegExp(`.*${search}.*`, 'i').test(name)) continue;

        const row = [
            code,
            amar.settlementType ?? t.raw_data?.Tasvieh ?? '',
            t.supplier ?? '',
            parseNum(t.totalBuyQty),
            parseNum(t.qtySell),
            parseNum(t.currentSellPrice || amar.basePrice),
            '', // bArzehRadifAndazehMahmuleh - optional
            parseNum(t.matchOrdersPrice),
            t.contractKind ?? t.raw_data?.ContractType ?? '',
            name,
            parseNum(t.lowestMatchedPrice),
            parseNum(t.matchOrdersQty)
        ];
        if (row.length === 12) rows.push(row);
    }
    return rows;
}

const execute = async (schedule) => {
    const scheduleId = String(schedule._id);
    logger.info('Executing SendNextStatisticsTts');
    logPdfStep(COMMAND, 'Started', { scheduleId });

    try {
        const props = await resolveProperties(schedule.command_properties || []);
        const showSearches = getProperty(props, 'show_searches');
        const fileType = getProperty(props, 'file_type', 'pdf');
        const dateSubWeekProp = getProperty(props, 'date');
        const force = getProperty(props, 'force') === true || getProperty(props, 'force') === '1';
        const chanelId = getProperty(props, 'chanel_id');

        logPdfStep(COMMAND, 'Properties resolved', {
            scheduleId, fileType, chanelId: chanelId || '(missing)', showSearches: showSearches || '(missing)', force,
        });

        if (!showSearches) {
            logPdfSkipped(COMMAND, 'Missing show_searches property', { scheduleId });
            logger.warn('SendNextStatisticsTts: No show_searches property');
            return { success: false, error: 'Missing show_searches property' };
        }

        const filterAndShow = showSearches.split(';');
        const displayName = filterAndShow[1] || filterAndShow[0];

        const nowDate = moment().format('jYYYY/jMM/jDD');
        const dateSubWeek = dateSubWeekProp || moment().subtract(1, 'week').format('jYYYY/jMM/jDD');

        const amareMoamelat = await getDataTransaction(dateSubWeek, showSearches);
        const products = await Product.find({ raw_data: { $exists: true }, categoryId: { $in: [117, 118] } });
        const etelaiFilter = getEtelaiFilter(products, showSearches);
        const tts = await getTts(etelaiFilter, showSearches);

        if (tts.length === 0) {
            logPdfSkipped(COMMAND, 'No TTS data for today', { scheduleId, etelaiCount: etelaiFilter.length });
            logger.info('SendNextStatisticsTts: No TTS data, skipping');
            return { success: true, sent: false, reason: 'No TTS data' };
        }

        const cacheKey = crypto.createHash('md5').update(JSON.stringify(tts) + schedule._id).digest('hex');
        if (!force && cache.has(cacheKey)) {
            logPdfSkipped(COMMAND, 'Already sent (in-memory cache)', { scheduleId, cacheKey });
            logger.info('SendNextStatisticsTts: Already sent (cached), skipping');
            return { success: true, sent: false, reason: 'Cached' };
        }

        if (!force) {
            cache.set(cacheKey, true);
        }

        const formatted = moment().format('dddd مورخ jDD jMMMM jYYYY');
        const reportName = `آمار_معاملات_بعد_بورس_${displayName}_${formatted}`;

        const storageDir = path.join(__dirname, '../../storage');
        if (!fs.existsSync(storageDir)) fs.mkdirSync(storageDir, { recursive: true });

        const docData = tts.map(row => row.slice(0, 10));
        let filePath;
        if (fileType === 'img') {
            filePath = path.join(storageDir, `next_tts_${Date.now()}.png`);
            await generateImage(HEADER, docData, filePath);

        } else {
            filePath = path.join(storageDir, `next_tts_${Date.now()}.pdf`);
            await generatePdf(HEADER, docData, filePath);
        }

        const fileSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
        logPdfStep(COMMAND, 'File generated', { scheduleId, filePath, fileSize, fileType, rowCount: docData.length });

        const sumArze = etelaiFilter.reduce((s, r) => s + (r.supplyAmount || 0), 0);
        const hajmKoleMoamelatNow = tts.reduce((s, r) => s + parseNum(r[11]), 0);
        const hajmKoleGharadadGozashte = amareMoamelat.reduce((s, r) => s + parseNum(r[3]), 0);
        const mianginMoamelatAmarMoamelat = hajmKoleGharadadGozashte
            ? amareMoamelat.reduce((s, r) => s + parseNum(r[6]), 0) / hajmKoleGharadadGozashte
            : 0;

        const totalPriceVolume = tts.reduce((s, r) => s + parseNum(r[10]) * parseNum(r[11]), 0);
        const totalVolume = tts.reduce((s, r) => s + parseNum(r[11]), 0);
        const mianginMoamelatNow = totalVolume > 0 ? totalPriceVolume / totalVolume : 0;

        const message = [
            displayName,
            convertNumbersToFarsi(nowDate),
            convertNumbersToFarsi(numberFormat(sumArze)),
            convertNumbersToFarsi(numberFormat(hajmKoleMoamelatNow)),
            convertNumbersToFarsi(numberFormat(sumArze - hajmKoleMoamelatNow)),
            convertNumbersToFarsi(mianginMoamelatNow),
            convertNumbersToFarsi(mianginMoamelatAmarMoamelat),
            convertNumbersToFarsi(percentChange(mianginMoamelatNow, mianginMoamelatAmarMoamelat))
        ];

        let typeMessage;
        if (fileType === 'img') {
            typeMessage = 'captions_etela_bors_img';
        } else if (fileType === 'pdf') {
            typeMessage = 'captions_etela_bors_pdf';
        } else {
            typeMessage = 'captions_etela_bors';
        }

        cache.set(cacheKey, true);
        logPdfStep(COMMAND, 'Calling dispatchMessage', { scheduleId, typeMessage, filePath, chanelId });
        const result = await dispatchMessage(schedule._id, typeMessage, {
            data: message,
            path: [filePath]
        });

        finalizeReportSendCache(cache, cacheKey, result, { command: COMMAND, scheduleId });

        logger.info(`SendNextStatisticsTts completed: ${JSON.stringify(result)}`);
        return result;
    } catch (error) {
        logPdfError(COMMAND, 'execute', error, { scheduleId: String(schedule._id) });
        logger.error(`SendNextStatisticsTts failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

module.exports = { execute };
