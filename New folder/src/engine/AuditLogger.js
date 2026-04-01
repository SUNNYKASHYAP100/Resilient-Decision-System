const { v4: uuidv4 } = require('uuid');
const winston = require('winston');

/**
 * AuditLogger - Records every decision point with full traceability.
 * 
 * Each audit entry includes:
 *  - timestamp, requestId, stage, action
 *  - input data snapshot, rules evaluated, outcomes
 *  - human-readable reasoning
 */
class AuditLogger {
  constructor() {
    this.auditStore = new Map(); // requestId -> AuditEntry[]

    this.logger = winston.createLogger({
      level: 'info',
      format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.json()
      ),
      transports: [
        new winston.transports.Console({
          format: winston.format.combine(
            winston.format.colorize(),
            winston.format.simple()
          ),
          silent: process.env.NODE_ENV === 'test'
        })
      ]
    });
  }

  /**
   * Log a workflow event
   */
  log(requestId, entry) {
    const auditEntry = {
      id: uuidv4(),
      requestId,
      timestamp: new Date().toISOString(),
      ...entry
    };

    if (!this.auditStore.has(requestId)) {
      this.auditStore.set(requestId, []);
    }
    this.auditStore.get(requestId).push(auditEntry);

    this.logger.info(`[AUDIT] ${requestId} | ${entry.action}`, {
      requestId,
      stage: entry.stage,
      action: entry.action
    });

    return auditEntry;
  }

  /**
   * Log request received
   */
  logRequestReceived(requestId, workflowId, inputData) {
    return this.log(requestId, {
      action: 'REQUEST_RECEIVED',
      stage: 'intake',
      workflowId,
      details: {
        message: `New request received for workflow '${workflowId}'`,
        inputDataKeys: Object.keys(inputData),
        inputDataSnapshot: { ...inputData }
      }
    });
  }

  /**
   * Log stage execution start
   */
  logStageStart(requestId, stageId, stageName) {
    return this.log(requestId, {
      action: 'STAGE_START',
      stage: stageId,
      details: {
        message: `Starting stage: ${stageName}`,
        stageId,
        stageName
      }
    });
  }

  /**
   * Log rules evaluation result
   */
  logRulesEvaluation(requestId, stageId, ruleResults) {
    return this.log(requestId, {
      action: 'RULES_EVALUATED',
      stage: stageId,
      details: {
        message: ruleResults.summary,
        passed: ruleResults.passed,
        totalRules: ruleResults.results.length,
        passedRules: ruleResults.results.filter(r => r.passed).length,
        failedRules: ruleResults.results.filter(r => !r.passed).length,
        ruleDetails: ruleResults.results.map(r => ({
          ruleId: r.ruleId,
          ruleName: r.ruleName,
          passed: r.passed,
          reason: r.reason,
          dataRefs: r.dataRefs
        }))
      }
    });
  }

  /**
   * Log external dependency call
   */
  logExternalCall(requestId, stageId, dependency, result) {
    return this.log(requestId, {
      action: 'EXTERNAL_CALL',
      stage: stageId,
      details: {
        message: `External dependency '${dependency}' ${result.success ? 'succeeded' : 'failed'}`,
        dependency,
        success: result.success,
        response: result.response,
        latencyMs: result.latencyMs,
        attempt: result.attempt
      }
    });
  }

  /**
   * Log retry attempt
   */
  logRetry(requestId, stageId, attempt, maxRetries, reason) {
    return this.log(requestId, {
      action: 'RETRY_ATTEMPT',
      stage: stageId,
      details: {
        message: `Retry attempt ${attempt}/${maxRetries}: ${reason}`,
        attempt,
        maxRetries,
        reason
      }
    });
  }

  /**
   * Log stage completion
   */
  logStageComplete(requestId, stageId, outcome, nextStage) {
    return this.log(requestId, {
      action: 'STAGE_COMPLETE',
      stage: stageId,
      details: {
        message: `Stage completed with outcome: ${outcome}. ${nextStage ? `Next stage: ${nextStage}` : 'Terminal stage reached.'}`,
        outcome,
        nextStage
      }
    });
  }

  /**
   * Log workflow completion
   */
  logWorkflowComplete(requestId, finalStatus, summary) {
    return this.log(requestId, {
      action: 'WORKFLOW_COMPLETE',
      stage: 'final',
      details: {
        message: `Workflow completed with status: ${finalStatus}`,
        finalStatus,
        summary
      }
    });
  }

  /**
   * Log an error event
   */
  logError(requestId, stageId, error) {
    return this.log(requestId, {
      action: 'ERROR',
      stage: stageId,
      details: {
        message: `Error occurred: ${error.message || error}`,
        error: error.message || String(error),
        stack: error.stack
      }
    });
  }

  /**
   * Log state transition
   */
  logStateTransition(requestId, fromState, toState, reason) {
    return this.log(requestId, {
      action: 'STATE_TRANSITION',
      stage: 'state-manager',
      details: {
        message: `State transition: ${fromState} → ${toState}. Reason: ${reason}`,
        fromState,
        toState,
        reason
      }
    });
  }

  /**
   * Get full audit trail for a request
   */
  getAuditTrail(requestId) {
    return this.auditStore.get(requestId) || [];
  }

  /**
   * Generate a human-readable decision explanation from the audit trail
   */
  generateExplanation(requestId) {
    const trail = this.getAuditTrail(requestId);
    if (trail.length === 0) {
      return { requestId, explanation: 'No audit trail found for this request.' };
    }

    const lines = [];
    let finalStatus = 'unknown';

    for (const entry of trail) {
      const ts = new Date(entry.timestamp).toLocaleString();

      switch (entry.action) {
        case 'REQUEST_RECEIVED':
          lines.push(`📥 [${ts}] Request received for workflow '${entry.details.inputDataKeys ? entry.workflowId : 'unknown'}'`);
          break;

        case 'STAGE_START':
          lines.push(`\n▶️  [${ts}] Stage: ${entry.details.stageName}`);
          break;

        case 'RULES_EVALUATED':
          lines.push(`   📋 Rules evaluated: ${entry.details.totalRules} total, ${entry.details.passedRules} passed, ${entry.details.failedRules} failed`);
          if (entry.details.ruleDetails) {
            for (const rule of entry.details.ruleDetails) {
              const icon = rule.passed ? '✅' : '❌';
              lines.push(`      ${icon} ${rule.ruleName}: ${rule.reason}`);
              if (rule.dataRefs && Object.keys(rule.dataRefs).length > 0) {
                const refs = Object.entries(rule.dataRefs)
                  .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
                  .join(', ');
                lines.push(`         📎 Data: ${refs}`);
              }
            }
          }
          break;

        case 'EXTERNAL_CALL':
          const extIcon = entry.details.success ? '✅' : '❌';
          lines.push(`   🌐 External call to '${entry.details.dependency}': ${extIcon} ${entry.details.success ? 'Success' : 'Failed'} (${entry.details.latencyMs}ms)`);
          break;

        case 'RETRY_ATTEMPT':
          lines.push(`   🔄 ${entry.details.message}`);
          break;

        case 'STAGE_COMPLETE':
          lines.push(`   ✔️  ${entry.details.message}`);
          break;

        case 'WORKFLOW_COMPLETE':
          finalStatus = entry.details.finalStatus;
          lines.push(`\n🏁 [${ts}] Final Decision: ${entry.details.finalStatus.toUpperCase()}`);
          break;

        case 'STATE_TRANSITION':
          lines.push(`   🔀 ${entry.details.message}`);
          break;

        case 'ERROR':
          lines.push(`   ⚠️  Error: ${entry.details.message}`);
          break;
      }
    }

    return {
      requestId,
      finalStatus,
      explanation: lines.join('\n'),
      auditTrailLength: trail.length,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Clear audit trail (for testing)
   */
  clear() {
    this.auditStore.clear();
  }

  /**
   * Get all request IDs with audit trails
   */
  getAllRequestIds() {
    return Array.from(this.auditStore.keys());
  }
}

module.exports = AuditLogger;
