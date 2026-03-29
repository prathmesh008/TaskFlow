import { v4 as uuidv4 } from 'uuid';
import { getRedisClient } from './redis.js';

export class Queue {
  constructor(name) {
    this.name = name;
    this.client = getRedisClient();
    this.keys = {
      pending: `taskflow:queue:${name}:pending`,
      delayed: `taskflow:queue:${name}:delayed`,
      processing: `taskflow:queue:${name}:processing`,
      completed: `taskflow:queue:${name}:completed`,
      failed: `taskflow:queue:${name}:failed`,
    };
    this.jobPrefix = 'taskflow:job:';
  }

  async add(data, options = {}) {
    const id = uuidv4();
    const priority = options.priority || 0; // lower score executed first due to ZPOPMIN
    const delay = options.delay || 0;
    const maxAttempts = options.attempts || 3;
    const now = Date.now();

    const jobHashKey = `${this.jobPrefix}${id}`;

    const pipeline = this.client.pipeline();

    // Store Job Data
    pipeline.hset(jobHashKey, {
      id,
      data: JSON.stringify(data),
      status: delay > 0 ? 'delayed' : 'pending',
      priority,
      attempts: 0,
      maxAttempts,
      createdAt: now,
      queue: this.name,
    });

    if (delay > 0) {
      // Add to delayed queue using timestamp.
      pipeline.zadd(this.keys.delayed, now + delay, id);
    } else {
      // Add immediately to pending queue using priority.
      pipeline.zadd(this.keys.pending, priority, id);
    }

    await pipeline.exec();
    return id;
  }

  async getJob(id) {
    const jobData = await this.client.hgetall(`${this.jobPrefix}${id}`);
    if (!jobData || Object.keys(jobData).length === 0) return null;
    
    try {
      if (jobData.data) {
        jobData.data = JSON.parse(jobData.data);
      }
    } catch(e) {}
    
    ['priority', 'attempts', 'maxAttempts', 'createdAt', 'processedAt', 'failedAt'].forEach(field => {
      if (jobData[field]) jobData[field] = parseInt(jobData[field], 10);
    });

    return jobData;
  }

  async getMetrics() {
    // In our system, completed and failed are currently Sets (scard), but we can also use Lists or zset.
    // Wait, let's keep it simple: we will just use sets for completed/failed.
    // If we want sorted by time, ZSET would be better. Let's assume SET for simplicity.
    const [
      pending, 
      delayed, 
      processing, 
      completed, 
      failed
    ] = await Promise.all([
      this.client.zcard(this.keys.pending),
      this.client.zcard(this.keys.delayed),
      this.client.zcard(this.keys.processing),
      this.client.scard(this.keys.completed),
      this.client.scard(this.keys.failed),
    ]);

    return { 
      name: this.name,
      pending, 
      delayed, 
      processing, 
      completed, 
      failed 
    };
  }
}
