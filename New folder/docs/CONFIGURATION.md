# Configuration Model

Configuration is entirely YAML-based allowing changes without recoding endpoints or recompiling core engine steps. 

## Workflows

Path: `/config/workflows/{action}.yaml`

A workflow file consists of:
- `id`: unique identifier
- `name`: Human-readable
- `inputSchema`: defining inputs the Engine handles based on valid openapi/ajv format properties.
- `stages`: defines a state machine sequence of evaluating blocks. Every block navigates via `onPass: {next stage id}` and `onFail: {rejection stage or next stage id}`. 
- Stage types:
   - `rules-evaluation`: Evaluates arrays of external configured rule ids. 
   - `external-dependency`: Simulates API endpoints and applies Retry handlers with backoffs mapping `retryPolicy`.
   - `terminal`: Ending points defining the request output status (`approved`, `rejected`, `manual-review`, `failed`). 

## Rules

Path: `/config/rules/{context}.yaml` 

A rule file exports logic constraints. Formats:
1. `mandatory` - checks required arrays of string keys
2. `threshold` - checks number constraints mapped against `value` based on `operator` strings like `>=`, `==`.
3. `conditional` - maps multi-level conditions running logic matrices with `if/then/else` branching. 
4. `computed` - executes explicit JS math expression maps validating string expressions using the input variables context maps. 
5. `pattern` - evaluates RegEx validation blocks against values. 
6. `blocklist` - maps a blocked array to validate exclusions. 
