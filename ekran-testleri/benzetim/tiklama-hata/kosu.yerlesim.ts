import { test } from '@playwright/test';
import { TUR_SURESI, turuKos } from '../tiklama/kosu.ts';
import { YERLESIM_TURU } from './senaryolar/liste.ts';

test('yerleşim turu', async ({ playwright, browser }) => {
  test.setTimeout(TUR_SURESI);
  await turuKos(YERLESIM_TURU, { playwright, browser });
});
