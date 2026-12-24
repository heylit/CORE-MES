import { test } from '@playwright/test';
import { TUR_SURESI, turuKos } from '../tiklama/kosu.ts';
import { HATA_TURU } from './senaryolar/liste.ts';

test('hata yapan insan turu', async ({ playwright, browser }) => {
  test.setTimeout(TUR_SURESI);
  await turuKos(HATA_TURU, { playwright, browser });
});
