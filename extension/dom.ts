// Typed lookups for the extension's own pages. Every id and selector here is
// in the page's HTML, so a missing one is a bug: it throws instead of
// returning null.

type ElementType<T extends Element> = abstract new (...args: never[]) => T;

/** The element `selector` finds in `root`, which must be a `type`. */
export function find<T extends Element>(root: ParentNode, selector: string, type: ElementType<T>): T {
  const node = root.querySelector(selector);
  if (!(node instanceof type)) throw new Error(`Site Blocker: no ${type.name} matches ${selector}`);
  return node;
}

/** The element with this id, which must be a `type`. */
export function byId<T extends Element>(id: string, type: ElementType<T>): T {
  return find(document, `#${id}`, type);
}

/** A copy of the <template> with this id, ready to fill and insert. */
export function cloneTemplate(id: string): DocumentFragment {
  return byId(id, HTMLTemplateElement).content.cloneNode(true) as DocumentFragment;
}

/** Puts `text` in every [data-field] named `field` under `root`. */
export function fill(root: ParentNode, field: string, text: string | number): void {
  for (const node of root.querySelectorAll(`[data-field="${field}"]`)) node.textContent = String(text);
}
