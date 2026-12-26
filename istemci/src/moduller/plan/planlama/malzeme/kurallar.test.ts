import { describe, expect, it } from 'vitest';
import type { PlanVerisi } from '../tipler.ts';
import { kaynakKur, stokOku, type Okuyucu, type StokKaynagi } from './kaynak.ts';
import {
  alimDurumu, alimPlani, alimSayaclari, alimTablolari, belgedekiAlimlar, bitenler, calismaSimdisi, ilkIslemler, ilkVardiyaBasi, dagilim, grafikSutunlari, kovaAdi,
  kovaBasi, kovala, malzemePlani, motorGirdisi, ozet, planIslemleri, saatOku, sayiYaz, sonrakiKova, tabanMs, tahsisEt, terminDurumu, tlKisa,
  tlYaz, TOPLAM, type MrpGirdisi,
} from './kurallar.ts';

// Veri uydurmadır. Taban 2026-01-05 (pazartesi); saat bu günün 00:00'ından.
const taban = tabanMs('2026-01-05') ?? 0;
const G = 24;

function girdi(ek: Partial<MrpGirdisi> = {}): MrpGirdisi {
  return {
    siparisler: [
      { id: 'E1', urun: 'U1', adet: 10, termin: '2026-01-20', oncelik: 1, malzeme: [{ kod: 'M1', miktar: 2 }] },
      { id: 'E2', urun: 'U1', adet: 5, termin: '2026-01-15', oncelik: 1, malzeme: [{ kod: 'M1', miktar: 2 }] },
      { id: 'E3', urun: 'U1', adet: 1, termin: null, havuz: true, malzeme: [{ kod: 'M1', miktar: 1 }] },
    ],
    urunler: [{ id: 'U1' }],
    malzemeler: [{ kod: 'M1', ad: 'Deneme cubuk', birim: 'kg', stok: 8, birimFiyat: 10, tedarikGun: 3, muayeneGun: 1 }],
    alimlar: [{ kod: 'M1', miktar: 12, soz: 4 * G, tedarikci: 'T1', gecikme: G }],
    islemler: [
      { job: 'E1', S: 6 * G, C: 8 * G, done: false },
      { job: 'E1', S: 9 * G, C: 10 * G, done: false },
      { job: 'E2', S: 2 * G, C: 3 * G, done: false },
    ],
    simdi: G,
    ...ek,
  };
}

describe('zaman', () => {
  it('tarih ve saat planın başlangıcından saate çevrilir; okunamayan null', () => {
    expect(saatOku(taban, '2026-01-06')).toBe(24);
    expect(saatOku(taban, '2026-01-06 08:30')).toBe(32.5);
    expect(saatOku(taban, 7)).toBe(7);
    expect(saatOku(taban, '')).toBeNull();
    expect(saatOku(taban, 'yarin')).toBeNull();
    expect(tabanMs('05.01.2026')).toBeNull();
  });

  it('kovalar gün, hafta (pazartesi), ay ve yıl başındadır', () => {
    expect(kovaBasi(taban, 'gun', 30)).toBe(24);
    expect(kovaBasi(taban, 'hafta', 10 * G)).toBe(7 * G);
    expect(sonrakiKova(taban, 'hafta', 7 * G)).toBe(14 * G);
    expect(kovaBasi(taban, 'ay', 10 * G)).toBe(-4 * G);
    expect(kovaAdi(taban, 'ay', -4 * G, true)).toBe('Oca 2026');
    expect(kovaAdi(taban, 'yil', 0, false)).toBe('2026');
    expect(kovaAdi(taban, 'hafta', 0, true)).toBe('05.01–11.01');
    expect(kovaAdi(taban, 'gun', 5 * G, true)).toBe('10.01 Cmt');
    expect(kovaAdi(taban, 'gun', 5 * G, false)).toBe('10.01');
  });
});

describe('biçim (eski ekran)', () => {
  it('para kısaltması ve tam TL', () => {
    expect(tlKisa(12_300)).toBe('12.300 ₺');
    expect(tlKisa(123_400)).toBe('123 bin ₺');
    expect(tlKisa(1_250_000)).toBe('1,3 mn ₺');
    expect(tlYaz(1234.6)).toBe('1.235 TL');
    expect(tlYaz(null)).toBe('—');
    expect(sayiYaz(2.25)).toBe('2,3');
  });
});

