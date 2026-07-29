/**
 * Scheduler - triggers commands based on command_schedules
 */
const cron = require('node-cron');
const CommandSchedule = require('../models/CommandSchedule');
const { processJob } = require('./processJob');
const logger = require('../utils/logger');
const { cleanupOldFiles } = require('../utils/cleanupStorage');
const { logSchedulerCheck } = require('../utils/pdfSendDiagnostic');
const { partitionSchedulesByPlatform } = require('../utils/scheduleOrdering');
const moment = require('moment-jalaali');

const PDF_COMMAND_TYPES = new Set([
    'App\\Console\\Commands\\SendTelegramGetData',
    'App\\Console\\Commands\\SendTelegramTransactionData',
    'App\\Console\\Commands\\SendNextStatisticsTts',
]);

const runningSchedules = new Set();

const shouldSkipRunningSchedule = (schedule) => {
    const scheduleId = String(schedule._id);
    if (!runningSchedules.has(scheduleId)) {
        return false;
    }

    if (PDF_COMMAND_TYPES.has(schedule.command_type)) {
        logSchedulerCheck({
            scheduleId,
            command: schedule.command_type,
            reason: 'Schedule still running from previous tick, skipped overlap',
        });
    }
    logger.info(`Schedule ${scheduleId} still running, skipping overlap`);
    return true;
};

const logPdfScheduleStart = (schedule, currentTime) => {
    if (!PDF_COMMAND_TYPES.has(schedule.command_type)) return;

    logSchedulerCheck({
        scheduleId: String(schedule._id),
        command: schedule.command_type,
        reason: 'Starting PDF command execution',
        window: `${schedule.start_date} - ${schedule.end_date}`,
        time: currentTime,
    });
};

const runScheduleInBackground = (schedule) => {
    const scheduleId = String(schedule._id);
    runningSchedules.add(scheduleId);
    logger.info(`Executing schedule ${scheduleId} (${schedule.command_type}) [parallel]`);
    processJob(scheduleId)
        .catch((err) => logger.error(`Schedule ${scheduleId} failed: ${err.message}`))
        .finally(() => runningSchedules.delete(scheduleId));
};

const runScheduleAndWait = async (schedule) => {
    const scheduleId = String(schedule._id);
    runningSchedules.add(scheduleId);
    logger.info(`Executing schedule ${scheduleId} (${schedule.command_type}) [sequential]`);
    try {
        await processJob(scheduleId);
    } catch (err) {
        logger.error(`Schedule ${scheduleId} failed: ${err.message}`);
    } finally {
        runningSchedules.delete(scheduleId);
    }
};

const initScheduler = () => {
    logger.info('Initializing scheduler...');
    // Run every minute
    cron.schedule('* * * * *', async () => {
        try {
            const now = moment();
            const dayOfWeekIndex = now.day();

            const daysMap = {
                6: 'شنبه',
                0: 'یکشنبه',
                1: 'دوشنبه',
                2: 'سه‌شنبه',
                3: 'چهارشنبه',
                4: 'پنجشنبه',
                5: 'جمعه'
            };

            const currentDayName = daysMap[dayOfWeekIndex];
            const currentTime = now.format('HH:mm:ss');

            logger.info(`Checking schedules for ${currentDayName} at ${currentTime}`);

            const schedules = await CommandSchedule.find({
                status: true,
                day_of_week: currentDayName
            }).populate('command_properties');

            const inWindowSchedules = schedules.filter(
                (schedule) => currentTime >= schedule.start_date && currentTime <= schedule.end_date
            );

            const pdfSchedules = inWindowSchedules.filter(s => PDF_COMMAND_TYPES.has(s.command_type));
            if (pdfSchedules.length > 0) {
                logSchedulerCheck({
                    day: currentDayName,
                    time: currentTime,
                    totalSchedules: schedules.length,
                    pdfSchedules: pdfSchedules.map(s => ({
                        scheduleId: String(s._id),
                        command: s.command_type,
                        window: `${s.start_date} - ${s.end_date}`,
                        inWindow: true,
                        running: runningSchedules.has(String(s._id)),
                    })),
                });
            }

            const { telegram: telegramSchedules, rubika: rubikaSchedules } =
                await partitionSchedulesByPlatform(inWindowSchedules);

            for (const schedule of rubikaSchedules) {
                if (shouldSkipRunningSchedule(schedule)) continue;
                logPdfScheduleStart(schedule, currentTime);
                runScheduleInBackground(schedule);
            }

            for (const schedule of telegramSchedules) {
                if (shouldSkipRunningSchedule(schedule)) continue;
                logPdfScheduleStart(schedule, currentTime);
                await runScheduleAndWait(schedule);
            }

        } catch (error) {
            logger.error(`Scheduler error: ${error.message}`);
        }
    });

    // Run storage cleanup daily at 3:00 AM
    cron.schedule('0 3 * * *', async () => {
        try {
            logger.info('Running daily storage cleanup...');
            await cleanupOldFiles(2); // Delete files older than 2 days
        } catch (error) {
            logger.error(`Storage cleanup error: ${error.message}`);
        }
    });
};

module.exports = { initScheduler };
