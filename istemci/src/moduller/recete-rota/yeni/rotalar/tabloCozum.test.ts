import { describe, expect, it } from 'vitest';
import { dalHarfleri, kalemListesi, kalemMetni, malzemeCoz, opCoz, opMetni, sayiYazisi, tabloKatalogu, yerCoz } from './tabloCozum.ts';
import { TABLO_KATALOGU, tabloKatalogOrnegi } from './test-veri.ts';

const k = tabloKatalogOrnegi();
const neden = (s: object) => ('neden' in s ? s.neden : null);
const deger = (s: object) => ('deger' in s ? s.deger : null);

describe('5358 tabloya yazılan metin', () => {
  it('operasyon koddan, kısaltmadan, addan ve hatta görünen koddan bulunur', () => {
    expect(neden(opCoz(k, 'TRN5'))).toContain('yok');
    for (const m of ['TRN', 'trn', 'Tornalama', 'TORNALAMA', 'TRN20', ' trn ']) expect(deger(opCoz(k, m)), m).toMatchObject({ id: '21' });
    expect(neden(opCoz(k, 'XYZ'))).toBe('Böyle operasyon yok');
    expect(neden(opCoz(k, 'ESKI'))).toContain('kullanım dışı');
  });
  it('kısaltması başka operasyonun koduysa hücrede kod yazar; görünen metin aynı operasyona döner', () => {
    for (const id of k.op.keys()) { const m = opMetni(k, id); if (k.op.get(id)!.aktif) expect(deger(opCoz(k, m)), m).toMatchObject({ id }); }
  });
  it('istasyon iç kimliğiyle değil koduyla bulunur; rakam arası ayırıcı başka koddur', () => {
    expect(deger(yerCoz(k, '32'))).toEqual({ tur: 'istasyon', id: '31' });
    expect(neden(yerCoz(k, '31'))).toContain('yok');
    expect(deger(yerCoz(k, 'T1-1'))).toEqual({ tur: 'istasyon', id: '33' });
    expect(neden(yerCoz(k, 'T-11'))).toContain('yok');
    expect(deger(yerCoz(k, 'cnc 5'))).toEqual({ tur: 'istasyon', id: '34' });
    expect(neden(yerCoz(k, 'KAPALI'))).toContain('kullanım dışı');
  });
  it('birden çok karta uyan ad yazılmaz; fason ve dış kontrol sözcükleri tanınır', () => {
    expect(neden(yerCoz(k, 'Aynı ad'))).toContain('Birden çok');
    expect(deger(yerCoz(k, 'fason'))).toEqual({ tur: 'fason' });
    expect(deger(yerCoz(k, 'DIŞ KONTROL'))).toEqual({ tur: 'disKontrol' });
    expect(deger(yerCoz(k, 'F-01'))).toEqual({ tur: 'firma', id: '41' });
  });
  it.each([
    ['isl', '12,5', 12.5], ['isl', '1234,5', 1234.5], ['isl', '5 dk', 5], ['haz', '0', 0], ['haz', '', null], ['gun', '365', 365], ['gun', '5 gün', 5], ['fire', '%2,5', 2.5], ['fire', '95', 95],
  ] as const)('%s sütununda "%s" %s olur', (sutun, metin, sonuc) => { expect(sayiYazisi(sutun, metin)).toEqual({ deger: sonuc }); });
  it.each([
    ['isl', '1.234', 'belirsiz'], ['isl', '-5', 'Eksi'], ['isl', '0x10', 'Sayı'], ['isl', '0', 'sıfır'], ['isl', '100000', 'En çok'], ['gun', '366', 'Gün'], ['gun', '1,5', 'Gün'], ['fire', '96', 'Fire'], ['adet', '', 'Miktar'],
    ['adet', '0', 'sıfırdan'],
  ] as const)('%s sütununda "%s" yazılmaz', (sutun, metin, sebep) => { expect(neden(sayiYazisi(sutun, metin))).toContain(sebep); });
  it('malzeme listesi miktarıyla okunur ve aynı metne döner; ürünün kendisi, tekrar ve giren olmayan kart yazılmaz', () => {
    const s = kalemListesi(k, 'HM-0012 x2,5; ORN-YM-13', '11', true);
    expect(s).toEqual({ deger: [{ itemId: '12', qty: 2.5 }, { itemId: '13', qty: 1 }] });
    expect(kalemMetni(k, [{ itemId: '12', qty: 2.5 }, { itemId: '13', qty: 1 }])).toBe('HM-0012 x2,5; ORN-YM-13 x1');
    expect(neden(kalemListesi(k, 'HM-0012; HM-0012 x3', '11', true))).toContain('iki kez');
    expect(neden(kalemListesi(k, 'HM-0012 x1.234', '11', true))).toContain('belirsiz');
    expect(neden(malzemeCoz(k, 'MM-0001', '11', true))).toContain('kendi rotasında');
    expect(neden(malzemeCoz(k, 'HZ-1', '11', true))).toContain('giren olamaz');
  });
  it('ölçüsü adında yazan kart: rakam arası ayırıcı başka ölçüdür, "x sayı" ile biten ad miktar sanılmaz', () => {
    const kart = (id: string, name: string) => ({ ...TABLO_KATALOGU.items[1]!, id, code: `ORN-${id}`, name });
    const olculu = tabloKatalogu({ ...k, firmalar: [], malzeme: new Map([kart('51', 'Çubuk Ø15'), kart('52', 'Lama 40'), kart('53', 'Lama 40 x 10'), kart('54', 'Lama 60'), kart('55', 'Sac 2 x 5'), kart('56', 'Sac 2 x 5'), kart('57', 'Sac 2')].map((x) => [x.id, x])) });
    const liste = (metin: string) => kalemListesi(olculu, metin, '11', true);
    expect(neden(malzemeCoz(olculu, 'Çubuk Ø1,5', '11', true))).toBe('Böyle malzeme yok');
    expect(deger(malzemeCoz(olculu, 'çubuk-Ø 15', '11', true))).toMatchObject({ id: '51' });
    expect(liste('Lama 40 x 10')).toEqual({ deger: [{ itemId: '53', qty: 1 }] });
    expect(liste('Lama 40 x 10 x3; Lama 60 x 10')).toEqual({ deger: [{ itemId: '53', qty: 3 }, { itemId: '54', qty: 10 }] });
    expect(neden(liste('Sac 2 x 5'))).toContain('Birden çok');
  });
  it('dal harfleri büyür, tekrar düşer, tanınmayan harf yazılmaz', () => {
    expect(dalHarfleri('b, a;b', ['A', 'B'])).toEqual({ deger: ['A', 'B'] });
    expect(neden(dalHarfleri('Z', ['A', 'B']))).toContain('harf');
  });
});
