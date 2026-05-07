/**
 * Platform configuration - mirrors Laravel's config/platform.php
 * Maps message types to Telegram strategies and defines template placeholders
 * 
 * Each tts_type entry defines:
 *   - arg: maps parameter names to command_property aliases
 *   - type: message type (text, sticker, file)
 *   - search: placeholder tokens in the template to replace with data
 *   - filter: if present, the command will filter by product name
 *   - command_name: if present, aliases to another type for schedule lookup
 */

module.exports = {
    tts_type: {
        // ---- Stickers ----
        sticker_start: {
            type: 'sticker',
            arg: { chatId: 'chanel_id', sticker: 'sticker_start', platform: 'platform' }
        },
        sticker_end: {
            type: 'sticker',
            arg: { chatId: 'chanel_id', sticker: 'sticker_end', platform: 'platform' }
        },
        sticker_etela: {
            type: 'sticker',
            arg: { chatId: 'chanel_id', sticker: 'sticker_etela', platform: 'platform' }
        },

        // ---- Time messages (market open/close) ----
        text_time_start: {
            type: 'text',
            arg: { chatId: 'chanel_id', text: 'text_time_start', platform: 'platform' },
            search: ['زمان_شروع']
        },
        text_time_exp: {
            type: 'text',
            arg: { chatId: 'chanel_id', text: 'text_time_exp', platform: 'platform' },
            search: ['زمان_شروع']
        },

        // ---- Trade success/failure messages ----
        message_success: {
            type: 'text',
            arg: { chatId: 'chanel_id', text: 'message_success', platform: 'platform' },
            search: [
                'نام_کالا', 'عرضه_کننده', 'مقدار_عرضه', 'مقدار_تقاضا',
                'نرخ_مچ_شده', 'تغییرات_درصد', 'میزان_مچ', 'جزئیات_تحویل'
            ],
            filter: { show: '', searches_type: '' }
        },
        message_danger: {
            type: 'text',
            arg: { chatId: 'chanel_id', text: 'message_danger', platform: 'platform' },
            search: ['نام_کالا', 'عرضه_کننده'],
            filter: { show: '', searches_type: '' }
        },

        // ---- Supply data captions (اطلاعیه عرضه) ----
        captions_etela: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_etela', platform: 'platform' },
            search: [
                'نام_کالا', 'تاریخ_امروز', 'مجموع_کل_عرضه', 'مجموع_نقدی',
                'مجموع_سلف', 'مجموع_قیمت_اعتباری', 'مجموع_قیمت_نقدی',
                'مجموع_قیمت_میانگین'
            ]
        },
        captions_etela_img: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_etela', platform: 'platform' },
            command_name: 'captions_etela',
            search: [
                'نام_کالا', 'تاریخ_امروز', 'مجموع_کل_عرضه', 'مجموع_نقدی',
                'مجموع_سلف', 'مجموع_قیمت_اعتباری', 'مجموع_قیمت_نقدی',
                'مجموع_قیمت_میانگین'
            ]
        },

        // ---- Transaction statistics captions (آمار معاملات) ----
        captions_amar: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_amar', platform: 'platform' },
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه', 'حجم_کل_قرارداد',
                'درصد_کل_قرارداد', 'حجم_بازار_اصلی', 'درصد_بازار_اصلی',
                'حجم_مچینگ', 'درصد_مچینگ', 'نقدی_نوع_تسویه',
                'اعتباری_نوع_تسویه', 'قیمت_میانگین_نوع_تسویه'
            ]
        },
        captions_amar_img: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_amar', platform: 'platform' },
            command_name: 'captions_amar',
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه', 'حجم_کل_قرارداد',
                'درصد_کل_قرارداد', 'حجم_بازار_اصلی', 'درصد_بازار_اصلی',
                'حجم_مچینگ', 'درصد_مچینگ', 'نقدی_نوع_تسویه',
                'اعتباری_نوع_تسویه', 'قیمت_میانگین_نوع_تسویه'
            ]
        },

        // ---- After-TTS transaction statistics caption ----
        captions_amar_after_tts: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_amar_after_tts', platform: 'platform' },
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه', 'حجم_کل_قرارداد',
                'درصد_کل_قرارداد', 'حجم_بازار_اصلی', 'درصد_بازار_اصلی',
                'حجم_مچینگ', 'درصد_مچینگ', 'نقدی_نوع_تسویه',
                'اعتباری_نوع_تسویه', 'قیمت_میانگین_نوع_تسویه'
            ]
        },

        // ---- Stock exchange notification (بورس) ----
        captions_etela_bors: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_etela_bors', platform: 'platform' },
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه_گذشته',
                'میزان_معاملات_امروز', 'میزان_عرضه_معامله_نشده',
                'میانگین_امروز', 'میانگین_هفته_گذشته',
                'میانگین_معامله_امروز_با_گذشته',
            ]
        },
        captions_etela_bors_img: {
            type: 'file',
            arg: { chatId: 'chanel_id', text: 'captions_etela_bors', platform: 'platform' },
            command_name: 'captions_etela_bors',
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه_گذشته',
                'میزان_معاملات_امروز', 'میزان_عرضه_معامله_نشده',
                'میانگین_امروز', 'میانگین_هفته_گذشته',
                'میانگین_معامله_امروز_با_گذشته',
            ]
        },

        // ---- PDF document variants (sends as document with sendDocument) ----
        captions_etela_pdf: {
            type: 'document',
            arg: { chatId: 'chanel_id', text: 'captions_etela', platform: 'platform' },
            command_name: 'captions_etela',
            search: [
                'نام_کالا', 'تاریخ_امروز', 'مجموع_کل_عرضه', 'مجموع_نقدی',
                'مجموع_سلف', 'مجموع_قیمت_اعتباری', 'مجموع_قیمت_نقدی',
                'مجموع_قیمت_میانگین'
            ]
        },
        captions_amar_pdf: {
            type: 'document',
            arg: { chatId: 'chanel_id', text: 'captions_amar', platform: 'platform' },
            command_name: 'captions_amar',
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه', 'حجم_کل_قرارداد',
                'درصد_کل_قرارداد', 'حجم_بازار_اصلی', 'درصد_بازار_اصلی',
                'حجم_مچینگ', 'درصد_مچینگ', 'نقدی_نوع_تسویه',
                'اعتباری_نوع_تسویه', 'قیمت_میانگین_نوع_تسویه'
            ]
        },
        captions_etela_bors_pdf: {
            type: 'document',
            arg: { chatId: 'chanel_id', text: 'captions_etela_bors', platform: 'platform' },
            command_name: 'captions_etela_bors',
            search: [
                'نام_کالا', 'تاریخ_امروز', 'حجم_کل_عرضه_گذشته',
                'میزان_معاملات_امروز', 'میزان_عرضه_معامله_نشده',
                'میانگین_امروز', 'میانگین_هفته_گذشته',
                'میانگین_معامله_امروز_با_گذشته',
            ]
        },
    },

    // Platform method mapping - which sender function to use for each type
    platforms: {
        Telegram: {
            text: 'sendMessage',
            sticker: 'sendSticker',
            file: 'sendPhoto',      // For images, use sendPhoto
            document: 'sendDocument', // For PDFs/docs, use sendDocument
            media: 'sendPhoto',      // For media groups, use sendPhoto
        },
        Rubika: {
            text: 'sendMessage',
            sticker: 'sendSticker',
            file: 'sendPhoto',
            document: 'sendDocument',
            media: 'sendPhoto',
        }
    }
};
