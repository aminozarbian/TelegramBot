/**
 * API Client - Communicates with the api-server (Iran) to fetch data
 * 
 * This replaces all direct calls to Iranian APIs (ime.co.ir, dataapi.ime.co.ir)
 * with calls to our api-server proxy running inside Iran.
 */
const axios = require('axios');
const logger = require('../utils/logger');

const API_SERVER_URL = process.env.API_SERVER_URL;
const API_SERVER_KEY = process.env.API_SERVER_KEY;

/**
 * Create a configured axios instance for api-server communication
 */
const apiClient = axios.create({
    timeout: 90000, // 90 seconds (accounts for api-server -> IME latency)
    headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
    }
});

// Add API key to every request
apiClient.interceptors.request.use((config) => {
    config.baseURL = API_SERVER_URL;
    config.headers['x-api-key'] = API_SERVER_KEY; 
    return config;
});

// Log responses and errors
apiClient.interceptors.response.use(
    (response) => {
        logger.info(`API Client: ${response.config.method.toUpperCase()} ${response.config.url} -> ${response.status}`);
        return response;
    },
    (error) => {
        const url = error.config ? error.config.url : 'unknown';
        const status = error.response ? error.response.status : 'no response';
        logger.error(`API Client: ${url} -> ${status}: ${error.message}`);
        throw error;
    }
);

/**
 * Fetch market/supply data from api-server
 * @param {string} dateStr - Jalali date in YYYY/MM/DD format
 * @returns {object|null} API response data
 */
const fetchMarketData = async (dateStr) => {
    try {
        logger.info(`Fetching market data via api-server for date: ${dateStr}`);
        const response = await apiClient.get('/api/market-data', {
            params: { date: dateStr }
        });
        return response.data;
    } catch (error) {
        logger.error(`fetchMarketData failed: ${error.message}`);
        return null;
    }
};

/**
 * Fetch transaction statistics from api-server (single page or full list)
 * @param {string} dateStr - Date in YYYY/MM/DD format (Jalali)
 * @param {number} [page] - Optional 1-based page number if API supports pagination
 * @param {number} [perPage] - Optional page size
 * @returns {object|null} API response data
 */
const fetchTransactionData = async (dateStr, page = null, perPage = null) => {
    try {
        const params = { date: dateStr };
        if (page != null) params.page = page;
        if (perPage != null) params.per_page = perPage;
        const response = await apiClient.get('/api/transaction-data', { params });
        return response.data;
    } catch (error) {
        logger.error(`fetchTransactionData failed: ${error.message}`);
        return null;
    }
};

/**
 * Fetch live spot market trades from api-server
 * @returns {Array|null} Array of trade objects
 */
const fetchLiveTrades = async () => {
    try {
        const response = await apiClient.get('/api/live-trades');
        return response.data;
    } catch (error) {
        logger.error(`fetchLiveTrades failed: ${error.message}`);
        return null;
    }
};

/**
 * Fetch market info (start/end times) from api-server
 * @returns {Array|null} Array of market info objects
 */
const fetchMarketInfo = async () => {
    try {
        const response = await apiClient.get('/api/market-info');
        return response.data;
    } catch (error) {
        logger.error(`fetchMarketInfo failed: ${error.message}`);
        return null;
    }
};

module.exports = {
    apiClient,
    fetchMarketData,
    fetchTransactionData,
    fetchLiveTrades,
    fetchMarketInfo,
};
