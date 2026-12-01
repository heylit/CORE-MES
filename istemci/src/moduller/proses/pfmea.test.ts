import { describe, expect, it } from 'vitest';
import type { PfmeaAksiyonu, PfmeaSatiri, ProsesOperasyonu } from '#paylasilan/sozlesme/proses.ts';
import { kontrolPlaniAdaylari, listeKur, pfmeaSuz, pfmeaUyarilari, sayac, yayinKapisi } from './pfmea.ts';

const satir = (sira: number, ek: Partial<PfmeaSatiri> = {}): PfmeaSatiri => ({
  sira, zincirNo: sira, opNo: 10, islev: null, hataTuru: `Hata ${String(sira)}`, etki: null, siddet: null, neden: null, olasilik: null, onleme: null, tespit: null,
  tespitPuani: null, balonNo: null, nedenIsOgesiSira: null, aksiyonlar: [], sonraSiddet: null, sonraOlasilik: null, sonraTespit: null, gerekce: null, oncelik: null, sonraOncelik: null, ...ek,
});
const op = { opNo: 10, ad: 'Torna', fason: false } as ProsesOperasyonu;
const aks = (metin: string, durum: PfmeaAksiyonu['durum'] = 'acik'): PfmeaAksiyonu => ({ tur: 'onleme', metin, sorumlu: null, sonGun: null, durum, tamamlanma: null, kanit: null });

describe('PFMEA yardımcıları (3848-2)', () => {
  const liste = [satir(1, { oncelik: 'dusuk' }), satir(2), satir(3, { oncelik: 'yuksek', aksiyonlar: [aks('A', 'tamam')] }), satir(4, { oncelik: 'yuksek', aksiyonlar: [aks('B'), aks('C', 'iptal')] })];
  it('PFM-1 süzgeç: Yüksek önce dizer (öncelik yok sonda); yalnız Yüksek; açık aksiyon; hepsi kayıt sırasında', () => {
    expect(pfmeaSuz(liste, 'oncelik').map((x) => x.sira)).toEqual([3, 4, 1, 2]);
    expect(pfmeaSuz(liste, 'yuksek').map((x) => x.sira)).toEqual([3, 4]);
    expect(pfmeaSuz(liste, 'acik').map((x) => x.sira)).toEqual([4]);
    expect(pfmeaSuz(liste, 'hepsi').map((x) => x.sira)).toEqual([1, 2, 3, 4]);
    expect(sayac(liste)).toEqual({ yuksek: 2, acik: 1, fason: 0, hepsi: 4 });
    expect(pfmeaSuz(liste, 'fason', new Set([10]))).toHaveLength(4);
    expect(pfmeaSuz(liste, 'fason', new Set([20]))).toEqual([]);
  });
  it('PFM-2 uyarılar: Yüksek ve aksiyonsuz; Yüksek ve sınıfsız balon (kritik değil); rotada olmayan operasyon', () => {
    const balonlar = [{ no: 1, nominal: 'Ø10', sinif: null, kritik: false }, { no: 2, nominal: 'Ø20', sinif: 'CC' as const, kritik: false }, { no: 3, nominal: 'Ø30', sinif: null, kritik: true }];
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', balonNo: 1 }), balonlar, [op])).toEqual(['aksiyonsuz-yuksek', 'sinifsiz-yuksek']);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', balonNo: 2, aksiyonlar: [aks('A')] }), balonlar, [op])).toEqual([]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', balonNo: 3, aksiyonlar: [aks('A')] }), balonlar, [op])).toEqual([]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'orta', balonNo: 1, opNo: 30 }), balonlar, [op])).toEqual(['rotada-yok']);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', aksiyonlar: [aks('A', 'iptal')] }), balonlar, [op]), 'iptal aksiyon sayılmaz').toEqual(['aksiyonsuz-yuksek']);
  });
  it('PFM-3 liste: düzenlenen satır yerinde değişir, yeni sona eklenir, silinen çıkar; sira ve öncelik gönderilmez', () => {
    const iki = [satir(1), satir(2)];
    const yeni = { ...satir(9), hataTuru: 'Yeni' };
    const { sira: _s, oncelik: _o, sonraOncelik: _so, ...g } = yeni;
    expect(listeKur(iki, 2, g).map((x) => x.hataTuru)).toEqual(['Hata 1', 'Yeni']);
    expect(listeKur(iki, null, g).map((x) => x.hataTuru)).toEqual(['Hata 1', 'Hata 2', 'Yeni']);
    expect(listeKur(iki, 1, null).map((x) => x.hataTuru)).toEqual(['Hata 2']);
    expect(Object.keys(listeKur(iki, null, null)[0]!)).not.toContain('sira');
    expect(Object.keys(listeKur(iki, null, null)[0]!)).not.toContain('sonraOncelik');
  });
});

describe('PFMEA yayın kapısı ve kontrol planı adayları (3923-4)', () => {
  const p = (satirlar: PfmeaSatiri[]) => ({ satirlar });
  it('kapı: planlama, zincir, öncelik ve Yüksek için aksiyon ya da gerekçe; iptal aksiyon sayılmaz; gerekçe uyarıyı kaldırır', () => {
    const plan = { kapsam: 'ORN kapsam', ekip: [{ ad: 'ORN Proses', gorev: null }] };
    const tamam = (x: { satirlar: PfmeaSatiri[] }, pl: { kapsam: string | null; ekip: unknown[] } = plan) => yayinKapisi({ ...pl, ...x } as never).map((k) => k.tamam);
    expect(tamam(p([]))).toEqual([true, false, true, true]);
    expect(tamam(p([satir(1, { oncelik: 'dusuk' })]), { kapsam: 'ORN kapsam', ekip: [] })).toEqual([false, true, true, true]);
    expect(tamam(p([satir(1, { oncelik: 'dusuk' })]), { kapsam: null, ekip: plan.ekip })).toEqual([false, true, true, true]);
    expect(tamam(p([satir(1, { oncelik: null })]))).toEqual([true, true, false, true]);
    expect(tamam(p([satir(1, { oncelik: 'yuksek', aksiyonlar: [aks('ORN', 'iptal')] })]))).toEqual([true, true, true, false]);
    expect(tamam(p([satir(1, { oncelik: 'yuksek', gerekce: 'ORN gerekçe' })]))).toEqual([true, true, true, true]);
    expect(tamam(p([satir(1, { oncelik: 'yuksek', aksiyonlar: [aks('ORN')] })]))).toEqual([true, true, true, true]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek', gerekce: 'ORN gerekçe' }), [], [op])).toEqual([]);
    expect(pfmeaUyarilari(satir(1, { oncelik: 'yuksek' }), [], [op])).toEqual(['aksiyonsuz-yuksek']);
  });
  it('aday: özel karakteristiğe bağlı ya da Yüksek öncelikli zincir, nedeniyle', () => {
    const balonlar = [{ no: 1, nominal: 'Ø42', sinif: 'CC' as const, kritik: false }, { no: 2, nominal: 'Ra', sinif: null, kritik: true }, { no: 3, nominal: 'L', sinif: null, kritik: false }];
    const a = kontrolPlaniAdaylari(p([satir(1, { balonNo: 1, oncelik: 'dusuk' }), satir(2, { balonNo: 2 }), satir(3, { balonNo: 3, oncelik: 'yuksek' }), satir(4, { balonNo: 3, oncelik: 'orta' })]), balonlar);
    expect(a.map((x) => [x.satir.sira, x.neden])).toEqual([[1, 'Karakteristik 1 CC'], [2, 'Karakteristik 2 kritik'], [3, 'Öncelik Yüksek']]);
  });
});
