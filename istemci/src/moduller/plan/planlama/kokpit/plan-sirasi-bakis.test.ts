import { describe, expect, it } from 'vitest';
import type { KokpitEmri, KokpitIsi, KokpitModeli, KokpitTezgahi } from './kurallar.ts';
import { isSatirlari } from './is-gorunumu.ts';
import { FASON_ISTASYON, PLANSIZ_ISTASYON, emirAsamasi, grupSayimi, grupSayisi, istasyonlar, islerEmreGore, kaynaklar, kaynakGorunumu, type KaynakModeli, type PlanKisisi, siparisAsamasi, siparisSatirlari, tercihCoz } from './plan-sirasi-bakis.ts';
import { siraSatirlari, siraliKartlar } from './plan-sirasi.ts';
import type { SiraKarti } from './yerlestirme.ts';

// 4568 plan sırası bakışları. Uydurma örnek (ORN-): ORN-SP-1 (A1, A2), siparişsiz C1, plansız D1. T1 ve T2 aynı istasyon (Torna), F1 tek
// tezgâhlı istasyon, @F fason.
const TEZGAHLAR: KokpitTezgahi[] = [
  { id: 'T1', kod: 'ORN-T1', ad: '', fason: false, grup: 'g1', grupAdi: 'Torna' }, { id: 'T2', kod: 'ORN-T2', ad: '', fason: false, grup: 'g1', grupAdi: 'Torna' },
  { id: 'F1', kod: 'ORN-F1', ad: '', fason: false },
];
const emir = (id: string, adimlar: number, ek: Partial<KokpitEmri> = {}): KokpitEmri => ({
  id, no: `ORN-UE-${id}`, urun: `ORN-Mil ${id}`, adet: 10, termin: 100, bitis: 50, durum: 'iyi', gecikme: null,
  adimlar: Array.from({ length: adimlar }, (_, i) => ({ id: `${id}.${String(i + 1)}0`, ad: i === 0 ? 'Torna' : 'Freze', adaylar: ['T1', 'T2', 'F1'] })), ...ek,
});
const isi = (id: string, m: string, S: number, ek: Partial<KokpitIsi> = {}): KokpitIsi => ({ id, job: id.split('.')[0] ?? '', ad: 'x', m, S, C: S + 4, basladi: false, fason: false, kilitli: false, sira: 0, ...ek });
const A1 = emir('A1', 2), A2 = emir('A2', 1, { durum: 'gec', gecikme: 6, termin: 40 }), C1 = emir('C1', 2), D1 = emir('D1', 1, { durum: 'plansiz', bitis: null });
const kart = (kok: string, emirler: KokpitEmri[], siparis: string | null): SiraKarti => ({ kok, siparis: siparis ? { no: siparis, musteri: 'ORN-Musteri' } : null, emirler, termin: 100, adim: emirler.length, yerlesen: emirler.length, durum: 'iyi' } as SiraKarti);
const KARTLAR = [kart('sp:1', [A1, A2], 'ORN-SP-1'), kart('C1', [C1], null), kart('D1', [D1], null)];
// C1 Torna'da başladı, ikinci adımı fasonda bekliyor; A1 iki adımı T2 ve F1'de; A2 T1'de.
const ISLER: Record<string, KokpitIsi> = {
  'C1.10': isi('C1.10', 'T1', 2, { basladi: true }), 'C1.20': isi('C1.20', '@F', 30, { fason: true }),
  'A2.10': isi('A2.10', 'T1', 10), 'A1.10': isi('A1.10', 'T2', 12), 'A1.20': isi('A1.20', 'F1', 20),
};
const m = { isler: ISLER, tezgahlar: TEZGAHLAR, simdi: 4, bas: 0 };
const sk = siraliKartlar(KARTLAR, ISLER, []);
const isler = isSatirlari(m, KARTLAR);
const emre = islerEmreGore(isler);

