import http from 'k6/http';
import { check, sleep } from 'k6';

// Test configuration
export const options = {
  stages: [
    { duration: '5s', target: 50 },  // Ramp-up to 50 concurrent VUs over 5s
    { duration: '20s', target: 50 }, // Stay at 50 VUs for 20s
    { duration: '5s', target: 0 },   // Ramp-down to 0
  ],
};

export default function () {
  const url = 'http://localhost:3000/api/test-enqueue';
  
  const payload = JSON.stringify({
    priority: Math.floor(Math.random() * 10),
    delay: 0,
    shouldFail: false,
    duration: 10 // fast simulated job processing duration
  });

  const params = {
    headers: {
      'Content-Type': 'application/json',
    },
  };

  const res = http.post(url, payload, params);

  check(res, {
    'status is 200': (r) => r.status === 200,
    'job created': (r) => JSON.parse(r.body).jobId !== undefined,
  });

  // Short pause to avoid overwhelming local network connections
  sleep(0.01);
}
