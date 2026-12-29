import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Emir } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { YerlesimCevabi } from '#paylasilan/sozlesme/atolye.ts';
import {
  bulgulariEsle, dondur, gecmisKur, istasyonCiz, istasyonEkle, makineCiz, makineEkle, modelOlculeriniUygula, modelTurleriniTopla, gecmiseYaz, geriAl, govdeyeCevir, guncelle, kaldir, rafSil, ogeEkle, sonrakiRafKodu, taslakKur, tasi, yinele,
} from './duzenleyici-durumu.ts';
import type { GozKalemi } from '#paylasilan/sozlesme/atolye.ts';
import type { Istasyon, Makine } from '#paylasilan/sozlesme/istasyonlar.ts';
import {
  depoMerkezi, dolulukKademesi, emirlerIstasyonaGore, istasyonEmirGruplari, gozKalemiYukleri, stokYukleri, depoYukleri, gozMiktarMetni, STOKLU_GOZ_DOLULUGU, gozOzetleri, ilerleme, istasyonCanli, istasyonGorunumu, istasyonParcalari, parcaYerleri, siradakiEmirler, yerlesmemisCalisanlar,
  istasyonunParcalari, ozetle, parcaListesi, stokEslemeIletisi, turSirasi, govdeGorunumu, hazirMakineModeli, modelAyakIzi, sahneModelTurleri,
} from './kurallar.ts';

const emir = (istasyonId: number, calisma: 'calisiyor' | 'durakli' | 'durdu' | null, saglam = 0): Emir => ({
  id: istasyonId * 10, emirNo: `UE-0000${istasyonId}`, parcaNo: 'DENEME-1', parcaAd: 'Deneme parça', adet: 20,
  istasyon: { id: istasyonId, ad: 'Deneme' }, durum: 'basladi', acan: { id: 1, ad: 'Deneme Yönetici' },
  acilma: '2026-10-07T08:00:00Z', baslama: '2026-10-07T08:05:00Z', bitis: null, iptal: null, saglamAdet: null,
  canli: calisma === null ? null : { calisma, saglam, hurda: 0, durusNedeni: null, durusBaslangic: null },
});

const YERLESIM_MAKINE = {
  makineId: 1, kod: 'M1', ad: 'Deneme makinesi', tur: null, markaModel: null, aktif: true, istasyon: null,
  x: '1.00', z: '1.00', donus: '0.0', genislik: '2.00', derinlik: '2.00', hucre: 'A1', model: null,
};

const YERLESIM = {
  salon: {
    id: 1, kod: 'S1', ad: 'Deneme salonu', genislik: '40.00', derinlik: '24.00', hucreBoyu: '4.00', surum: 3, fabrika: { x: '0.00', z: '0.00', donus: '0.0' },
    giris: { x: '1.00', z: '12.00' }, kaydeden: { id: 1, ad: 'Deneme Yönetici' }, kaydedildi: '2026-10-07T08:00:00Z',
    sutunlar: ['A', 'B'], satirlar: ['1'],
  },
  makineYerleri: [],
  istasyonYerleri: [
    { istasyonId: 5, kod: 'CNC-01', ad: 'Deneme Tezgahı', tip: 'talasli', aktif: true, x: '5.00', z: '5.00', donus: '0.0', genislik: '3.00', derinlik: '2.00', hucre: 'B2', makineler: [], model: null, merkezModeli: null },
  ],
  raflar: [
    { id: 7, kod: 'R1', ad: 'Palet rafı', tur: 'palet', bolmeSayisi: 3, katSayisi: 4, gozSayisi: 2, bolmeGenisligi: '2.70', derinlik: '1.10', yukseklik: '5.00', x: '10.00', z: '3.00', donus: '0.0', aktif: true, genislik: '8.10', hucre: 'C1', katYukseklikleri: null, gozGenisligi: null, gozDerinligi: null },
  ],
  alanlar: [
    { id: 9, tur: 'oda', ad: 'Kalite odası', x: '30.00', z: '10.00', donus: '0.0', genislik: '8.00', derinlik: '6.00', kapi: { kenar: 'on', ofset: '0.00', genislik: '1.20' }, hucre: 'H3' },
  ],
  duvarlar: [{ id: 2, basX: '1.00', basZ: '20.00', sonX: '10.00', sonZ: '20.00', kalinlik: '0.20', cam: false }],
  gecisler: [],
} satisfies YerlesimCevabi;

