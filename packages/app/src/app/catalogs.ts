import type { LocaleCode, MessageCatalog } from '@xmlens/core';
import enCatalog from '../../../../locales/en.json';
import jaCatalog from '../../../../locales/ja.json';

export const CATALOGS: Readonly<Record<LocaleCode, MessageCatalog>> = {
  en: enCatalog,
  ja: jaCatalog,
};
