import Redis from 'ioredis';
import { luaScripts } from './lua-scripts.js';

let sharedConnection = null;

export function getRedisClient() {
  if (!sharedConnection) {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    sharedConnection = new Redis(redisUrl, {
      maxRetriesPerRequest: null, // Critical setting for queue workers using blocking loops
    });

    for (const [name, scriptConfig] of Object.entries(luaScripts)) {
      sharedConnection.defineCommand(name, scriptConfig);
    }
    
    sharedConnection.on('error', (err) => {
      console.error('TaskFlow Redis Client Error:', err);
    });
  }
  return sharedConnection;
}

export function createRedisClient() {
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: null,
  });

  for (const [name, scriptConfig] of Object.entries(luaScripts)) {
    client.defineCommand(name, scriptConfig);
  }
  return client;
}
