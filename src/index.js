// Force Tehran timezone so schedules run at correct Iran local time
process.env.TZ = 'Asia/Tehran';

require('./config');
const connectDB = require('./config/db');
const { initScheduler } = require('./jobs/scheduler');
const logger = require('./utils/logger');

// Connect to Database
connectDB();

// Initialize Scheduler
initScheduler();

logger.info('Bot application started');
logger.info(`Telegram enabled: ${process.env.TELEGRAM_BOT_TOKEN ? 'yes' : 'no'}`);
logger.info(`Rubika enabled: ${process.env.RUBIKA_BOT_TOKEN ? 'yes' : 'no'}`);
logger.info(`API Server: ${process.env.API_SERVER_URL}`);

// Keep process alive
process.on('SIGTERM', () => {
    logger.info('SIGTERM received, shutting down');
    process.exit(0);
});
