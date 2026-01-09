# Linky Power Profiling

Node.js tool for Linky energy meter TIC (Télé-Information Client) data that makes it easy to:
- Monitor power consumption in real-time via a web interface
- Export power profiles to [Firefox Profiler](https://profiler.firefox.com) for detailed analysis
- Track apparent power (VA), current (A), and energy consumption (Wh)

The web interface continuously samples TIC data from a Linky meter and displays live charts with statistics. Power profiles can be exported in Firefox Profiler format for detailed analysis.

## Architecture

This project connects directly to a Linky energy meter via a TIC USB adapter using the serial port.

The Node.js server:
1. Opens a serial connection to the TIC USB adapter
2. Parses TIC frames in historic mode
3. Serves the data via HTTP for real-time visualization
4. Exports to Firefox Profiler format

## TIC Data Format

The Linky meter outputs TIC frames in historic mode. Each frame contains labeled fields with checksums:

```
PAPP 00550 +          # Apparent power in VA (changes frequently)
HHPHC A ,             # Peak/off-peak schedule
MOTDETAT 000000 B     # Status word
ADCO 012345678901 L   # Meter ID (12 digits)
OPTARIF BASE 0        # Tariff option (BASE, HC/HP, etc.)
ISOUSC 25 =           # Subscribed current in A
BASE 006083405 %      # Energy index in Wh (changes frequently)
PTEC TH.. $           # Current pricing period
IINST 002 Y           # Instantaneous current in A (changes frequently)
IMAX 090 H            # Maximum current reached
```

Key values tracked:
- **PAPP**: Apparent power in VA (primary metric for real-time consumption)
- **IINST**: Instantaneous current in A
- **BASE**: Total energy consumed in Wh (cumulative index)
- **ISOUSC**: Subscribed power limit (constant per installation)

## Installation

```bash
npm install
```

## Configuration

Configure via environment variables:

```bash
# Serial port (optional - this is the default for macOS)
export LINKY_PORT=/dev/cu.usbserial-DN04S0CR

# Linux example:
# export LINKY_PORT=/dev/ttyUSB0

# Web server port (optional)
export PORT=2123                    # Default is 2123
```

### Hardware Setup

You need:
1. **TIC USB adapter** connected to your Linky meter's TIC output
2. **USB adapter** plugged into the machine running the Node.js server

To find your serial port:
```bash
# macOS
ls /dev/cu.usbserial*

# Linux
ls /dev/ttyUSB*
```

**TIC Connection Settings:**
- Baud rate: 1200
- Data bits: 7
- Parity: Even
- Stop bits: 1

These are configured automatically by the server for TIC historic mode.

## Usage

### Start the Server

```bash
npm start
# or
node linky-server.js
```

Then open http://localhost:2123/ in your browser to see:
- **Real-time power monitoring** with live charts
- **Statistics**: current, average, peak power, total energy
- **Current measurements**: instantaneous current in amperes
- **Subscribed power**: your contracted power limit
- **Export to Firefox Profiler** for detailed analysis
- **CSV export** functionality

### Server Output

The server will show connection progress:
```
Opening serial port: /dev/cu.usbserial-DN04S0CR
✓ Serial port opened
Device info: { adco: '012345678901', isousc: 25, optarif: 'BASE' }

✓ Server running at http://localhost:2123/

Samples: 50, Latest: 550 VA, Current: 2 A, Δt: 1023.5ms
Samples: 100, Latest: 620 VA, Current: 3 A, Δt: 985.2ms
...
```

## Firefox Profiler Export

The web interface includes an "Open in Firefox Profiler" button that exports your power data.

**What's included:**
- **Apparent Power counter**: Energy consumption over time from PAPP values (VA)
- **Active Power counter**: Real energy consumption from BASE index (W)
- **Current markers**: Current readings as a red chart
- **Subscribed power**: Shows your contracted power limit in metadata

This allows you to:
- Correlate power consumption with time of day
- Compare power profiles from different periods
- Analyze power spikes and their timing
- Export and share power measurement data

## Understanding the Data

### Apparent Power (VA) vs Real Power (W)

The Linky meter in historic mode provides **PAPP** (apparent power in VA), not real power in watts. For most residential loads:
- **Resistive loads** (heaters, incandescent bulbs): VA ≈ W
- **Reactive loads** (motors, transformers): VA > W

The energy calculation in the UI assumes VA ≈ W, which is a reasonable approximation for typical home loads.

### Power Calculation

The subscribed power is calculated as:
```
Subscribed Power = ISOUSC × 200V
```

For example, with ISOUSC=25A:
```
25A × 200V = 5000 VA = 5 kVA
```

This represents your contracted power limit with your electricity provider.

## Troubleshooting

### Serial Port Issues

1. **Find your serial port:**
   ```bash
   # macOS
   ls -l /dev/cu.usbserial*

   # Linux
   ls -l /dev/ttyUSB*
   ```

2. **Check permissions (Linux):**
   ```bash
   # Add user to dialout group
   sudo usermod -a -G dialout $USER
   # Then log out and back in
   ```

3. **Verify the adapter is connected:**
   ```bash
   # macOS
   system_profiler SPUSBDataType

   # Linux
   lsusb
   dmesg | grep tty
   ```

### No Data Issues

1. **Check server console output:**
   - Look for "Serial port opened" message
   - Check for any error messages

2. **Test with screen (macOS/Linux):**
   ```bash
   screen /dev/cu.usbserial-DN04S0CR 1200,cs7,parenb,-parodd
   ```
   You should see TIC frames appearing. Press Ctrl-A then K to exit.

3. **Verify TIC connection:**
   - Check the TIC adapter is properly connected to the Linky meter
   - Ensure the I1/I2 connections are correct
   - Some adapters need external power

### Data Format Issues

If you're getting parsing errors:
1. Verify the TIC mode (historic vs standard)
2. Check the checksum calculation
3. Enable debug logging by modifying `tic-parser.js`

## Project Structure

```
linky-power-profiling/
├── package.json          # Dependencies and scripts
├── linky-server.js       # Main server with serial connection
├── tic-parser.js         # TIC frame parser
├── index.html            # Web interface
├── test-parser.js        # Test suite for TIC parser
└── README.md            # This file
```

## API Endpoints

The server exposes these endpoints:

- `GET /` - Web interface
- `GET /info` - Device information (meter ID, subscribed power, tariff, connection status, start_time)
- `GET /data?start=N` - Power data samples starting from index N (returns power_values, current_values, base_index_values, sample_times)

## License

This work © 2026 by Florian Quèze is licensed under CC BY-NC 4.0

## Related Projects

This project is based on the architecture of the [serial-power-profiling](https://github.com/fqueze/serial-power-profiling/) project, adapted for Linky energy meter TIC data acquisition.
