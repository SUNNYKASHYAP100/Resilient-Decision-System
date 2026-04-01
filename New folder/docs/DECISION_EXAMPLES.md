# Decision Tracing Examples

## Example 1: Approved Auto Loan

- **Input:**
```json
{
  "applicantName": "John Smith",
  "income": 85000,
  "creditScore": 750,
  "loanAmount": 25000
}
```
- **Execution Path:**
`Input Validation Stage` -> `Credit Score Stage` -> `External Verification Stage` -> `Terminal Approved Stage`
- **Output Audit (snippet):**
```
▶️  Stage: Input Validation
   📋 Rules evaluated: 2 total, 2 passed, 0 failed
      ✅ Mandatory fields: All mandatory fields are present
      ✅ Minimum Income: income (85000) >= 25000
▶️  Stage: External Validation
   🌐 dependency: credit-bureau-api - ✅ Success (120ms)
🏁 Final Decision: APPROVED
```

## Example 2: Rejected Due to Poor Credit

- **Input:**
```json
{
  "applicantName": "Alice Johnson",
  "income": 45000,
  "creditScore": 480,
  "loanAmount": 15000
}
```
- **Execution Path:**
`Input Validation` -> `Credit Score Evaluation` -> `Terminal Rejected Stage`
- **Output Audit (snippet):**
```
▶️  Stage: Credit Score Evaluation
   📋 Rules evaluated: 2 total, 1 passed, 1 failed
      ❌ Credit Score Evaluation: Credit score below minimum threshold of 550
         📎 Data: creditScore=480
🏁 Final Decision: MANUAL-REVIEW
```

## Example 3: Duplicate Transaction ID Prevention

- **Input:** Repeating same payload with `Idempotency-Key` header = `req-77f-1`
- **Output Audit:** (No new execution trace logged, returning `201` from cache preventing identical processing state runs).
