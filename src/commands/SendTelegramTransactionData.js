/**
 * SendTelegramTransactionData - Fetches transaction statistics from MongoDB,
 * generates a report image, calculates aggregate statistics,
 * and dispatches via SendTelegramTtsGetData.
 *
 * Only uses data uploaded by ImeStatisticsOfPhysicalTransactionsGetDataCommand
 * (Product.categoryId = CATEGORY_TRANSACTION_DATA = 118).
 */
const moment = require('moment-jalaali');

/** Same as fetcher.js: transaction data written by ImeStatisticsOfPhysicalTransactionsGetDataCommand */
const CATEGORY_TRANSACTION_DATA = 118;
const Product = require('../models/Product');
const { generateImage, generatePdf } = require('../services/generator');
const { dispatchMessage } = require('./SendTelegramTtsGetData');
const { resolveProperties, getProperty, convertNumbersToFarsi, numberFormat, stripHtml, finalizeReportSendCache } = require('../utils/helpers');
const logger = require('../utils/logger');
const { logPdfStep, logPdfSkipped, logPdfError } = require('../utils/pdfSendDiagnostic');

const COMMAND = 'SendTelegramTransactionData';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const cache = new Map();
const inFlight = new Set();

const TRANSACTION_HEADERS = [
    'نام کالا',
    'نوع قرارداد',
    'قیمت پایه عرضه',
    'قیمت پایانی میانگین موزون',
    'ارزش معامله (هزار ریال)',
    'حجم عرضه',
    'حجم قرارداد',
    'عرضه کننده',
    'نوع تسویه',
    'کد عرضه',
];