describe('atolye ekran yardımcıları', () => {
  it('gösterim: sahne etiketi ve makine ekranı sayacı, emri ve duruş nedenini taşır; emir yoksa ve pasifte boş', () => {
    const durmus = emir(5, 'durdu', 8);
    if (durmus.canli) durmus.canli.durusNedeni = { id: 3, ad: 'Takım değişimi' };
    expect(istasyonCanli({ aktif: true }, emir(5, 'calisiyor', 9))).toEqual({
      durum: 'calisiyor', metin: 'Çalışıyor', sayac: '9/20', oran: 0.45, emirNo: 'UE-00005', parca: 'Deneme parça', neden: null,
    });
    expect(istasyonCanli({ aktif: true }, durmus)).toMatchObject({ durum: 'durdu', sayac: '8/20', neden: 'Takım değişimi' });
    expect(istasyonCanli({ aktif: true }, emir(5, null))).toMatchObject({ sayac: null, oran: null, emirNo: 'UE-00005' });
    expect(istasyonCanli({ aktif: true }, undefined)).toEqual({ durum: 'sirada', metin: 'Boş', sayac: null, oran: null, emirNo: null, parca: null, neden: null });
    expect(istasyonCanli({ aktif: true }, undefined, true)).toMatchObject({ durum: 'sirada', metin: 'Sırada' });
    expect(istasyonCanli({ aktif: false }, emir(5, 'calisiyor', 9))).toMatchObject({ metin: 'Pasif', sayac: null, emirNo: null });
  });

  it('gösterim: istasyon durumu başlamış emrin canlı halidir; emir yoksa bekliyor, pasif istasyon durum göstermez', () => {
    expect(istasyonGorunumu({ aktif: true }, undefined)).toEqual({ durum: 'sirada', metin: 'Boş' });
    expect(istasyonGorunumu({ aktif: true }, undefined, true)).toEqual({ durum: 'sirada', metin: 'Sırada' });
    // Sırada bilgisi başlamış emri olan istasyonu değiştirmez.
    expect(istasyonGorunumu({ aktif: true }, emir(5, 'calisiyor'), true).metin).toBe('Çalışıyor');
    expect(istasyonGorunumu({ aktif: true }, emir(5, 'calisiyor')).durum).toBe('calisiyor');
    expect(istasyonGorunumu({ aktif: true }, emir(5, 'durakli')).durum).toBe('durakli');
    expect(istasyonGorunumu({ aktif: true }, emir(5, 'durdu')).durum).toBe('durdu');
    expect(istasyonGorunumu({ aktif: false }, emir(5, 'calisiyor'))).toEqual({ durum: 'sirada', metin: 'Pasif' });
  });

  it('özet sayıları; sağlam toplamı başlamış emir yoksa null (sıfır uydurulmaz)', () => {
    const yerler = YERLESIM.istasyonYerleri;
    expect(ozetle(yerler, new Map()).saglam).toBeNull();
    const o = ozetle(yerler, istasyonEmirGruplari([emir(5, 'durdu', 6)]));
    expect(o).toEqual({ calisiyor: 0, durakli: 0, durdu: 1, sirada: 0, bos: 0, saglam: 6 });
    expect(ilerleme(emir(5, 'calisiyor', 5))).toBe(0.25);
    expect(ilerleme(emir(5, null))).toBeNull();
  });

  it('düzenleyici taslağı kayıt gövdesine çevrilir; sunucu bulgu anahtarı taslak öğesine eşlenir', () => {
    const t = taslakKur(YERLESIM);
    const { govde, eslesme } = govdeyeCevir(t);
    expect(govde.surum).toBe(3);
    expect(govde.raflar[0]).toMatchObject({ id: 7, kod: 'R1', bolmeGenisligi: 2.7 });
    expect(govde.alanlar[0]?.kapi).toEqual({ kenar: 'on', ofset: 0, genislik: 1.2 });
    const bulgu = bulgulariEsle([{ kural: 'ATL-07', mesaj: 'çakışma', ogeler: ['raf:0', 'istasyon:5'] }], eslesme);
    expect(bulgu[0]?.ogeler).toEqual([t.raflar[0]?.anahtar, 'istasyon:5']);
  });

  it('ATL-13 (3230 a) kayıtlı raf kaldir ile pasife alınır, rafSil ile taslaktan çıkar ve kayda girmez; yeni raf silinir', () => {
    let t = taslakKur(YERLESIM);
    const rafAnahtari = t.raflar[0]?.anahtar ?? '';
    expect(govdeyeCevir(rafSil(t, rafAnahtari)).govde.raflar).toEqual([]);
    expect(rafSil(t, 'raf:yok')).toEqual(t);
    t = kaldir(t, rafAnahtari);
    expect(t.raflar[0]?.aktif).toBe(false);
    expect(rafSil(t, rafAnahtari).raflar).toEqual([]);
    const eklendi = ogeEkle(t, 'raf_palet', 20, 12);
    expect(eklendi.taslak.raflar.at(-1)?.kod).toBe('R2');
    expect(kaldir(eklendi.taslak, eklendi.anahtar).raflar).toHaveLength(1);
    expect(sonrakiRafKodu('K', ['K1', 'K3'])).toBe('K2');
  });

  it('raf net ölçüleri: metinden okunur, kat sayısıyla boyu değişir, eksik kat gövdeye kısa dizi olarak gider', () => {
    const y = { ...YERLESIM, raflar: YERLESIM.raflar.map((r) => ({ ...r, katYukseklikleri: ['1.50', '1.40', '1.30', '1.20'], gozGenisligi: '1.25', gozDerinligi: null })) };
    let t = taslakKur(y);
    const a = t.raflar[0]?.anahtar ?? '';
    expect(t.raflar[0]).toMatchObject({ katYukseklikleri: [1.5, 1.4, 1.3, 1.2], gozGenisligi: 1.25, gozDerinligi: null });
    expect(govdeyeCevir(t).govde.raflar[0]).toMatchObject({ katYukseklikleri: [1.5, 1.4, 1.3, 1.2], gozGenisligi: 1.25, gozDerinligi: null });
    t = guncelle(t, a, { katSayisi: 5 });
    expect(t.raflar[0]?.katYukseklikleri).toEqual([1.5, 1.4, 1.3, 1.2, null]);
    expect(govdeyeCevir(t).govde.raflar[0]?.katYukseklikleri).toEqual([1.5, 1.4, 1.3, 1.2]);
    t = guncelle(t, a, { katSayisi: 2 });
    expect(t.raflar[0]?.katYukseklikleri).toEqual([1.5, 1.4]);
    t = guncelle(t, a, { katYukseklikleri: [null, null] });
    t = guncelle(t, a, { katSayisi: 3 });
    expect(t.raflar[0]?.katYukseklikleri).toBeNull();
    expect(govdeyeCevir(t).govde.raflar[0]?.katYukseklikleri).toBeNull();
  });

  it('taşıma, döndürme, geri alma ve yineleme', () => {
    const t = taslakKur(YERLESIM);
    const duvar = t.duvarlar[0]?.anahtar ?? '';
    const tasindi = tasi(t, duvar, 5.5, 22);
    expect(tasindi.duvarlar[0]).toMatchObject({ basX: 1, basZ: 22, sonX: 10, sonZ: 22 });
    const dondu = dondur(t, 'istasyon:5', -90);
    expect(dondu.istasyonlar[0]?.donus).toBe(270);
    let g = gecmisKur(t);
    g = gecmiseYaz(g, tasindi);
    g = geriAl(g);
    expect(g.simdi).toBe(t);
    g = yinele(g);
    expect(g.simdi).toBe(tasindi);
  });
});

