# Asterisk call observability utility

## Intent

Provide a small, independently runnable utility that connects to Asterisk AMI
and incrementally observes custom CSV CDR output as a foundation for a future
telephony billing system.

## Current scope

- AMI login with a server-side secret supplied through environment variables.
- Automatic reconnection after a dropped socket.
- Human-readable logging of call lifecycle events.
- A bidirectional AMI smoke action using `CoreShowChannels`.
- Follow-up incremental reading of a custom CSV CDR file.
- Hybrid AMI/CDR ingestion: AMI for temporary live state and CDR for completed
  records, including the active `Master.csv` and the current-month archive.
- Optional Redis caching for live AMI state with expiration and cleanup on
  `Hangup`.
- Redis projection for the current month and previous month, including the
  company-specific calculated value.
- Direct CSV reads for older months without mandatory Redis caching or
  relational duplication.

## Explicit exclusions

No invoices, web panel, or automatic writes to the existing
conversation-processing product are included in this increment. The CDR files
remain the original source; Redis is a rebuildable processed projection, not a
second authoritative store. Older months are read directly from their CSV
files when needed.
The utility is intended to run as a long-lived CLI/container process, not as a
Vercel serverless request.

## Documentation synchronization

| Document | Result | Rationale |
|---|---|---|
| Product source of truth | no-change | The existing product explicitly excludes VoIP integrations; this is a separate operational utility. |
| Solution architecture | no-change | The existing architecture remains unchanged; the utility is a future external adapter/process. |
| Data model | no-change | No relational call table is introduced; CDR remains the original source and Redis is a rebuildable cache/projection. |
