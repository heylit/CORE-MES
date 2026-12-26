import { describe, expect, it } from 'vitest';
import { gelirTablosu } from '../raporlar/hesap.ts';
import { belge, odeme, ornekHamVeri } from '../ornek-ham-veri.ts';
import { PNL_GIDER, sum } from '../motor.ts';
import { finansKur } from './test-yardim.tsx';
import {
  altiAyKomutlari, butceAylari, butceDurumu, butceKalemi, butceKomutu, butceTablosu, ilkButceAyi, kalanGunTonu, kopruCubuklari, nakitKoprusu, vergiOzeti,
} from './plan.ts';

const { motor } = finansKur();

describe('nakit köprüsü', () => {
  it('başlangıç ile grupların toplamı 13. hafta sonunu verir; sıfıra yakın grup atlanır', () => {
    const k = nakitKoprusu(motor);
    const f = motor.forecast(motor.emptyState().scen);
    expect(k.start).toBeCloseTo(f.open, 6);
    expect(k.end).toBeCloseTo(f.end, 6);
    expect(k.start + sum(k.parts, (p) => p.v)).toBeCloseTo(k.end, 0);
    expect(k.parts.every((p) => Math.abs(p.v) > 1)).toBe(true);
    // Kira düzenli ödemedir; verilen çek ayrı gruptadır.
    expect(k.parts.map((p) => p.g)).toEqual(expect.arrayContaining(['Maaş, kira ve düzenli ödemeler', 'Verilen çekler']));
  });

  it('köprü çubukları: bugün ve 13. hafta sıfırdan, gruplar birbirine eklenir', () => {
    const c = kopruCubuklari({ start: 100, end: 70, parts: [{ g: 'A', v: 50 }, { g: 'B', v: -80 }] });
    expect(c).toEqual([
      { etiket: 'Bugün', aralik: [0, 100], tur: 'bakiye' },
      { etiket: 'A', aralik: [100, 150], tur: 'giris' },
      { etiket: 'B', aralik: [150, 70], tur: 'cikis' },
      { etiket: '13. hafta', aralik: [0, 70], tur: 'bakiye' },
    ]);
  });
});

describe('bütçe', () => {
  it('durum eşikleri prototipteki gibi', () => {
    expect(butceDurumu(null, 50, 0.5)).toBe('yok');
    expect([butceDurumu(0, 50, 0.5), butceDurumu(0, 0, 0.5)]).toEqual(['asildi', 'plan']);
    expect(butceDurumu(100, 111, 1)).toBe('asildi');
    expect(butceDurumu(100, 105, 1)).toBe('sinirda');
    expect(butceDurumu(100, 70, 0.5)).toBe('hizli');
    expect(butceDurumu(100, 60, 0.5)).toBe('plan');
  });

  it('aylar: bu ay ve önceki iki ay; ayın ilk haftasında geçen ay açılır', () => {
    expect(butceAylari('2026-10-15')).toEqual(['2026-10', '2026-09', '2026-08']);
    expect(ilkButceAyi('2026-10-15')).toBe('2026-10');
    expect(ilkButceAyi('2026-10-07')).toBe('2026-09');
  });

  it('tablo: geçerli bütçe, ayın gideri, satış hedefi; geçmiş ay tamamlanmış sayılır', () => {
    const T = butceTablosu(motor, '2026-09');
    expect(T.buAy).toBe(false);
    expect(T.ayOrani).toBe(1);
    expect(T.satirlar.map((s) => s.kalem)).toEqual(PNL_GIDER);
    expect(T.satirlar.find((s) => s.kalem === 'Kira')).toMatchObject({ butce: 8000, gercek: 8000, kalan: 0, durum: 'plan' });
    expect(T.hedef).toBe(50000);
    expect(T.toplamButce).toBe(8000);
    const buAy = butceTablosu(motor, '2026-10');
    expect(buAy.buAy).toBe(true);
    expect(buAy.ayOrani).toBeCloseTo(15 / 31, 6);
  });

  it('kalem kodu: bütçesi tutulan gider kalemi ve satış hedefi; tutulmayan null', () => {
    expect(butceKalemi('Kira')).toBe('kira');
    expect(butceKalemi('Finansman (faiz)')).toBe('faiz');
    expect(butceKalemi('Ürün satışı')).toBeNull();
    expect(butceKalemi('yok')).toBeNull();
  });

  it('komut: bu ayın ilk gününden, eksi tutar sıfır', () => {
    expect(butceKomutu('kira', '2026-10-15', -5)).toMatchObject({
      uc: 'POST /finans/butce/belirle', tekrar: false, govde: { kategori: 'kira', baslangicAyi: '2026-10-01', aylikTutar: 0 },
    });
  });

  it('son 6 ay ortalaması: bine yuvarlanır, boş kalem gönderilmez', () => {
    const k = altiAyKomutlari(motor);
    // Örnek veride son altı tamamlanmış ayda gider yalnız Eylül kirası (8000) ve Ağustos hammaddesi (1000): ortalama 1333 ve 167.
    expect(k.map((x) => x.govde)).toEqual([
      { kategori: 'mal_alimi', baslangicAyi: '2026-10-01', aylikTutar: 0 },
      { kategori: 'kira', baslangicAyi: '2026-10-01', aylikTutar: 1000 },
    ]);
  });
});

