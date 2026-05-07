/**
 * Commands Index - exports all command modules
 * Each command has an execute(schedule) function
 */
const ImeGetDataCommand = require('./ImeGetDataCommand');
const ImeStatisticsOfPhysicalTransactionsGetDataCommand = require('./ImeStatisticsOfPhysicalTransactionsGetDataCommand');
const SendTelegramGetData = require('./SendTelegramGetData');
const SendTelegramTransactionData = require('./SendTelegramTransactionData');
const SendTelegramTtsGetData = require('./SendTelegramTtsGetData');
const CheckSiteStartTime = require('./CheckSiteStartTime');
const TtsGetDataSimple = require('./TtsGetDataSimple');
const TtsGetDataSimpleNoCache = require('./TtsGetDataSimpleNoCache');
const TtsGetDataAll = require('./TtsGetDataAll');
const SendNextStatisticsTts = require('./SendNextStatisticsTts');

// Map command class names (Laravel-style) to Node.js modules
const commandMap = {
    'App\\Console\\Commands\\ImeGetDataCommand': ImeGetDataCommand,
    'App\\Console\\Commands\\SendNextStatisticsTts': SendNextStatisticsTts,
    'App\\Console\\Commands\\ImeStatisticsOfPhysicalTransactionsGetDataCommand': ImeStatisticsOfPhysicalTransactionsGetDataCommand,
    'App\\Console\\Commands\\SendTelegramGetData': SendTelegramGetData,
    'App\\Console\\Commands\\SendTelegramTransactionData': SendTelegramTransactionData,
    'App\\Console\\Commands\\SendTelegramTtsGetData': SendTelegramTtsGetData,
    'App\\Console\\Commands\\CheckSiteStartTime': CheckSiteStartTime,
    'App\\Console\\Commands\\TtsGetDataSimpleTest': TtsGetDataSimple,
    'App\\Console\\Commands\\TtsGetDataSimpleNoCache': TtsGetDataSimpleNoCache,
    'App\\Console\\Commands\\TttGetDataAllTest': TtsGetDataAll,
};

/**
 * Get a command module by its class name
 * @param {string} commandType - Full command class name
 * @returns {object|null} Command module with execute() function
 */
const getCommand = (commandType) => {
    return commandMap[commandType] || null;
};

module.exports = {
    ImeGetDataCommand,
    ImeStatisticsOfPhysicalTransactionsGetDataCommand,
    SendTelegramGetData,
    SendTelegramTransactionData,
    SendTelegramTtsGetData,
    CheckSiteStartTime,
    TtsGetDataSimple,
    TtsGetDataSimpleNoCache,
    TtsGetDataAll,
    SendNextStatisticsTts,
    getCommand
};
