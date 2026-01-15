#!/usr/bin/env node

/**
 * Test TIC Parser
 *
 * Tests the TIC parser with sample historic mode data
 */

const TICParser = require('./tic-parser.js');

let testsFailed = 0;
let testsPassed = 0;

function pass(message) {
  console.log('\x1b[32m✓ PASS:\x1b[0m', message);
  testsPassed++;
}

function fail(message) {
  console.log('\x1b[31m✗ FAIL:\x1b[0m', message);
  testsFailed++;
}

// Sample TIC frame in historic mode
const sampleFrame = '\x02' +
  '\x0APAPP 00550 +\x0D' +
  '\x0AHHPHC A ,\x0D' +
  '\x0AMOTDETAT 000000 B\x0D' +
  '\x0AADCO 012345678901 E\x0D' +
  '\x0AOPTARIF BASE 0\x0D' +
  '\x0AISOUSC 25 =\x0D' +
  '\x0ABASE 006083405 %\x0D' +
  '\x0APTEC TH.. $\x0D' +
  '\x0AIINST 002 Y\x0D' +
  '\x0AIMAX 090 H\x0D' +
  '\x03';

console.log('Testing TIC Parser with sample historic mode frame...\n');

const parser = new TICParser();
let firstFrameReceived = false;

parser.on('frame', (frame) => {
  firstFrameReceived = true;
  if (frame.papp === 550 && frame.iinst === 2 && frame.base === 6083405 && frame.adco === '012345678901') {
    pass('First frame parsed with correct values');
  } else {
    fail('First frame has incorrect values');
  }
});

// Parse the sample frame
parser.parse(sampleFrame);

if (!firstFrameReceived) {
  fail('First frame was not received');
}

// Test with multiple frames
console.log('\n\n--- Testing multiple frames ---\n');

// Second frame with higher power consumption
const sampleFrame2 = '\x02' +
  '\x0APAPP 00620 )\x0D' +
  '\x0AHHPHC A ,\x0D' +
  '\x0AMOTDETAT 000000 B\x0D' +
  '\x0AADCO 012345678901 E\x0D' +
  '\x0AOPTARIF BASE 0\x0D' +
  '\x0AISOUSC 25 =\x0D' +
  '\x0ABASE 006083410 !\x0D' +
  '\x0APTEC TH.. $\x0D' +
  '\x0AIINST 003 Z\x0D' +
  '\x0AIMAX 090 H\x0D' +
  '\x03';

const multipleFrames = sampleFrame + sampleFrame2;

let frameCount = 0;
const parser2 = new TICParser();
parser2.on('frame', (frame) => {
  frameCount++;
});

parser2.parse(multipleFrames);
if (frameCount === 2) {
  pass('Multiple frames: parsed 2 frames');
} else {
  fail(`Multiple frames: expected 2 frames, got ${frameCount}`);
}

// Test checksum validation
console.log('\n\n--- Testing checksum validation ---\n');

const badChecksumFrame = '\x02\x0APAPP 00550 X\x0D\x03';

const parser3 = new TICParser();
let receivedFrame = false;
parser3.on('frame', (frame) => {
  receivedFrame = true;
});

parser3.parse(badChecksumFrame);
if (!receivedFrame) {
  pass('Checksum validation: bad checksum rejected');
} else {
  fail('Checksum validation: frame with bad checksum was not rejected');
}

// Test 0x20 (space) checksum
console.log('\n\n--- Testing 0x20 (space) checksum ---\n');

// A field where the checksum happens to be a space (0x20)
// Example: "LABEL DATA " where last character is space
const spaceChecksumFrame = '\x02' +
  '\x0ABASE 399000000 \x20\x0D' +
  '\x0APAPP 00550 +\x0D' +
  '\x03';

const parser4 = new TICParser();
let baseFieldParsed = false;
parser4.on('frame', (frame) => {
  if (frame.base !== null) {
    baseFieldParsed = true;
  }
});

parser4.parse(spaceChecksumFrame);
if (baseFieldParsed) {
  pass('Space checksum (0x20): BASE field parsed correctly');
} else {
  fail('Space checksum (0x20): BASE field was not parsed');
}

console.log('\n--- All tests completed ---\n');
console.log(`\x1b[32mPassed: ${testsPassed}\x1b[0m`);
console.log(`\x1b[31mFailed: ${testsFailed}\x1b[0m`);

if (testsFailed > 0) {
  process.exit(1);
}
