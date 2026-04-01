# Architecture Overview

## Motivation

Build a decision platform executing structured rules without deploying new code.

## Component Design

### API Layer
- **Express.js**: Exposes REST interfaces to trigger workflows, check execution paths, and retry.
- **Middleware**: Idempotency parsing, centralized error handling, JSON schema validations via `ajv`.

### Core Engine
1. **WorkflowExecutor**: State machine taking a YAML graph of sequential stages mapping out `onPass` and `onFail` navigation logic.
2. **RulesEngine**: Evaluates data objects based on configured operator nodes. Maps strings into mathematical assertions securely (`new Function` constraint without global contexts).
3. **AuditLogger**: Maps discrete request phases into immutable human-readable logs exposing detailed business reasoning for regulatory tracing.
4. **StateManager**: Acts as a state sink wrapping `winston` logs into persisted `.json` traces in data files retaining exact request metrics (created at, updated at).

### Resilience Layer
- **IdempotencyManager**: Prevents multiple POSTs from triggering logic via cached key store entries set to expire in TTL bounds.
- **RetryHandler**: Uses exponential backoff algorithms interacting dynamically with a half-open Circuit Breaker structure protecting `ExternalDependencySimulator` latency cascades.

## Trade-offs
- Built-in In-memory JSON persistence: Chosen for prototype scale, avoids DB overhead. *Scales using Redis/PostgreSQL.*
- Synchronous State Machine loops: Easy iteration and debugging. *Scales via AWS Step Functions or Node-Red queues asynchronously.*

## Data Flow
```mermaid
graph TD
   Client --> API
   API --> Idempotency
   Idempotency --> Validator
   Validator --> WorkflowExecutor
   WorkflowExecutor --> StateManager
   WorkflowExecutor --> AuditLogger
   WorkflowExecutor --> RulesEngine
   WorkflowExecutor --> ExternalDependencies
```
