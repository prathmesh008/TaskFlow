import React, { useState, useEffect } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { Activity, Clock, CheckCircle2, AlertTriangle, Play, Pause, Server, Zap } from 'lucide-react';
import './index.css';

function App() {
  const [metrics, setMetrics] = useState({ queues: [], dlq: 0 });
  const [history, setHistory] = useState([]);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let ws;
    let reconnectTimer;

    const connect = () => {
      // Connect to the host running the express server
      const wsUrl = process.env.NODE_ENV === 'production' 
        ? `wss://${window.location.host}` 
        : 'ws://localhost:3000';
        
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        setConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === 'metrics') {
            setMetrics({ queues: data.queues, dlq: data.dlq });
            
            // Calculate totals for charting
            const totalPending = data.queues.reduce((acc, q) => acc + q.pending, 0);
            const totalProcessing = data.queues.reduce((acc, q) => acc + q.processing, 0);
            
            setHistory(prev => {
              const now = new Date();
              const newRecord = {
                time: `${now.getHours()}:${now.getMinutes()}:${now.getSeconds()}`,
                pending: totalPending,
                processing: totalProcessing
              };
              const newHistory = [...prev, newRecord];
              if (newHistory.length > 30) newHistory.shift(); // Keep last 30 data points
              return newHistory;
            });
          }
        } catch(e) {}
      };

      ws.onclose = () => {
        setConnected(false);
        // Try to reconnect
        reconnectTimer = setTimeout(connect, 2000);
      };
    };

    connect();

    return () => {
      clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, []);

  const totalPending = metrics.queues.reduce((acc, q) => acc + q.pending, 0);
  const totalProcessing = metrics.queues.reduce((acc, q) => acc + q.processing, 0);
  const totalCompleted = metrics.queues.reduce((acc, q) => acc + q.completed, 0);

  const testEnqueue = async (shouldFail = false) => {
    try {
      await fetch('http://localhost:3000/api/test-enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shouldFail,
          priority: Math.floor(Math.random() * 10),
          delay: Math.random() > 0.8 ? 5000 : 0 // 20% chance of 5s delay
        })
      });
    } catch(e) {
      console.error(e);
    }
  };

  return (
    <div className="dashboard-container">
      <header className="header">
        <h1 className="header-title">
          <Zap size={28} />
          TaskFlow Engine
        </h1>
        <div className="status-indicator">
          {connected ? 'Live Data Sync' : 'Reconnecting...'}
          <span className={`pulse ${connected ? '' : 'offline'}`}></span>
        </div>
      </header>

      <div className="controls">
         <button className="btn" onClick={() => testEnqueue(false)}>Simulate Success Job</button>
         <button className="btn" style={{background: 'var(--danger)'}} onClick={() => testEnqueue(true)}>Simulate Failing Job</button>
      </div>

      <div className="grid">
        <StatCard title="Active Processing" value={totalProcessing} icon={<Activity />} color="var(--accent)" />
        <StatCard title="Total Pending" value={totalPending} icon={<Clock />} color="var(--warning)" />
        <StatCard title="Total Completed" value={totalCompleted} icon={<CheckCircle2 />} color="var(--success)" />
        <StatCard title="Dead Letters (DLQ)" value={metrics.dlq} icon={<AlertTriangle />} color="var(--danger)" />
      </div>

      <div className="card">
        <h3 className="stat-header" style={{marginBottom: '1rem'}}>
          <Activity size={18} /> Waitlist Depth (Real-time)
        </h3>
        <div className="chart-container">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history}>
              <defs>
                <linearGradient id="colorPending" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--warning)" stopOpacity={0.3}/>
                  <stop offset="95%" stopColor="var(--warning)" stopOpacity={0}/>
                </linearGradient>
              </defs>
              <XAxis dataKey="time" stroke="var(--text-secondary)" fontSize={12} tickMargin={10} />
              <YAxis stroke="var(--text-secondary)" fontSize={12} tickFormatter={(val) => Math.floor(val)} />
              <Tooltip 
                contentStyle={{ backgroundColor: 'var(--bg-color)', border: '1px solid var(--border)', borderRadius: '8px' }}
                itemStyle={{ color: 'var(--text-primary)' }}
              />
              <Area type="monotone" dataKey="pending" stroke="var(--warning)" fillOpacity={1} fill="url(#colorPending)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <h3 className="stat-header">
           <Server size={18} /> Active Queues
        </h3>
        <div className="queue-table-container">
          <table>
            <thead>
              <tr>
                <th>Queue Topic</th>
                <th>Pending</th>
                <th>Delayed</th>
                <th>Processing</th>
                <th>Completed</th>
                <th>Failed</th>
              </tr>
            </thead>
            <tbody>
              {metrics.queues.map(q => (
                <tr key={q.name}>
                  <td><strong>{q.name}</strong></td>
                  <td><span className="badge badge-yellow">{q.pending}</span></td>
                  <td><span className="badge badge-blue">{q.delayed}</span></td>
                  <td><span className="badge" style={{background: 'rgba(94, 106, 210, 0.25)', color: '#b5bcff'}}>{q.processing}</span></td>
                  <td><span className="badge badge-green">{q.completed}</span></td>
                  <td><span className="badge badge-red">{q.failed}</span></td>
                </tr>
              ))}
              {metrics.queues.length === 0 && (
                <tr>
                  <td colSpan="6" style={{textAlign: 'center', color: 'var(--text-secondary)'}}>No queues active</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, icon, color }) {
  return (
    <div className="card">
      <div className="stat-header">
         <span style={{color}}>{icon}</span>
         {title}
      </div>
      <div className="stat-value">{value.toLocaleString()}</div>
    </div>
  );
}

export default App;
