import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintSource, rules } from '../src/rules/index.js';

const SRC = join(import.meta.dirname, '..', 'contracts', 'src');

function lint(source: string, file: string) {
  const result = lintSource(source, { file, rules });
  expect(result.error, `${file} must parse`).toBeUndefined();
  return result.findings.map((f) => f.ruleId);
}

describe("Sisir on Sisir's own contracts", () => {
  it.each(['SisirLedger.sol', 'SisirSeal.sol', 'SisirSealV2.sol'])('reports no findings on %s', (file) => {
    expect(lint(readFileSync(join(SRC, file), 'utf8'), file)).toEqual([]);
  });

  // The clean result above means something only if the rules see this contract's checks. Each edit below removes
  // one of them, and the matching rule must then report.
  const seal = readFileSync(join(SRC, 'SisirSeal.sol'), 'utf8');
  const cut = (from: string, to: string) => {
    expect(seal, `SisirSeal.sol still contains: ${from}`).toContain(from);
    return seal.replace(from, to);
  };

  it('S007 reports SisirSeal once the nonce leaves the signed message', () => {
    expect(lint(cut('address(this), account, nonces[account],', 'address(this), account,'), 'SisirSeal.sol')).toContain('S007');
  });

  it('S007 reports SisirSeal once the chain id leaves the signed message', () => {
    expect(lint(cut('DOMAIN, block.chainid, address(this)', 'DOMAIN, address(this)'), 'SisirSeal.sol')).toContain('S007');
  });

  it('S004 reports SisirSeal once only the success flag of pqcVerify is kept', () => {
    const from = 'if (!ok || ret.length != 32) revert PqcUnavailable();\n        bool valid = abi.decode(ret, (bool));\n        if (!valid) revert BadSignature(msg.sender);';
    expect(lint(cut(from, 'if (!ok) revert PqcUnavailable();'), 'SisirSeal.sol')).toContain('S004');
  });

  it('S003 reports SisirSeal once possessionProven is dropped', () => {
    expect(lint(cut('ready = registered && possessionProven &&', 'ready = registered &&'), 'SisirSeal.sol')).toContain('S003');
  });

  // SisirSealV2 (decision 0017) signs keccak256 of its payload as hex text inside the QoreSign prefix. S007 follows the
  // message only where it is packed, so it does not see a field dropped from the v2 payload: the Foundry tests cover
  // that (test_signatureForAnotherEvmChainIsRejected, test_replayedSignatureIsRejected). The key check is seen.
  it('S003 reports SisirSealV2 once possessionProven is dropped', () => {
    const v2 = readFileSync(join(SRC, 'SisirSealV2.sol'), 'utf8');
    const from = 'ready = registered && possessionProven &&';
    expect(v2).toContain(from);
    expect(lint(v2.replace(from, 'ready = registered &&'), 'SisirSealV2.sol')).toContain('S003');
  });
});
