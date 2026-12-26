import { randomInt, randomUUID } from 'node:crypto';
import { gosterimler as malKabulGosterimleri } from '../../../istemci/src/moduller/stok/izle.ts';
import type { GosterimTanimi } from '../../../istemci/src/ortak/gosterim/tipler.ts';
import { gosterimler } from '../../../istemci/src/moduller/arkon/izle.ts';
import { emirAc, firmaAc, kartAc, hammaddeGir, parcaKur, terminaleGonder, tesisGunu, tesisKur, yetkinlikVer, istasyonKonumu, PARCA_BASI_KG, type Kurulum } from './hazirlik.ts';
import { istemciAc } from './istemci.ts';
import { kararKur, kayitGovdesi, onayEkle, siparisEkle, talepBul, talepOku, teklifKur } from '../senaryolar/tedarik.ts';
import { rastgeleUret } from '../tohum.ts';
import { gosterimiYap } from '../../gosterim-ortak.ts';
import { expect, test } from '../../ortak.ts';

// 5207: gösterimin adımları asıl sunucuda ve asıl kayıtlarla da yürür. Ekran ya da kural değişip gösterim eskirse burada düşer.
// İstasyon, emir ve teslim açar; ekran testlerinin ortak örnek verisinde değil, tıklama turunun kendi veritabanında koşar.
test.use({ viewport: { width: 1280, height: 800 } });
const TANIM = gosterimler[0]!;

test.describe('terminal', () => {
test.use({ hesap: 'ornek.operator1' });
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
});

// Talepten siparişe satın almanın kendi uçlarıyla: mal kabulde açık bir sipariş satırı bırakır.
async function siparisVer({ i, r, bugun }: Kurulum, malzemeNo: number, miktar: number, tedarikci: { id: number; ad: string }): Promise<void> {
  const id = randomUUID(), yol = `/satin-alma-talepleri/${id}`;
  await i.yaz('ornek.depo', '/satin-alma-talepleri/hizli-ac', { id, tur: 'malzeme', ihtiyacTarihi: null, aciklama: r.kod('talep'), kalemler: [{ malzemeNo, ad: '', birim: '', miktar: String(miktar), aciklama: '' }] });
  const acilis = await i.oku('ornek.satinalma', '/satin-alma-acilis') as { kullanici: { id: number } };
  let t = talepBul(acilis, id);
  if (t.durum === 'talep_onayda') t = talepOku(await i.yaz('ornek.mudur', `${yol}/talep-onayi`, { sonuc: 'onay', notlar: '', surum: t.surum }));
  const teklif = teklifKur(t, { firmaId: tedarikci.id, ad: tedarikci.ad }, r, bugun);
  t = talepOku(await i.yaz('ornek.satinalma', `${yol}/kaydet`, kayitGovdesi(t, { durum: 'degerlendirme', teklifler: [teklif] })));
  t = talepOku(await i.yaz('ornek.satinalma', `${yol}/kaydet`, kayitGovdesi(t, { durum: 'onayda', karar: kararKur(String(teklif['id']), acilis.kullanici.id, bugun) })));
  t = talepOku(await i.yaz('ornek.mudur', `${yol}/kaydet`, onayEkle(t, 'onay', '')));
  await i.yaz('ornek.satinalma', `${yol}/kaydet`, siparisEkle(t, r.kod('siparis'), bugun));
}

test.describe('mal kabul', () => {
  test.use({ hesap: 'ornek.depo' });
  test('mal kabul gösteriminin adımları asıl sunucuda aynı sonucu verir', async ({ page, ac, ag, playwright }) => {
    test.setTimeout(120_000);
    const i = istemciAc(playwright);
    const kurulum = { i, r: rastgeleUret(randomInt(1_000_000)), bugun: tesisGunu() };
    const tedarikci = await firmaAc(kurulum, 'tedarikci');
    await i.yaz('ornek.satinalma', '/satin-alma-tedarikcileri/kaydet', { firmaId: tedarikci.id, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null });
    // Örnekteki gibi: 30'luk iki açık sipariş. Hazırlığın hammaddesi kilogramla tutulur.
    const [ilk, ikinci] = [await kartAc(kurulum, 'hammadde'), await kartAc(kurulum, 'hammadde')];
    for (const kart of [ilk, ikinci]) await siparisVer(kurulum, kart.no, 30, tedarikci);
    // Numarayı sunucu verir.
    const acik = await i.oku('ornek.depo', '/stok/acik-siparis-satirlari') as { satirlar: { malzemeId: number; siparisNo: string }[] };
    const siparisNo = acik.satirlar.find((s) => s.malzemeId === ilk.no)?.siparisNo ?? '';
    await i.kapat();

    const adlar = [['ORN-SIP-101', siparisNo], ['ORN çubuk Ø50', ilk.ad], ['ORN levha', ikinci.ad], ['levha', ikinci.ad], ['30 adet', '30 kg'], ['ORN-IRS-', kurulum.r.kod('irs')]] as const;
    const tanim = JSON.parse(adlar.reduce((t, [ornek, asil]) => t.replaceAll(ornek, asil), JSON.stringify(malKabulGosterimleri[0]!))) as GosterimTanimi;
    await ac(tanim.yol);
    await gosterimiYap(page, tanim);
    expect(ag.hatalar.filter((h) => !/409/.test(h))).toEqual([]);
  });
});