describe('işlenen parça modeli', () => {
  it('başlamış emrin parça nosu boşluk ve harf büyüklüğü ayırmadan eşleşir; pasif istasyon ve modelsiz parça haritada yok', () => {
    const model = { id: 9, ad: 'Kapak', birim: 'mm' as const, yukari: 'z' as const, donus: '0.0', sigdir: true, boyutBayt: 100, parcaSayisi: 1 };
    const emirler = new Map([[1, { parcaNo: '  kapak  ön-1 ' }], [2, { parcaNo: 'MİL-2' }], [3, { parcaNo: 'KAPAK ÖN-1' }]]);
    const yerler = [{ istasyonId: 1, aktif: true }, { istasyonId: 2, aktif: true }, { istasyonId: 3, aktif: false }, { istasyonId: 4, aktif: true }];
    const sonuc = istasyonParcalari(yerler, emirler, [{ kod: 'KAPAK ÖN-1', malzeme: null, model, ambalaj: 'otomatik', rafta: 'paket' }, { kod: 'MİL-2', malzeme: null, model: null, ambalaj: 'demet', rafta: 'paket' }]);
    expect([...sonuc.keys()]).toEqual([1]);
    const p = sonuc.get(1);
    expect(p?.kaynak === 'kutuphane' ? p.model.id : null).toBe(9);
    expect(p?.sirada).toBe(false);
  });
  it('makine olarak yerleşmiş istasyon da parça alır; iki yolla yerleşen istasyon bir kez sayılır', () => {
    const ist = (id: number, aktif = true) => ({ id, kod: `I${id}`, ad: 'Deneme', tip: 'talasli' as const, aktif });
    const mk = (istasyon: ReturnType<typeof ist> | null, aktif = true) => ({ ...YERLESIM_MAKINE, aktif, istasyon });
    const yerler = parcaYerleri([
      { istasyonYerleri: [{ ...YERLESIM.istasyonYerleri[0]!, istasyonId: 5, aktif: false }], makineYerleri: [mk(ist(5)), mk(ist(6)), mk(ist(7), false), mk(ist(8, false)), mk(null)] },
    ]);
    expect(yerler).toEqual([{ istasyonId: 5, aktif: true }, { istasyonId: 6, aktif: true }, { istasyonId: 7, aktif: false }, { istasyonId: 8, aktif: false }]);
    const sonuc = istasyonParcalari(yerler, new Map([[6, { parcaNo: 'P-1', malzemeNo: 41 }]]), [], new Map([[41, { belgeId: 3, ad: 'Mil', harf: 'A', ozet: 'x', dosyaTuru: 'stl' as const }]]));
    expect(sonuc.get(6)?.kaynak).toBe('merkez');
  });
  it('ATL-36 emrin malzeme kartı varsa kartla eşleşen kalemin modeli parça nosundan önce gelir', () => {
    const model = (id: number) => ({ id, ad: `M${id}`, birim: 'mm' as const, yukari: 'z' as const, donus: '0.0', sigdir: true, boyutBayt: 100, parcaSayisi: 1 });
    const kalemler = [
      { kod: 'STK-00001', malzeme: { no: 41, stokKodu: 'STK-00001', ad: 'Mil' }, model: model(1), ambalaj: 'otomatik' as const, rafta: 'paket' as const },
      { kod: 'P-9', malzeme: null, model: model(2), ambalaj: 'otomatik' as const, rafta: 'paket' as const },
    ];
    const emirler = new Map([[1, { parcaNo: 'P-9', malzemeNo: 41 }], [2, { parcaNo: 'P-9', malzemeNo: 99 }], [3, { parcaNo: 'P-9', malzemeNo: null }]]);
    const sonuc = istasyonParcalari([1, 2, 3].map((istasyonId) => ({ istasyonId, aktif: true })), emirler, kalemler);
    expect([1, 2, 3].map((i) => { const p = sonuc.get(i); return p?.kaynak === 'kutuphane' ? p.model.id : null; })).toEqual([1, 2, 2]);
  });
  it('kart #1258: Çizim Merkezi modeli kütüphaneden önce gelir; başlamış emir yoksa sıradaki planlı emrin modeli soluk (sirada)', () => {
    const kutuphane = { id: 7, ad: 'Kutuphane', birim: 'mm' as const, yukari: 'z' as const, donus: '0.0', sigdir: true, boyutBayt: 100, parcaSayisi: 1 };
    const merkez = { belgeId: 5, ad: 'Mil modeli', harf: 'B', ozet: 'abc', dosyaTuru: 'stl' as const };
    const kalemler = [{ kod: 'P-1', malzeme: null, model: kutuphane, ambalaj: 'otomatik' as const, rafta: 'paket' as const }];
    const emirler = new Map([[1, { parcaNo: 'P-1', malzemeNo: 41 }], [2, { parcaNo: 'P-1', malzemeNo: 42 }]]);
    const siradakiler = new Map([[3, { parcaNo: 'P-1', malzemeNo: 41 }], [1, { parcaNo: 'X', malzemeNo: null }]]);
    const sonuc = istasyonParcalari([1, 2, 3, 4].map((istasyonId) => ({ istasyonId, aktif: true })), emirler, kalemler, new Map([[41, merkez]]), siradakiler);
    expect(sonuc.get(1)).toEqual({ kaynak: 'merkez', malzemeNo: 41, model: merkez, ad: 'Mil modeli', sirada: false });
    expect(sonuc.get(2)).toMatchObject({ kaynak: 'kutuphane', ad: 'Kutuphane', sirada: false });
    expect(sonuc.get(3)).toMatchObject({ kaynak: 'merkez', malzemeNo: 41, sirada: true });
    expect(sonuc.has(4)).toBe(false);
  });
  it('kart #1258: sıradaki iş istasyon başına en önce açılan planlı emirdir; başlamış ve biten emir sayılmaz', () => {
    const e = (id: number, istasyonId: number, durum: Emir['durum'], acilma: string): Emir => ({ ...emir(istasyonId, null), id, durum, acilma, baslama: null });
    const s = siradakiEmirler([
      e(1, 1, 'basladi', '2026-10-07T07:00:00Z'), e(2, 1, 'planli', '2026-10-07T09:00:00Z'), e(3, 1, 'planli', '2026-10-07T08:00:00Z'),
      e(4, 2, 'planli', '2026-10-07T08:00:00Z'), e(5, 2, 'planli', '2026-10-07T08:00:00Z'), e(6, 3, 'bitti', '2026-10-07T08:00:00Z'),
    ]);
    expect([...s.entries()].map(([i, x]) => [i, x.id])).toEqual([[1, 3], [2, 4]]);
  });
});

