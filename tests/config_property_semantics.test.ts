import { describe, expect, it } from 'vite-plus/test';

import {
  isExemptionArrayKey,
  isPathExemptionField,
  isRatchetedExemptionField,
  serializeExemptionItem
} from '../src/core/configPropertySemantics.ts';

describe('configPropertySemantics', () => {
  describe('isExemptionArrayKey', () => {
    it('matches exemption, exclusion, and allowlist keys', () => {
      const matchingKeys = [
        'exemptRules',
        'disabledRules',
        'ignoreDependencies',
        'languageExemptions',
        'allowedDatabaseDirs',
        'allowListCustom',
        'allowsDirectImports',
        'safeTemplateFunctions',
        'acknowledgedDegradations',
        'domainExemptTokens',
        'infraIdWhitelist',
        'customAllowList'
      ];
      for (const key of matchingKeys) {
        expect(isExemptionArrayKey(key)).toBe(true);
      }
    });

    it('rejects non-exemption configuration keys', () => {
      const nonMatchingKeys = ['srcRoots', 'plugins', 'testFilePatterns', 'enabled', 'rules'];
      for (const key of nonMatchingKeys) {
        expect(isExemptionArrayKey(key)).toBe(false);
      }
    });
  });

  describe('isPathExemptionField', () => {
    it('matches spatial path and glob exemption fields', () => {
      const pathFields = [
        'dataRoots',
        'demoRoots',
        'cliRoots',
        'languageExemptions',
        'exemptPaths',
        'exemptFiles',
        'exemptCssFiles',
        'exemptSvgPaths',
        'exemptSelectStarPaths',
        'ignoreGlobs',
        'exemptGlobs',
        'ignorePatterns',
        'ignoredPatterns',
        'ignoreFiles',
        'ignoredDirs',
        'allowedDatabaseDirs',
        'allowedDatabaseFiles'
      ];
      for (const key of pathFields) {
        expect(isPathExemptionField(key)).toBe(true);
      }
    });

    it('rejects non-exemption roots and discrete rule exemption keys', () => {
      const nonPathFields = [
        'srcRoots',
        'testRoots',
        'e2eRoots',
        'scriptsRoots',
        'testFilePatterns',
        'exemptRules',
        'disabledRules',
        'ignoreDependencies'
      ];
      for (const key of nonPathFields) {
        expect(isPathExemptionField(key)).toBe(false);
      }
    });
  });

  describe('isRatchetedExemptionField', () => {
    it('satisfies union invariant isPathExemptionField(k) || isExemptionArrayKey(k)', () => {
      const sampleKeys = [
        'dataRoots',
        'demoRoots',
        'cliRoots',
        'languageExemptions',
        'exemptRules',
        'disabledRules',
        'ignoreDependencies',
        'exemptGlobs',
        'ignoredPatterns',
        'srcRoots',
        'plugins',
        'enabled'
      ];
      for (const key of sampleKeys) {
        expect(isRatchetedExemptionField(key)).toBe(
          isPathExemptionField(key) || isExemptionArrayKey(key)
        );
      }
    });
  });

  describe('serializeExemptionItem', () => {
    it('serializes strings, primitives, and objects deterministically', () => {
      expect(serializeExemptionItem('js/structured-clone')).toBe('js/structured-clone');
      expect(serializeExemptionItem(42)).toBe('42');
      expect(serializeExemptionItem({ glob: 'src/legacy/**', reason: 'Legacy adapter' })).toBe(
        '{"glob":"src/legacy/**","reason":"Legacy adapter"}'
      );
      expect(serializeExemptionItem({ reason: 'Legacy adapter', glob: 'src/legacy/**' })).toBe(
        serializeExemptionItem({ glob: 'src/legacy/**', reason: 'Legacy adapter' })
      );
      expect(serializeExemptionItem({ glob: 'a', reason: '1' })).not.toBe(
        serializeExemptionItem({ glob: 'b', reason: '2' })
      );
    });
  });
});
