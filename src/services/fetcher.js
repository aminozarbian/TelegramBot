/**
 * Fetcher Service - Fetches data via the api-server (Iran proxy)
 * 
 * Modified from original: Instead of calling Iranian APIs directly,
 * this now calls the api-server which proxies the requests from inside Iran.
 */
const { fetchMarketData: apiMarketData, fetchTransactionData: apiTransactionData } = require('./apiClient');
const Product = require('../models/Product');
const logger = require('../utils/logger');

const fetchMarketData = async (dateStr) => {
    // dateStr format: YYYY/MM/DD
    try {
        logger.info(`Fetching market data via api-server for date: ${dateStr}`);

        // Delete only products in this category (same as Laravel: whereHas productCategoryAble.category StockMarketAnnouncement = 117)
        const CATEGORY_STOCK_MARKET_ANNOUNCEMENT = 117;
        const deleteResult = await Product.deleteMany({ categoryId: CATEGORY_STOCK_MARKET_ANNOUNCEMENT });
        logger.info(`Cleared ${deleteResult.deletedCount} products (categoryId=${CATEGORY_STOCK_MARKET_ANNOUNCEMENT}) before market data refill`);

        const result = await apiMarketData(dateStr);

        if (!result || !result.success) {
            logger.warn(`No data received from api-server for date: ${dateStr}`);
            return;
        }

        const data = result.data;
        let productsCount = 0;

        // API returns { total: ..., rows: [...] }
        if (data && data.rows && Array.isArray(data.rows)) {
            for (const item of data.rows) {
                // Map fields
                const productData = {
                    code: item.bArzehRadifPK,
                    name: item.bArzehRadifNamadKala,
                    symbol: item.xKalaNamadKala,
                    producer: item.xTolidKonandehSharh,
                    supplier: item.ArzehKonandeh,
                    price: parseFloat((item.bArzehRadifMab || '0').toString().replace(/,/g, '')),
                    supplyAmount: parseFloat((item.bArzehRadifTedadMahmooleh || '0').toString().replace(/,/g, '')),
                    minSupply: parseFloat((item.bArzehRadifMinArzeh || '0').toString().replace(/,/g, '')),
                    contractType: item.xContractKindSharh,
                    settlementType: item.bArzehRadifTasviehTypeSharh,
                    deliveryDate: item.bArzehRadifTarTahvil,
                    offeringDate: item.bArzehTarArzeh,
                    raw_data: item,
                    categoryId: CATEGORY_STOCK_MARKET_ANNOUNCEMENT
                };

                await Product.findOneAndUpdate(
                    { code: productData.code, categoryId: CATEGORY_STOCK_MARKET_ANNOUNCEMENT },
                    productData,
                    { upsert: true, new: true }
                );
                productsCount++;
            }
        }

        logger.info(`Processed ${productsCount} products`);

    } catch (error) {
        logger.error(`Error fetching data: ${error.message}`);
    }
};

/**
 * Parse transaction items from api-server response (supports multiple shapes).
 * API can return: raw array, { success, data: array }, { success, data: { d: "[]" } }, or { success, data: { rows: [] } }.
 * @param {*} result - Full API result (response.data from axios)
 * @param {*} responseData - result.data (when result is { success, data })
 * @returns {{ items: Array, total: number|null }}
 */
const parseTransactionResponse = (result, responseData) => {
    // Shape: response body is the array directly (e.g. GET /api/transaction-data returns [...])
    if (Array.isArray(result)) {
        return { items: result, total: result.length };
    }
    if (!result || typeof result !== 'object') return { items: [], total: null };

    const data = responseData !== undefined ? responseData : result.data;
    // Shape: { success, data: [ ...items ] } — data is the array
    if (Array.isArray(data)) {
        return { items: data, total: data.length };
    }
    if (!data || typeof data !== 'object') return { items: [], total: null };

    // Shape: data.d is JSON string (full or single page)
    if (data.d) {
        try {
            const outerData = typeof data.d === 'string' ? JSON.parse(data.d) : data.d;
            const items = Array.isArray(outerData) ? outerData : [];
            return { items, total: data.total ?? items.length };
        } catch (e) {
            return { items: [], total: null };
        }
    }
    // Shape: data.rows array (paginated)
    if (data.rows && Array.isArray(data.rows)) {
        return {
            items: data.rows,
            total: data.total ?? data.rows.length
        };
    }
    return { items: [], total: null };
};