describe('tahsis (matAlloc)', () => {
  it('stok önce, sonra açık sipariş; önceliği eşit işlerde termini erken olan önce alır; kalan eksiktir', () => {
    const t = tahsisEt(girdi(), taban);
    // E2 (termin 15) önce: 10 gerekir, 8 stoktan, 2 açık siparişten. E1: 20 gerekir, 10 açık siparişten, 10 eksik.
    expect(t.isler.get('E2')?.[0]?.kullanim).toEqual([{ k: 'stok', i: null, q: 8 }, { k: 'sa', i: 0, q: 2 }]);
    expect(t.isler.get('E1')?.[0]).toMatchObject({ gerekli: 20, eksik: 10 });
    expect(t.isler.get('E3')?.[0]).toMatchObject({ gerekli: 1, eksik: 1 });
    // Varış = söz + gecikme + muayene.
    expect(t.alimlar[0]).toMatchObject({ varis: 6 * G, isler: [{ j: 'E2', q: 2 }, { j: 'E1', q: 10 }] });
  });

  it('erken gelen tedarikçi (eksi gecikme) sözden önce sayılmaz', () => {
    const t = tahsisEt(girdi({ alimlar: [{ kod: 'M1', miktar: 1, soz: 4 * G, tedarikci: 'T1', gecikme: -2 * G }] }), taban);
    expect(t.alimlar[0]?.varis).toBe(5 * G);
  });
});

describe('malzeme planı (zt mpVeri)', () => {
  it('satırlar kaynağa ayrılır; yeni alım en geç sipariş gününe, açık sipariş söz gününe düşer; plana girmeyen sipariş dışarıda', () => {
    const h = malzemePlani(girdi(), taban);
    const e1 = h.satirlar.filter((s) => s.j === 'E1');
    expect(e1.map((s) => [s.tur, s.q, s.alim])).toEqual([['acik', 10, 4 * G], ['yeni', 10, 6 * G - 4 * G]]);
    const e2 = h.satirlar.filter((s) => s.j === 'E2');
    // E2 ilk işlemi 2. günde: yeni alım yok; gecikme yalnız yeni alımdadır.
    expect(e2.map((s) => s.tur)).toEqual(['stok', 'acik']);
    expect(h.satirlar.some((s) => s.j === 'E3')).toBe(false);
    expect(h.plansiz).toBe(1);
    expect(e1.find((s) => s.tur === 'yeni')?.tutar).toBe(100);
    expect(e1.find((s) => s.tur === 'yeni')?.gecikti).toBe(false);
  });

  it('kalem farklı malzeme x sipariş çiftidir; kaynaklara bölünen satır tek kalem sayılır (453/6)', () => {
    const o = ozet(malzemePlani(girdi(), taban));
    // E1: açık + yeni, E2: stok + açık; satır dört, kalem iki.
    expect(o.toplam.kalem).toBe(2);
    expect(o.acik.kalem).toBe(2);
    expect(o.stok.kalem).toBe(1);
    // Sayaçlar toplanınca tutar (3537-2 Arayüz): toplam = stok + açık (işe bağlı) + yeni; stoğa giden kalan ayrı.
    const t = (k: { tutar: number | null }): number => k.tutar ?? NaN;
    expect(t(o.toplam)).toBeCloseTo(t(o.stok) + t(o.acik) + t(o.yeni));
  });

  it('ihtiyaç günü şimdiden sonra başlayan ilk işlemdir; başlamış işlem saymaz, plana alınmamış sayısı değişmez (453/7)', () => {
    const h = malzemePlani(girdi({ simdi: 2.5 * G }), taban);
    expect(h.satirlar.some((s) => s.j === 'E2')).toBe(false);
    expect(h.satirlar.filter((s) => s.j === 'E1').every((s) => s.ihtiyac === 6 * G)).toBe(true);
    expect(h.plansiz).toBe(1);
  });

  it('açık siparişin işe bağlanmayan kısmı stoğa giren alım satırıdır', () => {
    const h = malzemePlani(girdi({ alimlar: [{ kod: 'M1', miktar: 40, soz: 4 * G, tedarikci: 'T1', gecikme: 0 }] }), taban);
    expect(h.satirlar.filter((s) => s.j === null)).toMatchObject([{ tur: 'acik', q: 40 - 2 - 20, alim: 4 * G }]);
  });

  it('fiyatı olmayan malzemede tutar null; sıfır uydurulmaz', () => {
    const h = malzemePlani(girdi({ malzemeler: [{ kod: 'M1', stok: 0 }] }), taban);
    expect(h.satirlar.every((s) => s.tutar === null)).toBe(true);
    expect(h.fiyatsiz).toEqual(['M1']);
    expect(ozet(h).yeni.tutar).toBeNull();
  });

  it('en geç sipariş günü geçmiş yeni alım gecikmiştir ve ilk ("Hemen") kovaya düşer', () => {
    const h = malzemePlani(girdi({ simdi: 3 * G }), taban);
    expect(ozet(h).gecikenMalzeme).toBe(1);
    const k = kovala(h.satirlar, taban, 'gun', 3 * G);
    const s = grafikSutunlari(h, k, 'butce', false);
    expect(s[0]?.hemen).toBe(true);
    expect(s[0]?.degerler.yeni).toBe(10);
    // Bütçe stoğu saymaz.
    expect(s.reduce((a, x) => a + x.degerler.stok, 0)).toBe(0);
    // Stoktan alan E2 3. günde başlamış (453/7): ihtiyaç grafiğinde de yoktur.
    expect(grafikSutunlari(h, k, 'ihtiyac', false).reduce((a, x) => a + x.degerler.stok, 0)).toBe(0);
    expect(grafikSutunlari(malzemePlani(girdi(), taban), kovala(malzemePlani(girdi(), taban).satirlar, taban, 'gun', G), 'ihtiyac', false).reduce((a, x) => a + x.degerler.stok, 0)).toBe(8);
  });

  it('dağılım malzeme, sipariş ve tedarikçiye göre gruplar; toplam tutarı fiyatı eksikse null', () => {
    const h = malzemePlani(girdi(), taban);
    const k = kovala(h.satirlar, taban, 'hafta', G);
    const d = dagilim(h, k, 'butce', 'siparis', true);
    expect(d.satirlar.map((s) => s.anahtar)).toEqual(['E1', 'E2']);
    expect(d.genel.tutar).toBe(220);
    const t = dagilim(h, k, 'ihtiyac', 'tedarikci', false);
    expect(t.satirlar.map((s) => s.anahtar).sort()).toEqual(['Stok', 'T1', 'Tedarikçi seçilmedi'].sort());
    expect(t.satirlar.some((s) => s.anahtar === TOPLAM)).toBe(false);
  });
});

