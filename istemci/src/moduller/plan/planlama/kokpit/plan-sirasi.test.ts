import { describe, expect, it } from 'vitest';
import type { PlanlamaCalismasi } from '../tipler.ts';
import type { KokpitEmri, KokpitIsi } from './kurallar.ts';
import {
  basaAl, elleSira, elleSirayiKaldir, emirTasi, kartTasi, satirYonu, secimEmirleri, secimOzeti, siraIpucu, siraSatirlari, siraliKartlar, yonKomutlari,
} from './plan-sirasi.ts';
import type { SiraKarti } from './yerlestirme.ts';

// 4211 plan sırası kuralları. Uydurma örnek (ORN-): ORN-SP-1 (A1, A2), ORN-SP-2 (B1), siparişsiz C1, plansız D1.
const emir = (id: string, ek: Partial<KokpitEmri> = {}): KokpitEmri => ({ id, no: `ORN-UE-${id}`, urun: `ORN-Mil ${id}`, adet: 10, termin: 100, bitis: 50, durum: 'iyi', gecikme: null, adimlar: [{ id: `${id}.10`, ad: 'Torna', adaylar: ['T1'] }], ...ek });
const isi = (id: string, S: number): KokpitIsi => ({ id, job: id.split('.')[0] ?? '', ad: 'Torna', m: 'T1', S, C: S + 4, basladi: false, fason: false, kilitli: false, sira: 0 });
const A1 = emir('A1'), A2 = emir('A2', { termin: null }), B1 = emir('B1'), C1 = emir('C1'), D1 = emir('D1', { durum: 'plansiz', bitis: null });
const kart = (kok: string, emirler: KokpitEmri[], siparis: string | null): SiraKarti => ({ kok, siparis: siparis ? { no: siparis, musteri: 'ORN-Musteri' } : null, emirler, termin: 100, adim: emirler.length, yerlesen: emirler.length, durum: 'iyi' } as SiraKarti);
const KARTLAR = [kart('sp:1', [A1, A2], 'ORN-SP-1'), kart('sp:2', [B1], 'ORN-SP-2'), kart('C1', [C1], null), kart('D1', [D1], null)];
// Planda: C1 en erken, sonra A2, B1, A1. D1 plansız.
const ISLER = { 'C1.10': isi('C1.10', 8), 'A2.10': isi('A2.10', 12), 'B1.10': isi('B1.10', 16), 'A1.10': isi('A1.10', 20) };
const c = (w: Record<string, unknown> = {}) => ({ w: { yon: 'ileri', ...w }, plan: {} }) as unknown as PlanlamaCalismasi;
const sk = (elle: string[] = []) => siraliKartlar(KARTLAR, ISLER, elle);
const kokler = (l: ReturnType<typeof sk>) => l.map((s) => s.k.kok);

describe('plan sırası: dizilim', () => {
  it('elle sıra yokken kartlar plandaki ilk başlangıca göre, plansız sonda; kartın emirleri de başlangıca göre', () => {
    const l = sk();
    expect(kokler(l)).toEqual(['C1', 'sp:1', 'sp:2', 'D1']);
    expect(l[1]!.emirler.map((e) => e.id)).toEqual(['A2', 'A1']);
    expect(l.map((s) => s.planli)).toEqual([true, true, true, false]);
  });

  it('elle sıradaki kart başa gelir ve elle işaretlenir; emirleri elle sırasıyla', () => {
    const l = sk(['B1', 'A1', 'A2']);
    expect(kokler(l)).toEqual(['sp:2', 'sp:1', 'C1', 'D1']);
    expect(l[1]!.emirler.map((e) => e.id)).toEqual(['A1', 'A2']);
    expect(l.map((s) => s.elle)).toEqual([true, true, false, false]);
  });

  it('satırlar: çok emirli kartın emirleri altında "n.m" sırasıyla; plansız satırın sırası yok', () => {
    const r = siraSatirlari(sk(), ISLER);
    expect(r.map((s) => [s.anahtar, s.sira])).toEqual([['k:C1', '1'], ['k:sp:1', '2'], ['e:A2', '2.1'], ['e:A1', '2.2'], ['k:sp:2', '3'], ['k:D1', null]]);
    expect(r.find((s) => s.anahtar === 'k:sp:1')?.aciklama).toBe('ORN-Musteri · 2 emir');
  });

  it('çalışmadaki sıra okunur; geçersiz satır ve tekrar düşer', () => {
    expect(elleSira(c({ sira: ['A1', 3, 'A1', '', 'B1'] }))).toEqual(['A1', 'B1']);
    expect(elleSira(c())).toEqual([]);
  });
});

