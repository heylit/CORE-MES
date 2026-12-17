import { describe, expect, it } from 'vitest';
import type { KokpitEmri, KokpitIsi, KokpitTezgahi } from './kurallar.ts';
import { isSatirlari } from './is-gorunumu.ts';
import { FASON_ISTASYON, PLANSIZ_ISTASYON, emirAsamasi, istasyonlar, islerEmreGore, siparisAsamasi, siparisSatirlari, tercihCoz } from './plan-sirasi-bakis.ts';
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

  it('sipariş aşaması emirlerinin en gerisidir: biri plansızsa Plansız, hepsi bittiyse Bitti, biri üretimdeyse Üretimde', () => {
    expect(siparisAsamasi(['sirada', 'plansiz'])).toBe('plansiz');
    expect(siparisAsamasi(['bitti', 'bitti'])).toBe('bitti');
    expect(siparisAsamasi(['bitti', 'uretimde', 'sirada'])).toBe('uretimde');
    expect(siparisAsamasi(['bitti', 'sirada'])).toBe('sirada');
  });

  it('sipariş satırları: kart başına bir satır, Plan sırasındaki sırayla; adet toplam, termin en erken, durum en ağır; siparişsiz emir kendi satırı', () => {
    const r = siparisSatirlari(sk, siraSatirlari(sk, ISLER), emre);
    expect(r.map((s) => [s.kart, s.sira, s.no, s.emirSayisi])).toEqual([['C1', '1', 'ORN-UE-C1', 1], ['sp:1', '2', 'ORN-SP-1', 2], ['D1', null, 'ORN-UE-D1', 1]]);
    const sp = r[1]!;
    expect([sp.adet, sp.termin, sp.durum, sp.gecikme, sp.asama, sp.siparissiz]).toEqual([20, 40, 'gec', 6, 'sirada', false]);
    expect(sp.satirlar.map((x) => x.anahtar)).toEqual(['e:A2', 'e:A1']);
    expect(r[0]!.siparissiz).toBe(true);
    expect(r[2]!.asama).toBe('plansiz');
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
