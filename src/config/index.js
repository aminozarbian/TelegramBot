require('dotenv').config();

module.exports = {
    telegramToken: process.env.TELEGRAM_BOT_TOKEN,
    rubikaToken: process.env.RUBIKA_BOT_TOKEN,
    rubikaChatId: process.env.RUBIKA_CHAT_ID,
    mongoUri: process.env.MONGODB_URI,
    apiServerUrl: process.env.API_SERVER_URL,
    apiServerKey: process.env.API_SERVER_KEY,
    nodeEnv: process.env.NODE_ENV || 'development',
};
