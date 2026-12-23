import { describe, expect, it } from 'vitest';
import type { OnerilenKesme, TakimGereksinimi, TakimOnerisi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { bosOp } from './on-rota-taslak.ts';
import { adCeliskisi, malzemeSecenekleri, secenekler, TAKIM_NOTU_SINIRI, takimlariUygula, takimNotuKur, yeniTakimDurumu, type TakimSecenegi } from './takim-onerisi.ts';

const kesme = (ek: Partial<OnerilenKesme> = {}): OnerilenKesme => ({
  takimMalzemesi: 'karbur', isleme: 'kaba', vc: 80.5, ilerleme: 0.15, kaynak: 'ORN atölye denemesi', devir: 3203, ilerlemeHizi: 480, ...ek,
});
const takim = (kod: string, ek: Partial<TakimOnerisi> = {}): TakimOnerisi => ({
  kod, ad: kod, capMm: 8, farkMm: 0, raf: 2, grupYazili: true, bilenmisOlabilir: false, kesme: [], ...ek,
});
const matkap = (takimlar: TakimOnerisi[]): TakimGereksinimi =>
  ({ tur: 'matkap', capMm: 8, derinlikMm: 20, gecis: false, ldOrani: 2.5, disAdayi: null, adet: 1, takimlar, gosterilmeyen: 0 });
const freze = (takimlar: TakimOnerisi[]): TakimGereksinimi => ({ tur: 'freze', radyusMm: 5, takimlar, gosterilmeyen: 0 });
// Her takımın ilk kesme değeri seçilmiş hâli.
const sec = (...g: TakimGereksinimi[]): TakimSecenegi[] => secenekler(g, Object.fromEntries(secenekler(g).flatMap((s) => (s.takim === null ? [] : [[s.anahtar, malzemeSecenekleri(s.takim.kesme)[0]!.deger]]))));

describe('takım önerisi satırları ve notu (4409)', () => {
  it('gereksinim başına takım tek satır; kesme değeri seçilmeden boş, seçilince yalnız o satırda', () => {
    const g = [matkap([takim('A', { kesme: [kesme(), kesme({ isleme: 'finis' })] }), takim('B')]), freze([]), freze([takim('A', { kesme: [kesme()] })])];
    const ozet = (x: TakimSecenegi) => [x.takim?.kod ?? null, x.kesme?.isleme ?? null];
    expect(secenekler(g).map(ozet)).toEqual([['A', null], ['B', null], [null, null], ['A', null]]);
    expect(secenekler(g, { '0|A': malzemeSecenekleri([kesme({ isleme: 'finis' })])[0]!.deger }).map(ozet)).toEqual([['A', 'finis'], ['B', null], [null, null], ['A', null]]);
    expect(new Set(secenekler(g).map((x) => x.anahtar)).size).toBe(4);
  });

  it('malzeme listesinde değeri olmayanlar da durur; adı başka malzeme yazan kart yakalanır', () => {
    const hepsi = ['karbur', 'hss', 'kaplamali-karbur', 'seramik', 'cbn', 'pcd'];
    expect(malzemeSecenekleri([kesme()]).map((m) => m.malzeme)).toEqual(hepsi);
    expect(malzemeSecenekleri([kesme()]).map((m) => m.kesme === null)).toEqual([false, true, true, true, true, true]);
    expect([adCeliskisi('HSS matkap Ø8', 'karbur'), adCeliskisi('HSS-E matkap', 'karbur'), adCeliskisi('KARBÜR FREZE', 'hss')]).toEqual(['HSS', 'HSS', 'Karbür']);
    expect([adCeliskisi('Karbür freze', 'kaplamali-karbur'), adCeliskisi('Freze Ø8', 'cbn'), adCeliskisi('HSS gövde karbür uç', 'karbur')]).toEqual([null, null, null]);
  });

  it('Risk R1: liste yenilenip araya değer girince seçim ya aynı değerde kalır ya boşalır, başka malzemeye kaymaz', () => {
    const karbur = kesme(); const hss = kesme({ takimMalzemesi: 'hss', vc: 20 });
    const secim = (k: OnerilenKesme[], i: number) => ({ '0|A': malzemeSecenekleri(k)[i]!.deger });
    const sonra = (yeni: OnerilenKesme[], s: Record<string, string>) => secenekler([matkap([takim('A', { kesme: yeni })])], s)[0]!;
    // Değersiz HSS seçiliyken HSS satırı eklendi; seçili karbürün önüne satır girdi; seçili değerin hızı değişti.
    expect(sonra([hss, karbur], secim([karbur], 1))).toMatchObject({ malzeme: null, kesme: null });
    expect(sonra([hss, karbur], secim([karbur], 0)).kesme).toEqual(karbur);
    expect(sonra([kesme({ vc: 90 })], secim([karbur], 0))).toMatchObject({ malzeme: null, kesme: null });
  });

  it('takımın malzemesi seçilmediyse nota değer yazılmaz', () => {
    expect(takimNotuKur('', secenekler([matkap([takim('ORN-1', { kesme: [kesme()] })])]), 'P')).toBe('ORN-1 Ø8');
  });

  it('not: kod, çap, malzeme grubu, takım malzemesi, değer, hesap ve kaynak; birim takıma göre; değersiz takım yalnız kod ve çap', () => {
    expect(takimNotuKur('', sec(matkap([takim('ORN-1', { kesme: [kesme()] })])), 'P'))
      .toBe('ORN-1 Ø8 P Karbür, Kaba: Vc 80,5 m/dk, f 0,15 mm/dev, hesap n 3203 (ORN atölye denemesi)');
    expect(takimNotuKur('', sec(freze([takim('ORN-2', { kesme: [kesme({ isleme: 'ayrimsiz' })] })])), 'P')).toContain('P Karbür: Vc 80,5 m/dk, f 0,15 mm/diş');
    expect(takimNotuKur('', sec(matkap([takim('ORN-3')])), null)).toBe('ORN-3 Ø8');
  });

  it('T23 sonuna ekle eski notu korur; aynı takım ve değer iki gereksinimden bir kez yazılır', () => {
    expect(takimNotuKur(' eski not ', sec(matkap([takim('ORN-3')]), matkap([takim('ORN-3')])), null)).toBe('eski not; ORN-3 Ø8');
  });

  it('T26 200 harf: yalnız kaynak kısalır; kaynak 8 harfin altına inecekse not yazılmaz', () => {
    const uzun = sec(matkap([takim('ORN-1', { kesme: [kesme({ kaynak: 'k'.repeat(120) })] }), takim('ORN-2', { kesme: [kesme({ kaynak: 'm'.repeat(120) })] })]));
    const not = takimNotuKur('', uzun, 'P')!;
    expect(not.length).toBeLessThanOrEqual(TAKIM_NOTU_SINIRI);
    expect(not.length).toBeGreaterThan(TAKIM_NOTU_SINIRI - 3);
    for (const parca of ['ORN-1 Ø8 P Karbür, Kaba: Vc 80,5 m/dk, f 0,15 mm/dev, hesap n 3203 (k', 'ORN-2 Ø8 P Karbür, Kaba: Vc 80,5 m/dk, f 0,15 mm/dev, hesap n 3203 (m', '…)']) expect(not).toContain(parca);
    expect(takimNotuKur('x'.repeat(100), uzun, 'P')).toBeNull();
    expect(takimNotuKur('x'.repeat(192), sec(matkap([takim('ORN-3')])), null)).toBeNull();
  });

  it('takım durumu: hepsi raftaysa Mevcut; rafta olmayan varsa yazılı durum kalır, boşsa Bilinmiyor', () => {
    const var1 = sec(matkap([takim('A')])); const yok = sec(matkap([takim('A'), takim('B', { raf: 0 })]));
    expect(yeniTakimDurumu('yeni', var1, false)).toBe('mevcut');
    expect(yeniTakimDurumu('yeni', yok, false)).toBe('yeni');
    expect(yeniTakimDurumu('', yok, false)).toBe('bilinmiyor');
    // Eski not kalıyorsa oradaki takım hâlâ alınacak olabilir.
    expect(['yeni', 'bilinmiyor', 'mevcut', ''].map((e) => yeniTakimDurumu(e, var1, true))).toEqual(['yeni', 'bilinmiyor', 'mevcut', 'bilinmiyor']);
  });

  it('T25 satır kimliğiyle yazar: sıra değişse de doğru operasyon; satır silindiyse hiçbir şey değişmez', () => {
    const a = { ...bosOp(10), k: 'a' }; const b = { ...bosOp(20), k: 'b' };
    const u = { k: 'b', opNo: '20', takim: 'mevcut', takimNotu: 'ORN-1 Ø8' };
    expect(takimlariUygula([b, a], u).map((o) => o.takimNotu)).toEqual(['ORN-1 Ø8', '']);
    expect(takimlariUygula([a], u)).toEqual([a]);
  });
});
