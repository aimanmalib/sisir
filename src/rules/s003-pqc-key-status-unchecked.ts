import { isRead, walk, type Node } from './ast.js';
import { asLowLevelCall, callsPrecompile, destinationOf, type Destination } from './calls.js';
import { bodyRule, type BodyScope } from './body-rule.js';
import { callSites, enclosing, handedIdentifiers, returnedAt } from './callers.js';
import { qorechain } from './qorechain.js';
import { checkedEarlier } from './s003-checked-earlier.js';
import type { DetailRef } from './text.js';

const FN = 'pqcKeyStatus';
const [REGISTERED, , , PROVEN] = qorechain.pqcKeyStatusFields;
const GUARDS: readonly [number, string][] = [
  [0, REGISTERED as string],
  [3, PROVEN as string],
];

/** A field the function hands back to its caller instead of checking it: at these output positions. */
interface Handed {
  field: string;
  positions: number[];
}

function unread(fields: string[]): DetailRef {
  return { key: fields.length > 1 ? 'unreadMany' : 'unreadOne', values: { fields } };
}

/**
 * Sorts the guard fields of one destination: read here (not just returned), handed back to the caller, or
 * neither. `read(i)` answers for slot i; a slot counts as handed when the function returns its variable.
 */
function sortFields(scope: BodyScope, slotName: (i: number) => string | undefined, read: (i: number) => boolean) {
  const missing: string[] = [];
  const handed: Handed[] = [];
  for (const [i, field] of GUARDS) {
    if (read(i)) continue;
    const name = slotName(i);
    const positions = name ? returnedAt(scope.owner, name) : [];
    if (positions.length) handed.push({ field, positions });
    else missing.push(field);
  }
  return { missing, handed };
}

/**
 * One hop: each call to the wrapper in this file must read the outputs that carry the handed fields. A caller that
 * passes them on again, or uses the call in a way we cannot follow, is not judged.
 */
function checkCallers(scope: BodyScope, handed: Handed[]): void {
  if (!handed.length) return;
  for (const call of callSites(scope.unit, scope.owner, scope.unitParents)) {
    const dest = destinationOf(call, scope.unitParents.get(call));
    const caller = enclosing(call, scope.unitParents).owner;
    if (!dest || !caller) continue;
    const body = caller.body as Node;
    const fields = handed
      .filter(({ positions }) =>
        positions.every((p) => {
          const name = dest.slots[p];
          return !name || (!isRead(body, name, dest.writers) && !returnedAt(caller, name).length);
        }),
      )
      .map((h) => h.field);
    if (fields.length) scope.report(call, unread(fields));
  }
}

/** abi.decode(data, (...)) calls under body that decode the given variable. */
function decodesOf(body: Node, data: string): Node[] {
  const out: Node[] = [];
  walk(body, (node) => {
    if (node.type !== 'FunctionCall') return;
    const callee = node.expression as Node;
    const first = node.arguments[0] as Node | undefined;
    if (callee.type === 'MemberAccess' && callee.memberName === 'decode' && callee.expression.name === 'abi' && first?.type === 'Identifier' && first.name === data) {
      out.push(node);
    }
  });
  return out;
}

/** Number of types an abi.decode call asks for. */
function typeCount(decode: Node): number {
  const types = decode.arguments[1] as Node | undefined;
  return types?.type === 'TupleExpression' ? types.components.length : 1;
}

/** True when the variable in slot i of dest is read in the body, not counting a bare return of it. */
function readHere(scope: BodyScope, dest: Destination, i: number): boolean {
  const name = dest.slots[i];
  return name !== undefined && isRead(scope.body, name, [...dest.writers, ...handedIdentifiers(scope.owner)]);
}

/**
 * Judges every decode of one answer together: a field counts as read when any decode reads it, so a head-only
 * decode followed by a full one is not flagged. Without a decode that reaches possessionProven, each short decode
 * is reported; otherwise the first full decode carries the unread fields, and fields it returns go to its callers.
 */
function reportDecodes(scope: BodyScope, decodes: Node[]): void {
  const destOf = (d: Node): Destination | undefined => destinationOf(d, scope.parentOf.get(d));
  const short = decodes.filter((d) => typeCount(d) < 4);
  const full = decodes.filter((d) => typeCount(d) >= 4);
  if (!full.length) {
    for (const d of short) scope.report(d, { key: 'decodesFew', values: { count: typeCount(d), field: PROVEN as string } });
    return;
  }
  // A full decode whose values go nowhere we can follow (returned whole, passed on) is not judged, as before.
  const anchor = full.find((d) => destOf(d) !== undefined);
  if (!anchor) return;
  const read = (i: number): boolean =>
    decodes.some((d) => {
      const dest = typeCount(d) > i ? destOf(d) : undefined;
      return dest !== undefined && readHere(scope, dest, i);
    });
  const { missing, handed } = sortFields(scope, (i) => destOf(anchor)?.slots[i], read);
  if (missing.length) scope.report(anchor, unread(missing));
  checkCallers(scope, handed);
}

/** S003: a pqcKeyStatus result is used without reading both registered and possessionProven. */
export const s003 = bodyRule('S003', (scope) => {
  const { body, bindings, parentOf } = scope;
  walk(body, (node) => {
    if (node.type !== 'FunctionCall') return;
    const callee = node.expression as Node;
    if (callee.type === 'MemberAccess' && callee.memberName === FN) {
      const dest = destinationOf(node, parentOf.get(node));
      if (!dest) return;
      const { missing, handed } = sortFields(scope, (i) => dest.slots[i], (i) => readHere(scope, dest, i));
      if (missing.length && !checkedEarlier(node, body, parentOf, scope.unit)) scope.report(node, unread(missing));
      checkCallers(scope, handed);
      return;
    }
    const call = asLowLevelCall(node);
    if (!call || !callsPrecompile(call, FN, bindings)) return;
    const data = destinationOf(node, parentOf.get(node))?.slots[1];
    if (data === undefined) return;
    reportDecodes(scope, decodesOf(body, data));
  });
});