// 4936: satış yalnız ürün satışı ve hizmet geliridir; iade kendi ayından ve asıl faturanın kaleminden düşer.
describe('bütçede satış ve iade ayrımı', () => {
  type B = Parameters<typeof belge>[0];
  const EKIM = { belgeTarihi: '2026-10-05', vade: '2026-11-05' };
  const tutarli = (net: number, ek: Omit<B, 'id'> = {}): Omit<B, 'id'> => ({
    ...EKIM, tutar: `${net}.00`, kdvTutari: `${net / 5}.00`, toplam: `${net * 1.2}.00`, toplamTl: `${net * 1.2}.00`, kalan: `${net * 1.2}.00`, ...ek,
  });
  const kur = (belgeler: B[], ek: Partial<ReturnType<typeof ornekHamVeri>> = {}) =>
    finansKur({ ...ornekHamVeri(), odemeler: [], dagitimlar: [], mahsuplar: [], cekler: [], ...ek, belgeler: belgeler.map((b) => belge(b)) }).motor;
  const satisOf = (belgeler: B[], ay = '2026-10', ek: Partial<ReturnType<typeof ornekHamVeri>> = {}) => butceTablosu(kur(belgeler, ek), ay).satis;
  const kalem = (m: ReturnType<typeof kur>, k: string, ay = '2026-10') => butceTablosu(m, ay).satirlar.find((s) => s.kalem === k)!;
  const SATIS: B = { id: 1, ...tutarli(1000) };
  const ALIS: B = { id: 10, ...tutarli(400, { yon: 'gider', kategori: 'mal_alimi', firmaId: 2 }) };
  const satisIadesi = (id: number, net: number, ek: Omit<B, 'id'> = {}): B => ({ id, ...tutarli(net, { yon: 'gider', tur: 'iade', kategori: 'satis_iadesi', iadeBelgeId: 1, ...ek }) });
  const alisIadesi = (id: number, net: number, ek: Omit<B, 'id'> = {}): B => ({ id, ...tutarli(net, { tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: 10, firmaId: 2, ...ek }) });

  it.each<[string, B[], number]>([
    ['ürün satışı', [SATIS], 1000],
    ['hizmet geliri de satıştır', [SATIS, { id: 2, ...tutarli(500, { kategori: 'hizmet_geliri' }) }], 1500],
    ['açılış bakiyesi satış değildir', [SATIS, { id: 2, ...tutarli(400, { tur: 'acilis' }) }], 1000],
    ['alış iadesi satış değildir', [SATIS, ALIS, alisIadesi(2, 50)], 1000],
    ['diğer gelir satış değildir', [SATIS, { id: 2, ...tutarli(70, { kategori: 'diger_gelir' }) }], 1000],
    ['kur farkı geliri satış değildir', [SATIS, { id: 2, ...tutarli(30, { kategori: 'kur_farki_geliri' }) }], 1000],
    ['satış iadesi düşer', [SATIS, satisIadesi(2, 100)], 900],
    ['aynı faturaya iki iade: ikisi de düşer', [SATIS, satisIadesi(2, 100), satisIadesi(3, 200)], 700],
    ['kapanmış iade bir kez düşer', [SATIS, satisIadesi(2, 100, { durum: 'kapandi' })], 900],
    ['iptal edilen iade düşmez', [SATIS, satisIadesi(2, 100, { durum: 'iptal' })], 1000],
    ['diğer gelirin iadesi satıştan düşmez', [{ ...SATIS, kategori: 'diger_gelir' }, { id: 5, ...tutarli(2000) }, satisIadesi(2, 100)], 2000],
    ['dövizli fatura ve başka kurdan iadesi kendi kuruyla', [
      { id: 1, ...tutarli(100, { paraBirimi: 'EUR', kur: '40', toplamTl: '4800.00' }) },
      satisIadesi(2, 10, { paraBirimi: 'EUR', kur: '42', toplamTl: '504.00' }),
    ], 3580],
    ['tevkifatlı fatura ve iadesi: net tutar', [
      { ...SATIS, tevkifatPay: 5, tevkifatPayda: 10, tevkifatTutari: '100.00', toplam: '1100.00', toplamTl: '1100.00', kalan: '1100.00' },
      satisIadesi(2, 100, { tevkifatPay: 5, tevkifatPayda: 10, tevkifatTutari: '10.00', toplam: '110.00', toplamTl: '110.00', kalan: '110.00' }),
    ], 900],
  ])('%s', (_ad, belgeler, beklenen) => { expect(satisOf(belgeler)).toBeCloseTo(beklenen, 2); });

  it('müşteri avansı satış değildir', () => {
    expect(satisOf([SATIS], '2026-10', { odemeler: [odeme({ id: 1, tarih: '2026-10-06', tutar: '300.00', tutarTl: '300.00', dagitilan: '0.00', kalan: '300.00' })] })).toBe(1000);
  });

  it('kısmi ödenen fatura parçalansa da satış belgenin netidir', () => {
    const m = kur([{ ...SATIS, kapanan: '600.00', kalan: '600.00' }], {
      odemeler: [odeme({ id: 1, tarih: '2026-10-06' })],
      dagitimlar: [{ id: 1, odemeId: 1, belgeId: 1, belgeTutari: '600.00', odemeTutari: '600.00', caprazKur: '1', kurFarkiTl: '0', tarih: '2026-10-06', iptal: false }],
    });
    expect(m.durum.tx).toHaveLength(2);
    expect(butceTablosu(m, '2026-10').satis).toBeCloseTo(1000, 2);
  });

  it('iade kendi ayından düşer: satış eksiye iner, asıl ay değişmez', () => {
    const b = [{ ...SATIS, belgeTarihi: '2026-09-10' }, satisIadesi(2, 100)];
    expect(satisOf(b, '2026-09')).toBeCloseTo(1000, 2);
    expect(satisOf(b, '2026-10')).toBeCloseTo(-100, 2);
  });

  it('alış iadesi asıl faturanın kaleminden düşer; kira iadesi kiradan', () => {
    const m = kur([ALIS, alisIadesi(2, 50), { id: 11, ...tutarli(300, { yon: 'gider', kategori: 'kira', firmaId: 2 }) }, alisIadesi(12, 40, { iadeBelgeId: 11 })]);
    expect(kalem(m, 'Mal / hammadde alımı')).toMatchObject({ gercek: 350, yilOrt: 35 });
    expect(kalem(m, 'Kira').gercek).toBeCloseTo(260, 2);
    expect(butceTablosu(m, '2026-10').toplamGercek).toBeCloseTo(610, 2);
  });

  it('sonraki ayda ve başka yıldaki faturaya gelen alış iadesi kendi ayının kalemini düşürür; durum plan dahilinde', () => {
    const m = kur([{ ...ALIS, belgeTarihi: '2025-12-10' }, alisIadesi(2, 50)]);
    expect(kalem(m, 'Mal / hammadde alımı')).toMatchObject({ gercek: -50, yilOrt: -5 });
    const kira = kur([{ ...ALIS, kategori: 'kira', belgeTarihi: '2026-09-10' }, alisIadesi(2, 50)]);
    expect(kalem(kira, 'Kira')).toMatchObject({ gercek: -50, kalan: 8050, durum: 'plan' });
    expect(kalem(kira, 'Kira', '2026-09').gercek).toBeCloseTo(400, 2);
  });

  it('son 6 ay ortalaması iadeyi düşer; sıfır ya da eksi kalem doldurulmaz', () => {
    const eylul = { belgeTarihi: '2026-09-10' };
    const doldur = (iade: number) => altiAyKomutlari(kur([{ id: 10, ...tutarli(60000, { yon: 'gider', kategori: 'mal_alimi', firmaId: 2, ...eylul }) }, alisIadesi(2, iade, eylul)])).map((k) => (k.govde as { aylikTutar: number }).aylikTutar);
    expect(doldur(24000)).toEqual([6000]);
    expect(doldur(60000)).toEqual([]);
  });

  it('gelir tablosu, net kâr ve gider anomalisi iadeyi eskisi gibi ayrı satırda gösterir', () => {
    const m = kur([{ ...SATIS, belgeTarihi: '2026-09-10' }, { ...ALIS, belgeTarihi: '2026-09-10' }, satisIadesi(2, 100, { belgeTarihi: '2026-09-12' }), alisIadesi(3, 50, { belgeTarihi: '2026-09-12' })], { amortisman: [] });
    const eylul = m.completeMonths(1)[0]!;
    expect(eylul).toMatchObject({ gelir: 1050, gider: 500, net: 550, byCat: { 'Mal / hammadde alımı': 400, 'Satış iadesi': 100 } });
    const G = gelirTablosu(m, 3);
    expect(G.gelirler.map((s) => s.ad)).toEqual(['Ürün satışı', 'Alış iadesi']);
    expect(sum(G.gider, (g) => g.tutar)).toBeCloseTo(500, 2);
  });

  describe('4947 madde 22: onaylı yıl bütçesi', () => {
    const EYLUL = { belgeTarihi: '2026-09-10' };
    const gider = (id: number, net: number, ek: Omit<B, 'id'>): B => ({ id, ...tutarli(net, { yon: 'gider', firmaId: 2, ...EYLUL, ...ek }) });
    // Tutarlar elle: mal alımı 400 - iadesi 50 = 350; kira 300; bakım kalemi seçilen diğer gider 200; KDV ödemesi bütçe dışı.
    const belgeler = [
      gider(10, 400, { kategori: 'mal_alimi' }), alisIadesi(2, 50, EYLUL), gider(11, 300, { kategori: 'kira' }), gider(12, 200, { kategori: 'diger_gider', butceKalemi: 'bakim_kalibrasyon' }),
      alisIadesi(3, 20, { ...EYLUL, iadeBelgeId: 12 }), gider(13, 900, { kategori: 'kdv_vergi', tur: 'faturasiz' }), { ...SATIS, ...EYLUL },
    ];
    const satir = (kalem_: string, ay: number, tutar: string) => ({ kalem: kalem_, ay, tutar }) as ReturnType<typeof ornekHamVeri>['butce']['yillar'][number]['satirlar'][number];
    const bos = ornekHamVeri().butce;
    const onayli = { ...bos, yillar: [{ yil: 2026, surumNo: 1, onay: '2026-03-04T21:30:00.000Z', satirlar: [satir('uretim_maliyeti', 9, '300.00'), satir('bakim_kalibrasyon', 9, '0.00'), satir('gelir', 9, '1200.00'), satir('genel_yonetim', 9, '300.00')] }] };

    it('ay yıl bütçesinden okunur: kalem satırları, sıfır ile boş ayrı, iade kalemini düşürür, kaynak yazılır', () => {
      const T = butceTablosu(kur(belgeler, { butce: onayli }), '2026-09');
      expect(T.kaynak).toEqual({ yil: 2026, onayGunu: '2026-03-05' });
      expect(T.satirlar.map((s) => [s.kalem, s.butce, s.gercek, s.durum])).toEqual([
        ['Üretim maliyeti', 300, 350, 'asildi'], ['Personel', null, 0, 'yok'], ['Eğitim', null, 0, 'yok'], ['Bakım ve kalibrasyon', 0, 180, 'asildi'],
        ['Genel yönetim', 300, 300, 'plan'], ['Yatırım', null, 0, 'yok'],
      ]);
      expect([T.toplamButce, T.toplamGercek, T.hedef, T.satis]).toEqual([600, 830, 1200, 1000]);
      expect(T.satirlar[0]!.yilOrt).toBeCloseTo(35, 6);
    });

    it('satırı olmayan ay eski bütçeye dönmez, girilmemiş görünür; başka yılın onayı bu yılı değiştirmez', () => {
      const T = butceTablosu(kur(belgeler, { butce: onayli }), '2026-08');
      expect([T.kaynak?.yil, T.toplamButce, T.hedef]).toEqual([2026, 0, 0]);
      const baska = butceTablosu(kur(belgeler, { butce: { ...bos, yillar: [{ ...onayli.yillar[0]!, yil: 2027 }] } }), '2026-09');
      expect(baska).toEqual(butceTablosu(kur(belgeler), '2026-09'));
    });

    it('siparişinin satırları başka kaleme giden fatura rapordaki paylarla bölünür; iadesi aynı oranla düşer, gelir tablosu değişmez', () => {
      const kalemPaylari = [{ belgeId: 10, paylar: [{ kalem: 'egitim' as const, kurus: 10_000 }, { kalem: null, kurus: 10_000 }, { kalem: 'uretim_maliyeti' as const, kurus: 20_000 }] }, { belgeId: 2, paylar: [] }];
      const iadeli = belgeler.map((b) => (b.id === 2 ? { ...b, iadeBelgeId: 10 } : b));
      const once = kur(iadeli, { butce: onayli }), sonra = kur(iadeli, { butce: { ...onayli, kalemPaylari } });
      const gercek = (m: ReturnType<typeof kur>) => butceTablosu(m, '2026-09').satirlar.map((s) => [s.kalem, s.gercek]);
      expect(gercek(sonra)).toEqual([['Üretim maliyeti', 175], ['Personel', 0], ['Eğitim', 87.5], ['Bakım ve kalibrasyon', 180], ['Genel yönetim', 300], ['Yatırım', 0], ['Kalemi eşlenmemiş', 87.5]]);
      expect(butceTablosu(sonra, '2026-09').toplamGercek).toBe(butceTablosu(once, '2026-09').toplamGercek);
      const degismez = (m: ReturnType<typeof kur>) => m.monthly(3).map(({ gelir, gider, cogs, faiz, byCat, net, satis, kalem }) => ({ gelir, gider, cogs, faiz, byCat, net, satis, kalem }));
      expect(degismez(sonra)).toEqual(degismez(once));
      // Skor, nakit planı ve öteki bulgular da kategoriden okur; pay yalnız bütçe bulgusunu değiştirir.
      const analiz = (m: ReturnType<typeof kur>) => { const x = m.runAnalysis(); return JSON.stringify([x.score, x.subs, x.R, x.findings.filter((f) => f.id !== 'budget'), m.forecast()]); };
      expect(analiz(sonra)).toBe(analiz(once));
      // Onaylı yılı olmayan ekran payı kullanmaz.
      expect(butceTablosu(kur(iadeli, { butce: { ...bos, kalemPaylari } }), '2026-09')).toEqual(butceTablosu(kur(iadeli), '2026-09'));
    });

    it('aşım bulgusu ve satış hedefi uyarısı aynı bütçeyi okur', () => {
      const bulgu = (butce: ReturnType<typeof ornekHamVeri>['butce'], id: string) => kur(belgeler, { butce }).runAnalysis().findings.find((f) => f.id === id);
      expect(bulgu(onayli, 'budget')?.why).toMatch(/^Üretim maliyeti: \+.*50, Bakım ve kalibrasyon: \+.*180\.$/);
      expect(bulgu(bos, 'budget')).toBeUndefined();
      // Tahminin ilk ayı ekimdir. Her ay 1000 satışta eski hedef 50.000, ekimin onaylı hedefi 900: uyarı yalnız eski hedefte çıkar.
      const satislar = Array.from({ length: 12 }, (_, i): B => ({ id: 100 + i, ...tutarli(1000, { belgeTarihi: i < 3 ? `2025-${10 + i}-10` : `2026-0${i - 2}-10` }) }));
      const hedefUyarisi = (gelir: string | null) => kur(satislar, { butce: { ...bos, yillar: gelir === null ? [] : [{ ...onayli.yillar[0]!, satirlar: [satir('gelir', 9, '50000.00'), satir('gelir', 10, gelir)] }] } }).runAnalysis().findings.some((f) => f.id === 'sales-target');
      expect([hedefUyarisi(null), hedefUyarisi('900.00'), hedefUyarisi('40000.00')]).toEqual([true, false, true]);
    });
  });

  it('bütçe aşımı bulgusu iadesi düşülmüş gidere bakar', () => {
    const eylul = { belgeTarihi: '2026-09-10' };
    const asim = (iade: B[]) => kur([{ id: 10, ...tutarli(12000, { yon: 'gider', kategori: 'kira', firmaId: 2, ...eylul }) }, ...iade]).runAnalysis().findings.some((f) => f.id === 'budget');
    expect(asim([])).toBe(true);
    expect(asim([alisIadesi(2, 4000, eylul)])).toBe(false);
  });
});

describe('vergi', () => {
  it('son yedi ay; kaydı olmayan ay yoktur (ekranda sıfır yazar); 75 günlük takvim sıralı', () => {
    const v = vergiOzeti(motor);
    expect(v.aylar.length).toBeLessThanOrEqual(7);
    expect(v.buAy).toBeUndefined();
    expect(v.gecenAy?.ym).toBe('2026-09');
    expect(v.takvim.length).toBeGreaterThan(0);
    expect(v.takvim.map((e) => e.date)).toEqual([...v.takvim.map((e) => e.date)].sort());
    expect(v.takvim.every((e) => e.date >= '2026-10-15' && e.date <= '2026-12-29')).toBe(true);
  });

  it('kalan gün tonu', () => {
    expect([0, 5, 6, 15, 16].map(kalanGunTonu)).toEqual(['hata', 'hata', 'uyari', 'uyari', 'tamam']);
  });
});
