import { bodyBindings, fileBindings, isBodyOwner, parents, type Node } from './ast.js';
import type { Rule, RuleContext } from './types.js';

/** What a rule sees for one function or modifier body. */
export interface BodyScope {
  body: Node;
  /** The function or modifier that owns the body. */
  owner: Node;
  bindings: ReadonlyMap<string, Node>;
  parentOf: ReadonlyMap<Node, Node>;
  /** The whole file and its parent links, for rules that look one hop out to callers. */
  unit: Node;
  unitParents: ReadonlyMap<Node, Node>;
  report: RuleContext['report'];
}

/** Builds a rule that inspects each function and modifier body with resolved bindings and parent links. */
export function bodyRule(id: string, inspect: (scope: BodyScope) => void): Rule {
  return {
    id,
    create(context) {
      let file = new Map<string, Node>();
      let unit: Node = { type: 'SourceUnit', children: [] };
      let unitParents: Map<Node, Node> | undefined;
      const onBody = (owner: Node): void => {
        if (!isBodyOwner(owner)) return;
        const body = owner.body as Node;
        unitParents ??= parents(unit);
        inspect({ body, owner, bindings: bodyBindings(body, file), parentOf: parents(body), unit, unitParents, report: context.report });
      };
      return {
        SourceUnit(node) {
          unit = node as Node;
          unitParents = undefined;
          file = fileBindings(unit);
        },
        FunctionDefinition: (node) => onBody(node as Node),
        ModifierDefinition: (node) => onBody(node as Node),
      };
    },
  };
}
