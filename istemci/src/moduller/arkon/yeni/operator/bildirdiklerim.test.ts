import { describe, expect, it } from 'vitest';
import type { HataliKarari, HataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { cagriSonuclari, hataliSonuclari, okunmamis, yenidenEskiye } from './bildirdiklerim.ts';

type Kayit = HataliListeCevabi['kayitlar'][number];
const kayit = (id: number, karar: HataliKarari | null, ek: Partial<Kayit> = {}): Kayit => ({
  id, uretimEmri: { id: 9, emirNo: 'ORN-UE-9', parcaNo: 'ORN-1', parcaAd: 'ORN mil' }, isEmri: { id: 80, opNo: 20, ad: 'Frezeleme' }, hedefEmir: { id: 9, emirNo: 'ORN-UE-9' }, kaliteIsEmriId: 1, reworkIsEmriId: null,
  hurdaNedeni: { id: 1, kod: 'CAPAK', ad: 'Çapak' }, adet: 3, aciklama: null, kisi: { id: 5, ad: 'Deneme Operatör' }, makine: null, zaman: '2026-12-24T08:00:00Z',
  karar, kararKisi: karar === null ? null : { id: 6, ad: 'Deneme Kalite' }, kararZamani: karar === null ? null : '2026-12-24T09:00:00Z', kararNotu: null, ncrKimlik: null, arsivde: false, ...ek,
});

describe('bildirilen hatalı parçanın sonucu (4870 T5a)', () => {
  it('her karar kendi adıyla, kararı veren ve notuyla; kararsız kayıt kalitede bekler ve haber sayılmaz', () => {
    const l = hataliSonuclari([kayit(1, null), kayit(2, 'hurda', { kararNotu: 'Ölçü kaçık' }), kayit(3, 'rework'), kayit(4, 'kabul'), kayit(5, 'sartli_kabul'), kayit(6, 'red')], 80);
    expect(l.map((x) => x.sonuc)).toEqual(['Kalitede, karar bekliyor', 'Hurda', 'Rework', 'Kabul', 'Şartlı kabul', 'Red']);
    expect(l[1]!.ayrinti).toBe('Deneme Kalite · Ölçü kaçık');
    expect(l.map((x) => x.haber)).toEqual([null, 'h2:hurda', 'h3:rework', 'h4:kabul', 'h5:sartli_kabul', 'h6:red']);
    expect(l.map((x) => x.ileti).slice(0, 2)).toEqual([null, `Kalite: ${String(kayit(2, 'hurda').adet)} hatalı parça hurda (Çapak)`]);
  });
  it('kısmi karar kendi adediyle ayrı satırdır; emrin başka adımındaki kayıt yazılmaz', () => {
    const l = hataliSonuclari([kayit(1, 'hurda', { adet: 2 }), kayit(2, 'kabul', { adet: 3 }), kayit(3, null, { isEmri: { id: 81, opNo: 30, ad: 'Taşlama' } })], 80);
    expect(l.map((x) => [x.ne, x.sonuc])).toEqual([['2 hatalı · Çapak', 'Hurda'], ['3 hatalı · Çapak', 'Kabul']]);
  });
});

describe('çağrının sonucu (4870 T5a)', () => {
  // Gece vardiyası 22:00'de başladı (İstanbul), saat 00:10.
  const BAS = Date.parse('2026-12-24T19:00:00Z'), T0 = Date.parse('2026-12-24T20:50:00Z');
  const s = (phase: string, ek: object = {}, t0 = T0) => ({ callId: String(t0), machine: 'IST-1', team: 'bakim', phase, at: t0 + 60_000, ...ek });
  const sonuc = (l: object[]) => cagriSonuclari(l, 'IST-1', BAS).map((x) => [x.ne, x.sonuc, x.ayrinti]);
  it('dört adım kendi yazısıyla; bilinmeyen adım yazılmaz, sonucu değiştirmez', () => {
    expect(sonuc([s('open')])).toEqual([['Bakım çağrısı', 'İletildi', null]]);
    expect(sonuc([s('open'), s('esc')])).toEqual([['Bakım çağrısı', 'Amire yükseldi', null]]);
    expect(sonuc([s('open'), s('esc'), s('ack', { userName: 'Deneme Bakımcı' })])).toEqual([['Bakım çağrısı', 'Deneme Bakımcı aldı', null]]);
    expect(sonuc([s('open', { note: 'Yağ kaçağı' }), s('ack', { userName: 'Deneme Bakımcı' }), s('done')])).toEqual([['Bakım çağrısı · Yağ kaçağı', 'Kapandı', 'Deneme Bakımcı aldı']]);
    expect(sonuc([s('open'), s('bilinmeyen')])).toEqual([['Bakım çağrısı', 'İletildi', null]]);
  });
  it('gece yarısından önceki çağrı aynı vardiyada görünür; önceki vardiyanınki, başka istasyonunki ve açılışı okunmayan görünmez', () => {
    expect(sonuc([s('open')])).toHaveLength(1);
    expect(sonuc([s('open', {}, BAS - 1000)])).toEqual([]);
    expect(sonuc([s('open', { machine: 'IST-2' })])).toEqual([]);
    expect(sonuc([s('ack', { userName: 'Deneme Bakımcı' })])).toEqual([]);
  });
  it('iki kişi aldıysa ilk alan yazılır, kayıtların geliş sırası sonucu değiştirmez', () => {
    const l = [s('ack', { userName: 'İkinci', at: T0 + 9000 }), s('ack', { userName: 'Birinci', at: T0 + 1000 }), s('open')];
    expect(sonuc(l)[0]![1]).toBe('Birinci aldı');
    expect(sonuc([...l].reverse())[0]![1]).toBe('Birinci aldı');
  });
});

describe('okunmamış sonuç', () => {
  it('yalnız bu vardiyada gelen ve cihazda okunmamış sonuç sayılır; yeniden eskiye dizilir', () => {
    const l = hataliSonuclari([kayit(1, 'hurda'), kayit(2, 'kabul', { zaman: '2026-12-24T08:30:00Z' }), kayit(3, null)], 80);
    const bas = Date.parse('2026-12-24T05:00:00Z');
    expect(okunmamis(l, new Set(['h1:hurda']), bas).map((x) => x.haber)).toEqual(['h2:kabul']);
    expect(okunmamis(l, new Set(), Date.parse('2026-12-24T12:00:00Z'))).toEqual([]);
    expect(yenidenEskiye(l).map((x) => x.anahtar)[0]).toBe('h2');
  });
});
