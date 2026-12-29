import { test } from '@playwright/test';
import { TUR_SURESI, turuKos } from './kosu.ts';
import { KISA_TUR } from './senaryolar/liste.ts';
import { LOT_SENARYOLARI } from '../tiklama-lot/senaryolar/liste.ts';

test('kısa tur', async ({ playwright, browser }) => {
  test.setTimeout(TUR_SURESI);
  await turuKos(KISA_TUR, { playwright, browser, lotSenaryolari: LOT_SENARYOLARI });
});
