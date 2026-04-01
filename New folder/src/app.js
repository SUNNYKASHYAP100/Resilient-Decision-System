const express = require('express');
const path = require('path');
const winston = require('winston');

const RulesEngine = require('./engine/RulesEngine');
const WorkflowExecutor = require('./engine/WorkflowExecutor');
const StateManager = require('./engine/StateManager');
const AuditLogger = require('./engine/AuditLogger');

const IdempotencyManager = require('./infrastructure/IdempotencyManager');
const RetryHandler = require('./infrastructure/RetryHandler');
const ExternalDependencySimulator = require('./infrastructure/ExternalDependencySimulator');

const { createRouter } = require('./api/routes');
const { idempotencyMiddleware, requestLogger, errorHandler } = require('./api/middleware');

function setupApp(config = {}) {
  const app = express();
  
  // Base logger
  const logger = winston.createLogger({
    level: 'info',
    format: winston.format.combine(
        winston.format.timestamp(),
        winston.format.printf(info => `[${info.timestamp}] ${info.level.toUpperCase()}: ${info.message}`)
    ),
    transports: [
        new winston.transports.Console()
    ]
  });

  // Services
  const auditLogger = new AuditLogger();
  
  const rulesEngine = new RulesEngine(
      config.rulesDir || path.join(__dirname, '../config/rules')
  );
  
  const stateManager = new StateManager({
      persistPath: config.stateFile || path.join(__dirname, '../../data/state.json'),
      auditLogger
  });
  
  const externalDeps = new ExternalDependencySimulator();
  const retryHandler = new RetryHandler();
  
  const idempotencyManager = new IdempotencyManager();
  
  const workflowExecutor = new WorkflowExecutor({
      configDir: config.workflowsDir || path.join(__dirname, '../config/workflows'),
      rulesEngine,
      stateManager,
      auditLogger,
      externalDeps,
      retryHandler
  });

  // Middleware
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '../public'))); // serve dashboard UI
  app.use(requestLogger(logger));
  
  // Base API routes
  const apiRouter = createRouter({
      workflowExecutor,
      stateManager,
      auditLogger,
      rulesEngine
  });

  app.use('/api', idempotencyMiddleware(idempotencyManager), apiRouter);
  
  // Healthcheck
  app.get('/health', (req, res) => res.json({ status: 'up' }));

  // Global error handler
  app.use(errorHandler(logger));

  return {
      app,
      services: {
          workflowExecutor,
          stateManager,
          auditLogger,
          rulesEngine,
          externalDeps,
          idempotencyManager,
          retryHandler,
          logger
      }
  };
}

module.exports = setupApp;
