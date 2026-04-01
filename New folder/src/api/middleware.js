/**
 * Idempotency middleware
 */
function idempotencyMiddleware(idempotencyManager) {
  return (req, res, next) => {
     if (req.method !== 'POST') return next();

     const key = req.headers['idempotency-key'] || req.headers['x-idempotency-key'];
     if (!key) {
        req.idempotencyKey = null;
        return next();
     }

     const cachedResponse = idempotencyManager.get(key);
     if (cachedResponse) {
         return res.status(cachedResponse.status || 200).json(cachedResponse.body);
     }

     // Inject manager and key into request for route handler to store result
     req.idempotencyManager = idempotencyManager;
     req.idempotencyKey = key;
     next();
  };
}

/**
 * Request logger middleware
 */
function requestLogger(logger) {
   return (req, res, next) => {
      const start = Date.now();
      
      res.on('finish', () => {
         const ms = Date.now() - start;
         logger.info(`${req.method} ${req.originalUrl} - ${res.statusCode} [${ms}ms]`);
      });
      
      next();
   };
}

/**
 * Error handler middleware
 */
function errorHandler(logger) {
   return (err, req, res, next) => {
      logger.error(`API Error: ${err.message}`, { stack: err.stack, url: req.originalUrl });

      const status = errorToStatusCode(err);
      
      res.status(status).json({
          error: {
              message: err.message,
              code: err.code || 'INTERNAL_ERROR'
          }
      });
   };
}

function errorToStatusCode(error) {
    if (error.message.includes('not found')) return 404;
    if (error.message.includes('Validation') || error.message.includes('schema')) return 400;
    if (error.message.includes('Circuit breaker is OPEN')) return 503;
    return 500;
}

module.exports = {
   idempotencyMiddleware,
   requestLogger,
   errorHandler
};
