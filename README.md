# telegram-bot

This service fetches market data, generates reports, and dispatches them to Telegram or Rubika.

## Environment

Copy `.env.example` to `.env` and fill in the values you need.

Required keys:

- `MONGODB_URI`
- `API_SERVER_URL`
- `API_SERVER_KEY`

Platform keys:

- `TELEGRAM_BOT_TOKEN` for Telegram delivery
- `RUBIKA_BOT_TOKEN` for Rubika delivery
- `RUBIKA_CHAT_ID` optional convenience value for Rubika targets

## Rubika setup

Rubika delivery is selected per schedule by setting the `platform` command property to `Rubika`.

Common schedule properties:

- `platform=Rubika`
- `chanel_id=<rubika chat id>`
- `sticker_start=<rubika sticker id>`
- `sticker_end=<rubika sticker id>`
- `sticker_etela=<rubika sticker id>`

Message/report commands continue using the existing dispatcher. The dispatcher now picks the sender by `platform`.

## Rubika media sending

`src/services/rubikasender.js` now supports:

- `sendMessage(chatId, text, options)`
- `sendPhoto(chatId, photoOrPath, caption, options)`
- `sendDocument(chatId, documentOrPath, caption, options)`
- `sendSticker(chatId, stickerId, options)`

For Rubika:

- `sendPhoto` accepts either a Rubika media id or a local image path
- `sendDocument` accepts either a Rubika file id or a local file path
- local files are uploaded through Rubika's `requestSendFile` flow before sending
- `sendSticker` still requires an existing Rubika `sticker_id`

## Usage example

```js
const rubika = require('./src/services/rubikasender');

async function demo() {
    await rubika.sendMessage(process.env.RUBIKA_CHAT_ID, 'Hello from Rubika');
    await rubika.sendPhoto(process.env.RUBIKA_CHAT_ID, './storage/report.png', 'Daily report');
    await rubika.sendDocument(process.env.RUBIKA_CHAT_ID, './storage/report.pdf', 'PDF report');
}
```

## Running

```bash
npm install
npm start
```
