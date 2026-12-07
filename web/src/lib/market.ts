import { auditCircuit } from './audit.ts';
import { listSpecs, specTable, type ClaimView, type SpecSummary } from './chain/reads.ts';

export interface WrongClaim {
  spec: SpecSummary;
  claim: ClaimView;
  /** The first row where the circuit's answer differs from the spec. */
  row: number;
  wrongRows: number;
}

/**
 * The market as the home page shows it: specs, plus every standing claim that the browser found to be wrong.
 * Each wrong claim is a deposit waiting for whoever runs its bad row on chain.
 */
export async function marketScan(limit = 12): Promise<{ specs: SpecSummary[]; wrong: WrongClaim[] }> {
  const specs = await listSpecs(limit);
  const wrong: WrongClaim[] = [];
  await Promise.all(
    specs
      .filter((s) => s.standing > 0)
      .map(async (s) => {
        const table = await specTable(s.id);
        await Promise.all(
          s.claimList
            .filter((c) => c.status === 'standing')
            .map(async (c) => {
              try {
                const a = await auditCircuit(c.cpu, c.circuitId, { table, nIn: s.nIn, nOut: s.nOut });
                if (a.wrong.length) wrong.push({ spec: s, claim: c, row: a.wrong[0], wrongRows: a.wrong.length });
              } catch {
                /* a circuit that cannot be loaded is shown on its spec page */
              }
            }),
        );
      }),
  );
  wrong.sort((a, b) => Number(a.claim.id - b.claim.id));
  return { specs, wrong };
}
