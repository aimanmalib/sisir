import { isBodyOwner, isNode, walk, type Node } from './ast.js';

/**
 * One hop to the callers of a function in the same file, for rules where a wrapper hands a value back or takes it
 * as a parameter. Calls are matched by name and argument count: `fn(...)`, `this.fn(...)` or `Holder.fn(...)` where
 * Holder is the contract or library that declares fn.
 */

/** The function or modifier around node, and the contract around that. */
export function enclosing(node: Node, parentOf: ReadonlyMap<Node, Node>): { owner?: Node; contract?: Node } {
  let owner: Node | undefined;
  for (let n = parentOf.get(node); n; n = parentOf.get(n)) {
    if (!owner && isBodyOwner(n)) owner = n;
    if (n.type === 'ContractDefinition') return { ...(owner ? { owner } : {}), contract: n };
  }
  return owner ? { owner } : {};
}

/** Calls under unit that name fn, outside fn itself. */
export function callSites(unit: Node, fn: Node, parentOf: ReadonlyMap<Node, Node>): Node[] {
  const holder = enclosing(fn, parentOf).contract?.name as string | undefined;
  const arity = ((fn.parameters as Node[]) ?? []).length;
  const out: Node[] = [];
  walk(unit, (node) => {
    if (node.type !== 'FunctionCall' || (node.arguments as Node[]).length !== arity) return;
    const callee = node.expression as Node;
    const named =
      (callee.type === 'Identifier' && callee.name === fn.name) ||
      (callee.type === 'MemberAccess' &&
        callee.memberName === fn.name &&
        isNode(callee.expression) &&
        callee.expression.type === 'Identifier' &&
        (callee.expression.name === 'this' || callee.expression.name === holder));
    if (named && enclosing(node, parentOf).owner !== fn) out.push(node);
  });
  return out;
}

/** Positions of fn's outputs that carry name: a named return parameter, or a return statement that names it. */
export function returnedAt(fn: Node, name: string): number[] {
  const out = new Set<number>();
  ((fn.returnParameters as (Node | null)[] | null) ?? []).forEach((p, i) => {
    if (p?.name === name) out.add(i);
  });
  for (const r of returnStatements(fn)) {
    const e = r.expression as Node | undefined;
    if (e?.type === 'Identifier' && e.name === name) out.add(0);
    if (e?.type === 'TupleExpression')
      (e.components as (Node | null)[]).forEach((c, i) => {
        if (c?.type === 'Identifier' && c.name === name) out.add(i);
      });
  }
  return [...out];
}

/** Identifiers that fn returns as they are (`return x;` or a component of `return (x, y);`): handed on, not read. */
export function handedIdentifiers(fn: Node): Node[] {
  const out: Node[] = [];
  for (const r of returnStatements(fn)) {
    const e = r.expression as Node | undefined;
    if (e?.type === 'Identifier') out.push(e);
    if (e?.type === 'TupleExpression') for (const c of e.components as (Node | null)[]) if (c?.type === 'Identifier') out.push(c);
  }
  return out;
}

function returnStatements(fn: Node): Node[] {
  const out: Node[] = [];
  if (isNode(fn.body)) walk(fn.body as Node, (n) => void (n.type === 'ReturnStatement' && out.push(n)));
  return out;
}
