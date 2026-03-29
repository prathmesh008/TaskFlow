import { createRedisClient } from './redis.js';

export class Worker {
  constructor(name, processor, options = {}) {
    this.name = name;
    this.processor = processor;
    this.concurrency = options.concurrency || 1;
    this.pollInterval = options.pollInterval || 1000;
    
    // We create a dedicated redis client for the worker so it doesn't interfere
    this.client = createRedisClient();
    
    this.keys = {
      pending: `taskflow:queue:${name}:pending`,
      delayed: `taskflow:queue:${name}:delayed`,
      processing: `taskflow:queue:${name}:processing`,
      completed: `taskflow:queue:${name}:completed`,
      failed: `taskflow:queue:${name}:failed`,
      dlq: `taskflow:dlq`
    };
    this.jobPrefix = 'taskflow:job:';
    
    this.activeJobs = new Set();
    this.running = false;
  }

  async start() {
    this.running = true;
    this.poll();
    this.sweeper();
    console.log(`[Worker:${this.name}] Started with concurrency ${this.concurrency}`);
  }

  async stop() {
    this.running = false;
    // wait for active jobs to finish
    while(this.activeJobs.size > 0) {
      await new Promise(r => setTimeout(r, 100));
    }
    await this.client.quit();
  }

  async poll() {
    while (this.running) {
      if (this.activeJobs.size >= this.concurrency) {
        await new Promise(r => setTimeout(r, 100));
        continue;
      }

      const now = Date.now();

      try {
        // 1. Promote delayed jobs first
        await this.client.promoteDelayed(
          this.keys.delayed,
          this.keys.pending,
          this.jobPrefix,
          now
        );

        // 2. Try to dequeue a job
        const jobId = await this.client.dequeueJob(
          this.keys.pending,
          this.keys.processing,
          this.jobPrefix,
          now,
          30000 // 30 second timeout for stalling
        );

        if (jobId) {
          const jobPromise = this.processJob(jobId);
          this.activeJobs.add(jobPromise);
          jobPromise.finally(() => this.activeJobs.delete(jobPromise));
        } else {
          // No job found, wait a bit
          await new Promise(r => setTimeout(r, this.pollInterval));
        }
      } catch (err) {
        console.error(`[Worker:${this.name}] Polling error:`, err);
        await new Promise(r => setTimeout(r, 1000));
      }
    }
  }

  async processJob(jobId) {
    const jobHashKey = `${this.jobPrefix}${jobId}`;
    let jobData;
    
    try {
      const rawJob = await this.client.hgetall(jobHashKey);
      if (!rawJob || Object.keys(rawJob).length === 0) {
         // Job hash doesn't exist anymore, cleanup
         await this.client.zrem(this.keys.processing, jobId);
         return;
      }

      jobData = {
        id: jobId,
        ...rawJob,
        data: JSON.parse(rawJob.data),
        attempts: parseInt(rawJob.attempts, 10),
        maxAttempts: parseInt(rawJob.maxAttempts, 10)
      };

      // Ensure atLeastOnce by refreshing the processing heartbeat
      const heartbeatInterval = setInterval(() => {
         this.client.zadd(this.keys.processing, Date.now() + 30000, jobId).catch(() => {});
      }, 10000);

      try {
        // Execute the user provided processor
        await this.processor(jobData);
        
        // Success
        clearInterval(heartbeatInterval);
        const pipeline = this.client.pipeline();
        pipeline.zrem(this.keys.processing, jobId);
        pipeline.sadd(this.keys.completed, jobId);
        pipeline.hset(jobHashKey, 'status', 'completed', 'processedAt', Date.now());
        await pipeline.exec();

      } catch (processorError) {
        // Failure
        clearInterval(heartbeatInterval);
        await this.handleJobFailure(jobId, jobData, processorError.message);
      }

    } catch (unexpectedError) {
       console.error(`[Worker:${this.name}] Unexpected error processing ${jobId}:`, unexpectedError);
    }
  }

  async handleJobFailure(jobId, jobData, errorMessage) {
    const jobHashKey = `${this.jobPrefix}${jobId}`;
    const pipeline = this.client.pipeline();
    const nextAttempt = jobData.attempts + 1;
    
    pipeline.zrem(this.keys.processing, jobId);
    pipeline.hset(jobHashKey, {
       attempts: nextAttempt,
       error: errorMessage,
       failedAt: Date.now()
    });

    if (nextAttempt < jobData.maxAttempts) {
      // Exponential backoff: 2x backoff (1s -> 2s -> 4s) starting after first failure
      const delay = Math.pow(2, nextAttempt - 1) * 1000;
      pipeline.zadd(this.keys.delayed, Date.now() + delay, jobId);
      pipeline.hset(jobHashKey, 'status', 'delayed');
      console.log(`[Worker:${this.name}] Job ${jobId} failed, scheduling retry ${nextAttempt}/${jobData.maxAttempts} in ${delay}ms`);
    } else {
      // Send to Dead Letter Queue (DLQ)
      pipeline.sadd(this.keys.dlq, jobId);
      pipeline.sadd(this.keys.failed, jobId); // also add to failed for queue stats
      pipeline.hset(jobHashKey, 'status', 'failed');
      console.log(`[Worker:${this.name}] Job ${jobId} failed permanently, moved to DLQ`);
    }

    await pipeline.exec();
  }

  async sweeper() {
    // Periodically recover stalled jobs
    while (this.running) {
       try {
         await this.client.recoverStalled(
           this.keys.processing,
           this.keys.pending,
           this.jobPrefix,
           Date.now()
         );
       } catch(e) {}
       await new Promise(r => setTimeout(r, 60000)); // check every minute
    }
  }
}
