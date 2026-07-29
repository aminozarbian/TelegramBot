/**
 * Process Job - Dispatches commands based on schedule
 */
const CommandSchedule = require('../models/CommandSchedule');
const { getCommand } = require('../commands');
require('../models/TelegramItem');
require('../models/CommandProperty');
const logger = require('../utils/logger');
const { logPdfStep, logPdfSkipped, logPdfError, logPdfSent } = require('../utils/pdfSendDiagnostic');

const PDF_COMMAND_TYPES = new Set([
    'App\\Console\\Commands\\SendTelegramGetData',
    'App\\Console\\Commands\\SendTelegramTransactionData',
    'App\\Console\\Commands\\SendNextStatisticsTts',
]);

/**
 * Process a scheduled job by dispatching the appropriate command
 * @param {string} scheduleId - MongoDB ObjectId of the schedule
 */
const processJob = async (scheduleId) => {
    try {
        const schedule = await CommandSchedule.findById(scheduleId)
            .populate('telegram_items')
            .populate('command_properties');

        if (!schedule) {
            logger.warn(`Schedule ${scheduleId} not found`);
            return;
        }

        const commandType = schedule.command_type;
        logger.info(`Processing schedule ${scheduleId} with type: ${commandType}`);

        const command = getCommand(commandType);

        if (!command) {
            logger.warn(`Unknown command type: ${commandType}`);
            return;
        }

        const result = await command.execute(schedule);

        if (PDF_COMMAND_TYPES.has(commandType)) {
            const sid = String(scheduleId);
            if (result?.sent) {
                logPdfSent(commandType, { scheduleId: sid, result });
            } else if (result?.success === false) {
                logPdfError(commandType, 'execute', result.error || 'Command failed', { scheduleId: sid, result });
            } else if (result?.sent === false) {
                logPdfSkipped(commandType, result.reason || result.note || 'Not sent', { scheduleId: sid, result });
            } else {
                logPdfStep(commandType, 'Command finished', { scheduleId: sid, result });
            }
        }

        if (result && result.success) {
            logger.info(`Command ${commandType} completed successfully`);
        } else {
            logger.warn(`Command ${commandType} completed with issues: ${JSON.stringify(result)}`);
        }

    } catch (error) {
        logger.error(`Error processing job ${scheduleId}: ${error.message}`);
    }
};

module.exports = { processJob };