const gozKalemi = (id: number, rafId: number, bolme: number, kat: number, goz: number, kod: string, doluluk: number): GozKalemi => ({
  id, gozId: rafId * 1000 + bolme * 100 + kat * 10 + goz, adres: `R${rafId}-${String(bolme).padStart(2, '0')}-${kat}-${goz}`,
  raf: { id: rafId, kod: `R${rafId}`, ad: 'Deneme rafı' }, salon: { id: 1, kod: 'S1', ad: 'Deneme salonu' },
  bolme, kat, goz, kod, ad: `${kod} adı`, malzeme: null, doluluk, kaydeden: { id: 1, ad: 'Deneme Yönetici' }, kaydedildi: '2026-10-07T08:00:00Z',
});

describe('raf yükü (göz kalemleri)', () => {
  it('göz başına tek yük: doluluk toplanır (en çok %100); biçim raf türünden; pasif ve bilinmeyen raf atlanır', () => {
    const raflar = [
      { id: 1, tur: 'palet' as const, aktif: true },
      { id: 2, tur: 'konsol' as const, aktif: true },
      { id: 3, tur: 'palet' as const, aktif: false },
    ];
    const y = gozKalemiYukleri(raflar, [
      gozKalemi(1, 1, 1, 2, 1, 'A-1', 40),
      gozKalemi(2, 1, 1, 1, 1, 'B-1', 30),
      gozKalemi(3, 1, 1, 1, 1, 'C-1', 20),
      gozKalemi(4, 2, 1, 1, 1, 'D-1', 100),
      gozKalemi(5, 3, 1, 1, 1, 'E-1', 50),
      gozKalemi(6, 9, 1, 1, 1, 'F-1', 50),
    ]);
    expect([...y.keys()].sort()).toEqual([1, 2]);
    expect(y.get(1)).toEqual([
      { bolme: 1, kat: 1, goz: 1, bicim: 'koli', doluluk: 0.5, model: null },
      { bolme: 1, kat: 2, goz: 1, bicim: 'koli', doluluk: 0.4, model: null },
    ]);
    expect(y.get(2)?.[0]).toMatchObject({ bicim: 'cubuk', doluluk: 1 });
  });

  it('3012 a: 3B raf yükü Stok\'tan; stoklu göz yarım yükle, raf türünün biçimiyle; pasif, okunmamış ve boş göz yok', () => {
    const raflar = [
      { id: 1, tur: 'palet' as const, aktif: true },
      { id: 2, tur: 'konsol' as const, aktif: true },
      { id: 3, tur: 'palet' as const, aktif: false },
      { id: 4, tur: 'zemin' as const, aktif: true },
    ];
    const stok = new Map([
      [1, new Map([['2-1-1', 3], ['1-1-1', 1], ['1-2-1', 0]])],
      [2, new Map([['1-1-1', 2]])],
      [3, new Map([['1-1-1', 5]])],
    ]);
    const y = stokYukleri(raflar, stok);
    expect([...y.keys()].sort()).toEqual([1, 2]);
    expect(y.get(1)).toEqual([
      { bolme: 1, kat: 1, goz: 1, bicim: 'koli', doluluk: STOKLU_GOZ_DOLULUGU, model: null },
      { bolme: 2, kat: 1, goz: 1, bicim: 'koli', doluluk: STOKLU_GOZ_DOLULUGU, model: null },
    ]);
    expect(y.get(2)?.[0]).toMatchObject({ bicim: 'cubuk' });
    expect(stokYukleri(raflar, new Map()).size).toBe(0);
  });

  it('3202 B: depodaki malzeme modeliyle adedi kadar, modelsiz olan ambalajıyla çizilir; etiket miktar ve birimdir', () => {
    const raflar = [{ id: 1, tur: 'kucuk_parca' as const, aktif: true }, { id: 2, tur: 'palet' as const, aktif: true }, { id: 3, tur: 'palet' as const, aktif: false }];
    const model = { belgeId: 9, ad: 'ORN-PARCA.stl', harf: 'A', revKodu: null, ozet: 'x'.repeat(64), dosyaTuru: 'stl' as const };
    const m = (malzemeId: number, miktar: string, birim: string | null, ambalaj: 'kasa' | 'bidon' | null = null) => ({ malzemeId, stokKodu: `ORN-${malzemeId}`, ad: `ORN-${malzemeId}`, birim, miktar, ambalaj });
    const ozet = new Map([
      [1, new Map([['1-1-1', [m(10, '240.000', 'Adet')]], ['1-2-1', [m(11, '12.5', 'kg', 'kasa'), m(12, '1', 'adet')]], ['1-3-1', [m(10, '3.5', 'kg')]]])],
      [2, new Map([['1-1-1', [m(13, '2', null, 'bidon')]]])],
      [3, new Map([['1-1-1', [m(10, '1', 'adet')]]])],
    ]);
    const y = depoYukleri(raflar, ozet, new Map([[10, model]]));
    expect([...y.keys()]).toEqual([1, 2]);
    expect(y.get(1)).toEqual([
      { bolme: 1, kat: 1, goz: 1, bicim: 'model', doluluk: 1, model: null, merkez: { malzemeNo: 10, model }, adet: 240, etiket: '240 adet' },
      { bolme: 1, kat: 2, goz: 1, bicim: 'kasa', doluluk: STOKLU_GOZ_DOLULUGU, model: null, etiket: '12,5 kg +1 malzeme' },
      { bolme: 1, kat: 3, goz: 1, bicim: 'model', doluluk: 1, model: null, merkez: { malzemeNo: 10, model }, adet: 1, etiket: '3,5 kg' },
    ]);
    // Palet rafında küçük parça biçimi koli olur; birimi bilinmeyen miktar yalnız sayıdır.
    expect(y.get(2)).toEqual([{ bolme: 1, kat: 1, goz: 1, bicim: 'koli', doluluk: STOKLU_GOZ_DOLULUGU, model: null, etiket: '2' }]);
    expect(gozMiktarMetni([])).toBeNull();
  });

  it('göz özetinde çok dolduran kalem önce gelir', () => {
    const o = gozOzetleri([gozKalemi(1, 1, 1, 1, 1, 'B', 10), gozKalemi(2, 1, 1, 1, 1, 'A', 30), gozKalemi(3, 1, 1, 1, 1, 'C', 30)]);
    expect([...o.values()][0]?.kalemler.map((k) => k.kod)).toEqual(['A', 'C', 'B']);
    expect([...o.values()][0]?.toplam).toBe(70);
    expect([0, 1, 60, 61, 90, 91, 100].map(dolulukKademesi)).toEqual(['bos', 'az', 'az', 'dolu', 'dolu', 'tam', 'tam']);
  });
});

