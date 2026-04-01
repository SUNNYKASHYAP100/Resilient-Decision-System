const StateManager = require('../../src/engine/StateManager');

describe('StateManager', () => {
    let sm;

    beforeEach(() => {
        // Run in memory
        sm = new StateManager();
    });

    test('Creates request with initial state', () => {
        const req = sm.createRequest({ workflowId: 'test-wf', inputData: { a: 1 } });
        
        expect(req.requestId).toBeDefined();
        expect(req.status).toBe('received');
        expect(req.workflowId).toBe('test-wf');
        expect(req.history.length).toBe(1);
    });

    test('Updates status and tracks history', () => {
        const req = sm.createRequest({ workflowId: 'test-wf', inputData: {} });
        
        sm.updateStatus(req.requestId, 'processing', 'Started processing', 'stage-1');
        
        const updated = sm.getRequest(req.requestId);
        expect(updated.status).toBe('processing');
        expect(updated.currentStage).toBe('stage-1');
        expect(updated.history.length).toBe(2);
        
        const latestHistory = updated.history[1];
        expect(latestHistory.fromState).toBe('received');
        expect(latestHistory.toState).toBe('processing');
    });

    test('Query requests by filters', () => {
        sm.createRequest({ workflowId: 'wf-1', inputData: {} });
        const req2 = sm.createRequest({ workflowId: 'wf-2', inputData: {} });
        
        sm.updateStatus(req2.requestId, 'approved', 'Done');

        const results1 = sm.queryRequests({ workflowId: 'wf-1' });
        expect(results1.length).toBe(1);

        const results2 = sm.queryRequests({ status: 'approved' });
        expect(results2.length).toBe(1);
        expect(results2[0].requestId).toBe(req2.requestId);
    });
});
