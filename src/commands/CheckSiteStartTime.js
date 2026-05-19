/**
 * CheckSiteStartTime - Monitors the صنعتی (Industrial) market and dispatches alerts.
 *
 * Modified: Uses api-server proxy instead of direct dataapi.ime.co.ir calls.
 *
 * Two-phase state machine:
 *   Phase 1 (!status): Pre-market / waiting for market to open
 *   Phase 2 (status): Market is open
 */
const moment = require('moment-jalaali');
const CommandSchedule = require('../models/CommandSchedule');
const { fetchMarketInfo } = require('../services/apiClient');
const { dispatchMessage } = require('./SendTelegramTtsGetData');
const logger = require('../utils/logger');

const TARGET_MARKET = 'حراج همزمان';
const END_GRACE_MINUTES = 3;

/**
 * In-memory cache mirroring Laravel's Cache facade.
 */
const cache = {
    status: null,
    startTime: null,
    endTime: null,
    start: null,
    end: null,
    statusEnd: null,
    getData: null,
    getTransaction: null,
};

function resetCache() {
    cache.status = null;
    cache.startTime = null;
    cache.endTime = null;
    cache.start = null;
    cache.end = null;
    cache.statusEnd = null;
    cache.getData = null;
    cache.getTransaction = null;
}

let lastRunDate = null;

function parseTime(timeStr) {
    if (!timeStr || typeof timeStr !== 'string' || timeStr.trim() === '') return null;
    const m = moment(timeStr.trim(), 'HH:mm:ss');
    return m.isValid() ? m : null;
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

    logger.info(`getActiveSchedules: found ${schedules.length} of ${allSchedules.length} TTS schedules for ${dayName} at ${currentTime}`);
    return schedules;
}

async function dispatchToAll(schedules, typeMessage, options = {}) {
    for (const schedule of schedules) {
        try {
            await dispatchMessage(schedule._id, typeMessage, options);
        } catch (e) {
            logger.warn(`dispatchToAll(${typeMessage}) failed for schedule ${schedule._id}: ${e.message}`);
        }
    }
}

async function runGetDataSimpleNoCache() {
    try {
        const { execute } = require('./TtsGetDataSimpleNoCache');
        await execute();
    } catch (e) {
        logger.error(`getDataSimpleNoCache failed: ${e.message}`);
    }
}

async function runGetDataSimple() {
    try {
        const { execute } = require('./TtsGetDataSimple');
        await execute();
    } catch (e) {
        logger.error(`getDataSimple failed: ${e.message}`);
    }
}

async function runGetDataAll(activeSchedules) {
    try {
        const { execute } = require('./TtsGetDataAll');
        await execute(null, activeSchedules);
    } catch (e) {
        logger.error(`getDataAll failed: ${e.message}`);
    }
}

/**
 * Execute the command - check صنعتی market status via api-server and send alerts.
 * @param {object} schedule - The schedule object from database
 */
