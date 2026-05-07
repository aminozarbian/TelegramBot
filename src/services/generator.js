const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

const getPuppeteerLaunchOptions = () => {
    const options = {
        headless: 'new',
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    };

    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
        options.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH;
    }

    return options;
};

const fontWeights = [
    ['Thin', 100],
    ['ExtraLight', 200],
    ['Light', 300],
    ['Regular', 400],
    ['Medium', 500],
    ['SemiBold', 600],
    ['Bold', 700],
    ['ExtraBold', 800],
    ['Black', 900]
];

// Embed local fonts so Puppeteer can render Persian text consistently.
const getFontFaceCss = () => {
    return fontWeights.map(([name, weight]) => {
        const fontPath = path.join(__dirname, `../../assets/fonts/woff2/PeydaWebFaNum-${name}.woff2`);

        if (!fs.existsSync(fontPath)) {
            logger.warn(`Font file not found: ${fontPath}`);
            return '';
        }

        const fontData = fs.readFileSync(fontPath).toString('base64');
        return `
        @font-face {
            font-family: 'PeydaWebFaNum';
            src: url(data:font/woff2;base64,${fontData}) format('woff2');
            font-weight: ${weight};
            font-style: normal;
            font-display: swap;
        }`;
    }).join('\n');
};

// Base64 encode the logo image to embed in HTML
const getLogoBase64 = () => {
    try {
        const logoPath = path.join(__dirname, '../../assets/logo.png');
        if (fs.existsSync(logoPath)) {
            const logoData = fs.readFileSync(logoPath);
            return `data:image/png;base64,${logoData.toString('base64')}`;
        }
        return '';
    } catch (err) {
        logger.error('Error reading logo file: ' + err.message);
        return '';
    }
};

const generateHtml = (headers, data) => {
    const logoSrc = getLogoBase64();
    const rows = data.map(item => {
        let rowHtml = '<tr>';

        item.forEach(cell => {
            let style = '';
            let cellContent = cell;

            if (cell === 'سلف') {
                style = 'style="color: red !important"';
            } else if (/.*اعتباری.*/i.test(cell)) {
                style = 'style="color: green !important"';
            }

            rowHtml += `<td ${style}>${cellContent}</td>`;
        });

        rowHtml += '</tr>';
        return rowHtml;
    }).join('');

    const headerHtml = headers.map(h => `<th>${h}</th>`).join('');

    return `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <title>آرتافولاد آریا راد</title>
    <style>
        ${getFontFaceCss()}

        * {
            margin: 0;
            padding: 0;
            box-sizing: border-box;
        }

        body {
            direction: rtl;
            background-color: #C5CAE9;
            padding: 20px;
            text-align: right;
            color: #333;
            font-family: 'PeydaWebFaNum', 'Tahoma', sans-serif;
        }

        .header {
            display: flex;
            justify-content: space-between;
            align-items: center;
            margin-bottom: 20px;
            border-bottom: 3px solid #004080;
            background-color: #fff;
            padding: 10px;
            border-radius: 8px;
            box-shadow: 0 2px 5px rgba(0, 0, 0, 0.1);
        }

        .logo img {
            max-height: 80px;
        }

        .contact-links {
            display: flex;
            gap: 10px;
            padding: 4px;
        }

        .contact-links a {
            text-decoration: none;
            color: #ffffff !important;
            font-size: 16px;
            padding: 14px;
            background-color: #004080 !important;
            border-radius: 5px;
            display: inline-block;
            font-weight: bold;
            border: 1px solid #00274d;
        }

        .content {
            background-color: #fff;
            padding: 20px;
            border-radius: 10px;
            box-shadow: 0 4px 10px rgba(0, 0, 0, 0.1);
            width: fit-content;
            min-width: 100%;
        }

        .content h2 {
            margin-bottom: 20px;
            color: #004080;
            border-bottom: 2px solid #004080;
            padding-bottom: 10px;
            text-align: center;
            font-size: 28px;
        }

        table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 20px;
        }

        table th, table td {
            border: 1px solid #ccc;
            padding: 12px;
            text-align: center;
        }

        table td {
            font-size: 16px;
            white-space: nowrap;
        }

        table th {
            background-color: #004080 !important;
            color: #ffffff !important;
            font-size: 18px;
        }

        tr:nth-child(even) {
            background-color: #f2f2f2;
        }
    </style>
</head>
<body>
<div class="header">
    <div class="logo">
        <img src="${logoSrc}" alt="Logo">
    </div>
    <div class="contact-links">
        <a href="tel:03132923">03132923</a>
        <a href="https://www.artafoolad.com">www.artafoolad.com</a>
        <a href="https://t.me/arta_fooladariarad">t.me/arta_fooladariarad</a>
    </div>
</div>

<div class="content">
    <h2>آرتا فولاد آریا راد</h2>
    <table>
        <thead>
        <tr>
            ${headerHtml}
        </tr>
        </thead>
        <tbody>
            ${rows}
        </tbody>
    </table>
</div>
</body>
</html>`;
};

