import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { baskasininTalebi, herkesGorunumu, kalanMiktar, kalemGeleni, surecIzni, talepLogodanMi, talepOlaylari, talepSebebi, teklifOzeti, type KalemBagi, type OlayKaynagi } from './kurallar.ts';

const bagsiz: KalemBagi = { uygulanan: null, fasonAdim: null };

test('4414 talep sebebi (T23, T28): fason adım > satış siparişi bağı > üretim emri > serbest; birden çok varken ilk uyan', () => {
  const kalemler = [{ id: 'a' }, { id: 'b' }];
  const baglar = (m: Record<string, KalemBagi>) => (id: string) => m[id];
  assert.equal(talepSebebi({ uretimEmriId: 7, kalemler }, baglar({ a: { ...bagsiz, fasonAdim: 'IE-ORN · Op 20' }, b: { ...bagsiz, satis: true } })), 'fason');
  assert.equal(talepSebebi({ uretimEmriId: 7, kalemler }, baglar({ b: { ...bagsiz, satis: true } })), 'siparis');
  assert.equal(talepSebebi({ uretimEmriId: 7, kalemler }, baglar({})), 'emir');
  assert.equal(talepSebebi({ uretimEmriId: null, kalemler }, baglar({ a: { ...bagsiz, kendi: { ihtiyacTarihi: null, uretimEmriId: 3, uretimEmriNo: 'ORN-UE' } } })), 'emir');
  assert.equal(talepSebebi({ uretimEmriId: null, kalemler }, baglar({ a: { ...bagsiz, satis: false } })), 'elle');
});

test('5050 talebin kaynağı: alma satırı ve Logo bağı birlikte ya da Logo\'dan alınmış siparişi; yalnız biri, gönderim satırı ve bağsız not Logo\'dan sayılmaz', () => {
  const alma = [{ metin: 'Logo\'dan alındı: talep fişi ORN-1, 04.12.2026.' }];
  assert.equal(talepLogodanMi(true, alma, []), true);
  assert.equal(talepLogodanMi(false, [], [{ logodanAlindi: true }]), true);
  assert.equal(talepLogodanMi(true, [{ metin: 'ORN onaylandı' }], [{ logodanAlindi: false }]), false);
  assert.equal(talepLogodanMi(false, alma, []), false);
});

test('4414 teklif özeti: istek ve elle girilen teklif sayılır, aynı firma bir kez; siparişte açılan firma sayılmaz; hiç yoksa null', () => {
  assert.equal(teklifOzeti({ teklifIstekleri: [], teklifler: [] }), null);
  const ozet = teklifOzeti({
    teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-01' }, { firmaId: 2, gonderim: '2026-12-01' }, { firmaId: 3, gonderim: '2026-12-02' }],
    teklifler: [
      { firmaId: 1, tedarikciAdi: 'ORN A', fiyatlar: [{}] },
      { firmaId: null, tedarikciAdi: 'ORN Elle ', fiyatlar: [{}] },
      { firmaId: null, tedarikciAdi: 'orn elle', fiyatlar: [] },
      { firmaId: 4, tedarikciAdi: 'ORN Sipariş', kaynak: 'siparis', fiyatlar: [{}] },
    ],
  });
  assert.deepEqual(ozet, { soruldu: 4, fiyatVeren: 2 });
});