describe('plan sırası bakışları (4568)', () => {
  it('tercih: bozuk ya da eski kayıt Üretim emirleri · Tablo; tanınan alan korunur', () => {
    expect(tercihCoz(null)).toEqual({ bakis: 'emir', kip: 'tablo' });
    expect(tercihCoz('{bozuk')).toEqual({ bakis: 'emir', kip: 'tablo' });
    expect(tercihCoz('{"bakis":"istasyon","kip":"kanban"}')).toEqual({ bakis: 'istasyon', kip: 'kanban' });
    expect(tercihCoz('{"bakis":"tezgah","kip":"kanban"}')).toEqual({ bakis: 'emir', kip: 'kanban' });
  });

  it('emir aşaması: plansız, üretimde (bir adımı başladı), sırada, sıradaki adımı fasonda, hepsi bitti', () => {
    expect(emirAsamasi('plansiz', emre.get('D1') ?? [])).toBe('plansiz');
    expect(emirAsamasi('iyi', emre.get('C1') ?? [])).toBe('uretimde');
    expect(emirAsamasi('iyi', emre.get('A1') ?? [])).toBe('sirada');
    expect(emirAsamasi('iyi', [{ asama: 'bitti', adimNo: 1 }, { asama: 'fason', adimNo: 2 }])).toBe('fason');
    expect(emirAsamasi('iyi', [{ asama: 'bitti', adimNo: 1 }, { asama: 'bitti', adimNo: 2 }])).toBe('bitti');
  });

  it('sipariş aşaması plandaki emirlerinden: plansız emir aşamayı değiştirmez, hepsi bittiyse Bitti, biri üretimdeyse Üretimde', () => {
    expect(siparisAsamasi(['uretimde', 'plansiz'])).toBe('uretimde');
    expect(siparisAsamasi(['sirada', 'plansiz'])).toBe('sirada');
    expect(siparisAsamasi(['plansiz', 'plansiz'])).toBe('sirada');
    expect(siparisAsamasi(['bitti', 'plansiz']), 'plansız emri kalan sipariş bitmiş sayılmaz').toBe('sirada');
    expect(siparisAsamasi(['bitti', 'bitti'])).toBe('bitti');
    expect(siparisAsamasi(['bitti', 'uretimde', 'sirada'])).toBe('uretimde');
    expect(siparisAsamasi(['bitti', 'fason'])).toBe('fason');
    expect(siparisAsamasi(['bitti', 'sirada'])).toBe('sirada');
  });

  it('sipariş satırları: kart başına bir satır, Plan sırasındaki sırayla; adet toplam, termin en erken, durum en ağır; siparişsiz emir kendi satırı', () => {
    const r = siparisSatirlari(sk, siraSatirlari(sk, ISLER), emre);
    expect(r.map((s) => [s.kart, s.sira, s.no, s.emirSayisi])).toEqual([['C1', '1', 'ORN-UE-C1', 1], ['sp:1', '2', 'ORN-SP-1', 2], ['D1', null, 'ORN-UE-D1', 1]]);
    const sp = r[1]!;
    expect([sp.adet, sp.termin, sp.durum, sp.gecikme, sp.asama, sp.siparissiz]).toEqual([20, 40, 'gec', 6, 'sirada', false]);
    expect(sp.satirlar.map((x) => x.anahtar)).toEqual(['e:A2', 'e:A1']);
    expect(r[0]!.siparissiz).toBe(true);
    expect([r[2]!.asama, r[2]!.plansiz, sp.plansiz]).toEqual(['sirada', 1, 0]);
    expect(sp.emirAsamalari).toEqual([{ no: 'ORN-UE-A2', asama: 'sirada', gec: true }, { no: 'ORN-UE-A1', asama: 'sirada', gec: false }]);
  });

  it('istasyonlar: Plansız başta, aynı gruptaki tezgâhlar tek istasyon, grupsuz tezgâh kendi kodu, Fason sonda; kuyruk plan başlangıcına göre', () => {
    const l = istasyonlar(m, isler);
    expect(l.map((s) => [s.anahtar, s.ad, s.alt])).toEqual([[PLANSIZ_ISTASYON, 'Plansız', 'Planda yeri yok'], ['g:g1', 'Torna', '2 tezgâh'], ['t:F1', 'ORN-F1', null], [FASON_ISTASYON, 'Fason', 'Firmada']]);
    expect(l[1]!.isler.map((x) => [x.isId, x.kuyruk])).toEqual([['C1.10', 1], ['A2.10', 2], ['A1.10', 3]]);
    expect(l[0]!.isler.map((x) => [x.job, x.kuyruk])).toEqual([['D1', null]]);
  });

  it('istasyon kuyruğunda bugün biten iş yok; işi olmayan istasyon sütun açmaz', () => {
    const bitti = { ...ISLER, 'A1.20': isi('A1.20', 'F1', 20, { bitti: true, C: 24 } as Partial<KokpitIsi>) };
    const l = istasyonlar(m, isSatirlari({ ...m, isler: bitti, simdi: 26 }, KARTLAR));
    expect(l.map((s) => s.anahtar)).not.toContain('t:F1');
  });
});

