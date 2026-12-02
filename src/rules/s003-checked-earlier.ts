import { isRead, parents, walk, type Node } from './ast.js';
import { destinationOf } from './calls.js';

/**
 * S003 one-hop exception (2 Dec 2026): a pqcKeyStatus call that only reads the key bytes is not reported when the same
 * function has already checked registered and possessionProven for the same account earlier in its body, either with
 * its own pqcKeyStatus call or through a function in the same file that does. Both answers come from the same state in
 * the same transaction. A check in another function that this one does not call (another transaction) does not count.
 */

/** A stable text for an argument expression: identifiers, member access and msg.sender. Undefined for anything else. */
export function exprKey(node: Node | undefined): string | undefined {
  if (!node) return undefined;
  if (node.type === 'Identifier') return node.name as string;
  if (node.type === 'MemberAccess') {
    const base = exprKey(node.expression as Node);
    return base === undefined ? undefined : `${base}.${node.memberName as string}`;
  }
  return undefined;
}

function start(node: Node): number {
  return ((node.range as [number, number] | undefined) ?? [0, 0])[0];
}

/** True when a pqcKeyStatus member call in body reads slots 0 and 3 (registered, possessionProven) within body. */
function readsBoth(body: Node, call: Node, parentOf: ReadonlyMap<Node, Node>): boolean {
  const dest = destinationOf(call, parentOf.get(call));
  if (!dest) return false;
  return [0, 3].every((i) => {
    const name = dest.slots[i];
    return name !== undefined && isRead(body, name, dest.writers);
  });
}

function keyStatusCalls(body: Node): Node[] {
  const out: Node[] = [];
  walk(body, (n) => {
    const callee = n.type === 'FunctionCall' ? (n.expression as Node) : undefined;
    if (callee?.type === 'MemberAccess' && callee.memberName === 'pqcKeyStatus') out.push(n);
  });
  return out;
}

/** True when the body reverts on its own (require, revert): calling it as a statement is a guard. */
function reverts(body: Node): boolean {
  let yes = false;
  walk(body, (n) => {
    if (n.type === 'RevertStatement') yes = true;
    if (n.type === 'FunctionCall' && (n.expression as Node).type === 'Identifier' && ['require', 'revert'].includes((n.expression as Node).name as string)) yes = true;
  });
  return yes;
}

/** True when the call's answer decides the flow: inside require(...)/assert(...) or an if condition, possibly negated. */
function guards(call: Node, parentOf: ReadonlyMap<Node, Node>): boolean {
  let node = call;
  let up = parentOf.get(node);
  while (up?.type === 'UnaryOperation' || up?.type === 'BinaryOperation') {
    node = up;
    up = parentOf.get(node);
  }
  if (up?.type === 'IfStatement') return up.condition === node;
  return up?.type === 'FunctionCall' && (up.expression as Node).type === 'Identifier' && ['require', 'assert'].includes((up.expression as Node).name as string);
}

interface Helper {
  positions: number[];
  reverts: boolean;
}

/** Functions in the file whose own pqcKeyStatus call on parameter k reads both fields: name → parameter positions. */
function checkingHelpers(unit: Node): Map<string, Helper> {
  const out = new Map<string, Helper>();
  walk(unit, (fn) => {
    if (fn.type !== 'FunctionDefinition' || !fn.body || !fn.name) return;
    const params = ((fn.parameters as Node[] | undefined) ?? []).map((p) => p.name as string | undefined);
    const body = fn.body as Node;
    const parentOf = parents(body);
    for (const call of keyStatusCalls(body)) {
      const k = params.indexOf(exprKey((call.arguments as Node[])[0]));
      if (k < 0 || !readsBoth(body, call, parentOf)) continue;
      const seen = out.get(fn.name as string);
      out.set(fn.name as string, { positions: [...(seen?.positions ?? []), k], reverts: reverts(body) });
    }
  });
  return out;
}

/** True when the account of `call` was fully checked earlier in the same body. */
export function checkedEarlier(call: Node, body: Node, parentOf: ReadonlyMap<Node, Node>, unit: Node): boolean {
  const account = exprKey((call.arguments as Node[])[0]);
  if (account === undefined) return false;
  const at = start(call);
  const helpers = checkingHelpers(unit);
  let found = false;
  walk(body, (n) => {
    if (found || n.type !== 'FunctionCall' || n === call || start(n) >= at) return;
    const callee = n.expression as Node;
    const args = (n.arguments as Node[]) ?? [];
    if (callee.type === 'MemberAccess' && callee.memberName === 'pqcKeyStatus') {
      if (exprKey(args[0]) === account && readsBoth(body, n, parentOf)) found = true;
      return;
    }
    const name = callee.type === 'Identifier' ? (callee.name as string) : undefined;
    const helper = name ? helpers.get(name) : undefined;
    if (!helper?.positions.some((k) => exprKey(args[k]) === account)) return;
    const statement = parentOf.get(n)?.type === 'ExpressionStatement';
    found = (statement && helper.reverts) || guards(n, parentOf);
  });
  return found;
}