describe('satın alma planı (satinalmaListe, zv-termin tmDurum)', () => {
  it('girilmiş terminli satırın durumu (mpDurum)', () => {
    expect(alimDurumu({ etkin: null, gerekli: 1, enGec: 1 })).toBe('termin-yok');
    expect(alimDurumu({ etkin: 1, gerekli: null, enGec: null })).toBe('bagsiz');
    expect(alimDurumu({ etkin: 50, gerekli: 10, enGec: 40 })).toBe('geciktirir');
    expect(alimDurumu({ etkin: 20, gerekli: 10, enGec: 40 })).toBe('plandan-gec');
    expect(alimDurumu({ etkin: 0, gerekli: 11 * G, enGec: 12 * G })).toBe('erken');
    expect(alimDurumu({ etkin: 9, gerekli: 10, enGec: 12 })).toBe('karsiliyor');
  });

  it('verilmemiş, termini beklenen ve referanstan geç satırın durumu (tmDurum, 554 a)', () => {
    const r = { siparisGun: null, tb: false, etkin: 9, gerekli: 10, enGec: 12, ref: null, soz: 9 };
    expect(terminDurumu({ ...r, tm: 'siparis-yok', tb: true, siparisGun: 1 }, 2)).toBe('gec-kaldi');
    expect(terminDurumu({ ...r, tm: 'siparis-yok', tb: true }, 2)).toBe('bekleniyor');
    expect(terminDurumu({ ...r, tm: 'siparis-yok' }, 2)).toBe('verilmeli');
    expect(terminDurumu({ ...r, tm: 'termin-bekleniyor', tb: true }, 2)).toBe('bekleniyor');
    expect(terminDurumu({ ...r, tm: 'sa-termin', etkin: 11 }, 2)).toBe('plandan-gec');
    expect(terminDurumu({ ...r, tm: 'termin', ref: 8 }, 2)).toBe('referanstan-gec');
    expect(terminDurumu({ ...r, tm: 'termin', ref: 9 }, 2)).toBe('karsiliyor');
  });

  it('açık sipariş planın istediği günle; eksik malzeme en geç sipariş günüyle verilecek siparişlere düşer', () => {
    const l = alimPlani(girdi(), taban);
    const { yeni, acik } = alimTablolari(l);
    // E2 ilk işlem 2. gün; muayene 1 gün: gerekli 1. gün. Etkin = söz 4 + gecikme 1 = 5. gün. E2 bolluğu: termin 10. gün - bitiş 3. gün.
    expect(acik).toMatchObject([{ src: 0, tm: 'termin', gerekli: G, etkin: 5 * G, soz: 4 * G, enGec: 8 * G, durum: 'plandan-gec', isler: ['E2', 'E1'] }]);
    // E1 ilk 6. gün - muayene 1 = 5. gün; bolluk 5 gün: en geç 10. gün, sipariş en geç 10 - 3 = 7. gün (katsayı yok). Termini beklenir (554 a).
    expect(yeni[0]).toMatchObject({ tur: 'eksik', kod: 'M1', miktar: 10, gerekli: 5 * G, enGec: 10 * G, siparisGun: 7 * G, tb: true, durum: 'bekleniyor' });
    // Planlı işi olmayan siparişin eksiği en sondadır; tarihi yoktur.
    expect(yeni[1]).toMatchObject({ isler: ['E3'], miktar: 1, gerekli: null, siparisGun: null, durum: 'bekleniyor' });
    expect(alimSayaclari(l, G)).toEqual({ verilmeli: 2, gunuGecti: 0, bekleniyor: 2, geciktirir: 0, karsiliyor: 0 });
    expect(alimSayaclari(l, 8 * G).gunuGecti).toBe(1);
  });

  it('geçmişte başlamış ya da bitmiş işlem planın istediği günü belirlemez', () => {
    const l = alimPlani(girdi({ simdi: 2.5 * G }), taban);
    expect(alimTablolari(l).acik[0]?.isler).toEqual(['E1']);
  });
});

