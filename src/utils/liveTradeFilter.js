const ALLOWED_INSTRUMENT_KEYWORDS = [
    'آهن اسفنجی',
    'شمش',
    'تیرآهن',
    'میلگرد',
];

const DISALLOWED_INSTRUMENT_KEYWORDS = [
    'شمش روی',
];

const shouldPersistLiveTrade = (instrumentName) => {
    if (!instrumentName || typeof instrumentName !== 'string') {
        return false;
    }

    if (DISALLOWED_INSTRUMENT_KEYWORDS.some((keyword) => instrumentName.includes(keyword))) {
        return false;
    }

    return ALLOWED_INSTRUMENT_KEYWORDS.some((keyword) => instrumentName.includes(keyword));
};

module.exports = {
    ALLOWED_INSTRUMENT_KEYWORDS,
    DISALLOWED_INSTRUMENT_KEYWORDS,
    shouldPersistLiveTrade,
};
