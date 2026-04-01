const express = require('express');

function createRouter(dependencies) {
  const { workflowExecutor, stateManager, auditLogger } = dependencies;
  const router = express.Router();

  // 1. Submit a new request
  router.post('/requests', async (req, res, next) => {
    try {
      const { workflowId, inputData } = req.body;
      const idempotencyKey = req.idempotencyKey;

      if (!workflowId || !inputData) {
        return res.status(400).json({ error: 'workflowId and inputData are required' });
      }

      // Execution is synchronous for the demo simplicity
      // In prod, this would likely push to a queue and return 202 Accepted
      const result = await workflowExecutor.execute(workflowId, inputData, { idempotencyKey });
      
      // Store successful response for idempotency cache
      if (req.idempotencyManager && idempotencyKey) {
        req.idempotencyManager.set(idempotencyKey, {
           status: 201,
           body: result
        });
      }

      res.status(201).json(result);
    } catch (error) {
      if (error.message.includes('Invalid input schema')) {
         return res.status(400).json({ error: error.message });
      }
      next(error);
    }
  });

  // 2. Get request status
  router.get('/requests/:id', (req, res) => {
    const request = stateManager.getRequest(req.params.id);
    if (!request) return res.status(404).json({ error: 'Request not found' });
    res.json(request);
  });

  // 3. Get full audit trail
  router.get('/requests/:id/audit', (req, res) => {
    const trail = auditLogger.getAuditTrail(req.params.id);
    if (!trail || trail.length === 0) {
      return res.status(404).json({ error: 'Audit trail not found' });
    }
    res.json(trail);
  });

  // 4. Get human-readable decision explanation
  router.get('/requests/:id/explain', (req, res) => {
    const explanation = auditLogger.generateExplanation(req.params.id);
    if (explanation.auditTrailLength === 0) {
      return res.status(404).json({ error: 'Explanation unavailable (no audit trail)' });
    }
    res.json(explanation);
  });

  // 5. List all requests (with filters)
  router.get('/requests', (req, res) => {
    const filters = {
      status: req.query.status,
      workflowId: req.query.workflowId,
      limit: req.query.limit ? parseInt(req.query.limit, 10) : 50
    };
    const requests = stateManager.queryRequests(filters);
    res.json(requests);
  });

  // 6. Retry a failed request
  router.post('/requests/:id/retry', async (req, res, next) => {
    try {
      const requestId = req.params.id;
      const request = stateManager.getRequest(requestId);
      
      if (!request) {
         return res.status(404).json({ error: 'Request not found' });
      }

      const result = await workflowExecutor.execute(request.workflowId, request.inputData, { requestId });
      res.json(result);

    } catch (error) {
       if (error.message.includes('Cannot retry')) {
          return res.status(400).json({ error: error.message });
       }
       next(error);
    }
  });

  // 7. Get available configurations
  router.get('/workflows', (req, res) => {
     res.json(workflowExecutor.getAllWorkflows().map(w => ({
         id: w.id,
         name: w.name,
         version: w.version,
         description: w.description
     })));
  });

  // 8. Get specific workflow configuration
  router.get('/workflows/:id', (req, res) => {
     const workflow = workflowExecutor.getWorkflow(req.params.id);
     if (!workflow) return res.status(404).json({ error: 'Workflow not found' });
     res.json(workflow);
  });

  // 9. Stats
  router.get('/stats', (req, res) => {
     res.json(stateManager.getStats());
  });

  // 10. Admin: Reload configs
  router.post('/admin/reload', (req, res) => {
     // Reload components
     const engine = dependencies.rulesEngine;
     engine.reloadRules();
     workflowExecutor.reloadWorkflows();
     res.json({ message: 'Configurations reloaded successfully' });
  });

  return router;
}

module.exports = { createRouter };
