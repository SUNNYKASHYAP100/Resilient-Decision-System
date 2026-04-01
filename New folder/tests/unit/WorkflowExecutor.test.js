const WorkflowExecutor = require('../../src/engine/WorkflowExecutor');
const RulesEngine = require('../../src/engine/RulesEngine');
const StateManager = require('../../src/engine/StateManager');
const AuditLogger = require('../../src/engine/AuditLogger');
const ExternalDependencySimulator = require('../../src/infrastructure/ExternalDependencySimulator');
const RetryHandler = require('../../src/infrastructure/RetryHandler');
const path = require('path');

describe('WorkflowExecutor', () => {
    let executor;
    let stateManager;
    let auditLogger;
    let deps;

    beforeEach(() => {
        const rulesEngine = new RulesEngine(path.join(__dirname, '../../config/rules'));
        auditLogger = new AuditLogger();
        stateManager = new StateManager({ auditLogger });
        deps = new ExternalDependencySimulator();
        
        executor = new WorkflowExecutor({
            configDir: path.join(__dirname, '../../config/workflows'),
            rulesEngine,
            stateManager,
            auditLogger,
            externalDeps: deps,
            retryHandler: new RetryHandler({ defaultMaxRetries: 0 }) // Fail fast for tests
        });
    });

    test('Loads workflows correctly', () => {
        const workflows = executor.getAllWorkflows();
        expect(workflows.length).toBeGreaterThan(0);
        expect(executor.getWorkflow('loan-approval')).toBeDefined();
    });

    test('Validates workflow input schema', () => {
        const validData = {
            applicantName: "Jane",
            income: 60000,
            creditScore: 720,
            loanAmount: 25000
        };

        const result = executor.validateInput('loan-approval', validData);
        expect(result.valid).toBe(true);

        const invalidData = { applicantName: "Jane" }; // Missing required fields
        const invalidResult = executor.validateInput('loan-approval', invalidData);
        expect(invalidResult.valid).toBe(false);
    });

    test('Executes happy path through terminal state', async () => {
        const validData = {
            applicantName: "Jane Doe",
            income: 60000,
            creditScore: 720,
            loanAmount: 25000,
            employmentStatus: "employed"
        };

        // Force success for deterministic test
        deps.setForceSuccess('credit-bureau-api');

        const request = await executor.execute('loan-approval', validData);
        
        expect(request.status).toBe('approved');
        expect(request.history.length).toBeGreaterThan(1); // Should have transitioned through states
        
        const audit = auditLogger.getAuditTrail(request.requestId);
        expect(audit.length).toBeGreaterThan(0); // Should have logged events
    });

    test('Routes to manual review on failed rule', async () => {
        const warningData = {
            applicantName: "John Doe",
            income: 40000,
            creditScore: 600, // This is >= 550 but < 700 (which is manual review territory according to rules)
            loanAmount: 10000,
            employmentStatus: "employed"
        };

        // If you check loan-rules.yaml, 600 is "pass" but we know the amount-limits might differ
        // Or if we need a guaranteed failure, fail a mandatory check or threshold.
        const failingData = {
             applicantName: "John Fail",
             income: 60000,
             creditScore: 500, // Definitely fails credit check -> onFail: manual-review for credit-check stage
             loanAmount: 10000
        };

        const request = await executor.execute('loan-approval', failingData);
        
        expect(request.status).toBe('manual-review');
    });

    test('Routes to rejected on initial validation fail', async () => {
        const failingData = {
             applicantName: "John Fail",
             income: 15000, // < 25000 threshold -> fails validation stage immediately -> rejected
             creditScore: 700,
             loanAmount: 10000
        };

        const request = await executor.execute('loan-approval', failingData);
        
        expect(request.status).toBe('rejected');
    });

    test('Handles external dependency failure and retry', async () => {
        const activeData = {
            applicantName: "Jane Retry",
            income: 60000,
            creditScore: 720,
            loanAmount: 25000,
        };

        // Force fail dependency
        deps.setForceFail('credit-bureau-api');

        // Should throw because max retries reached and it fails the execution sequence ungracefully 
        // OR according to our WorkflowExecutor logic, if the stage catches it, it branches to onFail.
        // Let's check our logic.
        const req = await executor.execute('loan-approval', activeData);
        
        // Since retryHandler caught error and stage logic routes to onFail
        // External stage onFail is 'manual-review'
        expect(req.status).toBe('manual-review');
    }, 10000);

});
