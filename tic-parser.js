/**
 * TIC Parser for Linky Energy Meter
 *
 * Parses TIC (Télé-Information Client) frames in historic mode.
 * Each frame contains multiple labeled fields with checksum validation.
 */

const EventEmitter = require('events');

class TICParser extends EventEmitter {
  constructor() {
    super();
    this.buffer = '';
    this.currentFrame = {};
    this.debugEnabled = false;
    this.inFrame = false;
    this.currentFieldLine = '';
    this.frameStartTime = null;
    this.fieldStartTime = null;
  }

  /**
   * Enable or disable debug event emission
   */
  setDebug(enabled) {
    this.debugEnabled = enabled;
  }

  /**
   * Emit a debug event
   */
  emitDebug(type, data = null) {
    if (this.debugEnabled) {
      this.emit('debug', { type, data });
    }
  }

  /**
   * Calculate TIC checksum for a field
   * Checksum = (sum of all ASCII codes in checksummed text) & 0x3F + 0x20
   */
  calculateChecksum(text) {
    let sum = 0;
    for (let char of text) {
      sum += char.charCodeAt(0);
    }
    return String.fromCharCode((sum & 0x3F) + 0x20);
  }

  /**
   * Parse a single TIC field line
   * Format: LABEL DATA CHECKSUM
   */
  parseField(line, startTime, endTime) {
    // Field format is: LABEL<space>DATA<space>CHECKSUM
    // Checksum is calculated over: LABEL<space>DATA
    // Checksum is exactly 1 character (can be a space: 0x20)

    // Match: ((LABEL) (space) (DATA)) (space) (CHECKSUM)
    // Nested groups capture both checksummed text and its components
    const match = line.match(/^((\S+) (.+)) (.)$/);

    if (!match) {
      this.emitDebug('parse-error', { reason: 'Invalid field format', line: line });
      return null;
    }

    const [, checksummedText, label, data, checksum] = match;

    // Verify checksum
    const expectedChecksum = this.calculateChecksum(checksummedText);
    if (checksum !== expectedChecksum) {
      console.error(`Checksum error for ${label}: expected ${expectedChecksum}, got ${checksum}`);
      this.emitDebug('checksum-error', { label, expected: expectedChecksum, got: checksum });
      return null;
    }

    this.emitDebug('field-parsed', { label, data, startTime, endTime });
    return { label, data };
  }

  /**
   * Parse TIC data stream incrementally
   * Frames are delimited by STX (0x02) and ETX (0x03)
   * Each field line format: LF (0x0A) + field content + CR (0x0D)
   */
  parse(chunk) {
    const STX = '\x02';
    const ETX = '\x03';
    const CR = '\x0D';
    const LF = '\x0A';

    // Process character by character for real-time field parsing
    for (let i = 0; i < chunk.length; i++) {
      const char = chunk[i];

      if (char === STX) {
        // Start of new frame
        this.frameStartTime = Date.now();
        this.emitDebug('frame-start', { startTime: this.frameStartTime });
        this.inFrame = true;
        this.currentFrame = {};
        this.currentFieldLine = '';
      } else if (char === ETX) {
        // End of frame
        if (this.inFrame && Object.keys(this.currentFrame).length > 0) {
          this.emitDebug('frame-end', {
            fields: Object.keys(this.currentFrame).length,
            startTime: this.frameStartTime,
            endTime: Date.now()
          });
          this.emitFrame(this.currentFrame);
        }
        this.inFrame = false;
        this.currentFrame = {};
        this.currentFieldLine = '';
        this.frameStartTime = null;
      } else if (this.inFrame) {
        if (char === LF) {
          // Start of new field line
          this.fieldStartTime = Date.now();
          this.currentFieldLine = '';
        } else if (char === CR) {
          // End of field line - parse it now
          if (this.currentFieldLine.trim().length > 0 && this.fieldStartTime) {
            const field = this.parseField(this.currentFieldLine, this.fieldStartTime, Date.now());
            if (field) {
              this.currentFrame[field.label] = field.data;
            }
          }
          this.currentFieldLine = '';
          this.fieldStartTime = null;
        } else {
          // Accumulate field content
          this.currentFieldLine += char;
        }
      }
    }
  }

  /**
   * Emit a parsed frame with typed values
   */
  emitFrame(frame) {
    const parsed = {
      // Power values (these change frequently)
      papp: frame.PAPP ? parseInt(frame.PAPP) : null,  // Apparent power in VA
      base: frame.BASE ? parseInt(frame.BASE) : null,  // Base index in Wh
      iinst: frame.IINST ? parseInt(frame.IINST) : null,  // Instantaneous current in A

      // Static/rarely changing values
      isousc: frame.ISOUSC ? parseInt(frame.ISOUSC) : null,  // Subscribed current in A
      adco: frame.ADCO || null,  // Meter ID
      optarif: frame.OPTARIF || null,  // Tariff option
      ptec: frame.PTEC ? frame.PTEC.trim() : null,  // Current pricing period
      imax: frame.IMAX ? parseInt(frame.IMAX) : null,  // Max current
      hhphc: frame.HHPHC || null,  // Peak/off-peak schedule
      motdetat: frame.MOTDETAT || null,  // Status word

      // Raw frame for debugging
      raw: frame
    };

    this.emit('frame', parsed);
  }
}

module.exports = TICParser;
