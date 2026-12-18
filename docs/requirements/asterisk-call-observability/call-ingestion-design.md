# AMI/CDR call ingestion design

## Source roles

AMI is the real-time source. It updates temporary live-call state and is not
the authoritative source for billing or historical records.

CDR is the authoritative source after Asterisk closes a call. The monitor reads
the active `Master.csv` and the current-month `Master.csv-YYYYMM` archive with
independent cursors. The dated file contains the previous month's completed
records according to the configured Asterisk rotation.

## Cache and projection rule

When `REDIS_URL` is configured, live AMI state is stored under
`factel:live:<uniqueid>` with a 15-minute TTL and removed on `Hangup`.

Completed CDR records from the current month and the previous month are
normalized, calculated for the relevant company, and stored as a rebuildable
Redis projection. The projection may contain the normalized display fields,
the calculated value, the tariff version, and the source file/offset. It does
not replace the CDR and does not require a duplicate relational call table.

Older monthly files are read directly when requested. They are not required to
be cached permanently.

## Reconciliation

The final call identity is `uniqueid` (falling back to `linkedid` only for live
display). A CDR record updates the processed projection rather than creating a
second AMI-derived record. The value-calculation cache key includes the
company and tariff version, for example:

```text
factel:call:{companyId}:{uniqueid}:{tariffVersion}
```

A tariff change therefore produces a new key and recalculates the value. If
Redis is empty or an entry expires, the application rebuilds it from the CDR.

## Runtime flow

```text
AMI -> factel:live:{uniqueid} -> live calls
CDR current/previous -> normalize -> calculate -> Redis projection
CDR older months -> direct CSV read on demand
```

The current CLI prepares the live-state boundary and dual CDR readers. The
company tariff contract and the processed Redis projection are the next
implementation boundary; no Prisma call table is required for this design.
