/**
 * ExternalDependencySimulator - Simulates external API calls for testing.
 * 
 * Supported dependencies:
 *  - credit-bureau-api: simulates credit bureau verification
 *  - fraud-detection-api: simulates fraud detection service
 *  - business-registry-api: simulates business registry lookup
 * 
 * Features:
 *  - Configurable failure rates
 *  - Configurable latency
 *  - Force-fail mode for testing
 *  - Realistic response shapes
 */
class ExternalDependencySimulator {
  constructor(options = {}) {
    this.failureRate = options.failureRate || 0.15; // 15% default failure rate
    this.latencyMs = options.latencyMs || { min: 50, max: 200 };
    this.forceFail = new Set(); // dependencies forced to fail
    this.forceSuccess = new Set(); // dependencies forced to succeed
    this.callHistory = []; // track all calls for testing
  }

  /**
   * Simulate an external API call
   * @param {string} dependencyId - The external dependency ID
   * @param {object} requestData - Data to send to the dependency
   * @returns {Promise<object>} - Simulated response
   */
  async call(dependencyId, requestData) {
    const startTime = Date.now();

    // Simulate network latency
    const latency = this._randomLatency();
    await this._delay(latency);

    let result;

    // Check if forced to fail or succeed
    if (this.forceFail.has(dependencyId)) {
      result = this._generateFailure(dependencyId);
    } else if (this.forceSuccess.has(dependencyId)) {
      result = this._generateSuccess(dependencyId, requestData);
    } else {
      // Random outcome based on failure rate
      const shouldFail = Math.random() < this.failureRate;
      result = shouldFail
        ? this._generateFailure(dependencyId)
        : this._generateSuccess(dependencyId, requestData);
    }

    result.latencyMs = Date.now() - startTime;
    result.dependencyId = dependencyId;
    result.timestamp = new Date().toISOString();

    this.callHistory.push(result);

    if (!result.success) {
      const error = new Error(result.error || `External dependency '${dependencyId}' failed`);
      error.response = result;
      throw error;
    }

    return result;
  }

  /**
   * Generate a successful response based on dependency type
   */
  _generateSuccess(dependencyId, requestData) {
    switch (dependencyId) {
      case 'credit-bureau-api':
        return {
          success: true,
          response: {
            verified: true,
            creditBureauScore: 680 + Math.floor(Math.random() * 120),
            delinquencies: Math.floor(Math.random() * 2),
            publicRecords: 0,
            inquiries: Math.floor(Math.random() * 5),
            reportId: `CBR-${Date.now()}`
          }
        };

      case 'fraud-detection-api':
        return {
          success: true,
          response: {
            fraudRisk: 'low',
            riskScore: Math.floor(Math.random() * 30),
            flags: [],
            verified: true,
            checkId: `FDC-${Date.now()}`
          }
        };

      case 'business-registry-api':
        return {
          success: true,
          response: {
            registered: true,
            registrationValid: true,
            businessType: 'LLC',
            registrationDate: '2015-03-15',
            status: 'active',
            lookupId: `BRL-${Date.now()}`
          }
        };

      default:
        return {
          success: true,
          response: { status: 'ok', message: 'Dependency check passed' }
        };
    }
  }

  /**
   * Generate a failure response
   */
  _generateFailure(dependencyId) {
    const failures = [
      { error: 'Connection timeout', code: 'ETIMEDOUT' },
      { error: 'Service unavailable', code: 'SERVICE_UNAVAILABLE' },
      { error: 'Rate limit exceeded', code: 'RATE_LIMITED' },
      { error: 'Internal server error', code: 'INTERNAL_ERROR' }
    ];

    const failure = failures[Math.floor(Math.random() * failures.length)];

    return {
      success: false,
      error: `${dependencyId}: ${failure.error}`,
      errorCode: failure.code,
      response: null
    };
  }

  /**
   * Force a dependency to always fail (for testing)
   */
  setForceFail(dependencyId, shouldFail = true) {
    if (shouldFail) {
      this.forceFail.add(dependencyId);
      this.forceSuccess.delete(dependencyId);
    } else {
      this.forceFail.delete(dependencyId);
    }
  }

  /**
   * Force a dependency to always succeed (for testing)
   */
  setForceSuccess(dependencyId, shouldSucceed = true) {
    if (shouldSucceed) {
      this.forceSuccess.add(dependencyId);
      this.forceFail.delete(dependencyId);
    } else {
      this.forceSuccess.delete(dependencyId);
    }
  }

  /**
   * Get call history for a dependency
   */
  getCallHistory(dependencyId = null) {
    if (dependencyId) {
      return this.callHistory.filter(c => c.dependencyId === dependencyId);
    }
    return [...this.callHistory];
  }

  /**
   * Clear call history and force modes
   */
  reset() {
    this.callHistory = [];
    this.forceFail.clear();
    this.forceSuccess.clear();
  }

  /**
   * Generate random latency within configured range
   */
  _randomLatency() {
    const { min, max } = this.latencyMs;
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  /**
   * Delay helper
   */
  _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = ExternalDependencySimulator;
