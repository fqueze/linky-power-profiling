#!/usr/bin/env node

/**
 * Test TIC Parser
 *
 * Tests the TIC parser with sample historic mode data
 */

const TICParser = require('./tic-parser.js');

// Sample TIC frame in historic mode
const sampleFrame = `\x02
PAPP 00550 +
HHPHC A ,
MOTDETAT 000000 B
ADCO 012345678901 L
OPTARIF BASE 0
ISOUSC 25 =
BASE 006083405 %
PTEC TH.. $
IINST 002 Y
IMAX 090 H
\x03`;

console.log('Testing TIC Parser with sample historic mode frame...\n');

const parser = new TICParser();

parser.on('frame', (frame) => {
  console.log('✓ Frame parsed successfully!');
  console.log('\nParsed values:');
  console.log('  PAPP (Apparent Power):', frame.papp, 'VA');
  console.log('  IINST (Current):', frame.iinst, 'A');
  console.log('  BASE (Energy Index):', frame.base, 'Wh');
  console.log('  ISOUSC (Subscribed Current):', frame.isousc, 'A');
  console.log('  ADCO (Meter ID):', frame.adco);
  console.log('  OPTARIF (Tariff):', frame.optarif);
  console.log('  PTEC (Pricing Period):', frame.ptec);
  console.log('  IMAX (Max Current):', frame.imax, 'A');
  console.log('  HHPHC:', frame.hhphc);
  console.log('  MOTDETAT:', frame.motdetat);
  console.log('\nRaw frame data:');
  console.log(frame.raw);
});

// Parse the sample frame
parser.parse(sampleFrame);

// Test with multiple frames
console.log('\n\n--- Testing multiple frames ---\n');

// Second frame with higher power consumption
const sampleFrame2 = `\x02
PAPP 00620 )
HHPHC A ,
MOTDETAT 000000 B
ADCO 012345678901 L
OPTARIF BASE 0
ISOUSC 25 =
BASE 006083410 !
PTEC TH.. $
IINST 003 Z
IMAX 090 H
\x03`;

const multipleFrames = sampleFrame + sampleFrame2;

let frameCount = 0;
const parser2 = new TICParser();
parser2.on('frame', (frame) => {
  frameCount++;
  console.log(`Frame ${frameCount}: PAPP=${frame.papp} VA, IINST=${frame.iinst} A`);
});

parser2.parse(multipleFrames);
console.log(`\n✓ Successfully parsed ${frameCount} frames`);

// Test checksum validation
console.log('\n\n--- Testing checksum validation ---\n');

const badChecksumFrame = `\x02
PAPP 00550 X
\x03`;

const parser3 = new TICParser();
let receivedFrame = false;
parser3.on('frame', (frame) => {
  receivedFrame = true;
  console.log('ERROR: Should not have received a frame with bad checksum!');
});

parser3.parse(badChecksumFrame);
if (!receivedFrame) {
  console.log('✓ Checksum validation working correctly (bad checksum rejected)');
}

console.log('\n--- All tests completed ---\n');
