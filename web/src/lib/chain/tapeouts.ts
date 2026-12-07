/**
 * Remembers this browser's tape-outs, so a reload or an edit and an undo does not lose the circuit number (and
 * nobody pays TapeOut's fee twice for the same netlist). A remembered number is only trusted after the processor
 * confirms it holds exactly this netlist.
 */
import { keccak256, type Address } from 'viem';
import { sameBytes } from '../audit.ts';
import { getChip } from './circuits.ts';
import { deployment } from './config.ts';

const KEY = 'xnor.tapeouts';

type Store = Record<string, string>;

function read(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? (v as Store) : {};
  } catch {
    return {};
  }
}

// The fork and mainnet share chain id 196, so the deployment's name is part of the key.
const keyOf = (cpu: Address, netlist: Uint8Array) => `${deployment?.name ?? 'none'}:${cpu.toLowerCase()}:${keccak256(netlist)}`;

export function rememberTapeout(cpu: Address, netlist: Uint8Array, id: bigint): void {
  try {
    const s = read();
    s[keyOf(cpu, netlist)] = id.toString();
    // Keep the newest 200.
    const keys = Object.keys(s);
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete s[k];
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private mode: nothing to remember */
  }
}

/**
 * One of this deployment's demo circuits (taped out at launch from the Lab's examples) with exactly `netlist`, so
 * the Lab can check it straight away instead of offering to pay for the same circuit again.
 */
export async function findSeedCircuit(cpu: Address, netlist: Uint8Array): Promise<{ id: bigint; owner: Address | null } | null> {
  if (!deployment?.seed || cpu.toLowerCase() !== deployment.cpu0.toLowerCase()) return null;
  const chips = await Promise.all(deployment.seed.circuits.map((id) => getChip(cpu, BigInt(id)).catch(() => null)));
  const hit = chips.find((c) => c !== null && sameBytes(c.netlist, netlist));
  return hit ? { id: hit.id, owner: hit.owner } : null;
}

/** The circuit this browser taped out for `netlist`, if the processor still holds exactly that netlist under it. */
export async function findTapeout(cpu: Address, netlist: Uint8Array): Promise<{ id: bigint; owner: Address | null } | null> {
  const raw = read()[keyOf(cpu, netlist)];
  if (!raw || !/^\d{1,20}$/.test(raw)) return null;
  try {
    const chip = await getChip(cpu, BigInt(raw));
    return sameBytes(chip.netlist, netlist) ? { id: chip.id, owner: chip.owner } : null;
  } catch {
    return null;
  }
}
