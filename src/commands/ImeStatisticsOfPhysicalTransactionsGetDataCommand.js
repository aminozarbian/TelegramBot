/**
 * ImeStatisticsOfPhysicalTransactionsGetDataCommand
 * Fetches physical transaction statistics via api-server and saves to database.
 * 
 * Modified: Uses api-server proxy instead of direct IME API calls.
 */
const moment = require('moment-jalaali');
const { fetchTransactionData } = require('../services/fetcher');
const { resolveProperties, getProperty } = require('../utils/helpers');
const logger = require('../utils/logger');

/**
 * Execute the command - fetch physical transaction statistics via api-server
 * @param {object} schedule - The schedule object from database
 */
const execute = async (schedule) => {
    logger.info('Executing ImeStatisticsOfPhysicalTransactionsGetDataCommand');

    try {
        let dateStr;
        if (schedule.command_properties && schedule.command_properties.length > 0) {
            const props = await resolveProperties(schedule.command_properties);
            dateStr = getProperty(props, 'date');
        }

        if (!dateStr) {
            dateStr = moment().format('jYYYY/jMM/jDD');
        }

        logger.info(`Fetching transaction statistics for date: ${dateStr}`);
        await fetchTransactionData(dateStr);

        logger.info('ImeStatisticsOfPhysicalTransactionsGetDataCommand completed (via api-server proxy)');
        return { success: true };

    } catch (error) {
        logger.error(`ImeStatisticsOfPhysicalTransactionsGetDataCommand failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

module.exports = { execute };
