import { BaseError, ContractFunctionRevertedError, formatEther, UserRejectedRequestError } from 'viem';

/** Every revert Xnor can raise, said plainly, with what to do next. */
const MESSAGES: Record<string, (args: readonly unknown[]) => string> = {
  BadPins: () => 'A spec needs 1 to 12 inputs and 1 to 32 outputs.',
  BadName: () => 'Give the spec a name of 1 to 64 characters.',
  SourceTooLong: () => 'The source text is longer than 4,096 characters. Shorten the comments.',
  BadTable: () => 'The answer sheet does not have the right size for these inputs and outputs.',
  SpecExists: ([id]) => `This exact answer sheet is already on X Layer as spec #${id}. Open that one instead.`,
  NoSpec: () => 'There is no spec with that number.',
  NoClaim: () => 'There is no claim with that number.',
  NoBounty: () => 'There is no bounty with that number.',
  BadDeadline: () => 'Pick a deadline between 1 hour and 90 days from now.',
  NoReward: () => 'The bounty is too small: after the fee, nothing would be left.',
  TooMuch: () => 'That amount is too large.',
  DepositTooLow: ([min]) => `The deposit must be at least ${formatEther(min as bigint)} OKB.`,
  AlreadyClaimed: ([id]) => `This circuit already has a claim on this spec: claim #${id}.`,
  NotTapeOutProcessor: () => 'That address is not a TapeOut processor listed by the TapeOut factory.',
  PinMismatch: ([i, o]) => `The circuit has ${i} inputs and ${o} outputs, which does not match the spec.`,
  HasState: () => 'That circuit has memory (latches). Specs only take circuits without memory.',
  NotCircuitOwner: () => 'Only the owner of a circuit can claim it. Connect the wallet that taped it out.',
  RowDiffers: ([row]) => `X Layer ran the circuit on row ${row} and its answer differs from the spec, so the claim was refused. No deposit was taken.`,
  BadRow: () => 'That row does not exist for this spec.',
  NotActive: () => 'This claim is no longer standing: it was caught or withdrawn.',
  NotClaimant: () => 'Only the wallet that made the claim can do that.',
  Locked: ([t]) => `The deposit stays at stake until ${new Date(Number(t) * 1000).toLocaleString()}.`,
  CatchWindowOpen: ([t]) => `The catch window is still open until ${new Date(Number(t) * 1000).toLocaleString()}. Settle after that.`,
  Settled: () => 'This bounty has already been paid.',
  NotEnoughGas: () => 'The transaction did not offer enough gas for the check. Xnor needs 6,000,000 gas available for the circuit; the app sets this for you, so try again.',
  NothingOwed: () => 'Nothing is waiting for this wallet.',
  PaymentFailed: () => 'The payment could not be sent to this wallet.',
  FeeTooHigh: () => 'Fee too high.',
  ZeroAddress: () => 'An address is missing.',
  OwnableUnauthorizedAccount: () => 'Only the owner can do that.',
};

export function explain(e: unknown): string {
  const code = (e as { code?: number })?.code;
  if (code === 4001) return 'You closed the request in your wallet. Nothing was sent.';
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return 'You closed the request in your wallet. Nothing was sent.';
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (revert) {
      const name = revert.data?.errorName ?? '';
      const msg = MESSAGES[name];
      if (msg) return msg(revert.data?.args ?? []);
      if (revert.reason) return revert.reason;
    }
    if (/insufficient funds/i.test(e.message)) return 'This wallet does not have enough OKB for this and its gas.';
    if (/fetch|network|timeout|took too long/i.test(e.message)) return 'X Layer did not answer in time. Try again.';
    return e.shortMessage;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}
