const IdempotencyManager = require('../../src/infrastructure/IdempotencyManager');

describe('IdempotencyManager', () => {
    let mgr;

    beforeEach(() => {
        mgr = new IdempotencyManager({ defaultTtlMs: 1000 });
    });

    test('Sets and retrieves a cached response', () => {
        mgr.set('key-1', { status: 201, body: { requestId: 'req-1' } });
        
        const cached = mgr.get('key-1');
        expect(cached).toBeDefined();
        expect(cached.status).toBe(201);
        expect(cached.body.requestId).toBe('req-1');
    });

    test('Returns null for missing key', () => {
        expect(mgr.get('unknown-key')).toBeNull();
    });

    test('Expires keys based on TTL', async () => {
        mgr.set('key-short', { test: 1 }, 100); // 100ms TTL
        
        expect(mgr.get('key-short')).toBeDefined();
        
        // Wait 150ms
        await new Promise(resolve => setTimeout(resolve, 150));
        
        expect(mgr.get('key-short')).toBeNull();
    });
});
