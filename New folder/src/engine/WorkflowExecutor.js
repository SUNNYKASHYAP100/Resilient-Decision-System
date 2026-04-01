const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');

/**
 * WorkflowExecutor - Orchestrates stage-by-stage workflow execution.
 */
class WorkflowExecutor {
  constructor(options = {}) {
    this.configDir = options.configDir || path.join(__dirname, '../../config/workflows');
    this.rulesEngine = options.rulesEngine;
    this.stateManager = options.stateManager;
    this.auditLogger = options.auditLogger;
    this.externalDeps = options.externalDeps;
    this.retryHandler = options.retryHandler;

    if (!this.rulesEngine || !this.stateManager || !this.auditLogger) {
      throw new Error('WorkflowExecutor requires rulesEngine, stateManager, and auditLogger');
    }

    this.workflowsCache = new Map();
    this.ajv = new Ajv({ allErrors: true });
    addFormats(this.ajv);
    this._loadAllWorkflows();
  }

  /**
   * Load workflow configurations (YAML)
   */
  _loadAllWorkflows() {
    const workflowsDir = this.configDir;
    if (!fs.existsSync(workflowsDir)) return;

    const files = fs.readdirSync(workflowsDir).filter(f => f.endsWith('.yaml') || f.endsWith('.yml'));
    for (const file of files) {
      const content = fs.readFileSync(path.join(workflowsDir, file), 'utf8');
      const parsed = yaml.load(content);
      if (parsed && parsed.id) {
        this.workflowsCache.set(parsed.id, parsed);
        if (parsed.inputSchema) {
          try {
            this.ajv.addSchema(parsed.inputSchema, parsed.id);
          } catch (e) {
             // Handle potential duplicate schemas gracefully during reload
             if(e.message.indexOf('already exists') === -1) throw e;
          }
        }
      }
    }
  }

  /**
   * Reload workflows
   */
  reloadWorkflows() {
    this.workflowsCache.clear();
    // Re-instantiate schema validator to avoid duplicate issues on refresh
    this.ajv = new Ajv({ allErrors: true });
    addFormats(this.ajv);
    this._loadAllWorkflows();
  }

  /**
   * Get workflow by ID
   */
  getWorkflow(workflowId) {
    return this.workflowsCache.get(workflowId);
  }

  /**
   * Get all workflows
   */
  getAllWorkflows() {
    return Array.from(this.workflowsCache.values());
  }

  /**
   * Validate initial request payload against workflow schema
   */
  validateInput(workflowId, inputData) {
    const workflow = this.getWorkflow(workflowId);
    if (!workflow) {
      return { valid: false, errors: [{ message: `Workflow '${workflowId}' not found` }] };
    }

    if (!workflow.inputSchema) {
      return { valid: true };
    }

    const validate = this.ajv.getSchema(workflowId);
    if (!validate) {
        return { valid: true }; // Should not happen ideally
    }
    const valid = validate(inputData);
    if (!valid) {
      return { valid: false, errors: validate.errors };
    }

    return { valid: true };
  }

  /**
   * Start and execute a workflow process
   */
  async execute(workflowId, inputData, options = {}) {
    const workflow = this.getWorkflow(workflowId);
    if (!workflow) {
      throw new Error(`Workflow '${workflowId}' not found.`);
    }

    const existingRequestId = options.requestId;
    
    // Validate schema
    const validation = this.validateInput(workflowId, inputData);
    if (!validation.valid && !existingRequestId) {
        // If it's a new request, fail immediately
        throw new Error(`Invalid input schema: ${validation.errors.map(e => e.message).join(', ')}`);
    }

    let requestRecord;
    let currentStageId;

    if (existingRequestId) {
       // Retry scenario
       requestRecord = this.stateManager.getRequest(existingRequestId);
       if (!requestRecord) throw new Error(`Request '${existingRequestId}' not found for retry.`);
       if (requestRecord.status === 'approved' || requestRecord.status === 'rejected') {
           throw new Error(`Cannot retry a completed request (status: ${requestRecord.status}).`);
       }
       
       this.stateManager.incrementRetry(existingRequestId);
       this.stateManager.updateStatus(existingRequestId, 'processing', 'Executing retry');
       
       this.auditLogger.log(existingRequestId, {
         action: 'WORKFLOW_RETRY_START',
         stage: 'system',
         details: { message: `Resuming workflow ${workflowId} from failure point.` }
       });

       // Find the stage to resume from. If currently failed, start from the recorded currentStage.
       currentStageId = requestRecord.currentStage || workflow.stages[0].id;

    } else {
        // New request
        requestRecord = this.stateManager.createRequest({
          workflowId,
          inputData,
          idempotencyKey: options.idempotencyKey
        });

        this.auditLogger.logRequestReceived(requestRecord.requestId, workflowId, inputData);
        this.stateManager.updateStatus(requestRecord.requestId, 'processing', 'Started workflow execution');
        
        // Start from first stage
        currentStageId = workflow.stages[0].id;
    }

    const requestId = requestRecord.requestId;
    
    try {
        await this._runStages(requestId, workflow, currentStageId, inputData);
    } catch (error) {
        // Uncaught workflow failure
        this.auditLogger.logError(requestId, currentStageId, error);
        this.stateManager.updateStatus(requestId, 'failed', `Workflow execution failed: ${error.message}`, currentStageId);
        
        throw error;
    }

    return this.stateManager.getRequest(requestId);
  }