const fetchTransactionData = async (dateStr) => {
    // dateStr: jYYYY/jMM/jDD (Jalali), same as Laravel Jalalian::format('Y/m/d')
    // Api-server must call IME GetAmareMoamelatList like Laravel: POST with Language=8, fari=false,
    // GregorianFromDate/GregorianToDate=dateStr, MainCat=1, Cat=1 then Cat=97, SubCat=0, Producer=0;
    // merge both responses into one array in response.data.d (or data.rows if paginated).
    try {
        logger.info(`Fetching transaction data via api-server for date: ${dateStr}`);

        // Delete only products in this category (same as Laravel: whereHas productCategoryAble.category TransactionDataStockMarketAnnouncement = 118)
        const CATEGORY_TRANSACTION_DATA = 118;
        const deleteResult = await Product.deleteMany({ categoryId: CATEGORY_TRANSACTION_DATA });
        logger.info(`Cleared ${deleteResult.deletedCount} products (categoryId=${CATEGORY_TRANSACTION_DATA}) before refill`);

        const PER_PAGE = 100;
        let allItems = [];
        let page = 1;
        let total = null;

        do {
            // First request without page params (API may return full list); then use page if paginated
            const result = await apiTransactionData(
                dateStr,
                page > 1 ? page : null,
                page > 1 ? PER_PAGE : null
            );
            // Accept: raw array, or { success: true, data: ... }
            const hasData = result != null && (Array.isArray(result) || result.success === true);
            if (!hasData) {
                if (page === 1) {
                    logger.warn('No transaction data received from api-server');
                    return;
                }
                break;
            }

            const { items, total: responseTotal } = parseTransactionResponse(result, result && result.data);

            if (responseTotal != null) total = responseTotal;
            if (items.length > 0) {
                allItems = allItems.concat(items);
                logger.info(`Transaction data page ${page}: parsed ${items.length} items from API (total so far: ${allItems.length}${total != null ? `, API total: ${total}` : ''})`);
            } else if (page === 1 && result && result.data) {
                logger.warn('Transaction data: parsed 0 items. Response shape: ' + (result.data.d ? 'data.d (string length ' + (result.data.d.length || 0) + ')' : 'no data.d'));
            }

            if (items.length === 0) break;
            if (total != null && allItems.length >= total) break;
            if (items.length < PER_PAGE) break;
            page++;
        } while (true);

        logger.info(`Received ${allItems.length} transaction records from API`);

        const docs = allItems.map((item) => ({
            code: item.arzehPk,
            name: item.GoodsName,
            symbol: item.Symbol,
            producer: item.ProducerName,
            supplier: item.ArzehKonandeh,
            price: parseFloat((item.Price || '0').toString().replace(/,/g, '')),
            supplyAmount: parseFloat((item.arze || '0').toString().replace(/,/g, '')),
            contractType: item.ContractType,
            settlementType: item.Tasvieh,
            deliveryDate: item.DeliveryDate,
            raw_data: item,
            categoryId: CATEGORY_TRANSACTION_DATA
        }));

        if (docs.length > 0) {
            await Product.insertMany(docs);
        }

        logger.info(`Inserted ${docs.length} transactions (received ${allItems.length} from API)`);

    } catch (error) {
        logger.error(`Error fetching transaction data: ${error.message}`);
    }
};

/**
 * Fetch transaction data for a date and return parsed items only (no DB write).
 * Used by SendNextStatisticsTts for "last week" comparison data.
 * @param {string} dateStr - Jalali date jYYYY/jMM/jDD
 * @returns {Promise<Array>} Array of raw transaction items
 */
const getTransactionDataRaw = async (dateStr) => {
    try {
        const result = await apiTransactionData(dateStr);
        const hasData = result != null && (Array.isArray(result) || result.success === true);
        if (!hasData) return [];
        const { items } = parseTransactionResponse(result, result && result.data);
        return items;
    } catch (e) {
        logger.error(`getTransactionDataRaw failed: ${e.message}`);
        return [];
    }
};

module.exports = { fetchMarketData, fetchTransactionData, getTransactionDataRaw };
