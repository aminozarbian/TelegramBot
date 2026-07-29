/**
 * Telegram schedule ordering — Rubika schedules are not ordered here.
 */
const { resolveProperties, getProperty } = require('./helpers');

const TELEGRAM_COMMAND_ORDER = {
    'App\\Console\\Commands\\ImeGetDataCommand': 10,
    'App\\Console\\Commands\\ImeStatisticsOfPhysicalTransactionsGetDataCommand': 20,
    'App\\Console\\Commands\\CheckSiteStartTime': 30,
    'App\\Console\\Commands\\TtsGetDataSimpleNoCache': 40,
    'App\\Console\\Commands\\TtsGetDataSimpleTest': 50,
    'App\\Console\\Commands\\TttGetDataAllTest': 60,
    'App\\Console\\Commands\\SendTelegramTtsGetData': 70,
    'App\\Console\\Commands\\SendTelegramGetData': 80,
    'App\\Console\\Commands\\SendTelegramTransactionData': 90,
    'App\\Console\\Commands\\SendNextStatisticsTts': 100,
};

const getCommandOrder = (commandType) => TELEGRAM_COMMAND_ORDER[commandType] ?? 999;

const getSchedulePlatform = async (schedule) => {
    if (!schedule.command_properties || schedule.command_properties.length === 0) {
        return 'Telegram';
    }
    const props = await resolveProperties(schedule.command_properties);
    return getProperty(props, 'platform', 'Telegram');
};

const sortTelegramSchedules = (schedules) => {
    return [...schedules].sort((a, b) => {
        const orderDiff = getCommandOrder(a.command_type) - getCommandOrder(b.command_type);
        if (orderDiff !== 0) return orderDiff;
        return String(a.start_date || '').localeCompare(String(b.start_date || ''));
    });
};

const partitionSchedulesByPlatform = async (schedules) => {
    const telegram = [];
    const rubika = [];

    for (const schedule of schedules) {
        const platform = await getSchedulePlatform(schedule);
        if (platform === 'Rubika') {
            rubika.push(schedule);
        } else {
            telegram.push(schedule);
        }
    }

    return {
        telegram: sortTelegramSchedules(telegram),
        rubika,
    };
};

module.exports = {
    TELEGRAM_COMMAND_ORDER,
    getCommandOrder,
    getSchedulePlatform,
    sortTelegramSchedules,
    partitionSchedulesByPlatform,
};
