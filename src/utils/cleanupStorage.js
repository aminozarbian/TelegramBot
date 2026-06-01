const fs = require('fs');
const path = require('path');
const logger = require('./logger');

/**
 * Delete files in storage folder that are older than specified days
 * @param {number} daysOld - Number of days (default: 2)
 */
const cleanupOldFiles = async (daysOld = 2) => {
    const storageDir = path.join(__dirname, '../../storage');

    if (!fs.existsSync(storageDir)) {
        logger.info('Storage directory does not exist, skipping cleanup');
        return;
    }

    try {
        const files = fs.readdirSync(storageDir);
        const now = Date.now();
        const maxAge = daysOld * 24 * 60 * 60 * 1000; // Convert days to milliseconds
        let deletedCount = 0;

        for (const file of files) {
            const filePath = path.join(storageDir, file);
            
            // Skip if not a file
            const stats = fs.statSync(filePath);
            if (!stats.isFile()) {
                continue;
            }

            // Check file age based on creation time
            const fileAge = now - stats.birthtimeMs;
            
            if (fileAge > maxAge) {
                fs.unlinkSync(filePath);
                deletedCount++;
                logger.info(`Deleted old file: ${file} (age: ${Math.floor(fileAge / (24 * 60 * 60 * 1000))} days)`);
            }
        }

        if (deletedCount > 0) {
            logger.info(`Cleanup completed: ${deletedCount} file(s) deleted from storage`);
        } else {
            logger.info('Cleanup completed: No old files to delete');
        }

    } catch (error) {
        logger.error(`Error during storage cleanup: ${error.message}`);
    }
};

module.exports = { cleanupOldFiles };
