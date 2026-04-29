import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { setupWebSocket } from './api/monitor.js';
import { router as apiRoutes } from './api/routes.js';
import { getRedisClient } from './engine/redis.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import { Queue } from './engine/Queue.js';
import { Worker } from './engine/Worker.js';

const app = express();
app.use(cors());
app.use(express.json());

// Global queue registry
export const activeQueues = new Map();

// Helper to get DLQ metrics
export async function getDlqMetrics() {
  const client = getRedisClient();
  return await client.scard('taskflow:dlq');
}

// Setup API routes
app.use('/api', apiRoutes);

// Serve Static Frontend Dashboard
app.use(express.static(path.join(__dirname, '../dashboard/dist')));
app.get('(.*)', (req, res, next) => {
  // Pass to Express error handler if it's an API route avoiding the HTML fallback
  if (req.url.startsWith('/api')) { return next(); }
  res.sendFile(path.join(__dirname, '../dashboard/dist/index.html'));
});

// Setup an initial demo queue and worker if in DEV mode or by default
const demoQueueName = process.env.DEFAULT_QUEUE || 'demo-queue';
const demoQueue = new Queue(demoQueueName);
activeQueues.set(demoQueueName, demoQueue);

// A simple processor function for the demo queue
const demoProcessor = async (job) => {
  console.log(`[Processor] Start job ${job.id} (Attempt ${job.attempts + 1}/${job.maxAttempts})`);
  
  if (job.data && job.data.shouldFail) {
      throw new Error('Intentional failure simulated');
  }
  
  // Simulate some work based on job data or default to 2s
  const duration = (job.data && job.data.duration) ? job.data.duration : 2000;
  await new Promise(r => setTimeout(r, duration));
  
  console.log(`[Processor] Completed job ${job.id}`);
};

const workers = [];

const startWorkers = async () => {
    // Read optional concurrency from env or default to 3
    const concurrency = parseInt(process.env.WORKER_CONCURRENCY || '3', 10);
    const worker = new Worker(demoQueueName, demoProcessor, { concurrency });
    await worker.start();
    workers.push(worker);
};

// Graceful Shutdown
const shutdown = async () => {
  console.log('\nShutting down TaskFlow Engine gracefully...');
  for (const worker of workers) {
    await worker.stop();
  }
  await getRedisClient().quit();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

const port = process.env.PORT || 3000;

startWorkers().then(() => {
  const server = app.listen(port, () => {
    console.log(`TaskFlow Core API & Admin UI listening on port ${port}`);
  });
  
  setupWebSocket(server);
});
