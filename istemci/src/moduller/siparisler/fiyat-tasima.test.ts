import { describe, expect, it } from 'vitest';
import type { TeklifAyrintiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { yazilaniTasi, yenilenmeNotu, type FiyatDegerleri } from './fiyat-tasima.ts';

type Satir = TeklifAyrintiCevabi['satirlar'][number];
const satir = (id: number, tanim: string, ek: Partial<Satir> = {}) => ({ id, tanim, malzemeNo: null, birim: 'adet', siparisBirimi: null, ...ek }) as Satir;
const teklif = (satirlar: Satir[], ek: Partial<TeklifAyrintiCevabi> = {}) => ({ satirlar, paraBirimi: 'TRY', sonSurumNo: null, ...ek }) as TeklifAyrintiCevabi;
const degerler = (fiyatlar: string[], ek: Partial<FiyatDegerleri> = {}): FiyatDegerleri => ({
  fiyatlar, iskontoOrani: '0', kdvOrani: '20', teslimGun: '10', terminTarihi: '2027-01-10', odeme: { cesit: '', yontem: '' } as unknown as FiyatDegerleri['odeme'], gecerlilik: '', musteriNotu: '', gerekce: '', ...ek,
});
const tasi = (yazilan: FiyatDegerleri, a: Satir[], b: Satir[], ek: { ilkA?: string[]; ilkB?: string[]; b?: Partial<TeklifAyrintiCevabi>; kosulB?: Partial<FiyatDegerleri> } = {}) =>
  yazilaniTasi(yazilan, { teklif: teklif(a), ilk: degerler(ek.ilkA ?? a.map(() => '')) }, { teklif: teklif(b, ek.b), ilk: degerler(ek.ilkB ?? b.map(() => ''), ek.kosulB) });

describe('5652: yenilenen teklife yazılan fiyatın taşınması', () => {
  it('sırası değişen ve araya kalem giren teklifte fiyat kendi kaleminde kalır; dokunulmayan fiyat yeni kayıttan gelir', () => {
    const s = tasi(degerler(['17,35', '5']), [satir(1, 'A'), satir(2, 'B')], [satir(3, 'C'), satir(2, 'B'), satir(1, 'A')], { ilkA: ['9', '5'], ilkB: ['1', '6', '9'] });
    expect(s).toEqual({ degerler: degerler(['1', '6', '17,35']), tasinmayan: [] });
  });

  it('kimliği değişen kalem kartıyla ya da tanımıyla bulunur; aynı karttan iki kalem sırayla eşlenir', () => {
    const eski = [satir(1, 'A', { malzemeNo: 7 }), satir(2, 'A', { malzemeNo: 7 }), satir(3, 'B')];
    const yeni = [satir(11, 'B'), satir(12, 'A2', { malzemeNo: 7 }), satir(13, 'A', { malzemeNo: 7 })];
    expect(tasi(degerler(['1', '2', '3']), eski, yeni).degerler.fiyatlar).toEqual(['3', '1', '2']);
  });

  it('silinen, birimi değişen ya da para birimi değişen kalemin fiyatı taşınmaz, adıyla döner; boşaltılan fiyat sayılmaz', () => {
    const eski = [satir(1, 'A'), satir(2, 'B'), satir(3, 'C')];
    const s = tasi(degerler(['1', '2', '']), eski, [satir(2, 'B', { birim: 'kg' })], { ilkA: ['', '', '4'] });
    expect([s.degerler.fiyatlar, s.tasinmayan]).toEqual([[''], ['A: 1 TRY', 'B: 2 TRY']]);
    expect(tasi(degerler(['1']), [satir(1, 'A')], [satir(1, 'A')], { b: { paraBirimi: 'EUR' } })).toMatchObject({ degerler: { fiyatlar: [''] }, tasinmayan: ['A: 1 TRY'] });
  });

  it('kartsız kalem başka karta fiyat vermez', () => {
    expect(tasi(degerler(['1']), [satir(1, 'A')], [satir(9, 'A', { malzemeNo: 7 })]).tasinmayan).toEqual(['A: 1 TRY']);
  });

  it('değiştirilen koşul kalır, dokunulmayan yeni kayıttan gelir; süre ile termin birlikte taşınır', () => {
    const a = [satir(1, 'A')];
    const kosulB = { iskontoOrani: '5', teslimGun: '30', terminTarihi: '2027-01-30', musteriNotu: 'yeni' };
    expect(tasi(degerler([''], { musteriNotu: 'benim' }), a, a, { kosulB }).degerler).toEqual(degerler([''], { ...kosulB, musteriNotu: 'benim' }));
    expect(tasi(degerler([''], { teslimGun: '12' }), a, a, { kosulB }).degerler).toMatchObject({ iskontoOrani: '5', teslimGun: '12', terminTarihi: '2027-01-10' });
  });

  it('not: başkasının sürümü ve alınmayan fiyat yazar; kişinin kendi talep kaydında bir şey yazmaz', () => {
    const t = (sonSurumNo: number | null) => teklif([], { sonSurumNo });
    expect(yenilenmeNotu(t(null), t(null), [], false)).toBeNull();
    expect(yenilenmeNotu(t(1), t(2), [], true)).toMatch(/^Siz yazarken bu teklife sürüm 2 verildi\./);
    expect(yenilenmeNotu(t(1), t(1), [], true)).toMatch(/^Siz yazarken bu teklif değiştirildi\./);
    expect(yenilenmeNotu(t(null), t(null), ['A: 1 TRY'], false)).toBe('Kalemi, birimi ya da para birimi değiştiği için alınmayan fiyat: A: 1 TRY.');
  });
});
