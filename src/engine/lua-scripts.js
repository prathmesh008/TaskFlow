export const luaScripts = {
  // Move jobs from delayed zset to pending zset when their time has come
  // KEYS[1]: delayed key
  // KEYS[2]: pending key
  // KEYS[3]: hash prefix (taskflow:job:)
  // ARGV[1]: current timestamp
  promoteDelayed: {
    numberOfKeys: 3,
    lua: `
local delayedKey = KEYS[1]
local pendingKey = KEYS[2]
local jobPrefix = KEYS[3]
local now = tonumber(ARGV[1])

local jobs = redis.call('ZRANGEBYSCORE', delayedKey, '-inf', now)
if #jobs > 0 then
  for i, jobId in ipairs(jobs) do
    local priority = redis.call('HGET', jobPrefix .. jobId, 'priority')
    if not priority then priority = 0 end
    redis.call('ZADD', pendingKey, priority, jobId)
    redis.call('ZREM', delayedKey, jobId)
  end
end
return #jobs
    `
  },

  // Atomically dequeue a job from pending and add to processing
  // KEYS[1]: pending key
  // KEYS[2]: processing key
  // KEYS[3]: hash prefix (taskflow:job:)
  // ARGV[1]: current timestamp
  // ARGV[2]: processing timeout ms
  dequeueJob: {
    numberOfKeys: 3,
    lua: `
local pendingKey = KEYS[1]
local processingKey = KEYS[2]
local jobPrefix = KEYS[3]
local now = tonumber(ARGV[1])
local timeout = tonumber(ARGV[2])

local job = redis.call('ZPOPMIN', pendingKey)
if #job > 0 then
  local jobId = job[1]
  redis.call('ZADD', processingKey, now + timeout, jobId)
  redis.call('HSET', jobPrefix .. jobId, 'status', 'processing', 'processedAt', now)
  return jobId
end
return nil
    `
  },

  // Recover stalled jobs (active for too long)
  // KEYS[1]: processing key
  // KEYS[2]: pending key
  // KEYS[3]: hash prefix
  // ARGV[1]: current timestamp
  recoverStalled: {
    numberOfKeys: 3,
    lua: `
local processingKey = KEYS[1]
local pendingKey = KEYS[2]
local jobPrefix = KEYS[3]
local now = tonumber(ARGV[1])

local jobs = redis.call('ZRANGEBYSCORE', processingKey, '-inf', now)
if #jobs > 0 then
  for i, jobId in ipairs(jobs) do
    local priority = redis.call('HGET', jobPrefix .. jobId, 'priority')
    if not priority then priority = 0 end
    redis.call('ZADD', pendingKey, priority, jobId)
    redis.call('ZREM', processingKey, jobId)
    redis.call('HSET', jobPrefix .. jobId, 'status', 'pending', 'attempts', redis.call('HGET', jobPrefix .. jobId, 'attempts') + 1)
  end
end
return #jobs
    `
  }
};
