# Resilient Decision System

A configurable workflow decision platform capable of handling real-world business workflows under ambiguity, changing requirements, and operational constraints.

## Features

- **YAML Configurations:** Define workflows and business rules without code changes.
- **Rules Engine:** Supports mandatory checks, thresholds, conditional branching, expression evaluation, and regex patterns.
- **Auditability:** Every decision point is logged with a human-readable explanation trace.
- **Resilience:** Idempotency keys prevent duplicate processing. Retry handlers with exponential backoff and circuit breakers protect against external failures.
- **Extensible Architecture:** Designed cleanly with separated API layer, Core Engine, and Infrastructure components.
- **Modern Dashboard UI:** Real-time monitoring and management interface.

## Quick Start

### 1. Installation

Requires Node.js 18+

```bash
npm install
```

### 2. Start the Server

```bash
npm start
```
*The server runs on port 3000 by default.*

### 3. Open the Dashboard

Go to `http://localhost:3000` in your browser.

## API Documentation

| Method | Route | Description |
|--------|-------|-------------|
| `POST` | `/api/requests` | Submit a request. Payload: `{ workflowId, inputData }`. Optional header: `Idempotency-Key` |
| `GET`  | `/api/requests/:id` | Get status of a request |
| `GET`  | `/api/requests/:id/audit` | Get raw JSON audit trail |
| `GET`  | `/api/requests/:id/explain` | Get formatted human-readable explanation |
| `POST` | `/api/requests/:id/retry` | Retry a failed/manual review request |
| `GET`  | `/api/workflows` | List compiled workflows |

## Testing

```bash
npm test          # Run Jest unit and integration tests
npm run coverage  # Run tests with coverage report
```

Full details are provided in the `/docs` folder.
