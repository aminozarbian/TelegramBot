const telegramSender = require('../../services/sender');
const rubikaSender = require('../../services/rubikasender');

const platformSenders = {
    Telegram: telegramSender,
    Rubika: rubikaSender,
};

const getPlatformSender = (platform = 'Telegram') => {
    return platformSenders[platform] || null;
};

module.exports = {
    getPlatformSender,
    platformSenders,
};
