/**
 * TapeOut's names for a circuit (TAP-10 §3.1). A circuit number alone is not unique: every processor counts from 1.
 * So a name is the circuit number, then the chain's area code (X Layer's is 2; BNB Smart Chain has none, Base's is 3),
 * then the processor's number in the factory (`factory.cpuAt(number)`, from 0 in creation order).
 * Circuit #124 on processor 0 is `#124@2.0` to read and `124.2.0.tape` on chain.
 */
export const XLAYER_AREA = 2;

/** The display label, e.g. `#124@2.0`. For reading and typing only: `#` starts a URL fragment, so links use the name. */
export const tapeLabel = (id: bigint | number, cpuNumber: number): string => `#${id}@${XLAYER_AREA}.${cpuNumber}`;

/** The canonical on-chain name, e.g. `124.2.0.tape`. */
export const tapeName = (id: bigint | number, cpuNumber: number): string => `${id}.${XLAYER_AREA}.${cpuNumber}.tape`;