describe('plan sırası: taşıma komutu', () => {
  // Test1 4211-1: plansız emir sıraya girerse motor onu her şeyin önüne alırdı; sunucu yalnız çalışmada olmayanı düşürür.
  it('kartın plansız emri ne elle sıraya ne dizilecekler listesine girer (kart taşıma, başa alma)', () => {
    const F1 = emir('F1'), E1 = emir('E1', { durum: 'plansiz', bitis: null });
    const K = [kart('C1', [C1], null), kart('sp:3', [F1, E1], 'ORN-SP-3')];
    const I = { 'C1.10': isi('C1.10', 8), 'F1.10': isi('F1.10', 12) };
    const l = siraliKartlar(K, I, []);
    expect(kartTasi(l, I, 'sp:3', 0)).toEqual({ sira: ['F1'], isler: ['C1', 'F1'] });
    const b = basaAl(l, I, new Set(['sp:3']));
    expect(b?.sira).toEqual(['F1']);
    expect(b?.isler).not.toContain('E1');
  });

  it('kart öne alınınca hedefe kadar olanlar elle sıraya girer; aradakiler yeniden dizilir', () => {
    // [C1, sp:1, sp:2] -> sp:2 başa: elle sırada yalnız sp:2; dizilecekler sp:2, C1, sp:1 emirleri.
    expect(kartTasi(sk(), ISLER, 'sp:2', 0)).toEqual({ sira: ['B1'], isler: ['C1', 'A2', 'A1', 'B1'] });
    // C1 ikinci sıraya: C1 ve önündeki sp:1 elle sıraya girer.
    expect(kartTasi(sk(), ISLER, 'C1', 1)).toEqual({ sira: ['A2', 'A1', 'C1'], isler: ['C1', 'A2', 'A1'] });
  });

  it('önceden elle olanlar sırada kalır; yer değişmiyorsa ve kart zaten elle ise komut yok', () => {
    expect(kartTasi(sk(['B1']), ISLER, 'C1', 1)).toEqual({ sira: ['B1', 'C1'], isler: ['C1'] });
    expect(kartTasi(sk(['B1']), ISLER, 'sp:2', 0)).toBeNull();
    // Elle olmayan kartı yerinde kesinleştirmek de komuttur.
    expect(kartTasi(sk(), ISLER, 'C1', 0)).toEqual({ sira: ['C1'], isler: ['C1'] });
  });

  it('plansız kart taşınmaz', () => {
    expect(kartTasi(sk(), ISLER, 'D1', 0)).toBeNull();
  });

  it('emir kendi kartında taşınır; kart bulunduğu yere kadar olanlarla elle sıraya girer', () => {
    expect(emirTasi(sk(), ISLER, 'A1', 0)).toEqual({ sira: ['C1', 'A1', 'A2'], isler: ['A2', 'A1'] });
    expect(emirTasi(sk(), ISLER, 'A2', 0)).toBeNull();
  });

  it('seçilenleri başa al; elle sırayı kaldır', () => {
    expect(basaAl(sk(), ISLER, new Set(['sp:2', 'sp:1']))).toEqual({ sira: ['A2', 'A1', 'B1'], isler: ['C1', 'A2', 'A1', 'B1'] });
    expect(basaAl(sk(['B1']), ISLER, new Set(['sp:2']))).toBeNull();
    expect(elleSirayiKaldir(sk(['B1', 'C1']), ISLER)).toEqual({ sira: [], isler: ['B1', 'C1'] });
    expect(elleSirayiKaldir(sk(), ISLER)).toBeNull();
  });

  it('ipucu yeni sırayı ve yeniden dizilecekleri söyler', () => {
    expect(siraIpucu(sk(), 'sp:2', 0)).toBe('ORN-SP-2 1. sıraya geçer; aradaki 2 sipariş yeniden dizilir. Başlamış ve kilitli iş yerinde kalır.');
    expect(siraIpucu(sk(), 'C1', 0)).toBe('ORN-UE-C1 1. sırada kesinleşir.');
  });
});

describe('plan sırası: yön ve seçim', () => {
  it('satırın yönü emirlerinden: aynıysa o, değilse karışık', () => {
    expect(satirYonu(c(), [A1, A2])).toBe('plan');
    expect(satirYonu(c({ yonEmir: { A1: 'geri' } }), [A1, A2])).toBe('karisik');
    expect(satirYonu(c({ yonEmir: { A1: 'geri', A2: 'geri' } }), [A1, A2])).toBe('geri');
  });

  it('siparişe verilen yön emirlerine geçer; yönü zaten o olan yazılmaz; terminsize Geri verilmez', () => {
    expect(yonKomutlari(c({ yonEmir: { A1: 'geri' } }), [A1, A2], 'geri')).toEqual({ komutlar: [], terminsiz: 1 });
    expect(yonKomutlari(c(), [A1, A2], 'ileri')).toEqual({ komutlar: [{ tur: 'yon', emirId: 'A1', yon: 'ileri' }, { tur: 'yon', emirId: 'A2', yon: 'ileri' }], terminsiz: 0 });
    expect(yonKomutlari(c({ yonEmir: { A1: 'geri' } }), [A1], 'plan').komutlar).toEqual([{ tur: 'yon', emirId: 'A1', yon: 'plan' }]);
  });

  it('seçim: kart satırı bütün emirlerini, emir satırı kendini seçer; özet sipariş ve emri ayrı sayar', () => {
    const r = siraSatirlari(sk(), ISLER);
    expect(secimEmirleri(r, new Set(['k:sp:1'])).map((e) => e.id)).toEqual(['A2', 'A1']);
    expect(secimEmirleri(r, new Set(['e:A1', 'k:C1'])).map((e) => e.id)).toEqual(['C1', 'A1']);
    expect(secimOzeti(r, new Set(['k:sp:2', 'e:A1']))).toBe('2 seçili: 1 sipariş, 1 emir');
    expect(secimOzeti(r, new Set(['k:sp:1', 'e:A1']))).toBe('1 seçili: 1 sipariş');
  });
});
