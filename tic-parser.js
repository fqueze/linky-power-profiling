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
  }

  /**
   * Calculate TIC checksum for a field
   * Checksum = (sum of all ASCII codes in label + space + data) & 0x3F + 0x20
   */
  calculateChecksum(label, data) {
    let sum = 0;
    for (let char of label + ' ' + data) {
      sum += char.charCodeAt(0);
    }
    return String.fromCharCode((sum & 0x3F) + 0x20);
  }

  /**
   * Verify checksum of a TIC field
   */
  verifyChecksum(label, data, checksum) {
    return this.calculateChecksum(label, data) === checksum;
  }

  /**
   * Parse a single TIC field line
   * Format: LABEL DATA CHECKSUM
   */
  parseField(line) {
    // Split by space - format is "LABEL DATA CHECKSUM"
    const parts = line.trim().split(' ');
    if (parts.length < 3) {
      return null;
    }

    const label = parts[0];
    const checksum = parts[parts.length - 1];
    const data = parts.slice(1, -1).join(' ');

    // Verify checksum
    if (!this.verifyChecksum(label, data, checksum)) {
      console.error(`Checksum error for ${label}: expected ${this.calculateChecksum(label, data)}, got ${checksum}`);
      return null;
    }

    return { label, data };
  }

  /**
   * Parse TIC data stream
   * Frames are delimited by STX (0x02) and ETX (0x03)
   * Each field ends with CR (0x0D), optionally followed by LF (0x0A)
   */
  parse(chunk) {
    this.buffer += chunk;

    // Look for complete frames (STX...ETX)
    const STX = '\x02';
    const ETX = '\x03';
    const CR = '\x0D';
    const LF = '\x0A';

    let startIndex;
    while ((startIndex = this.buffer.indexOf(STX)) !== -1) {
      const endIndex = this.buffer.indexOf(ETX, startIndex);

      if (endIndex === -1) {
        // Incomplete frame, wait for more data
        break;
      }

      // Extract frame content (between STX and ETX)
      const frameContent = this.buffer.substring(startIndex + 1, endIndex);
      this.buffer = this.buffer.substring(endIndex + 1);

      // Parse fields in the frame
      // Split by CR or LF (TIC can use either CR, LF, or CRLF as line endings)
      const lines = frameContent.split(/[\r\n]+/).filter(line => line.trim().length > 0);
      const frame = {};

      for (const line of lines) {
        const field = this.parseField(line);
        if (field) {
          frame[field.label] = field.data;
        }
      }

      // Only emit frame if it has data
      if (Object.keys(frame).length > 0) {
        this.emitFrame(frame);
      }
    }

    // Keep only the data after the last processed frame
    if (startIndex > 0) {
      this.buffer = this.buffer.substring(startIndex);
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
