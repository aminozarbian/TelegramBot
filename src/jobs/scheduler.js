/**
 * Scheduler - triggers commands based on command_schedules
 */
const cron = require('node-cron');
const CommandSchedule = require('../models/CommandSchedule');
const { processJob } = require('./processJob');
const logger = require('../utils/logger');
const { cleanupOldFiles } = require('../utils/cleanupStorage');
const moment = require('moment-jalaali');

const runningSchedules = new Set();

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
            });

            for (const schedule of schedules) {
                if (!(currentTime >= schedule.start_date && currentTime <= schedule.end_date)) {
                    continue;
                }

                const scheduleId = String(schedule._id);
                if (runningSchedules.has(scheduleId)) {
                    logger.info(`Schedule ${scheduleId} still running, skipping overlap`);
                    continue;
                }

                runningSchedules.add(scheduleId);
                logger.info(`Executing schedule ${scheduleId} (${schedule.command_type})`);
                processJob(scheduleId)
                    .catch((err) => logger.error(`Schedule ${scheduleId} failed: ${err.message}`))
                    .finally(() => runningSchedules.delete(scheduleId));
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
