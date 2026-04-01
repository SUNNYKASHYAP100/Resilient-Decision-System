const setupApp = require('../../src/app');
const request = require('supertest');

describe('Failure and Retry Integration', () => {
    let app, services;

    beforeEach(() => {
        const result = setupApp();
        app = result.app;
        services = result.services;
    });

    test('Retry Handler Backoff logic works', async () => {
        let attempts = 0;
        const start = Date.now();
        
        try {
            await services.retryHandler.execute(
                'test-operation',
                async () => {
                    attempts++;
                    throw new Error('Forced failure');
                },
                { maxRetries: 2, backoffMs: 100, backoffMultiplier: 2 } // 100ms, then 200ms
            );
        } catch (e) {
            const duration = Date.now() - start;
            expect(attempts).toBe(3); // Initial + 2 retries
            expect(duration).toBeGreaterThanOrEqual(250); // 100 + 200 = 300ms approx (+ exec overhead)
        }
    });

    test('Circuit breaker opens after multiple failures', async () => {
        const handler = services.retryHandler;
        handler.failureThreshold = 2; // Open after 2 absolute failures

        for (let i = 0; i < 2; i++) {
            try {
                await handler.execute(
                    'circuit-test',
                    () => { throw new Error('Fail'); },
                    { maxRetries: 0 } // Fail immediately on each execute
                );
            } catch (e) {}
        }

        expect(handler.getCircuitState().state).toBe('OPEN');

        // Third call should fail instantly throwing Circuit breaker OPEN
        let caughtCircuitError = false;
        try {
            await handler.execute('circuit-test', () => { return "ok"; }, { maxRetries: 0 });
        } catch (e) {
            caughtCircuitError = true;
            expect(e.message).toContain('Circuit breaker is OPEN');
        }

        expect(caughtCircuitError).toBe(true);
    });

    test('Circuit breaker resets correctly', async () => {
        const handler = services.retryHandler;
        handler.failureThreshold = 1;
        handler.resetTimeoutMs = 100; // Reset after 100ms

        try {
            await handler.execute('circuit-test-reset', () => { throw new Error('Fail'); }, { maxRetries: 0 });
        } catch (e) {}

        expect(handler.getCircuitState().state).toBe('OPEN');

        await new Promise(r => setTimeout(r, 150));

        // It should be HALF_OPEN now
        expect(handler.getCircuitState().state).toBe('HALF_OPEN');

        // Execute success to close it
        await handler.execute('circuit-test-reset', () => { return "ok"; }, { maxRetries: 0 });

        expect(handler.getCircuitState().state).toBe('CLOSED');
    });
});
