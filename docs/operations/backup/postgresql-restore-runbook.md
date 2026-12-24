# PostgreSQL physical backup and recovery

The backup image includes PostgreSQL16, PostGIS, pgvector, GPG and the pinned S3
SDK. Build from the repository root using
`docker build -f packages/db/scripts/backup/Dockerfile -t barghsa-postgres:local .`.
Use the same PostgreSQL major version and required extension binaries for recovery.
The image is also the default Compose PostgreSQL image. Compose explicitly loads
`postgres-config/barghsa-postgres.conf`; mounting a configuration file alone does
not activate it. Production memory sizing still requires workload measurements.

## Credentials and storage

Inject these into the backup process and PostgreSQL archiver, without putting
values in source control or command arguments:

- `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_REGION` and
  `BACKUP_S3_ACCESS_KEY` / `BACKUP_S3_SECRET_KEY`. Optional temporary credentials use
  `BACKUP_S3_SESSION_TOKEN`. HTTPS certificate validation is on. `BACKUP_ALLOW_HTTP=true`
  is an explicit local MinIO exception; use HTTPS for off-server backups.
- `BACKUP_CLUSTER_ID`: a stable namespace unique to this environment. Physical
  cluster system identifiers further separate WAL after reinitialization.
- `BACKUP_GPG_PASSPHRASE_FILE`: a readable one-line symmetric passphrase, materialized
  from the secret manager outside the checkout. Restrict file access to the service
  user. Keep a recoverable secret-manager copy. Do not rotate away the key while
  retained backups or WAL still require it. Key rotation needs a separate namespace
  and a complete new recovery chain before retiring the old one.
- `PGDIRECT_URL`: direct PostgreSQL URL for full backups, with replication authority
  and certificate validation in production. Pooler URLs are unsuitable. URL
  credentials become private child-process environment values, never command-line
  arguments or log output. Unsupported connection options fail explicitly.
- `PGDATA`: source data directory for `archive-wal.sh`, allowing local cluster
  identity lookup without an extra SQL connection.

Provision a private bucket separately. Bucket credentials need signed list/get/put
and retention delete access within this namespace. Configure incomplete multipart
upload expiration and versioned-object retention on the storage provider; deleting
a current object does not purge prior versions. Preserve legally held objects.
Use separate writer and recovery credentials where supported. S3 conditional puts
must work; a storage provider that ignores preconditions is unsuitable.

For local Compose, the base configuration leaves archiving off until the key exists.
Set the two required overlay variables, then use
`docker compose -f docker-compose.yml -f docker-compose.backup.yml up -d --build`.
The secret file must be readable by the container's postgres user. This command
restarts infrastructure and is an operator action, not part of audit execution.
Check `SHOW config_file`, `SHOW archive_mode`, `SHOW archive_command` and
`SHOW shared_preload_libraries` on the running instance. Force a WAL switch and
confirm `pg_stat_archiver` and the matching encrypted storage object. Missing
credentials cause archival failures and WAL growth; monitor both before enabling.

## Daily full backups and retention

Run `/opt/backup/backup-pg.sh` daily as the backup service user. `--label <unique-id>`
is optional. `--dry-run` makes no changes and prints no credentials. `BACKUP_DIR`,
if set, is an existing temporary-parent directory; only the command's private child
is removed. Provide space for native tar files, extracted verification files and
encrypted output. A backup error prevents a successful job receipt.

The command uses native tar output to isolate all tablespaces, including ones
created during backup. It extracts them into private paths, runs `pg_verifybackup`,
encrypts with GPG AES256 and uploads a unique payload. It streams that encrypted
object back from storage to verify its size and SHA-256 before it publishes
`postgres/<cluster>/full/<label>/manifest.json` last. The command reads back the
exact manifest bytes before it reports a verified upload. If final verification
fails, inspect the stored manifest and encrypted object before attempting
recovery or cleanup. A subsequent backup requires a new label.
The manifest includes the ciphertext digest, size, cluster ID, times and WAL ranges;
the encrypted metadata must match it during restore. Legacy plaintext `full/` and
`wal/` objects are not accepted or deleted by these commands.

