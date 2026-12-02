import { walk, type Node } from './ast.js';
import { asLowLevelCall, payloadFunction } from './calls.js';
import { callSites, enclosing } from './callers.js';
import { contractRule, scopeFor, type ContractScope } from './contract-rule.js';
import { counters, messageBinding, type Binding } from './message.js';

const FN = 'pqcVerify';
/** Position of the message among pqcVerify(pubkey, signature, message). */
const MESSAGE = 2;

/** The message argument of a pqcVerify call, typed or encoded into a low-level payload. */
function messageOf(node: Node): Node | undefined {
  if (node.type !== 'FunctionCall') return undefined;
  const callee = node.expression as Node;
  if (callee.type === 'MemberAccess' && callee.memberName === FN) return node.arguments[MESSAGE] as Node | undefined;
  const call = asLowLevelCall(node);
  if (!call || payloadFunction(call.payload) !== FN) return undefined;
  const payload = call.payload as Node;
  const kind = (payload.expression as Node).memberName as string;
  if (kind === 'encodeCall') {
    const tuple = payload.arguments[1] as Node | undefined;
    return tuple?.type === 'TupleExpression' ? (tuple.components[MESSAGE] as Node | undefined) : undefined;
  }
  return payload.arguments[MESSAGE + 1] as Node | undefined;
}

/** Keys into the catalog terms of S007 for what a message leaves out, so the list renders in any language. */
function leftOut(bound: Binding): string[] {
  return [bound.chainid ? undefined : 'chainid', bound.self ? undefined : 'self', bound.counter ? undefined : 'counter'].filter(
    (x): x is string => x !== undefined,
  );
}

/** Index of the parameter of fn that the message is, when the message is a parameter passed straight in. */
function parameterIndex(message: Node, fn: Node): number {
  if (message.type !== 'Identifier') return -1;
  return ((fn.parameters as Node[]) ?? []).findIndex((p) => p.name === message.name);
}

/**
 * A wrapper that takes the message from its caller (a verify library, a public check function): the message is
 * judged where each call in this file builds it. With no caller in the file, a public or external wrapper gets a
 * note (level info) instead of an error.
 */
function judgeCallers(scope: ContractScope, fn: Node, node: Node, index: number): void {
  const sites = callSites(scope.unit, fn, scope.unitParents);
  if (!sites.length) {
    // Public and external functions are called from outside the file: say so. An internal helper nobody calls here
    // stays silent, as before.
    if (fn.visibility === 'public' || fn.visibility === 'external') scope.report(node, { key: 'fromCaller' }, 'info');
    return;
  }
  for (const site of sites) {
    const arg = (site.arguments as Node[])[index];
    const { owner, contract } = enclosing(site, scope.unitParents);
    if (!arg || !owner || !contract) continue;
    const callerScope = scopeFor(contract, scope);
    const bound = messageBinding(arg, owner, callerScope, counters(callerScope));
    const parts = leftOut(bound);
    if (!bound.opaque && parts.length) scope.report(arg, { key: 'leavesOut', values: { parts } });
  }
}

/** S007: the message checked by pqcVerify leaves out the chain id, the contract address or a changing counter. */
export const s007 = contractRule('S007', (scope) => {
  const counted = counters(scope);
  for (const fn of scope.functions) {
    walk(fn.body as Node, (node) => {
      const message = messageOf(node);
      if (!message) return;
      const index = parameterIndex(message, fn);
      if (index >= 0 && fn.type === 'FunctionDefinition') {
        judgeCallers(scope, fn, node, index);
        return;
      }
      const bound = messageBinding(message, fn, scope, counted);
      if (bound.opaque) return;
      const parts = leftOut(bound);
      if (parts.length) scope.report(node, { key: 'leavesOut', values: { parts } });
    });
  }
});
