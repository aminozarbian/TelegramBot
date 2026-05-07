/**
 * ImeGetDataCommand - Fetches market (supply) data via api-server and saves to database.
 * 
 * Modified: Uses api-server proxy instead of direct IME API calls.
 */
const moment = require('moment-jalaali');
const { fetchMarketData } = require('../services/fetcher');
const logger = require('../utils/logger');

/**
 * Execute the command - fetch market data via api-server and save to DB
 * @param {object} schedule - The schedule object from database
 */
const execute = async (schedule) => {
    logger.info('Executing ImeGetDataCommand');

    try {
        const dateStr = moment().add(1, 'day').format('jYYYY/jMM/jDD');
        await fetchMarketData(dateStr);

        logger.info('ImeGetDataCommand: completed (via api-server proxy)');
        return { success: true };
    } catch (error) {
        logger.error(`ImeGetDataCommand failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

module.exports = { execute };
