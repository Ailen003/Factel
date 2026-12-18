# AMI/CDR call ingestion design

## Source roles

AMI is the real-time source. It updates temporary live-call state and is not
the authoritative source for billing or historical records.

CDR is the authoritative source after Asterisk closes a call. The monitor reads
the active `Master.csv` and the current-month `Master.csv-YYYYMM` archive with
independent cursors. The dated file contains the previous month's completed
records according to the configured Asterisk rotation.

## Cache rule

When `REDIS_URL` is configured, live AMI state is stored under
`factel:live:<uniqueid>` with a 15-minute TTL and removed on `Hangup`. Redis is
an acceleration layer only; it is safe for live state to expire. CDR remains
the input for the durable call record and the company-specific value
calculation.

## Reconciliation

The final call identity is `uniqueid` (falling back to `linkedid` only for live
display). A CDR record must update an existing call rather than create a
second AMI-derived record. The value-calculation strategy should include the
company tariff version in its cache key so a tariff change invalidates old
results.

The current CLI prepares the live-state boundary and dual CDR readers. A
durable call table and the company tariff contract are intentionally left as
the next implementation boundary because neither exists in the current
Prisma model.