  /**
   * Main state machine executor
   */
  async _runStages(requestId, workflow, startStageId, inputData) {
    let currentStageId = startStageId;

    while (currentStageId) {
      const stage = workflow.stages.find(s => s.id === currentStageId);
      
      if (!stage) {
        throw new Error(`Stage '${currentStageId}' not found in workflow '${workflow.id}'`);
      }

      this.auditLogger.logStageStart(requestId, stage.id, stage.name);
      this.stateManager.updateCurrentStage(requestId, stage.id);

      try {
        if (stage.type === 'terminal') {
          await this._executeTerminalStage(requestId, stage);
          currentStageId = null; // Exit loop
          
        } else if (stage.type === 'rules-evaluation') {
          const outcome = await this._executeRulesStage(requestId, stage, inputData);
          currentStageId = outcome === 'pass' ? stage.onPass : stage.onFail;
          
        } else if (stage.type === 'external-dependency') {
          const outcome = await this._executeExternalStage(requestId, stage, inputData);
          currentStageId = outcome === 'pass' ? stage.onPass : stage.onFail;
          
        } else {
          throw new Error(`Unsupported stage type: ${stage.type}`);
        }
      } catch (error) {
        // If an explicit error is thrown (e.g. max retries exceeded for a dependency)
        // fail the entire workflow.
         throw error;
      }
    }
  }

  /**
   * Execute Terminal State
   */
  async _executeTerminalStage(requestId, stage) {
      this.stateManager.updateStatus(requestId, stage.status, `Reached terminal stage: ${stage.name}`);
      this.stateManager.setResult(requestId, { finalStage: stage.id, status: stage.status });
      this.auditLogger.logStageComplete(requestId, stage.id, stage.status, null);
      this.auditLogger.logWorkflowComplete(requestId, stage.status, `Workflow concluded with status: ${stage.status}`);
  }

  /**
   * Execute Rules Evaluation
   */
  async _executeRulesStage(requestId, stage, inputData) {
     const ruleResults = this.rulesEngine.evaluate(stage.rules || [], inputData);
     
     this.auditLogger.logRulesEvaluation(requestId, stage.id, ruleResults);
     
     const outcome = ruleResults.passed ? 'pass' : 'fail';
     const nextStage = ruleResults.passed ? stage.onPass : stage.onFail;
     
     this.auditLogger.logStageComplete(requestId, stage.id, outcome, nextStage);
     
     return outcome;
  }

  /**
   * Execute External Dependency
   */
  async _executeExternalStage(requestId, stage, inputData) {
     if (!this.externalDeps || !this.retryHandler) {
         throw new Error("External dependency services not configured.");
     }

     const policy = stage.retryPolicy || {};
     const dependencyName = stage.dependency;

     try {
       // Wrap the call in retry/circuit breaker logic
       const result = await this.retryHandler.execute(
           dependencyName,
           async (attempt) => {
              if (attempt > 0) {
                 this.auditLogger.logRetry(requestId, stage.id, attempt, policy.maxRetries || 3, `Retrying dependency ${dependencyName}`);
              }
              return await this.externalDeps.call(dependencyName, inputData);
           },
           policy
       );

       // Call succeeded
       this.auditLogger.logExternalCall(requestId, stage.id, dependencyName, result);
       this.auditLogger.logStageComplete(requestId, stage.id, 'pass', stage.onPass);
       return 'pass';

     } catch (error) {
         // All retries failed or circuit is open
         const isCircuitOpen = error.message.includes('Circuit breaker is OPEN');
         
         this.auditLogger.logError(requestId, stage.id, error);
         
         const failResult = { success: false, error: error.message };
         this.auditLogger.logExternalCall(requestId, stage.id, dependencyName, failResult);
         
         // In a robust system, we might route to fail, manual review, or suspend the workflow.
         // Based on config, we branch based on failure of the stage itself (onFail).
         this.auditLogger.logStageComplete(requestId, stage.id, 'fail', stage.onFail);
         
         // If we want to strictly fail the request instead of routing it gracefully, could throw here.
         // But let's follow the YAML config routing (likely routes to manual-review).
         return 'fail';
     }
  }
}

module.exports = WorkflowExecutor;
