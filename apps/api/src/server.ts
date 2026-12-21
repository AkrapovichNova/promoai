import { loadConfig } from './config';
import { createDb } from './db/client';
import { createProvider } from './ai';
import { checkAiHealth } from './ai/health';
import { loadEnvFiles } from './env';
import { buildApp } from './app';

async function main() {
  const envFiles = loadEnvFiles();
  const config = loadConfig();
  const handle = await createDb(config);
  const ai = createProvider(config);
  const aiHealth = await checkAiHealth(config);
  const app = await buildApp({ config, db: handle.db, ai, aiHealth });

  app.log.info({ envFiles }, 'Environment files loaded');
  for (const [name, status] of Object.entries(aiHealth.providers)) {
    if (status.keyAccepted === true) {
      app.log.info({ provider: name, model: status.model }, 'AI provider key accepted');
    } else {
      app.log.warn({ provider: name, error: status.error }, 'AI provider is not ready');
    }
  }

  const shutdown = async () => {
    await app.close();
    await handle.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await app.listen({ port: config.PORT, host: config.HOST });
  app.log.info({ driver: handle.driver, ai: ai.name, aiReady: aiHealth.aiReady, envFiles }, 'PromoAI API started');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
