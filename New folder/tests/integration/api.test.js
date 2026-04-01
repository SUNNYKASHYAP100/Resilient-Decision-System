const request = require('supertest');
const setupApp = require('../../src/app');

describe('API Integration', () => {
    let app, services;

    beforeAll(() => {
        const result = setupApp();
        app = result.app;
        services = result.services;
    });

    afterAll(() => {
        // Clean up
    });

    test('POST /api/requests - Valid workflow', async () => {
        const validData = {
            applicantName: "Jane Doe API",
            income: 60000,
            creditScore: 720,
            loanAmount: 25000,
            employmentStatus: "employed"
        };

        const res = await request(app)
            .post('/api/requests')
            .send({ workflowId: 'loan-approval', inputData: validData })
            .expect(201);

        expect(res.body.requestId).toBeDefined();
        // Since deterministic execution with simulator, usually it passes
    });

    test('POST /api/requests - Invalid schema', async () => {
        const invalidData = {
            applicantName: "Jane"
        }; // missing income, creditScore, loanAmount

        const res = await request(app)
            .post('/api/requests')
            .send({ workflowId: 'loan-approval', inputData: invalidData })
            .expect(400);
        expect(res.body.error).toContain('Invalid input schema');
    });

    test('POST /api/requests - Idempotency', async () => {
        const uniqueKey = `key-${Date.now()}`;
        const inputData = { 
            claimantName: "Test Idemp",
            policyNumber: "POL-123456",
            claimAmount: 5000,
            claimType: "medical",
            incidentDate: "2023-01-01"
        };
        
        // Ensure simulator passes to keep it stable
        services.externalDeps.setForceSuccess('fraud-detection-api');

        const firstCall = await request(app)
            .post('/api/requests')
            .set('Idempotency-Key', uniqueKey)
            .send({ workflowId: 'claim-processing', inputData })
            .expect(201);

        const firstId = firstCall.body.requestId;

        const secondCall = await request(app)
            .post('/api/requests')
            .set('Idempotency-Key', uniqueKey)
            .send({ workflowId: 'claim-processing', inputData })
            .expect(201);

        expect(secondCall.body.requestId).toBe(firstId); // Must be identical response
    });

    test('GET /api/requests/:id/audit', async () => {
        // Just checking endpoint works for a valid ID or not
        await request(app).get('/api/requests/notfound/audit').expect(404);
    });
});