PostgreSQL continuously invokes `/opt/backup/archive-wal.sh %f %p`. Objects live at
`postgres/<cluster>/wal/<system-id>/<filename>.gpg`. The archiver reads back new
objects and verifies encrypted size and SHA-256 before it reports success to
PostgreSQL. If readback fails, PostgreSQL retains the local WAL for retry. Retries
accept an existing object only when decryption yields the same bytes. Investigate
mismatches and keep the original WAL available until the archive is verified.
Never use a no-op archive command to clear an archival backlog.

After a successful daily backup, run `python3 /opt/backup/physical_backup.py prune`.
The minimums are `BACKUP_RETENTION_DAYS=14` and `WAL_RETENTION_DAYS=7`. Cleanup keeps
every recent full backup and each system identifier's latest full backup, even when
old. It retains WAL back to the earliest retained backup's start, with a two-day
margin, as well as all WAL from the last seven days and timeline history files.
No completed backup means no cleanup. Listings are paginated. Failed uploads can
leave unreferenced encrypted blobs; inspect these separately before deletion.
Do not prune an explicitly selected expired backup during an active recovery.

## Isolated full or point-in-time restore

1. Record incident time, last independently confirmed committed transaction and the
   desired recovery point. Stop application writes before a cutover. Keep the source
   database and its volumes intact. Obtain approved credentials, backup key and the
   matching image. Start the recovery timer before provisioning/downloading.
2. Use an empty parent on separate storage. The target itself **must not exist**:

   ```sh
   /opt/backup/restore-pg.sh --latest --target-dir /recovery/candidate
   # Or a timezone-qualified point, choosing the newest eligible full backup:
   /opt/backup/restore-pg.sh --pitr '2026-09-13T10:00:00Z' --target-dir /recovery/candidate
   ```

   `--backup <label>` selects a specific completed backup. A target before that
   backup completed is rejected. The command verifies ciphertext, decrypts,
   validates paths and metadata, runs `pg_verifybackup`, and prepares
   `/recovery/candidate/data`. It retains relative tablespace links and removes the
   source tablespace map so recovery cannot redirect them into source storage.
   Output says `prepared=true,replayed=false`: preparation is not completed recovery.

3. Run the clone as postgres with a private socket directory. The generated config
   disables network listening and archiving, removes inherited replication settings
   and fetches encrypted WAL on demand. Keep the backup tools, storage credentials
   and key available throughout replay. Example with a postgres database role:

   ```sh
   mkdir -m 700 /recovery/candidate/socket
   pg_ctl -D /recovery/candidate/data -l /recovery/candidate/postgres.log \
     -o "-c unix_socket_directories=/recovery/candidate/socket" -w start
   psql -h /recovery/candidate/socket -U postgres -d barghsa \
     -c 'SELECT pg_is_in_recovery(), pg_last_xact_replay_timestamp();'
   ```

   Configure an explicit local peer mapping if the database role differs from the
   OS user. Do not expose a trust-authenticated socket outside a private directory.
   `pg_ctl start` may return while WAL replay continues; wait for successful queries
   and `pg_is_in_recovery() = false`. A PITR target promotes only after reaching the
   configured point. A genuinely missing archive returns1; storage/authentication/
   decryption failures return126 and abort recovery instead of silently ending it.

4. Compare users, orders and invoices against an independently captured baseline.
   Run application-specific loss/integrity assertions and core service smoke checks.
   Counts alone cannot prove no data loss. A recent full backup is not proof of a
   five-minute RPO: compare the replayed state to known committed source evidence.
   Missing tail WAL can only be assessed with that independent evidence. Record
   unavailable RPO evidence as unknown, never zero. Record elapsed RTO through
   service readiness; thresholds are RPO≤300s and RTO≤3600s.
5. Only after those checks, configure certificate-validated TLS and firewall rules
   for the restored database, approved local/network authentication, and a **new**
   archive namespace before accepting writes on the promoted timeline. Repoint the
   app's direct and pooled connection targets together, start core services and
   verify transactions. Keep the source read-only to avoid two active writers.

Configuration, key and file rehydration is a separate prerequisite covered by
[the config restore runbook](config-restore-runbook.md). Do not point restored
applications at providers with live credentials until the operational review allows it.
Physical backup success does not prove those non-database assets are recoverable.

