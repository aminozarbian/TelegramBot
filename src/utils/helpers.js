/**
 * Helper utilities - mirrors Laravel's helper functions
 */
const CommandPropertyList = require('../models/CommandPropertyList');

/**
 * Convert English/Arabic numerals to Persian (Farsi) numerals
 * @param {string|number} input 
 * @returns {string}
 */
const convertNumbersToFarsi = (input) => {
    const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    return String(input).replace(/[0-9]/g, (d) => persianDigits[parseInt(d)]);
};

/**
 * Strip HTML tags from a string (convert HTML to plain text)
 * @param {string} html 
 * @returns {string}
 */
const stripHtml = (html) => {
    if (!html) return '';
    return html
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>\s*<p>/gi, '\n')
        .replace(/<p>/gi, '')
        .replace(/<\/p>/gi, '\n')
        .replace(/&nbsp;/gi, ' ')
        .replace(/<[^>]*>/g, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

/**
 * Format number with commas (thousands separator)
 * @param {number} num 
 * @returns {string}
 */
const numberFormat = (num) => {
    if (num === null || num === undefined || isNaN(num)) return '0';
    return Number(num).toLocaleString('en-US');
};

// Cache for property list alias -> sql_id mapping
let propertyListCache = null;

/**
 * Get property list alias mapping (sql_id -> alias)
 * @returns {Object} Map of sql_id -> alias
 */
const getPropertyListMap = async () => {
    if (propertyListCache) return propertyListCache;
    const lists = await CommandPropertyList.find({});
    propertyListCache = {};
    for (const list of lists) {
        propertyListCache[list.sql_id] = list.alias;
    }
    return propertyListCache;
};

/**
 * Clear the property list cache
 */
const clearPropertyListCache = () => {
    propertyListCache = null;
};

/**
 * Resolve a schedule's command properties into a map of alias -> value
 * @param {Array} commandProperties - Array of populated CommandProperty documents
 * @returns {Object} Map of { alias: value, ... }
 */
const resolveProperties = async (commandProperties) => {
    if (!commandProperties || commandProperties.length === 0) return {};

    const listMap = await getPropertyListMap();
    const result = {};

    for (const prop of commandProperties) {
        const listId = prop.command_property_list_id;
        const alias = listMap[listId];
        if (alias) {
            if (result[alias] !== undefined) {
                if (!Array.isArray(result[alias])) {
                    result[alias] = [result[alias]];
                }
                result[alias].push(prop.value);
            } else {
                result[alias] = prop.value;
            }
        }
    }

    return result;
};

/**
 * Get a single property value by alias from resolved properties
 * @param {Object} resolvedProps
 * @param {string} alias
 * @param {*} defaultValue
 * @returns {*}
 */
const getProperty = (resolvedProps, alias, defaultValue = null) => {
    const val = resolvedProps[alias];
    if (val === undefined || val === null) return defaultValue;
    if (Array.isArray(val)) return val[0];
    return val;
};

module.exports = {
    convertNumbersToFarsi,
    stripHtml,
    numberFormat,
    getPropertyListMap,
    clearPropertyListCache,
    resolveProperties,
    getProperty,
};
