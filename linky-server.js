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
 * Start the HTTP server
 */
async function runServer() {
  const server = http.createServer(app);
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`\n✓ Server running at http://localhost:${PORT}/\n`);
  });

  // Handle shutdown
  process.on('SIGINT', async () => {
    console.log('\n\nShutting down...');
    if (serialPort && serialPort.isOpen) {
      serialPort.close();
    }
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
