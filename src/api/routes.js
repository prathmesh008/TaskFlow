import express from 'express';
import { Queue } from '../engine/Queue.js';
import { activeQueues } from '../server.js'; 

export const router = express.Router();

router.post('/jobs', async (req, res) => {
  const { queueName, data, options } = req.body;
  if (!queueName || !data) {
    return res.status(400).json({ error: 'queueName and data are required' });
  }

  let queue = activeQueues.get(queueName);
  if (!queue) {
    queue = new Queue(queueName);
    activeQueues.set(queueName, queue);
  }

  try {
    const jobId = await queue.add(data, options);
    res.status(201).json({ jobId, message: 'Job enqueued successfully' });
  } catch (error) {
    console.error('Error enqueuing job:', error);
    res.status(500).json({ error: 'Failed to enqueue job' });
  }
});

router.get('/jobs/:queueName/:id', async (req, res) => {
  const { queueName, id } = req.params;
  
  let queue = activeQueues.get(queueName);
  if (!queue) {
    queue = new Queue(queueName);
    activeQueues.set(queueName, queue);
  }

  try {
    const job = await queue.getJob(id);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }
    res.json(job);
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve job' });
  }
});

router.get('/queues', async (req, res) => {
  try {
    const promises = Array.from(activeQueues.values()).map(q => q.getMetrics());
    const metrics = await Promise.all(promises);
    res.json({ queues: metrics });
  } catch (error) {
    res.status(500).json({ error: 'Failed to retrieve queues status' });
  }
});

// A test endpoint to simulate a slow and/or failing job easily without custom scripts
router.post('/test-enqueue', async (req, res) => {
  const queueName = 'demo-queue';
  let queue = activeQueues.get(queueName);
  if (!queue) {
    queue = new Queue(queueName);
    activeQueues.set(queueName, queue);
  }

  const { delay, shouldFail, priority } = req.body;
  
  try {
    const jobId = await queue.add({ task: 'demo', shouldFail }, { delay, priority });
    res.json({ jobId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});
