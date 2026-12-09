# Bill Statements in Paperless-ngx

## Context

Bill statements uploaded in payobills are stored in NocoDB by the `files` service. The homelab now runs [Paperless-ngx](https://docs.paperless-ngx.com), a document archive with full-text search and tagging.

This feature copies every uploaded bill statement into Paperless, tagged so you can find them there. NocoDB remains the source of truth: the `ocr` and `bills-parser` services still read files from it, and nothing about the existing upload flow changes.

---

## Flow

Every UI upload (`/bills`, `/lite/bills`, the PWA share target, transaction receipts) goes through `POST /files` on the `files` service, so that's the only integration point.

```
UI ──POST /files──▶ files service
                     1. save file + Tags row in NocoDB
                     2. if Type ∈ PAPERLESS_FILE_TYPES:
                          a. resolve tag names → Paperless tag IDs (create missing)
                          b. POST /api/documents/post_document/  (title = Note or file name)
                          c. PATCH NocoDB row: Tags.PaperlessTaskID = <task uuid>
                     3. publish payobills.files.uploaded to RabbitMQ
                     4. respond 201
```

- **Best effort.** Any Paperless error (down, bad token, rejected file) is logged as `Failed to send file <id> to Paperless-ngx` and the upload still returns `201`.
- **No race with consumers.** The NocoDB patch happens before the RabbitMQ message is published, so `ocr` / `bills-parser` always see the final `Tags`.
- **Tags are created with matching "None"** (`matching_algorithm: 0`), so Paperless never auto-applies `payobills` or `bill-statement` to unrelated documents.
- Tag IDs are cached in memory for the life of the pod.
- Paperless consumes documents asynchronously. `PaperlessTaskID` is the consumption task UUID; check it at `GET /api/tasks/?task_id=<uuid>` to see the resulting document ID or the failure reason.

---

## Code

| File | What |
|---|---|
| `apps/files/src/paperless-client.js` | Minimal REST client: `getOrCreateTagId`, `postDocument` |
| `apps/files/src/paperless-client.factory.js` | Reads env; returns `null` (feature off) unless URL and token are set |
| `apps/files/src/post-file.route.js` | `copyToPaperless` step after the NocoDB upload |
| `apps/files/src/index.js` | Adds `paperless` to the DI object |
| `apps/files/k8s/values.yaml` | Default env for the chart |

---

## Configuration

| Env var | Default (chart) | Notes |
|---|---|---|
| `PAPERLESS_BASE_URL` | `http://paperless-ngx.homelab--paperless-ngx.svc.cluster.local:8000` | In-cluster service; no ingress hop |
| `PAPERLESS_TOKEN` | secret `paperless-ngx-token`, key `token` (optional) | Feature is **off** while the secret is missing |
| `PAPERLESS_FILE_TYPES` | `BILL_STATEMENT` | Comma-separated payobills file `Type`s to copy. Add `TRANSACTION_RECEIPT` to include receipts |
| `PAPERLESS_TAGS` | `payobills,bill-statement` | Comma-separated tag names applied to every copied document |

On startup the service logs either `Paperless-ngx enabled at ...` or `Paperless-ngx not configured ...; skipping.`

---

## Enabling it

Paperless itself is deployed from `kube-homelab` (`molecules/cluster-resources/apps/paperless-ngx`, namespace `homelab--paperless-ngx`). That repo knows nothing about payobills. Its README covers only the generic part, *API access for in-cluster clients*. All payobills-specific setup is here.

1. In Paperless, create a dedicated `payobills` user with **Document: add** and **Tag: view, add** (the service creates its tags if they are missing). Log in as that user, open **Profile → API Auth Token** and generate a token. Use a dedicated user: generating a token replaces the user's previous one and would break any other client using it. It also keeps ownership of these documents separate.
2. Create the secret in the payobills namespace and restart `files`:

   ```bash
   kubectl -n payobills create secret generic paperless-ngx-token --from-literal=token='<token>'
   kubectl -n payobills rollout restart deploy/files
   kubectl -n payobills logs deploy/files | grep -i paperless
   ```

3. Upload a bill statement in the UI. It appears in Paperless under the `payobills` and `bill-statement` tags once consumption finishes.

To turn it off, delete the secret and restart `files`.

---

## Local development

Leave `PAPERLESS_BASE_URL` / `PAPERLESS_TOKEN` unset and the service behaves exactly as before. To try it locally, run Paperless (e.g. its docker-compose), create a token, and export both variables before `npm start` in `apps/files`.

---

## Out of scope / follow-ups

- **Existing statements are not backfilled.** Only new uploads are copied.
- **Per-bill grouping.** Documents only get the shared tags. The `files` service knows the bill ID (`CorrelationId`) but not the bill name; a per-bill tag or Paperless *correspondent* would need a lookup against the `bills` service.
- **Deletes don't propagate.** Deleting a file in payobills (soft delete via `IsMarkedDeleted`) leaves the Paperless copy in place.
- **Duplicates.** Paperless rejects a file it already has (same checksum); this shows up as a failed task, not a payobills error.
