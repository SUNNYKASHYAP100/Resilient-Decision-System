const setupApp = require('./app');

const PORT = process.env.PORT || 3000;

try {
  const { app, services } = setupApp();

  const server = app.listen(PORT, () => {
    services.logger.info(`Resilient Decision System API listening on port ${PORT}`);
    services.logger.info(`Dashboard accessible at http://localhost:${PORT}`);
  });

  // Graceful shutdown handling
  const shutdown = () => {
      services.logger.info('Shutting down server gracefully...');
      server.close(() => {
          services.logger.info('Server closed');
          process.exit(0);
      });
      // Force close
      setTimeout(() => {
          console.error("Could not close connections in time, forcefully shutting down");
          process.exit(1);
      }, 5000);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

} catch (error) {
  console.error("Failed to start server", error);
  process.exit(1);
}
