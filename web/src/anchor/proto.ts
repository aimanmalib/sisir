/** A native-lane message as QoreX `signAndBroadcast` takes it: type URL and protobuf bytes. */
export interface EncodedMessage {
  typeUrl: string;
  value: Uint8Array;
}

/**
 * The few protobuf wire-format writers the playground needs to build Native messages itself, so the site does
 * not ship the chain SDK. Callers leave out default values (empty strings, zero), as protobuf does.
 */
export function varint(out: number[], value: bigint): void {
  let v = value;
  while (v > 0x7fn) {
    out.push(Number(v & 0x7fn) | 0x80);
    v >>= 7n;
  }
  out.push(Number(v));
}

export function bytesField(out: number[], field: number, bytes: Uint8Array): void {
  varint(out, BigInt((field << 3) | 2));
  varint(out, BigInt(bytes.length));
  out.push(...bytes);
}

const utf8 = new TextEncoder();

export function stringField(out: number[], field: number, value: string): void {
  bytesField(out, field, utf8.encode(value));
}

export function uintField(out: number[], field: number, value: bigint): void {
  varint(out, BigInt(field << 3));
  varint(out, value);
}
