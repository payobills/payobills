const { Duplex } = require('stream')
const { EVENT_TYPE__NEW_FILE } = require('./constants')

/**
 * @param {{
 * minioClient: import("minio").Client
 * }}
 */
const postFile = ({ nocoDbClient, rabbitChannel, paperless }) => {
    /**
     * @param {import('express').Request} req
     * @param {import('express').Response} res
     */
    return async (req, res) => {
        const correlationIdPropertyKey = 'CorrelationId'
        const tagsToAdd = JSON.parse(req.body?.tags || '{}');
        const correlationIdPropertyKeyLowered = correlationIdPropertyKey.toLowerCase();
        const correlationIdPropertyKeyFromPayload = Object.keys(tagsToAdd).find(p => p.toLowerCase() === correlationIdPropertyKeyLowered);

        if (correlationIdPropertyKeyFromPayload === undefined) {
            res.status(400).json({ detail: `Missing ${correlationIdPropertyKey} property in tags` });
            return
        }

        const fileTypePropertyKey = 'Type'
        const fileTypePropertyKeyLowered = fileTypePropertyKey.toLowerCase();
        const fileTypePropertyKeyFromPayload = Object.keys(tagsToAdd).find(p => p.toLowerCase() === fileTypePropertyKeyLowered);

        if (fileTypePropertyKeyFromPayload === undefined || tagsToAdd[fileTypePropertyKeyFromPayload].trim() === '') {
            res.status(400).json({ detail: `Missing ${fileTypePropertyKey} property in tags` });
            return
        }

        const correlationId = tagsToAdd[correlationIdPropertyKeyFromPayload]
        const fileType = tagsToAdd[fileTypePropertyKeyFromPayload]

        // Add all tags, and only the CorrelationId with the right casing
        const tags = {
            ...tagsToAdd,
            [correlationIdPropertyKeyFromPayload]: undefined,
            [correlationIdPropertyKey]: correlationId,
            [fileTypePropertyKeyFromPayload]: undefined,
            [fileTypePropertyKey]: fileType
        }

        let objectData = await nocoDbClient.putObject(
            null,
            req.file.originalname,
            req.file.buffer,
            tags
        )

        if (paperless?.fileTypes.includes(fileType)) {
            await copyToPaperless({ paperless, nocoDbClient, fileId: objectData.etag, file: req.file, tags });
        }

        const message = { type: EVENT_TYPE__NEW_FILE, args: { id: objectData.etag, correlationId, type: fileType } }
        const messageString = JSON.stringify(message);
        rabbitChannel.sendToQueue('payobills.files', Buffer.from(messageString));
        console.log('Publishing file upload message to Rabbit', messageString);

        // TODO: Return link to get by ID for the file as header as specified by REST Spec
        res.status(201).send({ data: { id: objectData.etag, correlationId, type: fileType } })
    }
}

/**
 * Best-effort copy of the uploaded file into Paperless-ngx. NocoDB stays the
 * source of truth (OCR / bills-parser read from it), so a Paperless failure
 * is logged and never fails the upload.
 */
const copyToPaperless = async ({ paperless, nocoDbClient, fileId, file, tags }) => {
    try {
        const taskId = await paperless.client.postDocument({
            fileName: file.originalname,
            buffer: file.buffer,
            title: tags.Note || file.originalname,
            tags: paperless.tags,
        });
        console.log(`Sent file ${fileId} to Paperless-ngx, task ${taskId}`);

        await nocoDbClient.patchRecord({ Tags: { ...tags, PaperlessTaskID: taskId } }, fileId);
    } catch (error) {
        console.error(`Failed to send file ${fileId} to Paperless-ngx:`, error?.response?.status, error?.response?.data || error?.message);
    }
}

module.exports = { postFile }

