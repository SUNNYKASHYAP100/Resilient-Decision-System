const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

/**
 * StateManager - Manages request lifecycle and state persistence.
 * 
 * Lifecycle states:
 *   received → processing → [approved | rejected | manual-review | failed]
 * 
 * Features:
 *   - Full state change history with timestamps
 *   - JSON file persistence for durability
 *   - Query by status, workflow, date range
 */
class StateManager {
  constructor(options = {}) {
    this.store = new Map();
    this.persistPath = options.persistPath || null;
    this.auditLogger = options.auditLogger || null;

    // Load persisted state if exists
    if (this.persistPath) {
      this._loadFromDisk();
    }
  }

  /**
   * Create a new request record
   */
  createRequest(data) {
    const requestId = data.requestId || uuidv4();
    const now = new Date().toISOString();

    const record = {
      requestId,
      workflowId: data.workflowId,
      status: 'received',
      inputData: { ...data.inputData },
      currentStage: null,
      result: null,
      createdAt: now,
      updatedAt: now,
      history: [
        {
          timestamp: now,
          fromState: null,
          toState: 'received',
          reason: 'Request created',
          stage: null
        }
      ],
      metadata: data.metadata || {},
      retryCount: 0,
      idempotencyKey: data.idempotencyKey || null
    };

    this.store.set(requestId, record);
    this._persistToDisk();

    return record;
  }

  /**
   * Get a request record by ID
   */
  getRequest(requestId) {
    return this.store.get(requestId) || null;
  }

  /**
   * Update request status with full history tracking
   */
  updateStatus(requestId, newStatus, reason, stage = null) {
    const record = this.store.get(requestId);
    if (!record) {
      throw new Error(`Request '${requestId}' not found`);
    }

    const oldStatus = record.status;
    const now = new Date().toISOString();

    record.history.push({
      timestamp: now,
      fromState: oldStatus,
      toState: newStatus,
      reason,
      stage
    });

    record.status = newStatus;
    record.updatedAt = now;
    if (stage) record.currentStage = stage;

    this.store.set(requestId, record);
    this._persistToDisk();

    if (this.auditLogger) {
      this.auditLogger.logStateTransition(requestId, oldStatus, newStatus, reason);
    }

    return record;
  }

  /**
   * Update the current stage being executed
   */
  updateCurrentStage(requestId, stageId) {
    const record = this.store.get(requestId);
    if (!record) {
      throw new Error(`Request '${requestId}' not found`);
    }

    record.currentStage = stageId;
    record.updatedAt = new Date().toISOString();
    this.store.set(requestId, record);
    this._persistToDisk();

    return record;
  }

  /**
   * Set the final result of the workflow
   */
  setResult(requestId, result) {
    const record = this.store.get(requestId);
    if (!record) {
      throw new Error(`Request '${requestId}' not found`);
    }

    record.result = result;
    record.updatedAt = new Date().toISOString();
    this.store.set(requestId, record);
    this._persistToDisk();

    return record;
  }

  /**
   * Increment retry count
   */
  incrementRetry(requestId) {
    const record = this.store.get(requestId);
    if (!record) {
      throw new Error(`Request '${requestId}' not found`);
    }

    record.retryCount += 1;
    record.updatedAt = new Date().toISOString();
    this.store.set(requestId, record);
    this._persistToDisk();

    return record;
  }

  /**
   * Query requests with optional filters
   */
  queryRequests(filters = {}) {
    let results = Array.from(this.store.values());

    if (filters.status) {
      results = results.filter(r => r.status === filters.status);
    }

    if (filters.workflowId) {
      results = results.filter(r => r.workflowId === filters.workflowId);
    }

    if (filters.fromDate) {
      const from = new Date(filters.fromDate);
      results = results.filter(r => new Date(r.createdAt) >= from);
    }

    if (filters.toDate) {
      const to = new Date(filters.toDate);
      results = results.filter(r => new Date(r.createdAt) <= to);
    }

    // Sort by creation date descending
    results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    if (filters.limit) {
      results = results.slice(0, filters.limit);
    }

    return results;
  }

  /**
   * Get state history for a request
   */
  getHistory(requestId) {
    const record = this.store.get(requestId);
    if (!record) return [];
    return record.history;
  }

  /**
   * Get statistics about current state of all requests
   */
  getStats() {
    const stats = {
      total: this.store.size,
      byStatus: {},
      byWorkflow: {}
    };

    for (const record of this.store.values()) {
      stats.byStatus[record.status] = (stats.byStatus[record.status] || 0) + 1;
      stats.byWorkflow[record.workflowId] = (stats.byWorkflow[record.workflowId] || 0) + 1;
    }

    return stats;
  }

  /**
   * Check if a request exists
   */
  exists(requestId) {
    return this.store.has(requestId);
  }

  /**
   * Delete a request (for testing)
   */
  deleteRequest(requestId) {
    const deleted = this.store.delete(requestId);
    if (deleted) this._persistToDisk();
    return deleted;
  }

  /**
   * Clear all records (for testing)
   */
  clear() {
    this.store.clear();
    this._persistToDisk();
  }

  /**
   * Persist state to disk as JSON
   */
  _persistToDisk() {
    if (!this.persistPath) return;

    try {
      const dir = path.dirname(this.persistPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const data = {};
      for (const [key, value] of this.store.entries()) {
        data[key] = value;
      }
      fs.writeFileSync(this.persistPath, JSON.stringify(data, null, 2), 'utf8');
    } catch (error) {
      // Log but don't crash on persistence errors
      console.error(`State persistence error: ${error.message}`);
    }
  }

  /**
   * Load state from disk
   */
  _loadFromDisk() {
    if (!this.persistPath) return;

    try {
      if (fs.existsSync(this.persistPath)) {
        const raw = fs.readFileSync(this.persistPath, 'utf8');
        const data = JSON.parse(raw);
        for (const [key, value] of Object.entries(data)) {
          this.store.set(key, value);
        }
      }
    } catch (error) {
      console.error(`State load error: ${error.message}`);
    }
  }
}

module.exports = StateManager;
