#!/usr/bin/env node

/**
 * Linky Power Profiling Server
 *
 * Connects to a Linky energy meter via serial port (TIC interface),
 * parses the data, and serves it via HTTP for visualization.
 *
 * Environment variables:
 *   LINKY_PORT=/dev/cu.usbserial-DN04S0CR (default)
 *   PORT=2123 (default: 2123)
 */

const http = require('http');
const url = require('url');
const fs = require('fs');
const path = require('path');
const { SerialPort } = require('serialport');
const { WebSocketServer } = require('ws');
const TICParser = require('./tic-parser.js');

const PORT = process.env.PORT || 2123;
const LINKY_PORT = process.env.LINKY_PORT || '/dev/cu.usbserial-DN04S0CR';

// Global state
let samples = [];
let sampleTimes = [];
let currentData = [];
let baseIndexData = [];
let startTime = null;
let deviceInfo = {
  adco: null,
  isousc: null,
  optarif: null
};

let serialPort = null;
let ticParser = null;
let isConnected = false;
let debugClients = new Set();

function sendJSON(res, obj) {
  const json = JSON.stringify(obj);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(json),
    'Access-Control-Allow-Origin': '*'
  });
  res.end(json);
}

function sendError(res, message) {
  console.error(message);
  res.writeHead(400, {
    'Content-Type': 'text/plain',
    'Access-Control-Allow-Origin': '*'
  });
  res.end(message);
}

/**
 * Start serial port connection to Linky meter
 */
async function startSerialConnection() {
  console.log(`Opening serial port: ${LINKY_PORT}`);

  try {
    // Open serial port with TIC historic mode settings
    serialPort = new SerialPort({
      path: LINKY_PORT,
      baudRate: 1200,
      dataBits: 7,
      parity: 'even',
      stopBits: 1,
      autoOpen: false
    });

    ticParser = new TICParser();

    // Listen for debug events
    ticParser.on('debug', (event) => {
      const now = Date.now();
      const timeMs = now - startTime;

      let debugEvent;
      // For events with start/end times, calculate relative times
      if (event.data && event.data.startTime !== undefined) {
        const startTimeMs = event.data.startTime - startTime;
        const endTimeMs = event.data.endTime ? event.data.endTime - startTime : null;

        debugEvent = {
          type: event.type,
          timeMs: timeMs,
          startTimeMs: startTimeMs,
          endTimeMs: endTimeMs,
          data: event.data
        };
      } else {
        debugEvent = {
          type: event.type,
          timeMs: timeMs,
          data: event.data || null
        };
      }

      // Send to all connected WebSocket clients
      const message = JSON.stringify(debugEvent);
      for (const client of debugClients) {
        if (client.readyState === 1) { // WebSocket.OPEN
          client.send(message);
        }
      }
    });

    // Listen for parsed frames
    ticParser.on('frame', (frame) => {
      const timeMs = Date.now() - startTime;

      // Store device info from first frame
      if (!deviceInfo.adco && frame.adco) {
        deviceInfo.adco = frame.adco;
        deviceInfo.isousc = frame.isousc;
        deviceInfo.optarif = frame.optarif;
        console.log('Device info:', deviceInfo);
      }

      // Store the sample (PAPP = apparent power in VA)
      if (frame.papp !== null) {
        samples.push(frame.papp);
        sampleTimes.push(timeMs);
        currentData.push(frame.iinst !== null ? frame.iinst : null);
        baseIndexData.push(frame.base !== null ? frame.base : null);

        // Log every 50 samples
        if (samples.length % 50 === 0) {
          const deltaT = samples.length > 1 ? (timeMs - sampleTimes[sampleTimes.length - 2]).toFixed(1) : 'N/A';
          console.log(`Samples: ${samples.length}, Latest: ${frame.papp} VA, Current: ${frame.iinst} A, Δt: ${deltaT}ms`);
        }
      }
    });

    // Open the serial port
    await new Promise((resolve, reject) => {
      serialPort.open((err) => {
        if (err) reject(err);
        else resolve();
      });
    });

    console.log('✓ Serial port opened');
    startTime = Date.now();
    isConnected = true;

    // Parse data as it arrives
    serialPort.on('data', (data) => {
      // Emit debug event for raw data received
      if (ticParser.debugEnabled) {
        const timeMs = Date.now() - startTime;
        const hexData = Array.from(data).map(b => b.toString(16).padStart(2, '0')).join(' ');

        // Convert to human-readable format
        const readable = Array.from(data).map(b => {
          if (b === 0x02) return '\\x02(STX)';
          if (b === 0x03) return '\\x03(ETX)';
          if (b === 0x0A) return '\\n';
          if (b === 0x0D) return '\\r';
          if (b === 0x20) return ' ';
          if (b >= 0x21 && b <= 0x7E) return String.fromCharCode(b);
          return `\\x${b.toString(16).padStart(2, '0')}`;
        }).join('');

        const debugEvent = {
          type: 'data-received',
          timeMs: timeMs,
          data: {
            bytes: data.length,
            hex: hexData,
            readable: `"${readable}"`
          }
        };

        // Send to all connected WebSocket clients
        const message = JSON.stringify(debugEvent);
        for (const client of debugClients) {
          if (client.readyState === 1) { // WebSocket.OPEN
            client.send(message);
          }
        }
      }
      ticParser.parse(data.toString('ascii'));
    });

    serialPort.on('error', (err) => {
      console.error('Serial port error:', err.message);
      isConnected = false;
    });

    serialPort.on('close', () => {
      console.log('Serial port closed');
      isConnected = false;

      // Attempt to reconnect after a delay
      setTimeout(() => {
        console.log('Attempting to reconnect...');
        startSerialConnection().catch(err => {
          console.error('Reconnection failed:', err.message);
        });
      }, 5000);
    });

  } catch (error) {
    console.error('Failed to open serial port:', error.message);
    throw error;
  }
}