## Restore exercise and scheduling

`verify-restore.sh` prepares and starts a clone with network listening disabled and
a private socket directory. It waits for completed recovery, compares row counts
and SHA256 fingerprints for users, orders and invoices, and checks invalid indexes.
`VERIFY_SQL_FILE` can add assertions; every returned row must be a zero failure
count. SQL errors and empty results fail. The template is
`packages/db/scripts/backup/verify-restore-template.sql`.

Capture the baseline independently while source writes are quiesced. Keep writes
quiesced through the selected recovery point; otherwise legitimate later writes
will change fingerprints. Supply the timestamp of the last independently confirmed
source commit, rather than a full-backup timestamp or an arbitrary wall-clock time:

```sh
/opt/backup/verify-restore.sh --capture-baseline /secure/source-baseline.json \
  --reference-time '2026-09-13T10:00:00Z'
/opt/backup/verify-restore.sh --baseline /secure/source-baseline.json \
  --work-dir /recovery --sql-file /secure/restore-assertions.sql
```

The capture reads the PostgreSQL system identifier and all three table
fingerprints in one snapshot over the direct connection. Use a source review
role with read access to the three tables and permission to execute
`pg_catalog.pg_control_system()`. The baseline stores the cluster ID, counts
and hashes. Capture a fresh version 2 baseline for this verifier and keep older
baselines with their exercise records. The exercise selects the newest eligible
full backup for that cluster and replays WAL. Use `--pitr` to select a specific
time. `VERIFY_PG_USER` and `VERIFY_PG_DATABASE` default
to `barghsa`. `VERIFY_BASELINE_FILE`, `VERIFY_SQL_FILE` and `WORK_DIR` may provide
the corresponding arguments. The working directory is an existing parent, never
a deletion target. Only owned temporary children are removed after the clone stops.
If shutdown fails, its files remain for inspection.

The JSON result records the restored `system_id`, replay-based `rpo_seconds`,
`database_rto_seconds`, table evidence, `baseline_sha256` and pass/fail. Retain the original baseline bytes with
the report for the production approval check. Missing source or replay evidence
fails verification. Limits are 300 seconds and 3600 seconds. Database RTO starts before download
and ends after readiness and data checks; `core_service_rto_seconds` remains null
until operators measure application cutover/readiness. These database checks must
not be reported as proof of the full core-service recovery target.

For failure notifications, configure `VERIFY_ALERT_EXECUTABLE` as one executable
path. It receives the JSON result on stdin and must durably submit it to the
operations monitor before returning0. The verifier allows15 seconds, records
`accepted`, `failed` or `not_configured`, and exits nonzero on every failed exercise.
An accepted local handoff is not proof of delivered alerts. Monitor missing runs and
abnormal process termination through the scheduler as well.

Daily backup and quarterly restore timer/service templates are under
`packages/db/scripts/backup/systemd/`. They target a dedicated Linux backup host
with PostgreSQL16/extension binaries, GPG, a postgres service account, the scripts
at `/opt/barghsa-backup`, a Python virtual environment at `/opt/barghsa-backup/.venv`,
and private workspace `/var/lib/barghsa-backup`. Install the pinned requirements
into that environment. Supply `/etc/barghsa/backup.env` from managed secrets.
The daily job uses `run_backup_job.py`: it prunes only after a successful backup
and sends backup or retention failures to the same configured alert receiver.
Keep its `backup_manifest_sha256` alongside the original off-server manifest.
The restore report records the same field for the backup it actually used.
The quarterly job runs at 03:00 UTC on the first Saturday of January, April,
July and October. Both timers catch up missed executions.

Set `BACKUP_METRICS_PATH=/var/lib/barghsa-backup-metrics/postgres-backup.prom`
in the protected daily service environment. The job updates that file atomically
after each completed run. Create the separate directory with mode `2750`, owned
by the backup account and its monitoring group. The file is group-readable and carries only
the latest job status, completion time, and last verified full backup time.
That backup time advances only after native verification and successful storage
of the encrypted backup and its manifest. A failed attempt preserves the
previous backup time. A write failure leaves the backup result visible, invokes
the existing failure handoff and exits the scheduled job unsuccessfully.

