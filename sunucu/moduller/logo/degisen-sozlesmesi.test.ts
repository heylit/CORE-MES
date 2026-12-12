import assert from 'node:assert/strict';
import { after, beforeEach, describe, test } from 'node:test';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteDegisenlerKur } from './sahte-degisenler.ts';
import type { SahteDegisenler } from './sahte-degisenler.ts';
import {
  DEGISEN_TURLERI, degisenImleci, degisenOku, degisenSayfasiniAyikla, degisenYolu, satisTeklifListesiOku, satisTeklifSayfasiniAyikla,
} from './degisen-sozlesmesi.ts';

// 4419 S5: değişen belge başlıkları ve satış teklifi listesi sözleşmesi. Ağ yalnız 127.0.0.1'deki sahte köprü; zamanlar sabit.

const SATIR = {
  logicalRef: 701, number: 'SS-ORN-1', date: '2026-11-02', arpCode: 'ORN-C-2001', arpName: 'ORN Cari', currencyType: 0, netAmount: 1000.5,
  status: 4, cancelled: false, modifiedAt: '2026-11-03T09:00:00.497+03:00',
};
const zarf = (data: unknown[], next: number | null = null) => ({ firm: 1, period: 3, data, next });

describe('4419 S5 değişenler: ayıklama', () => {
  test('tam satır: alanlar çevrilmeden gelir, para metin, imleç son satır', () => {
    const s = degisenSayfasiniAyikla(zarf([SATIR, { ...SATIR, logicalRef: 702, cancelled: true }], 702));
    assert.ok(s);
    assert.equal(s.firma, 1);
    assert.equal(s.donem, 3);
    assert.equal(s.sonraki, 702);
    assert.deepEqual(s.kayitlar[0], {
      logoKayitNo: 701, no: 'SS-ORN-1', tarih: '2026-11-02', cariKodu: 'ORN-C-2001', cariAdi: 'ORN Cari', dovizTuru: 0, net: '1000.5', durum: 4, iptal: false,
      degisme: '2026-11-03T09:00:00.497+03:00',
    });
    assert.equal(s.kayitlar[1]?.iptal, true, 'iptal edilen belge de gelir');
    assert.deepEqual(degisenImleci(s), { sonra: '2026-11-03T09:00:00.497+03:00', since: 702 });
    assert.equal(degisenImleci({ ...s, kayitlar: [] }), null, 'boş sayfada imleç yerinde kalır');
  });

  test('talep: cari, para ve net null kalır; sıfır uydurulmaz', () => {
    const s = degisenSayfasiniAyikla(zarf([{ ...SATIR, arpCode: null, arpName: null, currencyType: null, netAmount: null, status: 1 }]));
    assert.equal(s?.kayitlar[0]?.cariKodu, null);
    assert.equal(s?.kayitlar[0]?.dovizTuru, null);
    assert.equal(s?.kayitlar[0]?.net, null);
    assert.equal(s?.kayitlar[0]?.durum, 1);
  });

  test('bozuk tek satır, eksik firma/dönem ya da değişme zamanı sayfayı okunmamış sayar', () => {
    for (const bozuk of [
      { ...SATIR, logicalRef: undefined }, { ...SATIR, number: '' }, { ...SATIR, date: '02.11.2026' }, { ...SATIR, status: 'x' },
      { ...SATIR, cancelled: 0 }, { ...SATIR, modifiedAt: 'dün' }, { ...SATIR, modifiedAt: null },
    ]) assert.equal(degisenSayfasiniAyikla(zarf([SATIR, bozuk])), null, JSON.stringify(bozuk));
    assert.equal(degisenSayfasiniAyikla({ period: 3, data: [SATIR], next: null }), null, 'firma yok');
    assert.equal(degisenSayfasiniAyikla({ firm: 1, data: [SATIR], next: null }), null, 'dönem yok');
    assert.equal(degisenSayfasiniAyikla([SATIR]), null, 'zarfsız dizi');
    assert.equal(satisTeklifSayfasiniAyikla(zarf([{ ...SATIR, modifiedAt: null }]))?.kayitlar[0]?.degisme, null, 'listede değişmemiş teklif kabul');
  });

  test('yol: tür köküne changed, parametreler kodlanır', () => {
    assert.equal(degisenYolu('satin-alma-talebi', '2026-11-03T09:00:00.497+03:00', 5, '2026-09-01'),
      '/api/DemandFiche/changed?after=2026-11-03T09%3A00%3A00.497%2B03%3A00&since=5&from=2026-09-01');
    assert.match(degisenYolu('satin-alma-siparisi', 'a', 0, 'b'), /^\/api\/PurchaseOrder\/changed\?/);
    assert.match(degisenYolu('satis-siparisi', 'a', 0, 'b'), /^\/api\/SalesOrder\/changed\?/);
    assert.match(degisenYolu('satis-teklifi', 'a', 0, 'b'), /^\/api\/SalesOffer\/changed\?/);
  });
});

