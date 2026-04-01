/**
 * IdempotencyManager - Prevents duplicate processing of the same request.
 * 
 * Features:
 *  - Stores idempotency keys with TTL
 *  - Caches responses for repeated identical keys
 */
class IdempotencyManager {
  constructor(options = {}) {
    this.store = new Map(); // key -> { response, expiresAt }
    this.defaultTtlMs = options.defaultTtlMs || 24 * 60 * 60 * 1000; // 24 hours
  }

  /**
   * Check if a key exists and returns cached response
   */
  get(key) {
    if (!key) return null;

    this._cleanup(); // Lazy cleanup

    const record = this.store.get(key);
    if (!record) return null;

    if (Date.now() > record.expiresAt) {
      this.store.delete(key);
      return null;
    }

    return record.response;
  }

  /**
   * Store a response for a key
   */
  set(key, response, ttlMs = this.defaultTtlMs) {
    if (!key) return;

    this.store.set(key, {
      response,
      expiresAt: Date.now() + ttlMs
    });
  }

  /**
   * Clean up expired keys
   */
  _cleanup() {
    const now = Date.now();
    for (const [key, record] of this.store.entries()) {
      if (now > record.expiresAt) {
        this.store.delete(key);
      }
    }
  }

  /**
   * Clear all records (for testing)
   */
  clear() {
    this.store.clear();
  }
}

module.exports = IdempotencyManager;