describe('depo merkezi', () => {
  it('rafların en kalabalık kümesinin ortası; dağınık tek raf ortalamayı kaydırmaz', () => {
    const r = (id: number, x: number, z: number) => ({ id, x: String(x), z: String(z) });
    const d = depoMerkezi([r(1, 1, 5), r(2, 46, 1), r(3, 46, 5), r(4, 46, 9), r(5, 50, 5)]);
    expect(d?.x).toBeCloseTo(47);
    expect(d?.z).toBeCloseTo(5);
    expect(d?.raf.id).toBe(3);
    expect(depoMerkezi([])).toBeNull();
  });
});

describe('kalem görünümü rafta', () => {
  it('görünümü en çok dolduran kalem verir: model seçiliyse model dizilir, ambalaj seçiliyse ambalaj; kod boşluk ve harf ayırmaz', () => {
    const model = { id: 4, ad: 'Flanş', birim: 'mm' as const, yukari: 'z' as const, donus: '0.0', sigdir: false, boyutBayt: 100, parcaSayisi: 1 };
    const raflar = [{ id: 1, tur: 'palet' as const, aktif: true }, { id: 2, tur: 'kucuk_parca' as const, aktif: true }];
    const kalemler = [
      { kod: 'FL-100', malzeme: null, model, ambalaj: 'otomatik' as const, rafta: 'model' as const },
      { kod: 'CV-12', malzeme: null, model: null, ambalaj: 'kasa' as const, rafta: 'paket' as const },
      { kod: 'PL-8', malzeme: null, model, ambalaj: 'kutu' as const, rafta: 'paket' as const },
    ];
    const y = gozKalemiYukleri(raflar, [
      gozKalemi(1, 1, 1, 1, 1, ' fl-100 ', 50),
      gozKalemi(2, 1, 1, 1, 1, 'CV-12', 10),
      gozKalemi(3, 1, 1, 2, 1, 'CV-12', 50),
      gozKalemi(4, 2, 1, 1, 1, 'PL-8', 50),
      gozKalemi(5, 1, 2, 1, 1, 'YOK-1', 50),
    ], kalemler);
    expect(y.get(1)?.map((g) => [g.bicim, g.model?.id ?? null])).toEqual([['model', 4], ['kasa', null], ['koli', null]]);
    expect(y.get(2)?.[0]).toMatchObject({ bicim: 'parca', model: null });
  });
});

