/**
 * SendTelegramGetData - Queries supply products from DB, filters by product name,
 * generates a report image, calculates aggregate statistics,
 * and dispatches via SendTelegramTtsGetData.
 * 
 * This file is mostly unchanged - report generation and Telegram sending
 * happen on the outside-Iran server. Data is already in local MongoDB
 * (fetched earlier by ImeGetDataCommand via api-server).
 */
const moment = require('moment-jalaali');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Product = require('../models/Product');
const { generateImage, generatePdf } = require('../services/generator');
const { dispatchMessage } = require('./SendTelegramTtsGetData');
const { resolveProperties, getProperty, convertNumbersToFarsi, numberFormat, finalizeReportSendCache } = require('../utils/helpers');
const { getPlatformSender } = require('../jobs/platform');
const logger = require('../utils/logger');
const { logPdfStep, logPdfSkipped, logPdfError } = require('../utils/pdfSendDiagnostic');

const COMMAND = 'SendTelegramGetData';

const cache = new Map();
const inFlight = new Set();

const SUPPLY_HEADERS = [
    'تاریخ عرضه',
    'نام کالا',
    'نوع قرارداد',
    'قیمت پایه',
    'حجم کالای قابل عرضه',
    'عرضه کننده',
    'نوع تسویه',
    'تاریخ تحویل',
    'کد عرضه',
];

