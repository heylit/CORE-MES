import { randomInt } from 'node:crypto';
import { gosterimler } from '../../../istemci/src/moduller/arkon/izle.ts';
import { emirAc, hammaddeGir, parcaKur, terminaleGonder, tesisGunu, tesisKur, yetkinlikVer, istasyonKonumu, PARCA_BASI_KG } from './hazirlik.ts';
import { istemciAc } from './istemci.ts';
import { rastgeleUret } from '../tohum.ts';
import { gosterimiYap } from '../../gosterim-ortak.ts';
import { expect, test } from '../../ortak.ts';

// 5207: gösterimin adımları asıl sunucuda ve asıl kayıtlarla da yürür. Ekran ya da kural değişip gösterim eskirse burada düşer.
// İstasyon, emir ve teslim açar; ekran testlerinin ortak örnek verisinde değil, tıklama turunun kendi veritabanında koşar.
test.use({ hesap: 'ornek.operator1', viewport: { width: 1280, height: 800 } });
const TANIM = gosterimler[0]!;

test('Üretim Terminali gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
  test.setTimeout(120_000);
  const i = istemciAc(playwright);
  const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
  const tesis = await tesisKur(kurulum);
  await yetkinlikVer(i, [tesis]);
  const parca = await parcaKur(kurulum, tesis);
  // Örnekteki gibi: 30 adetlik iş, malzemesi yolda; ardında sıradaki iş.
  const [adet, siradaki] = [30, 12];
  const emir = await emirAc(kurulum, parca, adet);
  await terminaleGonder(i, emir.isEmirleri);
  const sonraki = await emirAc(kurulum, parca, siradaki);
  await terminaleGonder(i, sonraki.isEmirleri);
  await hammaddeGir(kurulum, parca, adet * PARCA_BASI_KG, tesis.freze.id);
  await i.yaz('ornek.depo', '/stok/teslimler/gonder', {
    malzemeId: parca.hammaddeNo, miktar: String(adet * PARCA_BASI_KG), statuId: null, uretimEmriId: emir.id, kartOnayi: true,
    kaynak: { konumId: await istasyonKonumu(i, tesis.freze.id) }, hedef: { istasyonId: tesis.torna.id }, kaynakKimligi: kurulum.r.kod('teslim'),
  });
  await i.kapat();

  await page.addInitScript((kod) => { localStorage.setItem('arkon:station', JSON.stringify(kod)); }, tesis.torna.kod);
  await ac('/uretim-terminali');
  await expect(page.getByRole('heading', { name: emir.no })).toBeVisible({ timeout: 30_000 });
  await gosterimiYap(page, TANIM);
  expect(ag.hatalar).toEqual([]);
});
