const { Readable } = require('stream');
const FormData = require('form-data');
const axios = require('axios');

/**
 * Minimal Paperless-ngx REST client: resolves tag names to IDs (creating
 * missing ones) and posts documents for consumption.
 * https://docs.paperless-ngx.com/api/
 */
module.exports = class PaperlessClient {
    /**
     * @param {Object} opts
     * @param {string} opts.baseUrl URL of the Paperless-ngx instance, e.g. http://paperless-ngx.homelab--paperless-ngx.svc.cluster.local:8000
     * @param {string} opts.token Paperless API token (Profile -> API Auth Token)
     */
    constructor(opts) {
        this.opts = opts;
        this.http = axios.create({
            baseURL: opts.baseUrl.replace(/\/+$/, ''),
            headers: {
                Authorization: `Token ${opts.token}`,
                Accept: 'application/json; version=5',
            },
            timeout: 30_000,
        });
        /** @type {Map<string, number>} tag name (lowercased) -> tag id */
        this.tagIds = new Map();
    }

    /**
     * Returns the ID of the tag with this name, creating it if needed.
     * @param {string} name
     * @returns {Promise<number>}
     */
    async getOrCreateTagId(name) {
        const key = name.toLowerCase();
        const cached = this.tagIds.get(key);
        if (cached !== undefined) return cached;

        const existing = await this.http.get('/api/tags/', {
            params: { name__iexact: name, page_size: 1 },
        });
        let id = existing.data?.results?.[0]?.id;

        if (id === undefined) {
            // matching_algorithm 0 = "None": never auto-assign this tag to
            // unrelated documents; only payobills sets it explicitly.
            const created = await this.http.post('/api/tags/', {
                name,
                matching_algorithm: 0,
            });
            id = created.data.id;
        }

        this.tagIds.set(key, id);
        return id;
    }

    /**
     * Uploads a document to Paperless. Paperless consumes it asynchronously;
     * the returned value is the consumption task UUID.
     * @param {Object} doc
     * @param {string} doc.fileName
     * @param {Buffer} doc.buffer
     * @param {string} [doc.title]
     * @param {string[]} [doc.tags] tag names
     * @returns {Promise<string>} task id
     */
    async postDocument({ fileName, buffer, title, tags = [] }) {
        const tagIds = [];
        for (const tag of tags) {
            tagIds.push(await this.getOrCreateTagId(tag));
        }

        const form = new FormData();
        form.append('document', Readable.from(buffer), { filename: fileName });
        if (title) form.append('title', title);
        for (const id of tagIds) form.append('tags', String(id));

        const response = await this.http.post('/api/documents/post_document/', form, {
            headers: form.getHeaders(),
            maxBodyLength: Infinity,
        });

        return typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
    }
}
