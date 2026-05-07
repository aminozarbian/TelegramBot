const ALLOWED_INSTRUMENT_KEYWORDS = [
    'آهن اسفنجی',
    'شمش',
    'تیرآهن',
    'میلگرد',
];

const shouldPersistLiveTrade = (instrumentName) => {
    if (!instrumentName || typeof instrumentName !== 'string') {
        return false;
    }

    return ALLOWED_INSTRUMENT_KEYWORDS.some((keyword) => instrumentName.includes(keyword));
};

module.exports = {
    ALLOWED_INSTRUMENT_KEYWORDS,
    shouldPersistLiveTrade,
};
