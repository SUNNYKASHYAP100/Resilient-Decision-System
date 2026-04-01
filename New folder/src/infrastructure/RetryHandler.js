const EventEmitter = require('events');

/**
 * RetryHandler - Handles retries with exponential backoff and circuit breaker.
 */
class RetryHandler extends EventEmitter {
  constructor(options = {}) {
    super();
    this.defaultMaxRetries = options.defaultMaxRetries || 3;
    this.defaultBackoffMs = options.defaultBackoffMs || 1000;
    this.defaultBackoffMultiplier = options.defaultBackoffMultiplier || 2;
    
    // Circuit Breaker state
    this.circuitState = 'CLOSED'; // CLOSED, OPEN, HALF_OPEN
    this.failureCount = 0;
    this.failureThreshold = options.failureThreshold || 5; // failures before opening circuit
    this.resetTimeoutMs = options.resetTimeoutMs || 30000; // time before HALF_OPEN
    this.lastFailureTime = null;
  }

  /**
   * Execute a function with retry logic and circuit breaker protection
   */
  async execute(operationName, operationFn, policy = {}) {
    this._checkCircuitBreaker();

    if (this.circuitState === 'OPEN') {
      throw new Error(`Circuit breaker is OPEN for operation '${operationName}'. Fast-failing.`);
    }

    const maxRetries = policy.maxRetries ?? this.defaultMaxRetries;
    const backoffMs = policy.backoffMs ?? this.defaultBackoffMs;
    const backoffMultiplier = policy.backoffMultiplier ?? this.defaultBackoffMultiplier;

    let attempt = 0;
    let currentBackoff = backoffMs;

    while (attempt <= maxRetries) {
      try {
        const result = await operationFn(attempt);
        this._recordSuccess();
        return result;
      } catch (error) {
        attempt++;
        this.emit('failure', { operationName, attempt, error });

        if (attempt > maxRetries) {
          this._recordFailure();
          throw error;
        }

        this.emit('retry', { operationName, attempt, maxRetries, waitMs: currentBackoff, error: error.message });
        await this._delay(currentBackoff);
        currentBackoff *= backoffMultiplier;
      }
    }
  }

  /**
   * Check and update circuit breaker state
   */
  _checkCircuitBreaker() {
    if (this.circuitState === 'OPEN') {
      const now = Date.now();
      if (now - this.lastFailureTime > this.resetTimeoutMs) {
        this.circuitState = 'HALF_OPEN';
        this.emit('circuit-state-changed', this.circuitState);
      }
    }
  }

  /**
   * Record a successful operation
   */
  _recordSuccess() {
    if (this.circuitState === 'HALF_OPEN') {
      this.circuitState = 'CLOSED';
      this.failureCount = 0;
      this.emit('circuit-state-changed', this.circuitState);
    } else if (this.circuitState === 'CLOSED') {
      this.failureCount = 0; // reset on success
    }
  }

  /**
   * Record a failed operation (after all retries exhausted)
   */
  _recordFailure() {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.circuitState === 'CLOSED' && this.failureCount >= this.failureThreshold) {
      this.circuitState = 'OPEN';
      this.emit('circuit-state-changed', this.circuitState);
    } else if (this.circuitState === 'HALF_OPEN') {
      this.circuitState = 'OPEN';
      this.emit('circuit-state-changed', this.circuitState);
    }
  }

  /**
   * Get current circuit breaker state
   */
  getCircuitState() {
    this._checkCircuitBreaker();
    return {
      state: this.circuitState,
      failureCount: this.failureCount,
      lastFailureTime: this.lastFailureTime
    };
  }

  /**
   * Reset circuit breaker (for testing)
   */
  reset() {
    this.circuitState = 'CLOSED';
    this.failureCount = 0;
    this.lastFailureTime = null;
  }

  /**
   * Delay helper
   */
  _delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

module.exports = RetryHandler;
