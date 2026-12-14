// -----------------------------------------------------------------------------
// Just enough XML for the answers of My Cloud OS: flat elements, no namespace,
// no element nested in one of the same name. A regular-expression reader
// keeps the image free of any parser dependency; everything it returns is a
// trimmed string, or null when the element is missing.
// -----------------------------------------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Decode the five XML entities and numeric references. */
export function decode(text) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    if (entity[0] === '#') {
      const code =
        entity[1] === 'x' || entity[1] === 'X'
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    }
    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

const escapeTag = (tag) => tag.replace(/[^A-Za-z0-9_.-]/g, '');

/**
 * Every `<tag ...>inner</tag>` of a document, in order.
 * @returns {Array<{ attributes: Record<string, string>, inner: string }>}
 */
export function elements(xml, tag) {
  const name = escapeTag(tag);
  const pattern = new RegExp(`<${name}(\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, 'g');
  const found = [];
  for (const match of String(xml ?? '').matchAll(pattern)) {
    const attributes = {};
    for (const attribute of (match[1] ?? '').matchAll(/([A-Za-z_][\w.-]*)\s*=\s*"([^"]*)"/g)) {
      attributes[attribute[1]] = decode(attribute[2]);
    }
    found.push({ attributes, inner: match[2] });
  }
  return found;
}

/** The text of the first `<tag>` of a document (empty elements included), null when absent. */
export function text(xml, tag) {
  const name = escapeTag(tag);
  const source = String(xml ?? '');
  if (new RegExp(`<${name}(\\s[^>]*)?/>`).test(source) && !source.includes(`</${name}`)) {
    return '';
  }
  const [first] = elements(source, name);
  if (!first) {
    return null;
  }
  // CDATA sections are taken as is; elsewhere tags go, then entities are decoded.
  return first.inner
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) =>
      part.startsWith('<![CDATA[') ? part.slice(9, -3) : decode(part.replace(/<[^>]+>/g, '')),
    )
    .join('')
    .trim();
}

/** Whether a body looks like an XML document (and not the HTML login page). */
export const isXml = (body) => {
  const head = String(body ?? '')
    .trimStart()
    .slice(0, 200)
    .toLowerCase();
  return head.startsWith('<') && !head.startsWith('<!doctype html') && !head.startsWith('<html');
};
