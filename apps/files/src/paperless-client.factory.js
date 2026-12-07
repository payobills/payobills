const PaperlessClient = require('./paperless-client');

const parseList = (value, fallback) =>
    (value ?? fallback)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

module.exports = {
    /**
     * Paperless is optional: returns null unless both PAPERLESS_BASE_URL
     * and PAPERLESS_TOKEN are set.
     * @returns {{ client: PaperlessClient, fileTypes: string[], tags: string[] } | null}
     */
    generate: () => {
        const baseUrl = process.env.PAPERLESS_BASE_URL;
        const token = process.env.PAPERLESS_TOKEN;

        if (!baseUrl || !token) {
            console.log('Paperless-ngx not configured (PAPERLESS_BASE_URL / PAPERLESS_TOKEN); skipping.');
            return null;
        }

        const paperless = {
            client: new PaperlessClient({ baseUrl, token }),
            // Which payobills file Types get copied to Paperless.
            fileTypes: parseList(process.env.PAPERLESS_FILE_TYPES, 'BILL_STATEMENT'),
            // Tags applied to every copied document (created if missing).
            tags: parseList(process.env.PAPERLESS_TAGS, 'payobills,bill-statement'),
        };

        console.log(`Paperless-ngx enabled at ${baseUrl} for types [${paperless.fileTypes}] with tags [${paperless.tags}]`);
        return paperless;
    }
}
