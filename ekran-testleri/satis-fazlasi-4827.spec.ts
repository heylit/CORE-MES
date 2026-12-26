import type { Page } from '@playwright/test';
import { siparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import { fazlaAyrintisiCevabi, type FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { sevkiyatIsleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { birlesikSiparisCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { expect, kutusundanTasanlar, tasmaOlc, test } from './ortak.ts';

// 4827 D3: siparişten fazla sevke alınan, satış siparişleri listesinde ve sevk işlerinde görünür; rozet sevk kalemlerini açar, "Fazla doğru"
// kapatır. Veriler sentetiktir (ORN-), sözleşmeye karşı doğrulanır; veritabanına yazılmaz.
const NO = 'ORN-SS-4827';
const ozet = (kabul: boolean): FazlaOzeti => ({
  istenen: '40', gerceklesen: '52', birim: 'adet', fazla: '12', bildirilen: 0, durum: kabul ? 'kabul' : 'acik',
  kabul: kabul ? { kisiAd: 'ORN Sevkiyat Görevlisi', zaman: '2026-12-23T10:00:00.000000+03:00', aciklama: null } : null,
});
const liste = birlesikSiparisCevabi.parse({
  toplam: 1, sayfa: 1, sayfaBoyu: 50, kumeler: [], senkronOncesi: 0,
  satirlar: [{
    kaynak: 'core', eksik: null, id: 4827, no: NO, durum: 'onayli', firmaId: 7, firmaAd: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', firmaKodu: null, musteriSiparisNo: null, siparisTarihi: '2026-12-01', termin: '2026-12-20',
    paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null, odemeVadesiGun: null, araToplam: null, kdvTutari: null, genelToplam: null,
    iptalNedeni: null, olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null, onayZamani: '2026-12-01T10:00:00+03:00', surum: 2, arsiv: null,
    kalemler: [{ id: 71, sira: 1, malzemeKodu: 'ORN-FLANS', malzemeAdi: 'ORN Flanş', birim: 'adet', miktar: '40.000', birimFiyat: null, tutar: null, termin: null, siparisBirimi: null }],
  }],
});
const asamalar = (kabul: boolean) => siparisAsamalariCevabi.parse({ asamalar: [{ siparisId: 4827, asama: 'kismi-sevk', terminRiski: null, kalemler: [{ satirId: 71, sevkEdilen: 30, yolda: 22, fazla: ozet(kabul) }] }] });
const ayrinti = (kabul: boolean) => fazlaAyrintisiCevabi.parse({
  belgeNo: NO, kalemAdi: 'ORN Flanş', firmaAd: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', ozet: ozet(kabul), bildirimIdler: [91, 92], teslimler: [],
  hareketler: [
    { anahtar: 'sevk:92', tur: 'sevk', belgeNo: null, malKabulId: null, miktar: '22', birim: 'adet', zaman: '2026-12-23T09:30:00.000000+03:00', kisiAd: 'ORN Sevkiyat Görevlisi', engel: null,
      sevk: { is: { id: 6, tarih: '2026-12-24', durum: 'planlandi' }, cikti: false, emirNo: 'ORN-UE-4827/2', teslim: null } },
    { anahtar: 'sevk:91', tur: 'sevk', belgeNo: null, malKabulId: null, miktar: '30', birim: 'adet', zaman: '2026-12-20T09:30:00.000000+03:00', kisiAd: 'ORN Sevkiyat Görevlisi', engel: 'Depo çıkışı yapıldı; önce çıkış geri alınır.',
      sevk: { is: { id: 5, tarih: '2026-12-21', durum: 'tamamlandi' }, cikti: true, emirNo: 'ORN-UE-4827/1', teslim: null } },
  ],
});
const isler = (kabul: boolean) => sevkiyatIsleriCevabi.parse({
  satirlar: [2, 1].map((n) => ({
    anahtar: `kalem:${String(90 + n)}`, kalemId: 90 + n, kaynak: 'urun', yon: 'gidis', asama: 'havuzda', hazirTarihi: null, istenenTarih: null, uretimEmriId: 60 + n, emirNo: `ORN-UE-4827/${String(n)}`,
    isEmriId: null, opNo: null, adim: null, ilerleme: null, siparisNo: NO, malzemeNo: 5, malzemeAd: 'ORN Flanş', adet: '22', birim: 'adet', firmaId: 9, firmaAd: 'ORN Uzun Adlı Müşteri Sanayi ve Ticaret Firması', noktaId: 3,
    tasima: 'biz', elleTuru: null, aciklama: null, is: null, depo: null, erken: null, sonYazan: null, bagliAnahtar: null,
    durum: 'arac-bekliyor', aractaKaldi: false, olcu: null, belgeNo: null, yer: null, kilogram: null, palet: null, paletOrtak: false, saat: null, arac: null, yapilamadi: null, ...(n === 2 ? { satisSatirId: 71, fazla: ozet(kabul) } : {}),
  })),
});
async function kur(page: Page) {
  const d = { kabul: false, komutlar: [] as unknown[], listeler: [] as string[] };
  await page.route('**/api/siparisler/birlesik?*', (r) => { d.listeler.push(new URL(r.request().url()).search); return r.fulfill({ json: liste }); });
  await page.route('**/api/akis/siparis-asamalari?*', (r) => r.fulfill({ json: asamalar(d.kabul) }));
  await page.route('**/api/sevkiyat/isler-tablosu?*', (r) => r.fulfill({ json: isler(d.kabul) }));
  await page.route('**/api/sevkiyat/fazla?*', (r) => r.fulfill({ json: ayrinti(d.kabul) }));
  await page.route('**/api/sevkiyat/fazla/dogru', (r) => { d.komutlar.push(r.request().postDataJSON()); d.kabul = true; return r.fulfill({ json: ayrinti(true) }); });
  return d;
}
const tasmaz = async (page: Page) => {
  expect((await tasmaOlc(page)).belge, 'yatay taşma').toBeLessThanOrEqual(0);
  expect(await kutusundanTasanlar(page, '.tc-fazla, .tc-fazla-gidis, .tc-fazla-pencere'), 'kutusundan taşan').toEqual([]);
};

test.describe('sevkiyat yazabilen', () => {
  test.use({ hesap: 'ornek.depo' });
  test('4827 D3: satış listesinde "Fazla olanlar" ve rozet; pencere sevk kalemlerini gösterir, "Fazla doğru" rozeti kabul edilmişe çevirir', async ({ page, ac }) => {
    const d = await kur(page);
    await ac('/siparisler');
    await page.getByRole('tab', { name: 'Fazla olanlar' }).click();
    await expect.poll(() => d.listeler.at(-1)).toMatch(/fazla=evet/);
    const rozet = page.getByRole('button', { name: /ORN Flanş: Fazla \+12 adet\. Ayrıntı/ });
    await rozet.scrollIntoViewIfNeeded();
    await tasmaz(page);
    await rozet.click();
    const p = page.getByRole('dialog', { name: `${NO}: fazla` });
    await expect(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' }).getByRole('listitem')).toHaveCount(2);
    await expect(p.getByText('Depo çıkışı yapıldı; önce çıkış geri alınır.')).toBeVisible();
    await expect(page, 'rozet satırı açmaz').toHaveURL(/\/siparisler(\?|$)/);
    await tasmaz(page);
    await p.getByRole('button', { name: 'Fazla doğru' }).click();
    await expect(p).toHaveCount(0);
    expect(d.komutlar).toEqual([{ satisSatirId: 71, fazla: '12', bildirimIdler: [91, 92] }]);
    await expect(page.getByText('Fazla +12 adet, kabul edildi')).toBeVisible();
  });

  test('4827 D3: sevkiyat işlerinde "Fazla" çipi süzer; penceredeki bağ sevk işini emriyle açar', async ({ page, ac }) => {
    await kur(page);
    await ac('/sevkiyat/tum-isler');
    await page.getByRole('group', { name: 'Gün' }).getByRole('button', { name: 'Fazla 1' }).click();
    const tablo = page.getByRole('table', { name: 'Sevkiyat işleri' });
    await expect(tablo.getByText('ORN Flanş')).toHaveCount(1);
    const rozet = tablo.getByRole('button', { name: /Fazla \+12 adet/ });
    await rozet.scrollIntoViewIfNeeded();
    await tasmaz(page);
    await rozet.click();
    const p = page.getByRole('dialog', { name: `${NO}: fazla` });
    await p.getByRole('link', { name: 'Sevk işini aç' }).first().click();
    await expect(page).toHaveURL(/ara=ORN-UE-4827(%2F|\/)2/);
  });
});

test.describe('yetkisiz: satışçı', () => {
  test.use({ hesap: 'ornek.satis' });
  test('4827 D3: fazlayı ve sevk kalemlerini görür; kabul düğmesi, not alanı ve sevkiyat bağı yok', async ({ page, ac }) => {
    await kur(page);
    await ac('/siparisler');
    const rozet = page.getByRole('button', { name: /Fazla \+12 adet\. Ayrıntı/ });
    await rozet.scrollIntoViewIfNeeded();
    await rozet.click();
    const p = page.getByRole('dialog', { name: `${NO}: fazla` });
    await expect(p.getByRole('list', { name: 'Fazlayı oluşturan kayıtlar' }).getByRole('listitem')).toHaveCount(2);
    await expect(p.getByText(/sevk işi yazma yetkisi olan kişi yapar/)).toBeVisible();
    await expect(p.getByRole('button', { name: 'Fazla doğru' })).toHaveCount(0);
    await expect(p.getByLabel('Not (isteğe bağlı)')).toHaveCount(0);
    await expect(p.getByRole('link')).toHaveCount(0);
  });
});