describe('parça listesi ve makineler', () => {
  const e = (id: number, parcaNo: string, istasyonId: number, durum: Emir['durum'], baslama: string | null): Emir => ({
    ...emir(istasyonId, null), id, parcaNo, parcaAd: `${parcaNo} emir adı`, durum, baslama, istasyon: { id: istasyonId, ad: `İST-${istasyonId}` },
  });
  const emirler = [
    e(1, 'KP-1', 5, 'bitti', '2026-10-01T08:00:00Z'),
    e(2, 'kp-1', 5, 'bitti', '2026-10-03T08:00:00Z'),
    e(3, 'KP-1', 6, 'basladi', '2026-10-02T08:00:00Z'),
    e(4, 'ML-2', 5, 'iptal', null),
    e(5, 'ML-3', 5, 'planli', null),
  ];

  const stoklu = (goz: number, malzemeId: number, stokKodu: string | null, miktar = '20.000') => ({
    rafId: 1, bolme: 1, kat: 1, goz, adres: `ORNA${goz}`, malzemeler: [{ malzemeId, stokKodu, ad: `Kart ${malzemeId}`, birim: 'Adet', miktar, ambalaj: null }],
  });

  it('4963: raftaki stok parçanın satırında göz ve miktarla görünür; emri de görünümü de olmayan malzeme satır açar', () => {
    const l = parcaListesi([stoklu(10, 8, 'YENI-1'), stoklu(2, 7, 'kp-1'), stoklu(1, 7, 'kp-1', '5.500')], [], emirler);
    expect(l.map((p) => p.kod)).toEqual(['KP-1', 'ML-3', 'YENI-1']);
    expect(l[0]?.gozler.map((g) => [g.adres, g.miktar, g.rafId, g.bolme, g.kat, g.goz])).toEqual([['ORNA1', '5,5 adet', 1, 1, 1, 1], ['ORNA2', '20 adet', 1, 1, 1, 2]]);
    expect(l[1]?.gozler).toEqual([]);
    expect([l[2]?.ad, l[2]?.malzeme?.no, l[2]?.gozler.map((g) => g.adres)]).toEqual(['Kart 8', 8, ['ORNA10']]);
  });

  it('4963: parça numarası stok kodundan farklı olan emirde stok, emrin kartından bulunur; ikinci satır açılmaz', () => {
    const l = parcaListesi([stoklu(1, 12, 'STK-12')], [], [{ ...emir(5, null), parcaNo: 'MM-1', malzemeNo: 12 }]);
    expect(l.map((p) => [p.kod, p.gozler.map((g) => g.adres)])).toEqual([['MM-1', ['ORNA1']]]);
  });

  it('4963: kodu stok kodundan farklı yazılmış görünümde stok, görünümün kartından bulunur', () => {
    const l = parcaListesi([stoklu(1, 7, 'STK-7')], [{ kod: 'GR-7', malzeme: { no: 7, stokKodu: 'STK-7', ad: null }, model: null, ambalaj: 'levha', rafta: 'paket' }], []);
    expect(l.map((p) => [p.kod, p.gozler.map((g) => g.adres)])).toEqual([['GR-7', ['ORNA1']]]);
  });

  it('4963: aynı kart hem görünümde hem emirde olsa da göz satıra bir kez yazılır; kodu bilinmeyen kart da listeden düşmez', () => {
    const gorunum = { kod: 'KP-1', malzeme: { no: 7, stokKodu: 'KP-1', ad: null }, model: null, ambalaj: 'levha' as const, rafta: 'paket' as const };
    const l = parcaListesi([stoklu(1, 7, 'KP-1'), stoklu(2, 9, null)], [gorunum], [{ ...emir(5, null), parcaNo: 'KP-1', malzemeNo: 7 }]);
    expect(l.map((p) => [p.kod, p.gozler.map((g) => g.adres), p.malzeme?.no ?? null])).toEqual([['KP-1', ['ORNA1'], 7], ['Malzeme 9', ['ORNA2'], null]]);
  });

  it('ATL-36 satırın malzeme kartı görünümden ya da stoktan gelir; eşleşmeyen kodda null', () => {
    const l = parcaListesi([stoklu(1, 7, 'KP-1')], [{ kod: 'SC-9', malzeme: null, model: null, ambalaj: 'levha', rafta: 'paket' }], []);
    expect(l.map((p) => [p.kod, p.malzeme?.no ?? null])).toEqual([['KP-1', 7], ['SC-9', null]]);
  });

  it('ATL-4 kodu stok koduyla eşleşmeyen parçada emrin kartı satıra geçer; kartsız emirde null', () => {
    const kartli = { ...emir(5, null), parcaNo: 'MM-1', malzemeNo: 12 };
    const kartsiz = { ...emir(6, null), id: 61, parcaNo: 'IS-2', malzemeNo: null };
    const l = parcaListesi([], [], [kartli, kartsiz]);
    expect(l.map((p) => [p.kod, p.malzeme, p.emirKartiNo])).toEqual([['IS-2', null, null], ['MM-1', null, 12]]);
  });

  it('göz, görünüm ve emir birleşir; ad emirden; makine süren önce, sonra en yeni; iptal sayılmaz', () => {
    const l = parcaListesi(
      [stoklu(1, 7, 'KP-1')],
      [{ kod: 'SC-9', malzeme: null, model: null, ambalaj: 'levha', rafta: 'paket' }],
      emirler,
    );
    expect(l.map((p) => p.kod)).toEqual(['KP-1', 'ML-3', 'SC-9']);
    const kp = l[0];
    expect(kp?.ad).toBe('KP-1 emir adı');
    expect(kp?.gozler).toHaveLength(1);
    expect(kp?.makineler.map((m) => [m.id, m.emirSayisi, m.suruyor])).toEqual([[6, 1, true], [5, 2, false]]);
    expect(l[1]?.ad).toBe('ML-3 emir adı');
    expect(l[2]?.ad).toBeNull();
  });

  it('istasyonun parçaları: süren önce, iptal yok', () => {
    expect(istasyonunParcalari(5, emirler).map((p) => [p.kod, p.emirSayisi])).toEqual([['ML-3', 1], ['KP-1', 2]]);
    expect(istasyonunParcalari(6, emirler)[0]?.suruyor).toBe(true);
  });
});

describe('otomatik tur', () => {
  it('önce duran, sonra duraklatılan, çalışan, bekleyen; pasif atlanır', () => {
    const y = (istasyonId: number, kod: string, aktif = true) => ({ istasyonId, kod, aktif });
    const durumlar = new Map([[1, 'calisiyor' as const], [2, 'durdu' as const], [3, 'sirada' as const], [4, 'durakli' as const], [5, 'durdu' as const]]);
    expect(turSirasi([y(1, 'A'), y(2, 'C'), y(3, 'B'), y(4, 'D'), y(5, 'B2'), y(6, 'Z', false)], durumlar))
      .toEqual(['istasyon:5', 'istasyon:2', 'istasyon:4', 'istasyon:1', 'istasyon:3']);
  });
});