describe('4419 S5 değişenler: sahte köprüyle', () => {
  let kopru: SahteKopru;
  let sahte: SahteDegisenler;
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  after(async () => { await kopru?.kapat(); });
  beforeEach(async () => {
    await kopru?.kapat();
    kopru = await sahteKopruAc();
    sahte = sahteDegisenlerKur(kopru);
  });

  test('her tür yalnız kendi değişenlerini, (zaman, kayıt) sırasıyla ve imleçle sayfa sayfa okur; yalnız GET', async () => {
    for (const tur of DEGISEN_TURLERI) {
      sahte.basliklar[tur] = [
        { ...SATIR, logicalRef: 30, modifiedAt: '2026-11-03T09:00:00.000+03:00' },
        { ...SATIR, logicalRef: 10, modifiedAt: '2026-11-03T09:00:00.000+03:00' },
        { ...SATIR, logicalRef: 5, modifiedAt: '2026-11-03T09:00:01.000+03:00' },
      ];
    }
    sahte.sayfa = 2;
    for (const tur of DEGISEN_TURLERI) {
      const r = await degisenOku(istemci(), tur, '2026-11-01T00:00:00.000Z', 0, '2026-09-01');
      assert.equal(r.tur, 'basarili', tur);
      if (r.tur !== 'basarili') continue;
      assert.deepEqual(r.veri.kayitlar.map((k) => k.logoKayitNo), [10, 30], `${tur}: eşit zamanda kayıt sırası`);
      assert.equal(r.veri.sonraki, 30, `${tur}: dolu sayfa`);
      const im = degisenImleci(r.veri);
      assert.ok(im);
      const r2 = await degisenOku(istemci(), tur, im.sonra, im.since, '2026-09-01');
      assert.equal(r2.tur, 'basarili');
      if (r2.tur !== 'basarili') continue;
      assert.deepEqual(r2.veri.kayitlar.map((k) => k.logoKayitNo), [5], `${tur}: küçük kayıt no'lu geç değişen kaçmaz`);
      assert.equal(r2.veri.sonraki, null);
    }
    assert.equal(sahte.istekler.length, 8, 'tür başına iki istek');
    assert.ok(kopru.istekler.every((i) => i.yontem === 'GET'), 'yalnız GET');
  });

  test('satış teklifi listesi kayıt imleciyle; from zorunlu (400 okunmadı)', async () => {
    sahte.basliklar['satis-teklifi'] = [{ ...SATIR, logicalRef: 9, modifiedAt: null }, { ...SATIR, logicalRef: 11 }, { ...SATIR, logicalRef: 3, date: '2025-01-01' }];
    const r = await satisTeklifListesiOku(istemci(), 0, '2026-09-01');
    assert.equal(r.tur, 'basarili');
    if (r.tur === 'basarili') assert.deepEqual(r.veri.kayitlar.map((k) => [k.logoKayitNo, k.degisme]), [[9, null], [11, SATIR.modifiedAt]]);
    const r2 = await satisTeklifListesiOku(istemci(), 9, '2026-09-01');
    if (r2.tur === 'basarili') assert.deepEqual(r2.veri.kayitlar.map((k) => k.logoKayitNo), [11]);
    assert.notEqual((await satisTeklifListesiOku(istemci(), 0, '')).tur, 'basarili');
  });
});