// 4766 Makine ve kişi. T1 ve T2 Torna'da; kişi 1 Kontrol'de ve Çapak'ta, kişi 2 yalnız Kontrol'de çalışır; F1 istasyonsuz makine, @F fason.
describe('makine ve kişi kuyrukları (4766)', () => {
  const T: KokpitTezgahi[] = [
    { id: 'kisi-1', kod: 'ORN Bir', ad: 'ORN Bir', fason: false, grup: 'g2', grupAdi: 'Kontrol' }, { id: 'T1', kod: 'ORN-T1', ad: 'Torna bir', fason: false, grup: 'g1', grupAdi: 'Torna' },
    { id: 'T2', kod: 'ORN-T2', ad: 'ORN-T2', fason: false, grup: 'g1', grupAdi: 'Torna' }, { id: 'kisi-2', kod: 'ORN İki', ad: 'ORN İki', fason: false, grup: 'g2', grupAdi: 'Kontrol' },
    { id: 'K1', kod: 'ORN-K1', ad: '', fason: false, grup: 'g2', grupAdi: 'Kontrol' }, { id: 'F1', kod: 'ORN-F1', ad: '', fason: false },
    { id: 'kisi-1-9', kod: 'ORN Bir', ad: 'ORN Bir', fason: false, grup: 'g9', grupAdi: 'Çapak' }, { id: '@F', kod: 'ORN-Fason', ad: '', fason: true },
  ];
  const kisi = (id: string, ad: string, ek: Partial<PlanKisisi> = {}): PlanKisisi => ({ id, ad, vardiya: '08:00–16:00', makineler: [], izinli: () => false, ...ek });
  const acik: KokpitModeli['acik'] = Object.fromEntries(T.map((t) => [t.id, [[0, 1000] as const]]));
  const kur = (l: Record<string, KokpitIsi>, kisiler: PlanKisisi[] = [kisi('1', 'ORN Bir'), kisi('2', 'ORN İki')], ek: Partial<KaynakModeli> = {}, kartlar: SiraKarti[] = KARTLAR) => {
    const model = { isler: l, tezgahlar: T, simdi: 4, bas: 0, acik, durus: {}, ...ek };
    return kaynaklar(model, isSatirlari(model, kartlar), kisiler);
  };
  const bul = (l: ReturnType<typeof kur>, id: string) => l.find((x) => x.kaynak?.tezgah === id)!;
  const KISI_ISLERI = { 'A1.10': isi('A1.10', 'kisi-1', 30), 'A2.10': isi('A2.10', 'kisi-1', 10), 'C1.10': isi('C1.10', 'kisi-1-9', 60), 'A1.20': isi('A1.20', 'T1', 100), 'C1.20': isi('C1.20', '@F', 80, { fason: true }) };

  it('Plansız başta; her istasyonda önce makineler, sonra kişiler; işi olmayan da var, fason yok', () => {
    const l = kur(KISI_ISLERI);
    expect(l.map((x) => [x.kaynak?.grupAdi, x.ad])).toEqual([
      ['Plansız', 'Plansız'], ['Torna', 'ORN-T1'], ['Torna', 'ORN-T2'], ['Kontrol', 'ORN-K1'], ['Kontrol', 'ORN Bir'], ['Kontrol', 'ORN İki'], ['ORN-F1', 'ORN-F1'], ['Çapak', 'ORN Bir'],
    ]);
    expect(l.flatMap((x) => x.isler).some((x) => x.fason)).toBe(false);
    expect(bul(l, 'kisi-2').isler).toEqual([]);
    expect(kur({ ...KISI_ISLERI, 'D1.10': isi('D1.10', 'T2', 5) }).some((x) => x.anahtar === PLANSIZ_ISTASYON)).toBe(false);
  });

  it('iki istasyonda çalışan kişi iki grupta, her birinde o istasyondaki işleriyle; yükü ikisinin toplamı', () => {
    const l = kur(KISI_ISLERI), kontrol = bul(l, 'kisi-1'), capak = bul(l, 'kisi-1-9');
    expect(kontrol.isler.map((x) => [x.isId, x.kuyruk])).toEqual([['A2.10', 1], ['A1.10', 2]]);
    expect(capak.isler.map((x) => x.isId)).toEqual(['C1.10']);
    expect([kontrol.kaynak?.not, capak.kaynak?.not]).toEqual(['Ayrıca: Çapak', 'Ayrıca: Kontrol']);
    expect(kontrol.kaynak?.yuk).toBeCloseTo(12 / 168);
    expect(capak.kaynak?.yuk).toBeCloseTo(12 / 168);
    expect([kontrol.kaynak?.yukToplam, bul(l, 'kisi-2').kaynak?.yukToplam]).toEqual([true, false]);
  });

  it('makinede bakan kişi, kişide baktığı makine yazar; hiç açık saati olmayanda yük yok, sıfır denmez', () => {
    const l = kur(KISI_ISLERI, [kisi('1', 'ORN Bir', { makineler: ['T1', 'YOK'] }), kisi('2', 'ORN İki', { makineler: ['T1'], vardiya: null })], { acik: { ...acik, T1: [] } });
    expect(bul(l, 'T1').kaynak?.not).toBe('ORN Bir, ORN İki');
    expect(bul(l, 'T2').kaynak?.not).toBeNull();
    expect(bul(l, 'kisi-1').kaynak?.not).toBe('Ayrıca: Çapak · Baktığı: ORN-T1');
    expect(bul(l, 'kisi-2').alt).toBe('Vardiyası yok');
    expect(bul(l, 'T1').kaynak?.yuk).toBeNull();
  });

  it('kişiye "Boşta" denmez: işi sürmüyorsa durumu null, sürüyorsa Çalışıyor; makine boşta, çalışıyor ya da duruşta', () => {
    const l = kur({ ...KISI_ISLERI, 'A2.10': isi('A2.10', 'kisi-2', 2, { basladi: true }), 'A1.20': isi('A1.20', 'T1', 2, { basladi: true }) }, undefined, { durus: { K1: [{ a: 0, b: 9 }] } as unknown as NonNullable<KaynakModeli['durus']> });
    expect(['kisi-1', 'kisi-2', 'T1', 'T2', 'K1'].map((x) => bul(l, x).kaynak?.suan)).toEqual([null, 'calisiyor', 'calisiyor', 'bosta', 'durus']);
  });

  it('uyarı: başka istasyondaki işiyle ya da tek başına baktığı makinenin işiyle aynı saat, izinli gün; makineye iki kişi bakıyorsa yazılmaz', () => {
    const uyari = (l: ReturnType<typeof kur>, id: string): (string | undefined)[] => bul(l, id).isler.map((x) => x.uyari);
    const cakisan = { 'A2.10': isi('A2.10', 'kisi-1', 10), 'C1.10': isi('C1.10', 'kisi-1-9', 12), 'A1.10': isi('A1.10', 'kisi-1', 100), 'A1.20': isi('A1.20', 'T1', 101) };
    expect(uyari(kur(cakisan), 'kisi-1')).toEqual(['Aynı saatte Çapak işi de onda', undefined]);
    expect(uyari(kur(cakisan), 'kisi-1-9')).toEqual(['Aynı saatte Kontrol işi de onda']);
    expect(uyari(kur(cakisan, [kisi('1', 'ORN Bir', { makineler: ['T1'] })]), 'kisi-1')[1]).toBe('Aynı saatte ORN-T1 işi de onda');
    expect(uyari(kur(cakisan, [kisi('1', 'ORN Bir', { makineler: ['T1'] }), kisi('2', 'ORN İki', { makineler: ['T1'] })]), 'kisi-1')[1]).toBeUndefined();
    expect(uyari(kur({ 'A1.10': isi('A1.10', 'kisi-1', 100) }, [kisi('1', 'ORN Bir', { izinli: (g) => g === 4 })]), 'kisi-1')).toEqual(['İzinli gününe düşüyor']);
    // Bitişik iki iş çakışma değildir; açık saati olmayan saatteki üst üste binme de sayılmaz.
    expect(uyari(kur({ 'A2.10': isi('A2.10', 'kisi-1', 10), 'C1.10': isi('C1.10', 'kisi-1-9', 14) }), 'kisi-1')).toEqual([undefined]);
    expect(uyari(kur(cakisan, undefined, { acik: { ...acik, 'kisi-1': [] } }), 'kisi-1')).toEqual([undefined, undefined]);
  });

  it('süzgeç yalnız kartları azaltır: yük ve uyarı süzülen işleri de sayar', () => {
    const l = { 'A1.10': isi('A1.10', 'kisi-1', 10), 'C1.10': isi('C1.10', 'kisi-1-9', 12) }, hepsi = kur(l), suzulu = kur(l, undefined, {}, [KARTLAR[0]!]);
    expect(bul(suzulu, 'kisi-1-9').isler).toEqual([]);
    expect(bul(suzulu, 'kisi-1').isler.map((x) => x.uyari)).toEqual(['Aynı saatte Çapak işi de onda']);
    expect(bul(hepsi, 'kisi-1').kaynak?.yuk).toBeCloseTo(8 / 168);
    expect(suzulu.filter((x) => x.kaynak?.tezgah).map((x) => x.kaynak?.yuk)).toEqual(hepsi.filter((x) => x.kaynak?.tezgah).map((x) => x.kaynak?.yuk));
  });

  it('bugün biten iş kuyruğa, yüke ve çakışmaya girmez; süren işin geçmiş saati yüke girmez; plansız fason iş Plansız\'a girmez', () => {
    const l = kur({ 'A2.10': isi('A2.10', 'kisi-1', 1, { basladi: true, bitti: true }), 'A1.10': isi('A1.10', 'kisi-1-9', 2, { basladi: true }) });
    expect(bul(l, 'kisi-1').isler).toEqual([]);
    expect(bul(l, 'kisi-1-9').isler.map((x) => x.uyari)).toEqual([undefined]);
    expect(bul(l, 'kisi-1-9').kaynak?.yuk).toBeCloseTo(2 / 168);
    const F2 = emir('F2', 1, { durum: 'plansiz', bitis: null, adimlar: [{ id: 'F2.10', ad: 'Kaplama', adaylar: ['@F'] }] });
    const plansiz = kur({}, undefined, {}, [kart('D1', [D1], null), kart('F2', [F2], null)])[0]!;
    expect([plansiz.ad, plansiz.isler.map((x) => x.isId)]).toEqual(['Plansız', ['D1.10']]);
  });

  it('birden çok güne yayılan işte izin ikinci güne düşse de yazar', () => {
    const l = kur({ 'A1.10': { ...isi('A1.10', 'kisi-1', 90), C: 100 } }, [kisi('1', 'ORN Bir', { izinli: (g) => g === 4 })]);
    expect(bul(l, 'kisi-1').isler[0]?.uyari).toBe('İzinli gününe düşüyor');
  });

  it('grup sayımı, menüdeki istasyon sayısı ve Gantt satırları', () => {
    const l = kur(KISI_ISLERI), kontrol = l.filter((x) => x.kaynak?.grup === 'g:g2');
    expect(grupSayimi(kontrol)).toBe('1 makine · 2 kişi · 2 iş');
    expect(grupSayimi(kontrol, false)).toBe('1 makine · 2 kişi');
    expect(grupSayisi(T)).toBe(5);
    const s = kaynakGorunumu(l);
    // Plansız satırı yoktur (yerleştirilecekler tepsidedir); işi olmayan makine ve kişi de satırdır.
    expect(s.sira).toEqual(l.flatMap((x) => x.kaynak?.tezgah ?? []));
    expect(s.satirlar.get('kisi-1-9')).toMatchObject({ grup: 'Çapak', sayi: 1, suan: null, ad: 'ORN Bir', alt: '08:00–16:00', kisi: true, otekiler: ['kisi-1'], not: expect.stringContaining('Ayrıca: ') as string });
    expect(s.satirlar.get('kisi-2')?.otekiler).toEqual([]);
    expect([...s.satirlar.values()].filter((x) => !x.kisi).every((x) => x.otekiler.length === 0)).toBe(true);
    expect(s.uyarilar.size).toBe(0);
    const cakisan = kur({ 'A2.10': isi('A2.10', 'kisi-1', 10), 'C1.10': isi('C1.10', 'kisi-1-9', 12) });
    expect([...kaynakGorunumu(cakisan).uyarilar]).toEqual([['A2.10', 'Aynı saatte Çapak işi de onda'], ['C1.10', 'Aynı saatte Kontrol işi de onda']]);
  });
});
