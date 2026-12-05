import { describe, expect, it } from 'vitest';
import { prepareProjectSavePath } from './savePath';

describe('prepareProjectSavePath', () => {
  it('normalizes separators and rejects invalid paths', () => {
    expect(prepareProjectSavePath(' docs\\a.xml ')).toBe('docs/a.xml');
    expect(prepareProjectSavePath('')).toBeNull();
    expect(prepareProjectSavePath('../x.xml')).toBeNull();
    expect(prepareProjectSavePath('/abs.xml')).toBeNull();
  });
});
