# Observability Data Formats

## Logging Schema
Must include: `timestamp` (ISO 8601), `level`, `service`, `traceId`, `spanId`, `message`.

## Metrics
`<service>_<noun>_<unit>` (e.g., `api_request_duration_ms`).

## Request Metrics and Correlation
Illustrative: a raw-path counter such as `http_requests_total{path="/orders/8472",run_id="r-91"}` creates a series per path/run pair. Instead, use `http_requests_total{route="/orders/:id",method="GET",status_class="2xx"}`; map registered routes to templates, unmatched routes to a fixed `UNMATCHED` value (never the raw path), methods outside the allowlist to `OTHER`, and unrecognized statuses to `OTHER`. Choose finite status classes (for example `2xx`–`5xx`) plus that fallback. The product of label values bounds combinations; each observed combination is a series.

Keep per-run debugging correlation in approved structured log fields or trace attributes, subject to redaction, access and retention controls. A unique ID is not a safe Loki stream label.
