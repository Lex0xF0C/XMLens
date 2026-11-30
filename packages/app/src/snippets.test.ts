import { describe, expect, it } from 'vitest';
import enCatalog from '../../../locales/en.json';
import { BASIC_XML_SNIPPETS, findSnippetById } from './snippets';

describe('BASIC_XML_SNIPPETS', () => {
  it('defines valid non-empty snippets with localized keys and in-bounds selection ranges', () => {
    expect(BASIC_XML_SNIPPETS.length).toBeGreaterThanOrEqual(4);
    for (const snippet of BASIC_XML_SNIPPETS) {
      expect(snippet.labelKey in enCatalog).toBe(true);
      expect(snippet.text.length).toBeGreaterThan(0);
      expect(snippet.selectionAnchor).toBeGreaterThanOrEqual(0);
      expect(snippet.selectionAnchor).toBeLessThanOrEqual(snippet.selectionHead);
      expect(snippet.selectionHead).toBeLessThanOrEqual(snippet.text.length);
      expect(findSnippetById(snippet.id)).toEqual(snippet);
    }
    expect(findSnippetById('nonexistent')).toBeUndefined();
  });
});