const execute = async (schedule) => {
    const scheduleId = String(schedule._id);
    logger.info('Executing SendTelegramGetData');
    logPdfStep(COMMAND, 'Started', { scheduleId });

    try {
        const props = await resolveProperties(schedule.command_properties);

        const dateValue = getProperty(props, 'date');  
        const fileType = getProperty(props, 'file_type', 'pdf');
        const chanelId = getProperty(props, 'chanel_id');
        const rememberType = getProperty(props, 'remember_type', 'عملیات');
        const showSearches = getProperty(props, 'show_searches');
        const platform = getProperty(props, 'platform', 'Telegram');

        logPdfStep(COMMAND, 'Properties resolved', {
            scheduleId,
            fileType,
            chanelId: chanelId || '(missing)',
            showSearches: showSearches || '(missing)',
            date: dateValue || '(default tomorrow)',
        });

        if (!showSearches) {
            logPdfSkipped(COMMAND, 'No show_searches property, using fallback', { scheduleId });
            logger.warn('SendTelegramGetData: No show_searches property, using fallback');
            return await executeFallback(schedule);
        }

        const nowDate = dateValue || moment().add(1, 'day').format('jYYYY/jMM/jDD');

        const products = await Product.find({
            categoryId: 117,
            $or: [
                { offeringDate: nowDate },
                { offeringDate: { $regex: nowDate.replace(/\//g, '/') } }
            ]
        });

        if (products.length === 0) {
            logPdfSkipped(COMMAND, 'No products in database for date', { scheduleId, nowDate, categoryId: 117 });
            logger.info(`SendTelegramGetData: No products found for date ${nowDate}`);
            return { success: true, sent: false, reason: 'No products' };
        }

        logPdfStep(COMMAND, 'Products loaded', { scheduleId, nowDate, productCount: products.length });

        const filterAndShow = showSearches.split(';');
        const searchName = filterAndShow[0];
        const displayName = filterAndShow[1] || filterAndShow[0];

        const parseNum = (val) => {
            if (val === null || val === undefined) return 0;
            const num = parseFloat(String(val).replace(/,/g, ''));
            return isNaN(num) ? 0 : num;
        };

        const productsOriginName = [];
        const productsExistsName = [];

        for (const product of products) {
            const raw = product.raw_data || {};
            const priceBase = parseNum(product.price || raw.bArzehRadifMab);
            const supplyAmount = parseNum(product.supplyAmount || raw.bArzehRadifTedadMahmooleh);
            const row = [
                product.offeringDate || raw.bArzehTarArzeh || '',
                product.name || raw.bArzehNamKala || '',
                product.contractType || raw.xContractKindSharh || '',
                numberFormat(priceBase),
                numberFormat(supplyAmount),
                product.supplier || raw.ArzehKonandeh || '',
                product.settlementType || raw.bArzehRadifTasviehTypeSharh || '',
                product.deliveryDate || raw.bArzehRadifTarTahvil || '',
                product.code || raw.bArzehCodOfferK || ''
            ];

            if (/.*بریکت.*/i.test(row[1])) continue;

            if (new RegExp(`.*${searchName}.*`, 'i').test(row[1])) {
                productsOriginName.push(row);
                const rowWithTotal = [...row];
                rowWithTotal[10] = priceBase * supplyAmount;
                productsExistsName.push(rowWithTotal);
            }
        }

        if (productsExistsName.length === 0) {
            logPdfSkipped(COMMAND, 'No products match show_searches filter', {
                scheduleId, nowDate, searchName, totalProducts: products.length,
            });
            logger.info(`SendTelegramGetData: No products matching "${searchName}" for ${nowDate}`);
            return { success: true, sent: false, reason: `No products matching ${searchName}` };
        }

        // Include command_properties to allow different commands to send independently
        const cacheKey = crypto.createHash('md5')
            .update(JSON.stringify(productsExistsName) + chanelId + searchName + nowDate + fileType + 
                    (schedule.command_properties ? JSON.stringify(schedule.command_properties) : ''))
            .digest('hex');

        if (cache.has(cacheKey)) {
            logPdfSkipped(COMMAND, 'Already sent (in-memory cache)', { scheduleId, cacheKey, searchName, fileType });
            logger.info('SendTelegramGetData: Data already sent (cached), skipping');
            return { success: true, sent: false, reason: 'Already sent (cached)' };
        }

        if (inFlight.has(cacheKey)) {
            logPdfSkipped(COMMAND, 'Send already in progress', { scheduleId, cacheKey });
            logger.info('SendTelegramGetData: Similar send already in progress, skipping duplicate execution');
            return { success: true, sent: false, reason: 'Already sending (in-flight)' };
        }

        inFlight.add(cacheKey);

        const jalaliFormatted = moment(nowDate, 'jYYYY/jMM/jDD').format('jdddd مورخ jDD jMMMM jYYYY');
        const reportName = `آمار_عرضه_${displayName}_${jalaliFormatted}`;

        const timestamp = moment().format('YYYY-MM-DD_HH-mm');

        const storageDir = path.join(__dirname, '../../storage');
        if (!fs.existsSync(storageDir)) {
            fs.mkdirSync(storageDir, { recursive: true });
        }

        let filePath;
        if (fileType === 'pdf') {
            filePath = path.join(storageDir, `ArtaFoolad_${timestamp}.pdf`);
            logPdfStep(COMMAND, 'Generating PDF', { scheduleId, filePath, rowCount: productsOriginName.length });
            await generatePdf(SUPPLY_HEADERS, productsOriginName, filePath);
        } else {
            filePath = path.join(storageDir, `ArtaFoolad_${timestamp}.png`);
            logPdfStep(COMMAND, 'Generating image', { scheduleId, filePath, rowCount: productsOriginName.length });
            await generateImage(SUPPLY_HEADERS, productsOriginName, filePath);
        }

        const fileSize = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
        logPdfStep(COMMAND, 'File generated', { scheduleId, filePath, fileSize, fileType });

        const etebari = 'اعتبار';
        // Row indices: 0=تاریخ عرضه, 1=نام کالا, 2=نوع قرارداد, 3=قیمت پایه, 4=حجم, 5=عرضه کننده, 6=نوع تسویه, 7=تاریخ تحویل, 8=کد عرضه, 9=value (computed)
        const sumArze = productsExistsName.reduce((s, item) => s + (parseNum(item[4]) || 0), 0);

        const message = [
            displayName,
            convertNumbersToFarsi(nowDate),
            convertNumbersToFarsi(numberFormat(sumArze)),
            convertNumbersToFarsi(numberFormat(
                productsExistsName.reduce((s, item) => s + (String(item[2]).trim() === 'نقدی' ? (parseNum(item[4]) || 0) : 0), 0)
            )),
            convertNumbersToFarsi(numberFormat(
                productsExistsName.reduce((s, item) => s + (String(item[2]).trim() === 'سلف' ? (parseNum(item[4]) || 0) : 0), 0)
            )),
            convertNumbersToFarsi(numberFormat(
                productsExistsName.reduce((s, item) => s + (new RegExp(`.*${etebari}.*`, 'i').test(String(item[6]).trim()) ? (parseNum(item[4]) || 0) : 0), 0)
            )),
            convertNumbersToFarsi(numberFormat(
                productsExistsName.reduce((s, item) => s + (String(item[6]).trim() === 'نقدی' ? (parseNum(item[4]) || 0) : 0), 0)
            )),
            convertNumbersToFarsi(numberFormat(
                sumArze > 0 ? Math.round(productsExistsName.reduce((s, item) => s + (Number(item[10]) || 0), 0) / sumArze) : 0
            )),
        ];

        let typeMessage;
        if (fileType === 'pdf') {
            typeMessage = 'captions_etela_pdf';
        } else if (fileType === 'img') {
            typeMessage = 'captions_etela_img';
        } else {
            typeMessage = 'captions_etela';
        }

        try {
            cache.set(cacheKey, true);

            if (platform === 'Telegram') {
                logPdfStep(COMMAND, 'Sending start sticker before supply report', { scheduleId });
                await dispatchMessage(schedule._id, 'sticker_start');
            }

            logPdfStep(COMMAND, 'Calling dispatchMessage', {
                scheduleId, typeMessage, filePath, chanelId, matchedRows: productsExistsName.length,
            });

            const result = await dispatchMessage(schedule._id, typeMessage, {
                data: message,
                path: [filePath],
            });

            finalizeReportSendCache(cache, cacheKey, result, { command: COMMAND, scheduleId });

            logger.info(`SendTelegramGetData completed: ${JSON.stringify(result)}`);
            return result;
        } finally {
            inFlight.delete(cacheKey);
        }

    } catch (error) {
        logPdfError(COMMAND, 'execute', error, { scheduleId: String(schedule._id) });
        logger.error(`SendTelegramGetData failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

const executeFallback = async (schedule) => {
    logger.info('SendTelegramGetData: Running in fallback mode');

    const today = moment().format('jYYYY/jMM/jDD');
    const { generateReportImage } = require('../services/generator');
    const props = await resolveProperties(schedule.command_properties || []);
    const platform = getProperty(props, 'platform', 'Telegram');
    const sender = getPlatformSender(platform);

    if (!sender) {
        return { success: false, error: `No sender registered for platform: ${platform}` };
    }

    const products = await Product.find({
        categoryId: 117,
        $or: [
            { offeringDate: today },
            { offeringDate: { $regex: today.replace(/\//g, '/') } }
        ]
    });

    if (products.length === 0) {
        return { success: true, sent: false, reason: 'No products' };
    }

    const imagePath = await generateReportImage(products, today);
    if (!imagePath) {
        return { success: false, error: 'Image generation failed' };
    }

    const channels = schedule.telegram_items || [];
    let sentCount = 0;

    const fallbackChatIds = [];
    const configuredChatId = getProperty(props, 'chanel_id');
    if (configuredChatId) {
        fallbackChatIds.push(configuredChatId);
    }

    if (fallbackChatIds.length === 0) {
        for (const channel of channels) {
            if (channel.telegram_id) {
                fallbackChatIds.push(channel.telegram_id);
            }
        }
    }

    for (const chatId of fallbackChatIds) {
        try {
            await sender.sendPhoto(chatId, imagePath, `📊 گزارش عرضه - ${today}`);
            sentCount++;
        } catch (err) {
            logger.error(`Failed to send to ${chatId}: ${err.message}`);
        }
    }

    return { success: true, sent: true, count: sentCount };
};

module.exports = { execute };
