const EV_SYN = 0;
const EV_KEY = 1;
const EV_ABS = 3;

const SYN_REPORT = 0;

const BTN_TOOL_PEN = 320;
const BTN_TOOL_RUBBER = 321;
const BTN_TOUCH = 330;

const ABS_X = 0;
const ABS_Y = 1;
const ABS_PRESSURE = 24;
const ABS_DISTANCE = 25;
const ABS_TILT_X = 26;
const ABS_TILT_Y = 27;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * Parses Linux evdev input_event binary streams from a reMarkable digitizer
 * and maps raw landscape sensor axes to normalized portrait coordinates (0..1).
 */
export class EvdevPenParser {
  constructor({
    eventSize = 16,
    maxX = 20967,
    maxY = 15725,
    maxPressure = 4095,
  } = {}) {
    if (eventSize !== 16 && eventSize !== 24) {
      throw new Error(`Unsupported input_event size: ${eventSize}`);
    }
    this.eventSize = eventSize;
    this.maxX = maxX;
    this.maxY = maxY;
    this.maxPressure = maxPressure;

    this.leftover = Buffer.alloc(0);

    this.rawX = null;
    this.rawY = null;
    this.pressure = 0;
    this.distance = 0;
    this.tiltX = 0;
    this.tiltY = 0;
    this.touching = false;
    this.penToolDown = false;
    this.rubberToolDown = false;
    this.inRange = false;
    this.prevInRange = false;
    this.tool = 'pen';
    this.dirty = false;
  }

  /**
   * Feed a raw Buffer chunk from SSH stdout and return an array of parsed pen events.
   * @param {Buffer} chunk
   * @returns {Array<object>}
   */
  push(chunk) {
    if (!chunk || chunk.length === 0) return [];

    const buffer = this.leftover.length > 0 ? Buffer.concat([this.leftover, chunk]) : chunk;
    const totalBytes = buffer.length;
    const completeBytes = totalBytes - (totalBytes % this.eventSize);

    const events = [];
    for (let offset = 0; offset < completeBytes; offset += this.eventSize) {
      const parsed = this.#readStruct(buffer, offset);
      const out = this.#handleEvent(parsed);
      if (out) events.push(out);
    }

    this.leftover = completeBytes < totalBytes ? Buffer.from(buffer.subarray(completeBytes)) : Buffer.alloc(0);
    return events;
  }

  #readStruct(buf, offset) {
    if (this.eventSize === 16) {
      const sec = buf.readUInt32LE(offset);
      const usec = buf.readUInt32LE(offset + 4);
      const type = buf.readUInt16LE(offset + 8);
      const code = buf.readUInt16LE(offset + 10);
      const value = buf.readInt32LE(offset + 12);
      return {
        t: sec * 1000 + Math.round(usec / 1000),
        type,
        code,
        value,
      };
    }

    const sec = Number(buf.readBigUInt64LE(offset));
    const usec = Number(buf.readBigUInt64LE(offset + 8));
    const type = buf.readUInt16LE(offset + 16);
    const code = buf.readUInt16LE(offset + 18);
    const value = buf.readInt32LE(offset + 20);
    return {
      t: sec * 1000 + Math.round(usec / 1000),
      type,
      code,
      value,
    };
  }

  #handleEvent({ t, type, code, value }) {
    if (type === EV_ABS) {
      switch (code) {
        case ABS_X:
          if (this.rawX !== value) {
            this.rawX = value;
            this.dirty = true;
          }
          break;
        case ABS_Y:
          if (this.rawY !== value) {
            this.rawY = value;
            this.dirty = true;
          }
          break;
        case ABS_PRESSURE:
          if (this.pressure !== value) {
            this.pressure = value;
            this.dirty = true;
          }
          break;
        case ABS_DISTANCE:
          if (this.distance !== value) {
            this.distance = value;
            this.dirty = true;
          }
          break;
        case ABS_TILT_X:
          if (this.tiltX !== value) {
            this.tiltX = value;
            this.dirty = true;
          }
          break;
        case ABS_TILT_Y:
          if (this.tiltY !== value) {
            this.tiltY = value;
            this.dirty = true;
          }
          break;
        default:
          break;
      }
      return null;
    }

    if (type === EV_KEY) {
      const active = value !== 0;
      switch (code) {
        case BTN_TOOL_PEN:
          if (this.penToolDown !== active) {
            this.penToolDown = active;
            if (active) this.tool = 'pen';
            this.dirty = true;
          }
          break;
        case BTN_TOOL_RUBBER:
          if (this.rubberToolDown !== active) {
            this.rubberToolDown = active;
            if (active) this.tool = 'eraser';
            this.dirty = true;
          }
          break;
        case BTN_TOUCH:
          if (this.touching !== active) {
            this.touching = active;
            this.dirty = true;
          }
          break;
        default:
          break;
      }
      this.inRange = this.penToolDown || this.rubberToolDown;
      if (!this.inRange) {
        this.touching = false;
      }
      return null;
    }

    if (type === EV_SYN && code === SYN_REPORT) {
      const wasInRange = this.prevInRange;
      this.prevInRange = this.inRange;

      if (wasInRange && !this.inRange) {
        this.dirty = false;
        return { type: 'hover_end', t };
      }

      if (this.rawX !== null && this.rawY !== null && this.dirty) {
        this.dirty = false;
        const x = clamp(this.rawY / this.maxY, 0, 1);
        const y = clamp((this.maxX - this.rawX) / this.maxX, 0, 1);
        const p = clamp(this.pressure / this.maxPressure, 0, 1);
        return {
          type: 'pen',
          x,
          y,
          p,
          distance: this.distance,
          tiltX: this.tiltX,
          tiltY: this.tiltY,
          touching: this.touching,
          inRange: this.inRange,
          tool: this.tool,
          t,
        };
      }

      this.dirty = false;
    }

    return null;
  }
}