describe('haritada olmayan makinede çalışan iş (kart #1284)', () => {
  it('başlamış emrin istasyonu ne istasyon ne ekipmanıyla yerleşikse listelenir; planlı emir sayılmaz', () => {
    const bolumler = [{ istasyonYerleri: [{ istasyonId: 1 }], makineYerleri: [{ istasyon: { id: 2 } }, { istasyon: null }] }] as unknown as Parameters<typeof yerlesmemisCalisanlar>[0];
    const e = (istasyonId: number, durum: Emir['durum']): Emir => ({ ...emir(istasyonId, 'calisiyor'), durum, istasyon: { id: istasyonId, ad: `İst ${istasyonId}` } });
    expect(yerlesmemisCalisanlar(bolumler, [e(1, 'basladi'), e(2, 'basladi'), e(4, 'planli'), e(3, 'basladi')]).map((x) => x.istasyon.id)).toEqual([3]);
  });
});

describe('harita kaydı sonrası stok eşleme', () => {
  it('ATL-5 harita kaydından sonra stok eşleme iletisi yalnız iş varsa çıkar', () => {
    expect(stokEslemeIletisi({ eslenmemis: 0, yetimStoklu: 0 }, true)).toBeNull();
    expect(stokEslemeIletisi({ eslenmemis: 0, yetimStoklu: 0 }, false)).toBeNull();
    expect(stokEslemeIletisi({ eslenmemis: 2, yetimStoklu: 0 }, true)).toBe('Stok: 2 yer stok konumu değil. Bölümü Sistem Ayarları > Stok ve malzeme > Raf kodlama ve harita konusunda depo yapın.');
    expect(stokEslemeIletisi({ eslenmemis: 2, yetimStoklu: 0 }, false)).toBe('Stok: 2 yer stok konumu değil. Stok yetkilisi bölümü Sistem Ayarları\'nda depo yapmalı.');
    expect(stokEslemeIletisi({ eslenmemis: 0, yetimStoklu: 1 }, true)).toContain('1 stoklu konumun haritada yeri kalmadı');
  });
});

describe('katalog modelinin hazır 3B gövdesi (3378-2 b)', () => {
  it('katalogdaki sekiz modelin dosyası model türüyle adlanır ve depoda vardır', () => {
    const turler = ['m_dmgdmu50', 'm_dmgdmu60', 'm_dmgdmu75', 'm_dmgdmu95', 'm_dmgnhc5000', 'm_dmgntx3000', 'm_dmgnlx2500', 'm_dmgdmf360'];
    const adlar = turler.map((t) => hazirMakineModeli('talasli', t));
    expect(adlar).toEqual(turler);
    for (const ad of adlar) expect(existsSync(join(import.meta.dirname, `../../../public/makine-modelleri/${String(ad)}.glb`))).toBe(true);
  });

  it('model yoksa, hazır gövdesi yoksa ya da istasyon talaşlı veya kalite değilse null', () => {
    expect(hazirMakineModeli('talasli', null)).toBeNull();
    expect(hazirMakineModeli('talasli', 'm_dmgdmu65')).toBeNull();
    expect(hazirMakineModeli('talasli', 'toString')).toBeNull();
    expect(hazirMakineModeli('montaj', 'm_dmgdmu50')).toBeNull();
    expect(hazirMakineModeli('kalite', 'm_dmgdmu50')).toBe('m_dmgdmu50');
  });
});

describe('alan üretici ölçüsünde (3408-3 c)', () => {
  const MAKINE: Makine = {
    id: 3, kod: 'CNC-13', ad: 'Deneme portal', tur: null, markaModel: null, seriNo: null, istasyonId: 5, baglantiTuru: null, baglantiAdresi: null, aktif: true,
  };
  const ISTASYON: Istasyon = { id: 5, kod: 'CNC-01', ad: 'Deneme Tezgahı', isMerkeziId: 1, tip: 'talasli', aktif: true };

  it('önce katalogdaki dış ölçü, yoksa hazır gövdenin ölçüsü; bilinmeyen ya da talaşlı/kalite dışı tipte null', () => {
    expect(modelAyakIzi('talasli', 'm_dmgdmu50')).toEqual([3.44, 2.735]);
    expect(modelAyakIzi('talasli', 'm_haasvf2')).toEqual([2.286, 2.311]);
    expect(modelAyakIzi('kalite', 'm_dmgdmf360')).toEqual([11, 4.2]);
    expect(modelAyakIzi(null, 'm_dmgdmf360')).toEqual([11, 4.2]);
    expect(modelAyakIzi('montaj', 'm_dmgdmf360')).toBeNull();
    expect(modelAyakIzi('talasli', 'toString')).toBeNull();
    expect(modelAyakIzi('talasli', null)).toBeNull();
  });

  it('açılışta modelden küçük alan üretici ölçüsüne büyür, büyük alan ve modelsiz öğe kalır', () => {
    const y = {
      ...YERLESIM,
      istasyonYerleri: [{ ...YERLESIM.istasyonYerleri[0]!, makineler: [{ id: 3, kod: 'CNC-13', ad: 'Deneme portal', tur: null, markaModel: null, modelTuru: 'm_dmgdmf360' }] }],
      makineYerleri: [
        { ...YERLESIM_MAKINE, modelTuru: 'm_dmgdmu50' }, { ...YERLESIM_MAKINE, makineId: 2, kod: 'M2' },
        { ...YERLESIM_MAKINE, makineId: 4, kod: 'M4', genislik: '5.00', derinlik: '2.00', modelTuru: 'm_dmgdmu50' },
        { ...YERLESIM_MAKINE, makineId: 6, kod: 'M6', genislik: '5.00', derinlik: '4.00', modelTuru: 'm_dmgdmu50' },
      ],
    } satisfies YerlesimCevabi;
    const r = modelOlculeriniUygula(taslakKur(y), modelTurleriniTopla([y]));
    expect(r.degisen).toBe(3);
    expect(r.taslak.istasyonlar.map((i) => [i.genislik, i.derinlik])).toEqual([[11, 4.2]]);
    // Büyük çizilen kenar (bakım payı) kalır, yalnız modelden kısa kenar büyür.
    expect(r.taslak.makineler.map((m) => [m.genislik, m.derinlik])).toEqual([[3.44, 2.735], [2, 2], [5, 2.735], [5, 4]]);
    expect(modelOlculeriniUygula(r.taslak, modelTurleriniTopla([y])).degisen).toBe(0);
  });

  it('palette tek makineli istasyon ve makine üretici ölçüsüyle eklenir; çizimde yalnız yer alınır', () => {
    const y = { ...YERLESIM, istasyonYerleri: [], makineModelTurleri: { 3: 'm_dmgdmf360' } } satisfies YerlesimCevabi;
    const olcu: [number, number] = [11, 4.2];
    const t = taslakKur(y);
    const e = istasyonEkle(t, ISTASYON, 10, 10, olcu).taslak.istasyonlar[0];
    expect([e?.genislik, e?.derinlik]).toEqual([11, 4.2]);
    const c = istasyonCiz(t, ISTASYON, { x: 0, z: 0 }, { x: 4, z: 2 }, olcu)?.taslak.istasyonlar[0];
    expect([c?.x, c?.z, c?.genislik, c?.derinlik]).toEqual([2, 1, 11, 4.2]);
    const m = makineCiz(t, MAKINE, 'talasli', { x: 0, z: 0 }, { x: 4, z: 2 }, [3.44, 2.735])?.taslak.makineler[0];
    expect([m?.genislik, m?.derinlik]).toEqual([3.44, 2.735]);
    const k = makineEkle(t, MAKINE, 'talasli', 1, 1).taslak.makineler[0];
    expect([k?.genislik, k?.derinlik]).toEqual([3.5, 2.6]);
  });
});