const execute = async (schedule) => {
    logger.info('Executing CheckSiteStartTime');

    try {
        // Daily cache reset
        const today = moment().format('YYYY-MM-DD');
        if (lastRunDate && lastRunDate !== today) {
            logger.info('New day detected, resetting CheckSiteStartTime cache');
            resetCache();
        }
        lastRunDate = today;

        // 1. Fetch market info via api-server (instead of direct API call)
        const apiResponse = await fetchMarketInfo();

        if (!apiResponse || !apiResponse.success || !Array.isArray(apiResponse.data)) {
            logger.warn('No market data received from api-server');
            return { success: false, reason: 'No data from api-server' };
        }

        // 2. Filter for صنعتی market
        const result = apiResponse.data.find(item => item.MarketName === TARGET_MARKET);

        if (!result) {
            logger.warn(`Market "${TARGET_MARKET}" not found in api-server response`);
            return { success: false, reason: `Market ${TARGET_MARKET} not found` };
        }

        const startTime = result.StartTime;
        const endTime = result.FinishTime;

        // 3. Get all active TTS schedules
        const commandsSchedule = await getActiveSchedules();

        // 4. Two-phase state machine
        if (!cache.status) {
            // ==================== PHASE 1: Pre-market / waiting ====================
            const currentTimeStr = moment().format('HH:mm:ss');

            const startEmpty = !startTime || String(startTime).trim() === '';
            const endEmpty = !endTime || String(endTime).trim() === '';

            if (!(startEmpty || endEmpty)) {
                const start = parseTime(startTime);
                const end = parseTime(endTime);
                if (!start || !end) {
                    logger.warn(`Invalid start/end time: ${startTime} / ${endTime}`);
                    return { success: false, reason: 'Invalid times' };
                }
                const endWithGrace = end.clone().add(END_GRACE_MINUTES, 'minutes');
                const current = parseTime(currentTimeStr);

                // sticker_end: after end time + grace
                if (!cache.end && current.isAfter(endWithGrace)) {
                    cache.getTransaction = true;
                    cache.end = true;

                    await dispatchToAll(commandsSchedule, 'sticker_end');
                    logger.info('زمان پایان سایت فرا رسید!');
                }

                // Transaction data fetch after market end
                if (cache.getTransaction) {
                    try {
                        cache.getTransaction = null;
                    } catch (e) {
                        logger.error(`Transaction fetch error: ${e.message}`);
                    }
                }

                // First time seeing start time: send sticker_etela + text_time_start
                if (!cache.startTime && !cache.statusEnd) {
                    cache.getData = true;

                    // Send the start-time text first so a slow sticker provider does not block core notification.
                    await dispatchToAll(commandsSchedule, 'text_time_start', {
                        data: [start.format('HH:mm')],
                    });
                    await dispatchToAll(commandsSchedule, 'sticker_etela');

                } else if (cache.startTime && cache.startTime !== start.format('HH:mm:ss')) {
                    // Start time changed: send text_time_exp
                    await dispatchToAll(commandsSchedule, 'text_time_exp', {
                        data: [start.format('HH:mm')],
                    });
                }

                cache.startTime = start.format('HH:mm:ss');

                // Pre-market data fetch
                if (cache.getData) {
                    try {
                        cache.getData = null;
                        await runGetDataSimpleNoCache();
                    } catch (e) {
                        logger.error(`getDataSimpleNoCache error: ${e.message}`);
                    }
                }

                // Current time is between start and end+grace: enter Phase 2
                if (current.isBetween(start, endWithGrace, undefined, '[]')) {
                    try {
                        cache.endTime = endWithGrace.format('HH:mm:ss');
                        cache.status = true;

                        await runGetDataSimple();
                        logger.info('زمان شروع سایت فرا رسید!');
                    } catch (e) {
                        logger.error('خطا در اجرای getDataSimple: ' + e.message);
                    }
                }
            }

        } else {
            // ==================== PHASE 2: Market is open ====================
            const currentTimeStr = moment().format('HH:mm:ss');
            const current = parseTime(currentTimeStr);
            const endWithGrace = parseTime(cache.endTime);

            // Time exceeded end: final sweep for last-second matches, then clean up
            if (endWithGrace && current.isAfter(endWithGrace)) {
                try {
                    const { runFinalSweep } = require('./TtsGetDataAll');
                    const sweep = await runFinalSweep(commandsSchedule);
                    if (sweep.updated > 0) {
                        logger.info(`CheckSiteStartTime: final sweep updated ${sweep.updated} LiveTrade(s) after market end`);
                    }
                } catch (e) {
                    logger.error(`CheckSiteStartTime: final sweep failed: ${e.message}`);
                }
                cache.startTime = null;
                cache.endTime = null;
                cache.status = null;
                cache.statusEnd = true;
                logger.info('زمان پایان رسیده و کش حذف شد!');
                return { success: true, phase: 'ended' };
            }

            // While in market window
            const startCached = cache.startTime ? parseTime(cache.startTime) : null;
            if (startCached && endWithGrace && current.isBetween(startCached, endWithGrace, undefined, '[]')) {
                // Send sticker_start once
                if (!cache.start) {
                    await dispatchToAll(commandsSchedule, 'sticker_start');
                    cache.start = true;
                }

                // Continuously fetch and dispatch all data
                await runGetDataAll(commandsSchedule);

                logger.info('زمان شروع سایت فرا رسید!');
            }
        }

        return { success: true };

    } catch (error) {
        logger.error(`CheckSiteStartTime failed: ${error.message}`);
        return { success: false, error: error.message };
    }
};

module.exports = { execute };
