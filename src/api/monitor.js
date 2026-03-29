import { WebSocketServer } from 'ws';
import { activeQueues, getDlqMetrics } from '../server.js';

export function setupWebSocket(server) {
  const wss = new WebSocketServer({ server });

  setInterval(async () => {
    if (wss.clients.size === 0) return;

    try {
      const promises = Array.from(activeQueues.values()).map(q => q.getMetrics());
      const allQueues = await Promise.all(promises);
      const dlqCount = await getDlqMetrics();
      
      const payload = JSON.stringify({
         type: 'metrics',
         queues: allQueues,
         dlq: dlqCount
      });

      wss.clients.forEach(client => {
        if (client.readyState === 1 /* WebSocket.OPEN */) {
          client.send(payload);
        }
      });
    } catch (e) {
      console.error('WebSocket broadcasting error:', e);
    }
  }, 1000); // 1s updates for real-time reporting
}
