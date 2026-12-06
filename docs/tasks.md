# Tasks

Open follow-ups for payobills.

## Hand-made `transaction-syncer` CronJobs (2026-12-06)

The five CronJobs in namespace `payobills` were **created by hand** with `kubectl` (`managedFields` show `kubectl-client-side-apply` and `kubectl-replace`, created 2025-01-26).
They have no ArgoCD label, no ArgoCD Application manages them, and their manifests are not in this repo or in the ArgoCD config repo. The cluster is the only copy.

| CronJob | Schedule |
| --- | --- |
| `transaction-syncer-amex` | `*/5 * * * *` |
| `transaction-syncer-csb` | `*/5 * * * *` |
| `transaction-syncer-sbi-prime` | `*/5 * * * *` |
| `transaction-syncer-test-bill` | `*/5 * * * *` |
| `transaction-syncer-upi-xxx2` | `*/5 * * * *` |

Image: `ghcr.io/payobills/tools/transaction-syncer:0.3.0` (source in `apps/transaction-syncer`).

**What went wrong.** They ran with `concurrencyPolicy: Allow` and no deadlines. When runs hung (a node was down, images could not be pulled) a new Job still started every 5 minutes.
Over 3 days that piled up to about 2,900 Jobs and pods, which overloaded the k3s control plane and crash-looped it. Details: `kube-homelab/docs/etcd-recovery.md`.

**State now.** All five are **suspended** (`spec.suspend: true`), the old Jobs and pods are deleted, and these settings were patched onto the live CronJobs:

| Setting | Value |
| --- | --- |
| `concurrencyPolicy` | `Forbid` |
| `startingDeadlineSeconds` | `120` |
| `jobTemplate.spec.activeDeadlineSeconds` | `240` (under the 5 min schedule) |
| `jobTemplate.spec.backoffLimit` | `1` |
| `jobTemplate.spec.ttlSecondsAfterFinished` | `600` |
| `successfulJobsHistoryLimit` / `failedJobsHistoryLimit` | `1` / `1` |

- [ ] **Put the CronJobs under version control.** Export them (`kubectl -n payobills get cronjob -o yaml`, strip `status`, `uid`, `resourceVersion`, `creationTimestamp` and the `last-applied-configuration` annotation) and either add an ArgoCD app for them, like the other `payobills-*` apps, or keep the manifests in this repo. Until then a cluster rebuild loses them
- [ ] **Set container `resources`.** The `cron` container has `resources: {}`. Measure a real run, then set requests and limits. A limit that is too low will OOM-kill the syncer
- [ ] **Unsuspend only when safe:** images pull reliably on every node they can run on, and `kubectl -n payobills get jobs` stays small after the first few runs. Unsuspend one CronJob first (`kubectl -n payobills patch cronjob transaction-syncer-test-bill -p '{"spec":{"suspend":false}}'`) and watch it
- [ ] Decide whether the CronJobs should be pinned away from `msi-pc-linux`, which was removed from the cluster on 2026-12-06 and has to rejoin as an agent (see `kube-homelab/docs/tasks.md`)
- [ ] The original specs had `nodeAffinity` rules in the pod template. Check they still fit the nodes (`pi`, `pi5`, `msi-pc-linux`) before unsuspending

## Other `payobills` items found during the outage

- [ ] `infra-redis-master-0` (namespace `payobills-infra`) is Pending with `volume node affinity conflict`: its PV is pinned to `msi-pc-linux`, which is down. Rejoin the node (its volume data is on its disk) or re-pin the PV
- [ ] The ArgoCD app `payobills-user` shows sync status `Unknown`. Check why