test('4450 (T9): tabloya eklenip sorulmayan firma (boş gönderim) sorulan sayılmaz; yalnız eklenmiş ve teklifsiz talepte özet null', () => {
  assert.equal(teklifOzeti({ teklifIstekleri: [{ firmaId: 1, gonderim: null }, { firmaId: 2, gonderim: null }], teklifler: [] }), null);
  assert.deepEqual(teklifOzeti({ teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-02' }, { firmaId: 2, gonderim: null }], teklifler: [] }), { soruldu: 1, fiyatVeren: 0 });
  // Sorulmamış firmanın teklifi elle girilince o firma sorulmuş sayılır (elle teklif kuralı).
  assert.deepEqual(teklifOzeti({ teklifIstekleri: [{ firmaId: 2, gonderim: null }], teklifler: [{ firmaId: 2, tedarikciAdi: 'ORN B', fiyatlar: [{}] }] }), { soruldu: 1, fiyatVeren: 1 });
});

test('4414 gelen (T14, Risk k6): yalnız kalem birimindeki ve alternatifsiz satırlar toplanır; farklı birim ya da alternatif kart null; kalan eksiye düşmez', () => {
  assert.equal(kalemGeleni('adet', []), null);
  assert.equal(kalemGeleni('adet', [{ birim: 'adet', alternatif: false, gelen: null }]), null);
  assert.equal(kalemGeleni('adet', [{ birim: 'adet', alternatif: false, gelen: '3' }, { birim: 'adet', alternatif: false, gelen: '2.5' }]), '5.5');
  assert.equal(kalemGeleni('adet', [{ birim: 'adet', alternatif: false, gelen: '3' }, { birim: 'kg', alternatif: false, gelen: '2' }]), null);
  assert.equal(kalemGeleni('adet', [{ birim: 'adet', alternatif: true, gelen: '3' }]), null);
  assert.deepEqual([kalanMiktar('10', null), kalanMiktar('10', '4'), kalanMiktar('10', '10'), kalanMiktar('10', '12.5')], ['10', '6', '0', '0']);
});

test('4414 süreç izni (T2): yalnız talep-ac; oku (planlama); fiyat-oku (oku yok); oku + fiyat-oku; sahibi tedarikçiyi görür', () => {
  const izin = (islemler: string[], benim = false) => surecIzni(islemler, benim);
  assert.deepEqual(izin(['satin-alma.talep-ac']), { satinAlma: false, firma: false, tedarikci: false, fiyat: false, not: false });
  assert.deepEqual(izin(['satin-alma.talep-ac'], true), { satinAlma: false, firma: false, tedarikci: true, fiyat: false, not: false });
  assert.deepEqual(izin(['satin-alma.oku', 'satin-alma.talep-ac']), { satinAlma: true, firma: true, tedarikci: true, fiyat: false, not: false });
  assert.deepEqual(izin(['satin-alma.fiyat-oku']), { satinAlma: false, firma: true, tedarikci: true, fiyat: true, not: true });
  assert.deepEqual(izin(['satin-alma.oku', 'satin-alma.fiyat-oku']), { satinAlma: true, firma: true, tedarikci: true, fiyat: true, not: true });
});

const ornekTam = (): Talebim => ({
  id: '00000000-0000-4000-8000-000000000001', no: 'ORN-ST-1', baslik: 'ORN talep', durum: 'teklif_isteniyor', ihtiyacTarihi: '2026-12-20', olusturma: '2026-12-01T08:00:00Z',
  uretimEmriNo: null, kaynak: 'fason', sebep: 'fason', birlesme: null, surum: 3, aciklama: 'ORN gizli açıklama', duzenlenebilir: true, guncellenebilir: false,
  talepEdenAdi: 'ORN Kişi', benim: true, oncelik: 'acil', teklifOzeti: { soruldu: 2, fiyatVeren: 1 }, rfqNo: 'RFQ-2026-001',
  siparisler: [{ no: 'SP-ORN-1', teslimDurumu: 'kismi', kapanis: 'kalani' }],
  kalemler: [{
    id: '00000000-0000-4000-8000-000000000002', aciklama: 'ORN gizli kalem notu', ad: 'ORN kalem', miktar: '4', birim: 'adet', kartBekliyor: false,
    uygulanan: 'ORN-P · Parça', fasonAdim: 'IE-ORN · Op 20', uygulananKod: 'ORN-P', uygulananAd: 'Parça', ihtiyacTarihi: '2026-12-20', uretimEmriNo: null,
    siparisTermini: '2026-12-22', gelenMiktar: '1', siparisPayAdedi: 1, malzemeNo: 9, kabul: null, alternatifKartlari: [],
    sartliAlternatifler: [{ teklifId: '00000000-0000-4000-8000-000000000003', alternatif: { kalite: 'ORN' } as never, nedenler: [], izin: 'soru', izinZaman: null, izinNotu: 'ORN gizli izin notu' }],
  }],
});

test('4414 izin listesi (6a, T1): başkasının talebinde açıklama, sürüm, şartlı alternatif ve izin notu, kart ve uygulanan parça gelmez', () => {
  const tam = ornekTam();
  const g = herkesGorunumu(tam);
  const metin = JSON.stringify(g);
  for (const gizli of ['ORN gizli', 'ORN-P', 'IE-ORN', '"surum"', '"duzenlenebilir"', '"malzemeNo"', '"sartliAlternatifler"', '"kabul"']) assert.doesNotMatch(metin, new RegExp(gizli));
  assert.equal(g.benim, false);
  assert.deepEqual([g.rfqNo, g.teklifOzeti, g.siparisler, g.talepEdenAdi, g.oncelik, g.sebep], ['RFQ-2026-001', { soruldu: 2, fiyatVeren: 1 }, [{ no: 'SP-ORN-1', teslimDurumu: 'kismi', kapanis: 'kalani' }], 'ORN Kişi', 'acil', 'fason']);
  assert.deepEqual(g.kalemler.map((k) => [k.ad, k.miktar, k.gelenMiktar, k.siparisTermini]), [['ORN kalem', '4', '1', '2026-12-22']]);
});

test('5050 başkasının talebinde de kaynak görünür', () => {
  assert.deepEqual([true, false].map((logodanAlindi) => herkesGorunumu({ ...ornekTam(), logodanAlindi }).logodanAlindi), [true, false]);
});

test('4507 (madde 2): başkasının talebinde kart ayrıntısını satın almayı okuyan görür, talep açan görmez; diğer gizli alanlar yine gelmez', () => {
  const malzeme = { kalite: 'ORN-K1', durum: null, islem: null, olcu: 'Ø50 mm', aciklama: null, ayrinti: [{ ad: 'Kalite', deger: 'ORN-K1' }] };
  const tam = ornekTam();
  const kartli: Talebim = { ...tam, kalemler: tam.kalemler.map((k) => ({ ...k, malzeme })) };
  assert.equal(baskasininTalebi(kartli, ['satin-alma.talep-ac']).kalemler[0]!.malzeme, undefined);
  for (const islemler of [['satin-alma.oku'], ['satin-alma.yaz'], ['satin-alma.onayla']]) {
    const g = baskasininTalebi(kartli, islemler);
    assert.deepEqual(g.kalemler[0]!.malzeme, malzeme);
    assert.doesNotMatch(JSON.stringify(g), /ORN gizli|ORN-P|"surum"|"sartliAlternatifler"/);
  }
  assert.deepEqual(baskasininTalebi(tam, ['satin-alma.oku']).kalemler[0]!.malzeme, undefined);
});

test('4918: başkasının talebinde sürüm yalnız onay yetkisi olana ve talep kararını beklerken gelir', () => {
  const surumu = (ek: Partial<Talebim>, islemler: string[]) => baskasininTalebi({ ...ornekTam(), surum: 7, talepOnayiReddi: null, ...ek }, islemler).surum;
  const DURUMLAR = ['taslak', 'talep_onayda', 'teklif_isteniyor', 'degerlendirme', 'onayda', 'siparis_verildi', 'teslim_alindi', 'iptal'] as const;
  assert.deepEqual(DURUMLAR.filter((durum) => surumu({ durum }, ['satin-alma.onayla']) !== undefined), ['talep_onayda', 'onayda']);
  assert.equal(surumu({ durum: 'talep_onayda' }, ['satin-alma.onayla']), 7);
  assert.equal(surumu({ durum: 'talep_onayda', talepOnayiReddi: 'ORN' }, ['satin-alma.onayla']), undefined);
  assert.equal(surumu({ durum: 'onayda', kararOnayli: true }, ['satin-alma.onayla']), undefined);
  assert.equal(surumu({ durum: 'talep_onayda' }, ['satin-alma.talep-ac', 'satin-alma.oku', 'satin-alma.yaz']), undefined);
});

test('4450 (T9): geçmişte "teklif istendi" yalnız gönderimi dolu firmalardan sayılır; hepsi boşsa olay yok', () => {
  const t: OlayKaynagi = {
    olusturma: '2026-12-01T08:00:00Z', talepEdenAdi: null, durum: 'teklif_isteniyor', iptalNedeni: '', acanKisiId: 5, talepEdenKisiId: 5,
    teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-02' }, { firmaId: 2, gonderim: null }], teklifler: [], karar: null, onaylar: [], hareketler: [],
  };
  assert.deepEqual(talepOlaylari(t, { not: false }, 5).filter((o) => o.olay === 'teklif_istendi').map((o) => [o.zaman, o.ayrinti]), [['2026-12-02', '1 firmaya']]);
  const bos = talepOlaylari({ ...t, teklifIstekleri: [{ firmaId: 2, gonderim: null }] }, { not: false }, 5);
  assert.equal(bos.some((o) => o.olay === 'teklif_istendi'), false);
});

test('4414 geçmiş (T6, T11): olaylar zamana göre; teklif olayları firma adsız sayı; not, onay notu ve iptal nedeni yalnız not izninde ya da yazanda', () => {
  const t: OlayKaynagi = {
    olusturma: '2026-12-01T08:00:00Z', talepEdenAdi: 'ORN Kişi', durum: 'iptal', iptalNedeni: 'ORN neden', acanKisiId: 5, talepEdenKisiId: 5,
    teklifIstekleri: [{ firmaId: 1, gonderim: '2026-12-02' }, { firmaId: 2, gonderim: '2026-12-02' }],
    teklifler: [{ firmaId: 1, tedarikciAdi: 'ORN Firma', teklifTarihi: '2026-12-03', fiyatlar: [{}] }, { firmaId: 3, tedarikciAdi: 'ORN Sip', kaynak: 'siparis', teklifTarihi: '2026-12-03', fiyatlar: [{}] }],
    karar: { kararTarihi: '2026-12-04', kararVerenAdi: 'ORN SA', siparisler: [{ no: 'SP-ORN-1', siparisTarihi: '2026-12-06', satirlar: [{ sonTeslimTarihi: '2026-12-08' }, { sonTeslimTarihi: null }] }] },
    onaylar: [{ zaman: '2026-12-05T09:00:00Z', kisiAdi: 'ORN Müdür', sonuc: 'onay', notlar: 'ORN onay notu', kisiId: 8 }],
    hareketler: [
      { zaman: '2026-12-01T08:00:01Z', kisiId: 5, kisiAdi: 'ORN Kişi', metin: 'ORN kendi notu' },
      { zaman: '2026-12-09T10:00:00Z', kisiId: 7, kisiAdi: 'ORN SA', metin: 'ORN satın alma notu' },
    ],
  };
  const baskasi = talepOlaylari(t, { not: false }, 99);
  assert.deepEqual(baskasi.map((o) => o.olay), ['acildi', 'not', 'teklif_istendi', 'fiyat_geldi', 'onaya_gitti', 'onaylandi', 'siparis_verildi', 'mal_kabul', 'not', 'iptal']);
  assert.deepEqual(baskasi.map((o) => o.ayrinti), [null, null, '2 firmaya', '1 firmadan', null, null, 'SP-ORN-1', 'SP-ORN-1', null, null]);
  assert.doesNotMatch(JSON.stringify(baskasi), /ORN Firma|ORN onay notu|ORN neden|ORN satın alma notu|ORN kendi notu/);
  const sahibi = talepOlaylari(t, { not: false }, 5);
  assert.deepEqual(sahibi.filter((o) => o.ayrinti !== null && /ORN/.test(o.ayrinti)).map((o) => o.ayrinti), ['ORN kendi notu', 'SP-ORN-1', 'SP-ORN-1', 'ORN neden']);
  const fiyatGoren = talepOlaylari(t, { not: true }, 7);
  assert.deepEqual(fiyatGoren.filter((o) => o.olay === 'onaylandi' || o.olay === 'iptal').map((o) => o.ayrinti), ['ORN onay notu', 'ORN neden']);
  const geri = talepOlaylari({ ...t, durum: 'onayda', hareketler: [{ zaman: '2026-12-10T00:00:00Z', kisiId: 7, kisiAdi: 'ORN SA', metin: 'İptal geri alındı: ORN' }] }, { not: false }, 99);
  assert.deepEqual(geri.filter((o) => o.olay === 'iptal_geri' || o.olay === 'iptal').map((o) => [o.olay, o.ayrinti]), [['iptal_geri', null]]);
});