const execute = async (schedule) => {
    const scheduleId = String(schedule._id);
    logger.info('Executing SendTelegramTransactionData');
    logPdfStep(COMMAND, 'Started', { scheduleId });

    try {
        const props = await resolveProperties(schedule.command_properties);

        const dateValue = getProperty(props, 'date');
        const fileType = getProperty(props, 'file_type', 'pdf');
        const chanelId = getProperty(props, 'chanel_id');
        const rememberType = getProperty(props, 'remember_type', 'عملیات');
        const showSearches = getProperty(props, 'show_searches');

        logPdfStep(COMMAND, 'Properties resolved', {
            scheduleId, fileType, chanelId: chanelId || '(missing)', showSearches: showSearches || '(missing)',
        });

        if (!showSearches) {
            logPdfSkipped(COMMAND, 'Missing show_searches property', { scheduleId });
            logger.warn('SendTelegramTransactionData: No show_searches property found');
            return { success: false, error: 'Missing show_searches property' };
        }

        const nowDate = dateValue || moment().format('jYYYY/jMM/jDD');

        const products = await Product.find({
            raw_data: { $exists: true },
            categoryId: CATEGORY_TRANSACTION_DATA
        });

        if (products.length === 0) {
            logPdfSkipped(COMMAND, 'No transaction products in database', { scheduleId, categoryId: CATEGORY_TRANSACTION_DATA });
            logger.info('SendTelegramTransactionData: No products found');
            return { success: true, sent: false, reason: 'No products' };
        }

        const filterAndShow = showSearches.split(';');
        const searchName = filterAndShow[0];
        const displayName = filterAndShow[1] || filterAndShow[0];

        const parseNum = (val) => {
            if (val === null || val === undefined) return 0;
            const num = parseFloat(String(val).replace(/,/g, ''));
            return isNaN(num) ? 0 : num;
        };

        const allProducts = [];
        for (const product of products) {
            const raw = product.raw_data || {};
            const priceBase = parseNum(raw.ArzeBasePrice || raw.Price || product.price);
            const priceEnd = parseNum(raw.Price);
            const totalValue = parseNum(raw.TotalPrice);
            const row = [
                raw.GoodsName || product.name || '',
                raw.ContractType || product.contractType || '',
                numberFormat(priceBase),
                numberFormat(priceEnd),
                numberFormat(totalValue),
                parseNum(raw.arze || product.supplyAmount),
                parseNum(raw.Quantity),
                raw.ArzehKonandeh || product.supplier || '',
                raw.Tasvieh || product.settlementType || '',
                raw.arzehPk || product.code || ''
            ];

            if (new RegExp(`.*${searchName}.*`, 'i').test(row[0])) {
                allProducts.push(row);
            }
        }

        if (allProducts.length === 0) {
            logPdfSkipped(COMMAND, 'No products match show_searches filter', {
                scheduleId, searchName, totalProducts: products.length,
            });
            logger.info(`SendTelegramTransactionData: No products matching "${searchName}"`);
            return { success: true, sent: false, reason: `No products matching ${searchName}` };
        }

        // Include command_properties to allow different commands to send independently
        const cacheKey = crypto.createHash('md5')
            .update(JSON.stringify(allProducts) + chanelId + searchName + nowDate + fileType + 
                    (schedule.command_properties ? JSON.stringify(schedule.command_properties) : ''))
            .digest('hex');

        if (cache.has(cacheKey)) {
            logPdfSkipped(COMMAND, 'Already sent (in-memory cache)', { scheduleId, cacheKey, fileType });
            logger.info('SendTelegramTransactionData: Data already sent (cached), skipping');
            return { success: true, sent: false, reason: 'Already sent (cached)' };
        }

        if (inFlight.has(cacheKey)) {
            logPdfSkipped(COMMAND, 'Send already in progress', { scheduleId, cacheKey });
            logger.info('SendTelegramTransactionData: Similar send already in progress, skipping duplicate execution');
            return { success: true, sent: false, reason: 'Already sending (in-flight)' };
        }

        inFlight.add(cacheKey);

        const jalaliFormatted = moment(nowDate, 'jYYYY/jMM/jDD').format('jdddd مورخ jDD jMMMM jYYYY');
        const reportName = `آمار_معاملات_${displayName}_${jalaliFormatted}`;

        const timestamp = moment().format('YYYY-MM-DD_HH-mm');

        const storageDir = path.join(__dirname, '../../storage');
        if (!fs.existsSync(storageDir)) {
            fs.mkdirSync(storageDir, { recursive: true });
        }

        let filePath;
        if (fileType == 'pdf') {
            filePath = path.join(storageDir, `ArtaFoolad_${timestamp}.pdf`);
            logPdfStep(COMMAND, 'Generating PDF', { scheduleId, filePath, rowCount: allProducts.length });
            await generatePdf(TRANSACTION_HEADERS, allProducts, filePath);
        } else {
            filePath = path.join(storageDir, `ArtaFoolad_${timestamp}.png`);
            await generateImage(TRANSACTION_HEADERS, allProducts, filePath);
        }

        const fileSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
        logPdfStep(COMMAND, 'File generated', { scheduleId, filePath, fileSize, fileType });

        const maching = '(مچینگ)';
        const etebari = 'اعتباری';
        // Row indices: 0=نام کالا, 1=نوع قرارداد, 2=قیمت پایه, 3=قیمت پایانی, 4=ارزش معامله, 5=حجم عرضه, 6=حجم قرارداد, 7=عرضه کننده, 8=نوع تسویه, 9=کد عرضه
        const hajmArze = allProducts.reduce((sum, item) => sum + (Number(item[5]) || 0), 0);
        const hajmKoleGharadad = allProducts.reduce((sum, item) => sum + (Number(item[6]) || 0), 0);
        const hajmMaching = allProducts.reduce((sum, item) => {
            const type = String(item[1]).trim();
            return sum + (new RegExp(`.*${maching}.*`, 'i').test(type) ? (Number(item[6]) || 0) : 0);
        }, 0);
        const bazarAsli = hajmKoleGharadad - hajmMaching;
        const naghdiTasvieh = allProducts.reduce((sum, item) => {
            return sum + (String(item[8]).trim() === 'نقدی' ? (Number(item[6]) || 0) : 0);
        }, 0);
        const etebariTasvieh = allProducts.reduce((sum, item) => {
            return sum + (new RegExp(`.*${etebari}.*`, 'i').test(String(item[8]).trim()) ? (Number(item[6]) || 0) : 0);
        }, 0);
        const avgPrice = hajmKoleGharadad > 0
            ? Math.round(allProducts.reduce((sum, item) => sum + (parseNum(item[4]) || 0), 0) / hajmKoleGharadad)
            : 0;
        const percentToTenth = (value) => Number(value || 0).toFixed(1);

        const message = [
            displayName,
            convertNumbersToFarsi(nowDate),
            convertNumbersToFarsi(numberFormat(hajmArze)),
            convertNumbersToFarsi(numberFormat(hajmKoleGharadad)),
            convertNumbersToFarsi(hajmArze ? Math.round((hajmKoleGharadad / hajmArze) * 100) : 0),
            convertNumbersToFarsi(numberFormat(bazarAsli)),
            convertNumbersToFarsi(hajmKoleGharadad ? percentToTenth((bazarAsli / hajmKoleGharadad) * 100) : '0.0'),
            convertNumbersToFarsi(numberFormat(hajmMaching)),
            convertNumbersToFarsi(hajmKoleGharadad ? percentToTenth((hajmMaching / hajmKoleGharadad) * 100) : '0.0'),
            convertNumbersToFarsi(numberFormat(naghdiTasvieh)),
            convertNumbersToFarsi(numberFormat(etebariTasvieh)),
            convertNumbersToFarsi(hajmKoleGharadad ? numberFormat(avgPrice) : 0),
        ];

        let typeMessage;
        if (fileType === 'pdf') {
            typeMessage = 'captions_amar_pdf';
        } else if (fileType === 'img') {
            typeMessage = 'captions_amar_img';
        } else {
            typeMessage = 'captions_amar';
        }

        try {
            cache.set(cacheKey, true);
            logPdfStep(COMMAND, 'Calling dispatchMessage', { scheduleId, typeMessage, filePath, chanelId });

            const result = await dispatchMessage(schedule._id, typeMessage, {
                data: message,
                path: [filePath],
            });

            finalizeReportSendCache(cache, cacheKey, result, { command: COMMAND, scheduleId });

            logger.info(`SendTelegramTransactionData completed: ${JSON.stringify(result)}`);
            return result;
        } finally {
            inFlight.delete(cacheKey);
        }

    } catch (error) {
        logPdfError(COMMAND, 'execute', error, { scheduleId: String(schedule._id) });
        logger.error(`SendTelegramTransactionData failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

module.exports = { execute };
