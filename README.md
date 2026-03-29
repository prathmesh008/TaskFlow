# TaskFlow

TaskFlow is a high-performance, distributed task queue engine built in Node.js, designed for reliability and scale.  
It natively supports delayed jobs, priority scheduling, and exponential backoff using Redis as a lock-free data store.

## Architecture

TaskFlow uses Redis Sorted Sets and Hashes to maintain queue states implicitly without execution race conditions.

```text
[ Producers ] --- POST /api/jobs ---> ( Express Server )
                                            |
      +-------------------------------------+-------------------------------------+
      |                                   REDIS                                   |
      |                                                                           |
      |   taskflow:job:{id} (Hash)       - Job payload, status, and metadata      |
      |   taskflow:queue:pending (ZSet)  - Priority jobs ready to run (Score)     |
      |   taskflow:queue:delayed (ZSet)  - Future execution (Timestamp Score)     |
      |   taskflow:queue:processing      - Active jobs (Heartbeat Score)          |
      |   taskflow:dlq (Set)             - Dead Letter Queue for terminal fails   |
      +---------------------------------------------------------------------------+
                                            |
       +------------------------------------+-----------------------------------+
       |                             [ WORKERS ]                                |
       |                                                                        |
       |   1. promoteDelayed  (Lua): checks timestamps & moves to pending       |
       |   2. dequeueJob      (Lua): atomically pops (O(1)) & pushes processing |
       |   3. processJob      (JS) : executes user code asynchronously          |
       |   4. Sweeper         (JS) : rescues crashed jobs from processing bucket|
       +------------------------------------------------------------------------+
```

## How It Mirrors BullMQ & Celery Internals

TaskFlow avoids traditional locking bottlenecks by replicating the architecture of enterprise queues:
1. **Atomicity via Lua:** Standard Redis operations like `ZPOPMIN` and `ZADD` aren't strictly transaction-safe when combined. Like BullMQ, TaskFlow embeds Lua scripts into `ioredis` to execute multi-step mutations (e.g., popping from `pending` and transferring immediately to `processing`) within a single network round-trip.
2. **Lock-Free State Machine:** Mimicking Celery's broker model, jobs transition across sets strictly based on timestamp/priority scores. Active jobs receive recurring heartbeats updating their score in the `processing` Set—if a worker crashes abruptly, the Sweeper detects the stale timestamp and safely re-queues them, establishing a true *at-least-once* delivery guarantee.

## Actual Load Benchmark (K6)

A sustained 30-second benchmark was run ramping up to 50 Virtual Users (VUs) constantly bombarding the queue via the Express APIs `POST` route.

| Metric | Result |
|--------|--------|
| **Total Jobs Enqueued** | 100,539 jobs |
| **Throughput (Rate)** | 3,350 ops/sec |
| **Request Latency (Avg)** | 2.09 ms |
| **Request Latency (p95)** | 3.44 ms |
| **Dropped / Failed Ops** | 0.00% (0 errors) |

## How to run locally with Docker

You can easily spin up the architecture in total isolation using the provided docker configuration:

```bash
# 1. Start up the backend Redis cluster via docker compose
docker compose up -d

# 2. Boot the Node.js API and Worker polling processes
npm install
npm run dev
```

*(Optional)* To view the real-time React dashboard over WebSockets:
```bash
cd dashboard
npm install
npm run dev
```
