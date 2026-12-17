import env, { getActiveAiProvider } from './config/env.js';
import { createApp } from './app.js';

const app = createApp();

app.listen(env.PORT, () => {
  console.log(`InvoiceInsight AI API running at http://localhost:${env.PORT}`);
  console.log(`Active AI mode: ${getActiveAiProvider()}`);
});