import { parseSchematron, validateSchematron, checkWellFormedness } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import { listProfiles, loadProfileFiles, readProfileText } from './registry';

const EXPECTED = ['akn', 'cvrf', 'generic', 'legalruleml', 'xliff'];

describe('bundled profile packs', () => {
  it('lists the five packs', async () => {
    const profiles = await listProfiles();
    expect(profiles.map((p) => p.id)).toEqual(EXPECTED);
  });

  it('ships a PROVENANCE.md that states nothing third-party is bundled', async () => {
    for (const profile of await listProfiles()) {
      const text = await readProfileText(profile, 'PROVENANCE.md');
      expect(text, profile.id).toContain('Third-party files bundled:** none');
      expect(profile.files.some((f) => f.role === 'provenance')).toBe(true);
    }
  });

  it('has well-formed samples and Schematron files that parse', async () => {
    for (const profile of await listProfiles()) {
      for (const file of profile.files) {
        if (file.role === 'provenance') continue;
        const text = await readProfileText(profile, file.path);
        const wf = checkWellFormedness(text);
        expect(wf.wellFormed, `${profile.id}/${file.path}`).toBe(true);
        if (file.role === 'schematron') {
          const parsed = parseSchematron(text);
          expect(parsed.ok, `${profile.id}/${file.path}`).toBe(true);
        }
      }
    }
  });

  it('loads every pack file as bytes', async () => {
    for (const profile of await listProfiles()) {
      const files = await loadProfileFiles(profile);
      expect(files.length).toBe(profile.files.length + 1);
      expect(files.every((f) => f.bytes.length > 0)).toBe(true);
    }
  });

  async function findings(profileId: string, schPath: string, xml: string): Promise<string[]> {
    const profile = (await listProfiles()).find((p) => p.id === profileId);
    if (!profile) throw new Error(profileId);
    const parsed = parseSchematron(await readProfileText(profile, schPath));
    if (!parsed.ok) throw new Error('schematron parse');
    const result = validateSchematron(parsed.schema, xml);
    return result.findings.filter((f) => f.kind === 'failed-assert').map((f) => f.text);
  }

  it('samples satisfy their own rules', async () => {
    const cases: [string, string, string][] = [
      ['akn', 'schematron/akn-checks.sch', 'samples/sample-act.xml'],
      ['xliff', 'schematron/xliff12-checks.sch', 'samples/sample-1.2.xlf'],
      ['xliff', 'schematron/xliff2-checks.sch', 'samples/sample-2.0.xlf'],
      ['legalruleml', 'schematron/legalruleml-checks.sch', 'samples/sample-legalruleml.xml'],
      ['cvrf', 'schematron/cvrf-checks.sch', 'samples/sample-cvrf.xml'],
      ['generic', 'schematron/items.sch', 'samples/items.xml'],
    ];
    for (const [id, sch, sample] of cases) {
      const profile = (await listProfiles()).find((p) => p.id === id);
      if (!profile) throw new Error(id);
      expect(await findings(id, sch, await readProfileText(profile, sample)), sample).toEqual([]);
    }
  });

  it('rules report realistic mistakes', async () => {
    const akn = (body: string): string =>
      `<akomaNtoso xmlns="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"><act><body>${body}</body></act></akomaNtoso>`;
    expect(
      (
        await findings(
          'akn',
          'schematron/akn-checks.sch',
          akn('<article eId="a"/><article eId="a"/>'),
        )
      ).length,
    ).toBeGreaterThan(0);
    expect(
      (
        await findings(
          'akn',
          'schematron/akn-checks.sch',
          akn('<article eId="a"><p><ref href="#nope">x</ref></p></article>'),
        )
      ).length,
    ).toBeGreaterThan(0);
    const xl =
      '<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" version="1.2"><file original="a"><body><trans-unit id="1"/><trans-unit id="1"><source>s</source></trans-unit></body></file></xliff>';
    const xlFindings = await findings('xliff', 'schematron/xliff12-checks.sch', xl);
    expect(xlFindings.length).toBeGreaterThanOrEqual(4);
    const cv =
      '<cvrfdoc xmlns="http://docs.oasis-open.org/csaf/ns/csaf-cvrf/v1.2/cvrf"><DocumentTitle>t</DocumentTitle></cvrfdoc>';
    expect((await findings('cvrf', 'schematron/cvrf-checks.sch', cv)).length).toBe(3);
  });
});
