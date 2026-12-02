/** The part of SisirLedger the playground calls. Mirrors contracts/src/SisirLedger.sol. No imports, so tests can load it. */
export const sisirLedgerAbi = [
  {
    type: 'function',
    name: 'anchor',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'reportHash', type: 'bytes32' },
      { name: 'sourceHash', type: 'bytes32' },
      { name: 'findings', type: 'uint16' },
    ],
    outputs: [{ name: 'id', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'latest',
    stateMutability: 'view',
    inputs: [{ name: 'limit', type: 'uint256' }],
    outputs: [
      {
        name: 'list',
        type: 'tuple[]',
        components: [
          { name: 'account', type: 'address' },
          { name: 'reportHash', type: 'bytes32' },
          { name: 'sourceHash', type: 'bytes32' },
          { name: 'findings', type: 'uint16' },
          { name: 'blockNumber', type: 'uint256' },
          { name: 'timestamp', type: 'uint256' },
        ],
      },
    ],
  },
  {
    type: 'function',
    name: 'isQuantumReady',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  { type: 'error', name: 'NotQuantumReady', inputs: [{ name: 'account', type: 'address' }] },
  { type: 'error', name: 'EmptyReportHash', inputs: [] },
] as const;

/** The part of SisirSeal the playground reads (decision 0016). Mirrors contracts/src/SisirSeal.sol. */
export const sisirSealAbi = [
  {
    type: 'function',
    name: 'latest',
    stateMutability: 'view',
    inputs: [{ name: 'limit', type: 'uint256' }],
    outputs: [
      {
        name: 'list',
        type: 'tuple[]',
        components: [
          ...sisirLedgerAbi[1].outputs[0].components.slice(0, 4),
          { name: 'nonce', type: 'uint256' },
          ...sisirLedgerAbi[1].outputs[0].components.slice(4),
        ],
      },
    ],
  },
] as const;

const sealInputs = [
  { name: 'account', type: 'address' },
  { name: 'reportHash', type: 'bytes32' },
  { name: 'sourceHash', type: 'bytes32' },
  { name: 'findings', type: 'uint16' },
] as const;

/**
 * The part of SisirSealV2 the playground calls: the account signs `sealData` in QoreX (QoreSign message-signing-v1)
 * and sends `anchorSigned` from the Native lane. Mirrors contracts/src/SisirSealV2.sol.
 */
export const sisirSealV2Abi = [
  sisirSealAbi[0],
  { type: 'function', name: 'sealData', stateMutability: 'view', inputs: sealInputs, outputs: [{ name: '', type: 'string' }] },
  { type: 'function', name: 'sealMessage', stateMutability: 'view', inputs: sealInputs, outputs: [{ name: '', type: 'bytes' }] },
  { type: 'function', name: 'isQuantumReady', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'bool' }] },
  { type: 'function', name: 'nonces', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
  {
    type: 'function',
    name: 'anchorSigned',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'reportHash', type: 'bytes32' },
      { name: 'sourceHash', type: 'bytes32' },
      { name: 'findings', type: 'uint16' },
      { name: 'signature', type: 'bytes' },
    ],
    outputs: [{ name: 'id', type: 'uint256' }],
  },
  { type: 'error', name: 'BadSignature', inputs: [{ name: 'account', type: 'address' }] },
  { type: 'error', name: 'BadSignatureLength', inputs: [{ name: 'length', type: 'uint256' }] },
  { type: 'error', name: 'NotQuantumReady', inputs: [{ name: 'account', type: 'address' }] },
  { type: 'error', name: 'EmptyReportHash', inputs: [] },
  { type: 'error', name: 'PqcUnavailable', inputs: [] },
] as const;