describe('motorun girdisi (stTamKur)', () => {
  const D: PlanVerisi = {
    tezgahlar: [], urunler: [{ id: 'U1', rota: [{ k: 'OP10' }, { k: 'OP20', bag: [['OP10', 'FS']] }] }],
    siparisler: [
      { id: 'A', urun: 'U1', adet: 1, termin: null, havuz: true, malzeme: [{ kod: 'M5', miktar: 100 }] },
      { id: 'B', urun: 'U1', adet: 1, termin: null, malzeme: [{ kod: 'M5', miktar: 100 }] },
      { id: 'C', urun: 'U1', adet: 10, termin: null, malzeme: [{ kod: 'M5', miktar: 1 }] },
      { id: 'F', urun: 'U1', adet: 30, termin: null, malzeme: [{ kod: 'M4', miktar: 1 }] },
    ],
    malzemeler: [{ kod: 'M5', stok: 0, tedarikGun: 10 }, { kod: 'M4', stok: 0, fire: 10 }],
  };
  const kaynak = (ek: Partial<Parameters<typeof motorGirdisi>[0]> = {}): Parameters<typeof motorGirdisi>[0] => ({
    D, malzemeler: D.malzemeler ?? [], alimlar: [{ kod: 'M5', miktar: 5, soz: null, tedarikci: null, gecikme: 0 }],
    islemler: [{ id: 'C.OP10', job: 'C', S: 20 * G, C: 21 * G, done: false }], biten: { siparis: new Set(['B']), adim: new Set() }, simdi: 8, taban, ...ek,
  });

  it('biten iş emri ya da bütün adımları tamam olan sipariş bitmiştir; yalnız bazı adımları tamamsa o adımlar biter', () => {
    const b = bitenler({ orders: [{ id: 'B', status: 'tamam' }, { id: 'X', status: 'iptal' }, { id: 'C', status: 'uretimde' }], opStatus: { 'F|root|1': 'tamam', 'F|root|2': 'tamam', 'C|root|1': 'tamam' } }, D);
    expect([...b.siparis].sort()).toEqual(['B', 'F', 'X']);
    expect([...b.adim]).toEqual(['C.OP10']);
    expect(bitenler(null, D).siparis.size).toBe(0);
  });

  it('adım ortasından bölünen partinin (kol) ilk işlemi kendi ilk adımıdır; kendi adımları bitince parti biter (3512)', () => {
    const KD: PlanVerisi = { ...D, urunler: [{ id: 'U3', rota: [{ k: 'OP10' }, { k: 'OP20', bag: [['OP10', 'FS']] }, { k: 'OP30', bag: [['OP20', 'FS']] }] }], siparisler: [{ id: 'U', urun: 'U3', adet: 6, termin: null }, { id: 'K', urun: 'U3', adet: 3, termin: null }] };
    const emirler = (kol: unknown, opStatus: Record<string, string> = {}) => ({ orders: [{ id: 'U', status: 'uretimde' }, { id: 'K', status: 'serbest', parentId: 'U', kol }], opStatus });
    const b = bitenler(emirler({ n: 1, m: 4 }), KD);
    expect([...b.adim]).toEqual(['K.OP10']);
    expect([...(ilkIslemler(KD, KD.siparisler, b.adim).get('K') ?? [])]).toEqual(['K.OP20']);
    expect([...(ilkIslemler(KD, KD.siparisler, b.adim).get('U') ?? [])]).toEqual(['U.OP10']);
    expect(bitenler(emirler({ n: 1, m: 3 }, { 'K|root|2': 'tamam' }), KD).siparis.has('K')).toBe(true);
    // Tam rotalı parti ve rotaya uymayan aralık bütün rotasıyla kalır.
    for (const kol of [null, { n: 2, m: 3 }, { n: 1, m: 5 }]) expect(bitenler(emirler(kol), KD).adim.size).toBe(0);
  });

  it('havuz ve biten sipariş girmez; fire miktarı büyütür', () => {
    const g = motorGirdisi(kaynak());
    expect(g.siparisler.map((s) => s.id)).toEqual(['C', 'F']);
    // Fire %10: 30 adet x 1 = 33 (eski matAlloc need 33).
    expect(tahsisEt(g, taban).isler.get('F')?.[0]?.gerekli).toBeCloseTo(33);
  });

  it('554 a: tarihsiz açık sipariş ve eksik malzeme olması gereken tarihte gelmiş sayılır, işi bekletmez; eksik biten siparişi saymaz (483/1)', () => {
    const g = motorGirdisi(kaynak());
    // C'nin ilk işi 20. gün, muayene yok: olması gereken 20. gün. Tedarik süresi ve katsayı kullanılmaz. Eksik: C'nin 10'u - açık 5. M4'ü isteyen
    // F planda yok: olması gereken bilinmez, ilk vardiya başı (takvim yok: 07:00); fire %10 ile 33.
    expect(g.alimlar).toMatchObject([
      { kod: 'M5', miktar: 5, soz: 20 * G, tm: 'termin-bekleniyor', tb: true, src: 0 },
      { kod: 'M5', miktar: 5, soz: 20 * G, tm: 'siparis-yok', tb: true, src: null },
      { kod: 'M4', soz: 7, tm: 'siparis-yok', tb: true, src: null },
    ]);
    expect(g.alimlar[2]?.miktar).toBeCloseTo(33);
    // Termini beklenen satır işi bekletmez: C'nin malzemesi baştan hazırdır.
    expect(tahsisEt(g, taban).alimlar.slice(0, 2).map((a) => a.varis)).toEqual([-1e9, -1e9]);
    const { yeni, acik } = alimTablolari(alimPlani(g, taban));
    expect(acik).toMatchObject([{ tm: 'termin-bekleniyor', durum: 'bekleniyor' }]);
    expect(yeni).toMatchObject([{ kod: 'M5', tm: 'siparis-yok', miktar: 5, siparisGun: 10 * G, durum: 'bekleniyor' }, { kod: 'M4', tm: 'siparis-yok', durum: 'bekleniyor' }]);
  });

  it('533 a: Satın Alma termini tarihsiz siparişe ve eksiğe o günün 08:00 i olarak yazılır; geç termin işi bekletir', () => {
    const T: PlanVerisi = { ...D, malzemeler: [{ kod: 'M5', stok: 0, tedarikGun: 10, saTermin: '2026-01-30' }, { kod: 'M4', stok: 0, fire: 10 }] };
    const g = motorGirdisi(kaynak({ D: T, malzemeler: T.malzemeler ?? [] }));
    expect(g.alimlar.slice(0, 2)).toMatchObject([{ soz: 25 * G + 8, tm: 'sa-termin' }, { soz: 25 * G + 8, tm: 'siparis-yok' }]);
    expect(g.alimlar[0]?.tb).toBeUndefined();
    expect(tahsisEt(g, taban).alimlar[0]?.varis).toBe(25 * G + 8);
    expect(alimTablolari(alimPlani(g, taban)).acik[0]).toMatchObject({ tb: false, gerekli: 20 * G, enGec: 20 * G, durum: 'geciktirir' });
  });

  it('plan yokken olması gereken tarih planın ilk çalışma gününün ilk vardiyasıdır; tatil ve vardiyasız gün atlanır (483/2)', () => {
    // Taban pazartesi; pazartesi tatil, salı yalnız V2 (14:00), çarşamba V1 (06:30) ve V2.
    const T: PlanVerisi = {
      ...D, vardiyalar: [{ id: 'V1', bas: '06:30', bit: '14:00' }, { id: 'V2', bas: '14:00', bit: '22:00' }],
      calismaGunleri: { sal: ['V2'], car: ['V1', 'V2'] }, tatiller: ['2026-01-05'],
    };
    expect(ilkVardiyaBasi(T, taban)).toBe(G + 14);
    expect(ilkVardiyaBasi({ ...T, tatiller: [], calismaGunleri: { pzt: ['V2', 'V1'] } }, taban)).toBe(6.5);
    expect(ilkVardiyaBasi(D, taban)).toBe(7);
    // Malzemeyi isteyen iş planda yoksa olması gereken tarih ilk vardiyanın başıdır.
    expect(motorGirdisi(kaynak({ D: T, islemler: [] })).alimlar[0]?.soz).toBe(G + 14);
  });

  it('malzeme rotanın ilk adımında gerekir; ilk adım başlamışsa gerekmez, bitmişse sonraki adımda gerekir (486/4)', () => {
    const islemler = [{ id: 'C.OP10', job: 'C', S: 5 * G, C: 6 * G, done: false }, { id: 'C.OP20', job: 'C', S: 9 * G, C: 10 * G, done: false }];
    const sart = (simdi: number, adim: string[] = []) => {
      const g = motorGirdisi(kaynak({ islemler, simdi, biten: { siparis: new Set(['B']), adim: new Set(adim) }, alimlar: [{ kod: 'M5', miktar: 10, soz: 30 * G, tedarikci: null, gecikme: 0 }] }));
      return { plan: malzemePlani(g, taban), alim: alimTablolari(alimPlani(g, taban)).acik[0] };
    };
    expect(sart(G).alim).toMatchObject({ gerekli: 5 * G, durum: 'geciktirir' });
    expect(sart(G).plan.satirlar.find((s) => s.j === 'C')?.ihtiyac).toBe(5 * G);
    // OP10 başladı (5. gün < şimdi 5,5. gün): OP20 sonra başlasa da malzeme artık gerekmez.
    expect(sart(5.5 * G).alim).toMatchObject({ gerekli: null, isler: [], durum: 'bagsiz' });
    expect(sart(5.5 * G).plan.satirlar.some((s) => s.j === 'C')).toBe(false);
    // OP10 tamam: OP20 ilk adım olur.
    expect(sart(5.5 * G, ['C.OP10']).alim).toMatchObject({ gerekli: 9 * G });
  });

  it('sayfanın şimdisi çalışmanın kaydettiği şimdidir; gece vardiyasında 07:00 altı da olur (741 a), yoksa 07:00', () => {
    const c = (simdi: unknown): Parameters<typeof calismaSimdisi>[0] => ({ simdi } as never);
    expect(calismaSimdisi(c(8.25))).toBe(8.25);
    expect(calismaSimdisi(c(3))).toBe(3);
    expect(calismaSimdisi(c(null))).toBe(7);
    expect(calismaSimdisi(c(undefined))).toBe(7);
  });
});

