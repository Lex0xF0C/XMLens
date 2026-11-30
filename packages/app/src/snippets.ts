export type BasicSnippetId = 'xmlDecl' | 'comment' | 'cdata' | 'stylesheet' | 'xmlns';

export type SnippetLabelKey =
  | 'snippets.xmlDecl'
  | 'snippets.comment'
  | 'snippets.cdata'
  | 'snippets.stylesheet'
  | 'snippets.xmlns';

export interface XmlSnippetDefinition {
  readonly id: BasicSnippetId;
  readonly labelKey: SnippetLabelKey;
  readonly text: string;
  /** Caret/selection start offset relative to `text`. */
  readonly selectionAnchor: number;
  /** Caret/selection end offset relative to `text`. */
  readonly selectionHead: number;
}

export const BASIC_XML_SNIPPETS: readonly XmlSnippetDefinition[] = [
  {
    id: 'xmlDecl',
    labelKey: 'snippets.xmlDecl',
    text: '<?xml version="1.0" encoding="UTF-8"?>',
    selectionAnchor: '<?xml version="1.0" encoding="UTF-8"?>'.length,
    selectionHead: '<?xml version="1.0" encoding="UTF-8"?>'.length,
  },
  {
    id: 'comment',
    labelKey: 'snippets.comment',
    text: '<!-- comment -->',
    selectionAnchor: 5,
    selectionHead: 12,
  },
  {
    id: 'cdata',
    labelKey: 'snippets.cdata',
    text: '<![CDATA[]]>',
    selectionAnchor: 9,
    selectionHead: 9,
  },
  {
    id: 'stylesheet',
    labelKey: 'snippets.stylesheet',
    text: '<?xml-stylesheet type="text/xsl" href="style.xsl"?>',
    selectionAnchor: 39,
    selectionHead: 48,
  },
  {
    id: 'xmlns',
    labelKey: 'snippets.xmlns',
    text: 'xmlns:ns="https://example.org/ns"',
    selectionAnchor: 10,
    selectionHead: 32,
  },
];

export function findSnippetById(id: string): XmlSnippetDefinition | undefined {
  return BASIC_XML_SNIPPETS.find((snippet) => snippet.id === id);
}
