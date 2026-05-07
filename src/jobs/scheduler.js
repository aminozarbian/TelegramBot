/**
 * Scheduler - triggers commands based on command_schedules
 */
const cron = require('node-cron');
const CommandSchedule = require('../models/CommandSchedule');
const { processJob } = require('./processJob');
const logger = require('../utils/logger');
const moment = require('moment-jalaali');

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
                if (currentTime >= schedule.start_date && currentTime <= schedule.end_date) {
                    logger.info(`Executing schedule ${schedule._id} (${schedule.command_type})`);
                    processJob(schedule._id);
                }
            }

        } catch (error) {
            logger.error(`Scheduler error: ${error.message}`);
        }
    });
};

module.exports = { initScheduler };