describe('girdi', () => {
  it('kaydedilmiş planın işlemleri okunur; bozuk işlem atlanır', () => {
    expect(planIslemleri({ dataVer: 1, ops: { a: { job: 'E1', S: 1, C: 2, done: 1 }, b: { job: 'E2' }, c: 'x' } }))
      .toEqual([{ id: 'a', job: 'E1', S: 1, C: 2, done: true }]);
    expect(planIslemleri(null)).toEqual([]);
  });

  // Plan belgesinde malzeme kodu katalog malzeme numarasıdır ("11"); stok kodu ("HM-11") değildir.
  const D: PlanVerisi = {
    siparisler: [], tezgahlar: [], urunler: [], malzemeler: [{ kod: '11', stok: 3 }, { kod: '13', stok: 4 }],
    satinalma: [{ kod: '11', miktar: 5, gelis: '2026-01-07 08:00', tedarikci: 'T1' }],
    tedarikciler: [{ id: 'T1', ad: 'Deneme Tedarik', ortGecikmeGun: 2 }],
  };

  it('stok okunamazsa belgenin kopyası kullanılır', () => {
    const k = kaynakKur(D, taban, null);
    expect(k.nereden).toBe('belge');
    expect(k.alimlar).toEqual(belgedekiAlimlar(D, taban));
    expect(k.alimlar[0]).toMatchObject({ soz: 2 * G + 8, gecikme: 2 * G });
    expect(k.malzemeler.map((m) => m.stok)).toEqual([3, 4]);
  });

  it('stok okunursa bakiye ve açık sipariş sahibinden gelir; kartsız ve bağlanamayan sayılır', () => {
    const stok: StokKaynagi = {
      bakiye: new Map([['11', 7], ['12', 1]]),
      satirlar: [
        { id: 1, siparisNo: 'S1', talepNo: 'T1', tedarikciAdi: 'Deneme Tedarik', malzemeId: 11, malzemeTur: null, kalemAdi: 'a', miktar: '10', kalanMiktar: '6', birim: 'kg', beklenenTeslim: '2026-01-08' },
        { id: 2, siparisNo: 'S2', talepNo: 'T2', tedarikciAdi: 'Baska', malzemeId: 12, malzemeTur: null, kalemAdi: 'b', miktar: '1', kalanMiktar: '1', birim: 'ad', beklenenTeslim: null },
        { id: 3, siparisNo: 'S3', talepNo: 'T3', tedarikciAdi: 'Baska', malzemeId: 11, malzemeTur: null, kalemAdi: 'c', miktar: '1', kalanMiktar: '0', birim: 'kg', beklenenTeslim: null },
      ],
    };
    const k = kaynakKur(D, taban, stok);
    expect(k.nereden).toBe('sahip');
    expect(k.malzemeler.map((m) => [m.kod, m.stok])).toEqual([['11', 7], ['13', 0]]);
    expect(k.kartsiz).toEqual(['13']);
    expect(k.alimlar).toEqual([{ kod: '11', miktar: 6, soz: 3 * G, tedarikci: 'Deneme Tedarik', gecikme: 2 * G, no: 'S1', verildi: null, ref: null }]);
    expect(k.baglanamayan).toBe(1);
  });

  // Stok ucunun satırı: malzeme numarası, stok kodu ve serbest miktar.
  const stokSatiri = (malzemeId: number, stokKodu: string | null, serbest: string) => ({
    malzemeId, ad: null, stokKodu, tur: null, birim: 'kg', toplam: serbest, serbest, statude: '0', rezerve: '0', kritikSeviye: null, durum: 'yeterli', konumSayisi: 0, konumlar: [],
  });
  const okuyucu = (satirlar: ReturnType<typeof stokSatiri>[], acik: unknown[] = []): Okuyucu => ({
    get: async <T,>(yol: string): Promise<T> => (yol.startsWith('/stok/malzemeler?') ? { satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 200 } : { satirlar: acik }) as T,
  });

  it('bakiye malzeme numarasıyla eşlenir; stok kodu olmayan kartın bakiyesi de sayılır', async () => {
    const s = await stokOku(okuyucu([stokSatiri(11, 'HM-11', '5'), stokSatiri(11, 'HM-11', '2'), stokSatiri(13, null, '4')]));
    expect(s && [...s.bakiye]).toEqual([['11', 7], ['13', 4]]);
  });

  it('5213: belgedeki onaylı talep satırı açık sipariş sayılmaz; açık talep olarak ayrıca düşülür', () => {
    const belge: PlanVerisi = { ...D, satinalma: [{ kod: '11', miktar: 5, gelis: null, no: 'S1', sunucu: true, kim: 3 }, { kod: '11', miktar: 60, gelis: null, no: 'SAT-1', sunucu: true, kim: -3 }, { kod: '11', miktar: 2, gelis: null }] };
    expect(kaynakKur(belge, taban, null).alimlar.map((a) => a.miktar)).toEqual([5, 2]);
  });

  it('5195: açık siparişi okuyamayan (satın alma rolleri) kalanı ve stoğu yine sahibinden alır; yalnız siparişler belgedendir', async () => {
    const kalan = { emirler: { 1: [{ kod: '11', dugum: null, opNo: 10, kalan: 60 }] }, stok: { 11: { serbest: 60, yolda: 2 } } }; const temel = okuyucu([stokSatiri(11, 'HM-11', '100'), stokSatiri(13, 'HM-13', '4')]);
    const k = kaynakKur(D, taban, await stokOku({ get: <T,>(yol: string) => (yol === '/stok/acik-siparis-satirlari' ? Promise.reject(new Error('403')) : yol === '/plan/malzeme-kalani' ? Promise.resolve(kalan as T) : temel.get<T>(yol)) }));
    expect([k.nereden, k.alimNereden]).toEqual(['sahip', 'belge']); expect(k.kalan).toEqual(kalan.emirler);
    expect(k.malzemeler.map((m) => m.stok)).toEqual([62, 4]); expect(k.alimlar).toEqual(belgedekiAlimlar(D, taban));
    expect(await stokOku({ get: () => Promise.reject(new Error('403')) })).toBeNull();
  });

  it('5195: açık sipariş stoktan, stok kalandan önce okunur; ihtiyacı olan malzemenin stoğu kalanla aynı okumadandır, okunamazsa ayrı bakiyedir', async () => {
    const yollar: string[] = []; const temel = okuyucu([stokSatiri(11, 'HM-11', '100'), stokSatiri(13, 'HM-13', '4')]);
    const oku = (kalan: unknown): Okuyucu => ({ get: <T,>(yol: string) => { yollar.push(yol.split('?')[0]!); return yol === '/plan/malzeme-kalani' ? (kalan === 'hata' ? Promise.reject(new Error('yok')) : Promise.resolve(kalan as T)) : temel.get<T>(yol); } });
    // İhtiyaç 100, stok 100 iken bakiye okunduktan sonra 40 sayılır: kalan 60, aynı okumada serbest 60. Eski bakiye 100 kullanılmaz.
    const kalan = { emirler: { 1: [{ kod: '11', dugum: null, opNo: 10, kalan: 60 }] }, stok: { 11: { serbest: 60, yolda: 2 } } };
    const k = kaynakKur(D, taban, await stokOku(oku(kalan)));
    expect(yollar).toEqual(['/stok/acik-siparis-satirlari', '/stok/malzemeler', '/plan/malzeme-kalani']);
    expect(k.malzemeler.map((m) => [m.kod, m.stok])).toEqual([['11', 62], ['13', 4]]); expect(k.yolda('11')).toBe(2); expect(k.kalan).toEqual(kalan.emirler);
    for (const x of ['hata', { emirler: null, stok: null }]) {
      const y = kaynakKur(D, taban, await stokOku(oku(x)));
      expect([y.nereden, y.kalan, y.malzemeler[0]!.stok]).toEqual(['sahip', null, 100]);
    }
  });

  // Ekran denetiminde (main 44ef834, örnek veri) eski çerçeve stoğu 800 ve 280 kg görüp "0 malzeme için sipariş verilmedi" dedi; yeni
  // ekran stok kodunu aradığı için stoğu 0 saydı ve 30 kg ile 50 kg yeni alım çıkardı. Eski değer belgenin kopyasıyla (eski çerçevenin
  // gördüğü stok) hesaplanır; stoktan okunan sonuç ona eşit olmalıdır.
  it('stoktan okunan plan eski çerçevenin sonucuyla aynıdır: stok yeterliyse yeni alım yoktur (eski 0, düzeltmeden önce 2)', async () => {
    const belge: PlanVerisi = {
      siparisler: [
        { id: '2', urun: 'U1', adet: 1, termin: null, malzeme: [{ kod: '5', miktar: 50 }] },
        { id: '3', urun: 'U1', adet: 1, termin: null, malzeme: [{ kod: '4', miktar: 30 }] },
      ],
      tezgahlar: [], urunler: [{ id: 'U1' }],
      malzemeler: [{ kod: '4', birim: 'kg', stok: 800, tedarikGun: 0, muayeneGun: 0 }, { kod: '5', birim: 'kg', stok: 280, tedarikGun: 0, muayeneGun: 0 }],
    };
    const plan = (k: ReturnType<typeof kaynakKur>) => malzemePlani({
      siparisler: belge.siparisler, urunler: belge.urunler ?? [], malzemeler: k.malzemeler, alimlar: k.alimlar,
      islemler: [{ job: '2', S: 2 * G, C: 3 * G, done: false }, { job: '3', S: 2 * G, C: 3 * G, done: false }], simdi: G,
    }, taban);
    const yeniAlim = (k: ReturnType<typeof kaynakKur>) => plan(k).satirlar.filter((x) => x.tur === 'yeni').map((x) => [x.kod, x.q]);
    const eski = kaynakKur(belge, taban, null);
    const stok = await stokOku(okuyucu([stokSatiri(4, 'HM-ORN-00001', '800'), stokSatiri(5, 'HM-ORN-00002', '280')]));
    const yeni = kaynakKur(belge, taban, stok);
    expect(yeniAlim(eski)).toEqual([]);
    expect(yeni.kartsiz).toEqual([]);
    expect(yeni.malzemeler.map((m) => [m.kod, m.stok])).toEqual(eski.malzemeler.map((m) => [m.kod, m.stok]));
    expect(yeniAlim(yeni)).toEqual(yeniAlim(eski));
    // Düzeltmeden önceki eşleme (stok koduyla) bu iki malzemeyi kartsız sayıp yeni alım çıkarıyordu.
    const stokKoduyla: StokKaynagi = { bakiye: new Map([['HM-ORN-00001', 800], ['HM-ORN-00002', 280]]), satirlar: [] };
    expect(yeniAlim(kaynakKur(belge, taban, stokKoduyla))).toEqual([['5', 50], ['4', 30]]);
  });
});