const generateImage = async (headers, data, outputPath) => {
    const html = generateHtml(headers, data);
    let browser;
    try {
        browser = await puppeteer.launch(getPuppeteerLaunchOptions());
        const page = await browser.newPage();

        // Load the HTML
        await page.setContent(html, { waitUntil: 'networkidle0' });

        // Get dimensions
        const bodyHandle = await page.$('body');
        const { width, height } = await bodyHandle.boundingBox();
        await bodyHandle.dispose();

        // Resize to fit content
        await page.setViewport({ width: Math.ceil(width), height: Math.ceil(height) });

        // Screenshot
        await page.screenshot({ path: outputPath, fullPage: true });

        logger.info(`Image generated at ${outputPath}`);
        return outputPath;
    } catch (error) {
        logger.error('Error generating image: ' + error.message);
        throw error;
    } finally {
        if (browser) {
            await browser.close();
        }
    }
};

/**
 * Generate a report image from product data
 * @param {Array} products - Array of product documents
 * @param {string} date - Report date (Jalali)
 * @returns {string} Path to generated image
 */
const generateReportImage = async (products, date) => {
    const headers = [
        "کد عرضه", "نوع تسویه", "تاریخ تحویل", "نوع قرارداد", "قیمت پایه",
        "حجم کالای قابل عرضه", "عرضه کننده", "نام کالا", "تاریخ عرضه"
    ];

    const data = products.map(p => [
        p.code, p.settlementType, p.deliveryDate, p.contractType, p.basePrice || p.price,
        p.quantity || p.supplyAmount, p.supplier, p.name, p.offeringDate
    ]);

    const imageName = `report_${Date.now()}.png`;
    const storageDir = path.join(__dirname, '../../storage');

    if (!fs.existsSync(storageDir)) {
        fs.mkdirSync(storageDir, { recursive: true });
    }

    const imagePath = path.join(storageDir, imageName);
    await generateImage(headers, data, imagePath);

    return imagePath;
};

/**
 * Generate a PDF from HTML table data (same layout as image but PDF output)
 * @param {Array} headers - Table column headers
 * @param {Array} data - Table rows (array of arrays)
 * @param {string} outputPath - Path to save the PDF
 * @returns {string} Path to generated PDF
 */
const generatePdf = async (headers, data, outputPath) => {
    const html = generateHtml(headers, data);
    let browser;
    try {
        browser = await puppeteer.launch(getPuppeteerLaunchOptions());
        const page = await browser.newPage();

        await page.setViewport({ width: 1600, height: 1200 });
        await page.setContent(html, { waitUntil: 'networkidle0' });

        await page.addStyleTag({ content: `
            table th { font-size: 13px !important; padding: 8px 6px !important; white-space: nowrap !important; }
            table td { font-size: 13px !important; padding: 8px 6px !important; }
        `});

        await page.pdf({
            path: outputPath,
            format: 'A3',
            landscape: true,
            printBackground: true,
            margin: { top: '8mm', right: '8mm', bottom: '8mm', left: '8mm' }
        });

        logger.info(`PDF generated at ${outputPath}`);
        return outputPath;
    } catch (error) {
        logger.error('Error generating PDF: ' + error.message);
        throw error;
    } finally {
        if (browser) {
            await browser.close();
        }
    }
};

module.exports = { generateImage, generateReportImage, generatePdf };