On the approved backup host, configure a reviewed Node Exporter with the
textfile collector pointed at that directory. Bind it to the protected network,
require verified client and server TLS, and grant the exporter read-only access.
Configure the private Prometheus target with job name `barghsa-postgres-backup`
and exact `environment` and `database` labels. Mount
`deploy/monitoring/postgres-backup-alerts.yml` in the target Prometheus rule set.
Declare `barghsa:postgres_backup_report:expected` with value `1` and the same
environment and database labels independently of service discovery. This lets
Prometheus page when the expected target is missing altogether.

For staging, add `deploy/monitoring/staging-postgres-backup.yml` to the active
monitoring Compose files. Set `BARGHSA_POSTGRES_BACKUP_CONFIG_DIR` to the
protected directory containing `ca.pem`, `client.pem`, `client-key.pem` and
`targets.yml`. The target file is a Prometheus file discovery list with the
approved exporter hostname and port. Use the hostname in the certificate.
The overlay mounts these files read-only, scrapes only the three job metrics,
and declares the expected `staging` and `core` target.

Read back the actual result, verify firing and recovery for failed and stale
backups, failed scrapes and a missing expected target, and retain the P1
on-call delivery receipts.
[Node Exporter textfile collector](https://github.com/prometheus/node_exporter#textfile-collector) · [PostgreSQL backup alerts](../../runbooks/postgresql-backup.md).

Install/enable those timers only after checking storage access, source baseline
preparation, key recovery, failure-alert delivery and disk capacity. No timer is
installed or enabled by this repository. A stale baseline does not qualify as
current no-loss evidence; each scheduled exercise needs coordinated fresh source
evidence or must report failure. Keep the source evidence, exercise JSON and alert
receipt with the quarterly operations record.

### Checking a quiet recovery interval

Keep the requested recovery time and the last independently confirmed source
commit as separate timestamps. A target can fall between transactions. With
little traffic, the last replayed commit can be several minutes older than the
target even when PostgreSQL has applied every eligible transaction.

If a time limit fails, retain the failed receipt. Check the surrounding archived
segments on the same timeline for missing sequence numbers. Compare the final
replayed commit with the transaction immediately before the target and the
recovery stop message with the first excluded commit. Record timestamps and
hashes only. Transaction payloads belong in the isolated recovery environment.

Use this comparison to diagnose replay. The release exercise still requires an
independent source baseline, exact fingerprints and the original recovery limits.
If the baseline is missing, schedule a new exercise with a confirmed source
commit. Selecting a later target cannot supply the missing source evidence.

## Evidence and remaining operations

The isolated test suite exercises signed MinIO uploads, encryption, checksum
rejection, native verification, PostgreSQL WAL/PITR replay and external tablespaces.
It also checks immutable names, credential errors and safe local cleanup. It does
not prove production RPO/RTO, off-server storage, live TLS/firewall, quarterly
scheduler execution or alert delivery. Those require retained operational results.
Run focused checks with the backup image built as `barghsa-backup-audit:local`, then
`python3 packages/db/scripts/backup/run_physical_backup_tests.py`. The runner creates
and removes only its own isolated MinIO, PostgreSQL and network resources.

Implementation references: [PostgreSQL continuous archiving](https://www.postgresql.org/docs/16/continuous-archiving.html),
[S3 conditional uploads](https://docs.aws.amazon.com/boto3/latest/reference/services/s3/client/put_object.html)
and [paginated listings](https://docs.aws.amazon.com/boto3/latest/guide/paginators.html).

## Configuration recovery and fingerprint upgrade

Use the [configuration recovery runbook](config-restore-runbook.md) for explicit file
inventories, active configuration exports and quarterly rehydration. Database recovery
alone does not restore external environment files, certificates or application keys.

The fingerprint verifier now orders complete row payloads and supports `users.user_id`.
Recapture independent database fingerprint baselines after upgrading from the prior
`id`-ordered verifier. Do not reuse an old baseline with the new ordering or generate
the expected baseline from the restored clone. Preserve older reports as historical
evidence only.
