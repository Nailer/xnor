import { parseAbi } from 'viem';

export { xnorAbi } from './abi.gen.ts';

/** A TapeOut processor (TAP-02 §6), as deployed on X Layer. */
export const cpuAbi = parseAbi([
  'function circuitInfo(uint256 id) view returns (uint32 nIn, uint32 nOut, uint32 nState, uint32 gateCount)',
  'function eval(uint256 id, bytes inputs) view returns (bytes outputs)',
  'function netlist(uint256 id) view returns (bytes)',
  'function ownerOf(uint256 id) view returns (address)',
  'function nextId() view returns (uint256)',
  'function TAPEOUT_FEE() view returns (uint256)',
  'function tapeout(bytes netlistBytes, uint32 nIn, uint32 nOut) payable returns (uint256 id)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
]);

/** TapeOut's processor factory: the registry of genuine processors. */
export const factoryAbi = parseAbi([
  'function isCPU(address cpu) view returns (bool)',
  'function cpuAt(uint256 index) view returns (address)',
  'function cpuCount() view returns (uint256)',
]);