describe('katalog modeliyle 3B gövde (2100-2 a)', () => {
  it('katalogdaki torna-freze torna gövdesi ve metre cinsinden üretici ölçüsü alır; ad kuralını geçer', () => {
    expect(govdeGorunumu('talasli', 'NTX 3000', 'm_dmgntx3000')).toEqual({ cins: 'torna', dis: { en: 5.825, derinlik: 2.83, yukseklik: 2.75 } });
  });

  it('model yoksa, katalogda değilse ya da talaşlı veya kalite değilse ad kuralı geçer, ölçü yoktur', () => {
    expect(govdeGorunumu('talasli', 'CNC torna', null)).toEqual({ cins: 'torna', dis: null });
    expect(govdeGorunumu('talasli', 'Dik işleme', 'm_yok')).toEqual({ cins: 'dik_isleme', dis: null });
    expect(govdeGorunumu('montaj', 'Montaj', 'm_dmgntx3000')).toEqual({ cins: 'montaj', dis: null });
  });

  it('ölçüsü bilinmeyen katalog modeli cinsini verir, ölçüsü null kalır', () => {
    expect(govdeGorunumu('talasli', 'NTX', 'm_okumau3000')).toEqual({ cins: 'torna', dis: null });
    expect(govdeGorunumu('kalite', 'CMM', 'm_zeisscontura')).toEqual({ cins: 'cmm', dis: null });
  });

  it('model türü makine yerinden ve tek makineli istasyondan gelir; çok makineli istasyonda bilinmez', () => {
    const ist = (istasyonId: number, turler: (string | null)[]) => ({
      istasyonId, makineler: turler.map((modelTuru, i) => ({ id: istasyonId * 10 + i, kod: 'M', ad: 'M', tur: null, markaModel: null, modelTuru })),
    });
    const y = {
      makineYerleri: [{ makineId: 7, modelTuru: 'm_haasvf2' }, { makineId: 8, modelTuru: null }],
      istasyonYerleri: [ist(1, ['m_haasst30']), ist(2, ['m_haasvf2', 'm_haasvf4']), ist(3, [null])],
    } as unknown as YerlesimCevabi;
    expect([...sahneModelTurleri(y)]).toEqual([['makine:7', 'm_haasvf2'], ['istasyon:1', 'm_haasst30']]);
  });
});

describe('boş, sırada ve aynı istasyonda çok iş', () => {
  const ikinci = (calisma: 'calisiyor' | 'durakli' | 'durdu', saglam: number): Emir => ({ ...emir(5, calisma, saglam), id: 51 + saglam, emirNo: `UE-ORN-${saglam}` });

  it('emirsiz istasyon: kuyrukta planlı emri varsa sırada, yoksa boş sayılır', () => {
    const yer = YERLESIM.istasyonYerleri[0];
    if (!yer) throw new Error('örnek yer yok');
    const yerler = [yer, { ...yer, istasyonId: 6 }];
    expect(ozetle(yerler, new Map(), new Set([6]))).toMatchObject({ sirada: 1, bos: 1, calisiyor: 0 });
  });

  it('aynı istasyonda iki başlamış emir: ikisi de grupta, sorunlu önce; gösterilen emir sorunlu olandır', () => {
    const calisan = ikinci('calisiyor', 3);
    const duran = ikinci('durdu', 4);
    const gruplar = istasyonEmirGruplari([calisan, duran]);
    expect(gruplar.get(5)?.map((e) => e.emirNo)).toEqual(['UE-ORN-4', 'UE-ORN-3']);
    expect(emirlerIstasyonaGore([calisan, duran]).get(5)?.emirNo).toBe('UE-ORN-4');
    // Özet süren işleri kendi durumuyla sayar: kartta "Çalışıyor" görünen ikinci iş özette de çalışıyor sayılır.
    const yer = YERLESIM.istasyonYerleri[0];
    if (!yer) throw new Error('örnek yer yok');
    expect(ozetle([yer], gruplar)).toEqual({ calisiyor: 1, durakli: 0, durdu: 1, sirada: 0, bos: 0, saglam: 7 });
  });
});
