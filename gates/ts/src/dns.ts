/**
 * DNS wire-format encoding of ENS names (ENSIP-10 `resolve(bytes name, ...)`, ENSv2 resolver setters).
 * Spike/gate code, NOT production: ASCII labels only, no normalisation (callers pass normalised names).
 */
import { bytesToHex, type Hex } from "viem";

export class DnsEncodeError extends Error {
  override name = "DnsEncodeError";
}

/** "token.issuer.eth" -> 05 "token" 06 "issuer" 03 "eth" 00 (as 0x hex). The empty name "" encodes to 0x00. */
export function dnsEncode(name: string): Hex {
  if (name === "") return "0x00";
  const out: number[] = [];
  for (const label of name.split(".")) {
    const bytes = new TextEncoder().encode(label);
    if (bytes.length === 0) throw new DnsEncodeError(`empty label in ${JSON.stringify(name)}`);
    if (bytes.length > 63) throw new DnsEncodeError(`label longer than 63 bytes in ${JSON.stringify(name)}`);
    if (!/^[\x21-\x7e]+$/.test(label)) throw new DnsEncodeError(`non-printable-ASCII label in ${JSON.stringify(name)}`);
    out.push(bytes.length, ...bytes);
  }
  out.push(0);
  return bytesToHex(Uint8Array.from(out));
}