/**
 * HTTP request handler
 */
const app = (req, res) => {
  console.log(new Date(), req.url);

  // /info endpoint for device information
  if (req.url === "/info") {
    sendJSON(res, {
      device_type: 'linky',
      device_name: 'Linky',
      meter_id: deviceInfo.adco,
      subscribed_current: deviceInfo.isousc,
      tariff_option: deviceInfo.optarif,
      connected: isConnected,
      start_time: startTime
    });
    return;
  }

  // /data endpoint for web UI
  if (req.url.startsWith("/data")) {
    if (samples.length === 0) {
      sendJSON(res, {
        start_index: 0,
        power_values: [],
        current_values: [],
        base_index_values: [],
        sample_times: []
      });
      return;
    }

    const query = url.parse(req.url, true).query;
    const startIndex = query.start ? Math.max(0, parseInt(query.start)) : 0;

    sendJSON(res, {
      start_index: startIndex,
      power_values: samples.slice(startIndex),
      current_values: currentData.slice(startIndex),
      base_index_values: baseIndexData.slice(startIndex),
      sample_times: sampleTimes.slice(startIndex)
    });
    return;
  }

  // Serve index.html
  if (req.url === "/" || req.url === "/index.html") {
    const indexPath = path.join(__dirname, 'index.html');
    try {
      const data = fs.readFileSync(indexPath);
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(data);
      return;
    } catch (err) {
      // Fall through to 404
    }
  }

  // 404
  res.writeHead(404);
  res.end('Not found');
};

/**
 * Start the HTTP server and WebSocket server
 */
async function runServer() {
  const server = http.createServer(app);

  // Create WebSocket server for debug events
  const wss = new WebSocketServer({ server, path: '/debug-ws' });

  wss.on('connection', (ws) => {
    console.log('Debug client connected via WebSocket');
    debugClients.add(ws);

    // Enable debug mode when first client connects
    if (debugClients.size === 1 && ticParser) {
      ticParser.setDebug(true);
      console.log('Debug mode enabled');
    }

    ws.on('close', () => {
      console.log('Debug client disconnected');
      debugClients.delete(ws);

      // Disable debug mode when no clients connected
      if (debugClients.size === 0 && ticParser) {
        ticParser.setDebug(false);
        console.log('Debug mode disabled');
      }
    });

    ws.on('error', (error) => {
      console.error('WebSocket error:', error);
      debugClients.delete(ws);
    });
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`\n✓ Server running at http://localhost:${PORT}/`);
    console.log(`✓ WebSocket debug endpoint: ws://localhost:${PORT}/debug-ws\n`);
  });

  // Handle shutdown
  process.on('SIGINT', async () => {
    console.log('\n\nShutting down...');
    if (serialPort && serialPort.isOpen) {
      serialPort.close();
    }
    wss.close();
    server.close();
    process.exit(0);
  });
}

// Main
if (require.main === module) {
  startSerialConnection()
    .then(() => {
      runServer();
    })
    .catch(err => {
      console.error('Failed to start:', err.message);
      process.exit(1);
    });
}
