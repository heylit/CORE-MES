import { describe, expect, it } from 'vitest';
import type { OkutCozCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kutuSayisi, okutmaKarari, sayiAdimi, teslimSonucu } from './teslim-onayi-kurallar.ts';
import { ornekTeslim } from './test-ortak.tsx';

const uc = (istasyonId: number) => ({ konumId: 20 + istasyonId, kod: `IST-${String(istasyonId)}`, ad: `Freze ${String(istasyonId)}`, istasyonId });
const t = (id: number, ek: Parameters<typeof ornekTeslim>[0] = {}) => ornekTeslim({ id, no: `TS-${String(id)}`, miktar: '20.000', hedef: uc(3), uretimEmriId: 30, ...ek });
const etiket = (eylem: Extract<OkutCozCevabi, { tur: 'teslim' }>['eylem'], ek: Parameters<typeof ornekTeslim>[0] = {}, adim: { opNo: number; isEmriId: number } | null = { opNo: 10, isEmriId: 7 }): OkutCozCevabi =>
  ({ tur: 'teslim', kod: 'TS:1', teslim: t(1, ek), eylem, guncel: null, adim });
const kart = (gelenler: ReturnType<typeof t>[]): OkutCozCevabi => ({
  tur: 'malzeme', malzeme: { id: 901, kod: 'ORN-1', ad: 'Örnek sac', birim: 'adet' }, parti: null, yerler: [], gelenler,
  refakat: { id: 12, etiket: 'ORN-RP-12', uretimEmriId: 30 }, kartSatirlari: [{ istasyonId: 3, malzemeId: 950 }, { istasyonId: 4, malzemeId: 951 }],
} as unknown as OkutCozCevabi);

describe('4868 okutma kararı', () => {
  it('kutu yalnız bu istasyona yolda teslim varken açılır; kartın başka yere giden teslimi listeye girmez', () => {
    const k = okutmaKarari(kart([t(1), t(2, { hedef: uc(4) }), t(3)]), 3);
    expect(k).toMatchObject({ tur: 'kutu', gelmeyen: 1, is: { kart: { id: 12, uretimEmriId: 30 }, buradakiMalzemeler: [950] }, anahtar: null });
    expect(k.tur === 'kutu' && k.teslimler.map((x) => x.id)).toEqual([1, 3]);
    expect(okutmaKarari(kart([t(2, { hedef: uc(4) })]), 3)).toMatchObject({ tur: 'yolda-yok', is: { kart: { id: 12 } }, ileti: null });
    expect(okutmaKarari(kart([t(1)]), null).tur, 'istasyon bilinmiyorsa hiçbiri').toBe('yolda-yok');
  });
  it('teslim etiketi: yoldaysa kutu, alınmışsa iş açılır, emirsizse ve başka istasyondaysa nedeni yazar', () => {
    expect(okutmaKarari(etiket('teslim-al'), 3)).toMatchObject({ tur: 'kutu', anahtar: { kod: 'TS:1', uretimEmriId: 30, isEmriId: 7 } });
    for (const e of ['isi-ac', 'ise-git'] as const) expect(okutmaKarari(etiket(e), 3), e).toMatchObject({ tur: 'yolda-yok', is: { kart: { id: null, etiket: 'TS-1', uretimEmriId: 30 } }, ileti: null });
    expect(okutmaKarari(etiket('isi-ac', { uretimEmriId: null }, null), 3)).toMatchObject({ tur: 'yolda-yok', anahtar: null, ileti: 'TS-1: teslim alınmış; emirsiz malzeme, iş açılmadı.' });
    expect(okutmaKarari(etiket('teslim-al'), 4)).toEqual({ tur: 'yolda-yok', is: null, anahtar: null, ileti: 'TS-1: yolda, hedef Freze 3; orada teslim alınır.' });
    expect(okutmaKarari(etiket('kapandi'), 3)).toMatchObject({ is: null, ileti: expect.stringContaining('Bu etiket eski') });
  });
  it('kart ya da etiket olmayan kod bu kutunun değildir', () => {
    expect(okutmaKarari({ tur: 'bilinmiyor', kod: 'ORN' }, 3)).toEqual({ tur: 'benim-degil' });
    expect(okutmaKarari({ ...kart([]), refakat: undefined } as unknown as OkutCozCevabi, 3)).toEqual({ tur: 'benim-degil' });
  });
});

describe('4868 kutudaki sayı', () => {
  it('eksik ve fazla nedeniyle yazılır; boş, sıfır, eksi, harf ve küsurat adet yazılmaz', () => {
    expect(kutuSayisi('20', t(1))).toEqual({ miktar: '20.000', engel: null, not: null, fazla: false });
    expect(kutuSayisi('18', t(1))).toMatchObject({ engel: null, fazla: false, not: 'Gönderilen 20; 2 gönderende kalır.' });
    expect(Number(kutuSayisi('18', t(1)).miktar)).toBe(18);
    expect(kutuSayisi('22', t(1))).toMatchObject({ engel: null, fazla: true, not: expect.stringContaining('2 fazla') });
    for (const g of ['', ' ', 'abc', '0', '-3', '1,5', '1.2.3']) expect(kutuSayisi(g, t(1)).engel, g).not.toBeNull();
  });
  it('kilogram küsuratlı yazılır; parça adedi stok birimine çevrilir', () => {
    expect(kutuSayisi('12,5', t(1, { birim: 'kg' }))).toMatchObject({ engel: null, not: 'Gönderilen 20 kg; 7,5 kg gönderende kalır.' });
    expect(kutuSayisi('3', t(1, { miktar: '2.000', birAdet: 0.5, birim: 'boy' }))).toMatchObject({ miktar: '1.500', engel: null, not: 'Gönderilen 4 adet; 1 adet gönderende kalır.' });
  });
  it('5430: 1,75 çubuk ve 0,25 artanı kesirli alınır; çubuktan kesilmiş 25 parça parçayla, düzeltilince parça tam sayı kalır', () => {
    expect(kutuSayisi('1,75', t(1, { miktar: '1.750' }))).toEqual({ miktar: '1.750', engel: null, not: null, fazla: false });
    expect(kutuSayisi('1,5', t(1, { miktar: '1.750' }))).toMatchObject({ engel: null, not: 'Gönderilen 1,75; 0,25 gönderende kalır.' });
    const parca = t(1, { miktar: '0.438', birAdet: 0.0175 });
    expect(kutuSayisi('25', parca)).toEqual({ miktar: '0.438', engel: null, not: null, fazla: false });
    expect(kutuSayisi('24', parca)).toMatchObject({ miktar: '0.420', engel: null, not: 'Gönderilen 25 adet; 1 adet gönderende kalır.' });
    expect(kutuSayisi('24,5', parca).engel).toBe('Adet tam sayı olmalı.');
  });
  it('eksi ve artı 1 ile gönderilen arasında kalır, sınırda ve okunmayan sayıda sönüktür', () => {
    expect([sayiAdimi('20', -1, t(1)), sayiAdimi('20', 1, t(1)), sayiAdimi('19', 1, t(1)), sayiAdimi('1', -1, t(1)), sayiAdimi('', 1, t(1)), sayiAdimi('25', 1, t(1))]).toEqual(['19', null, '20', null, null, null]);
    const buyuk = t(1, { miktar: '2000.000' });
    expect(sayiAdimi('2000', -1, buyuk), 'binlik ayırıcı kutuya yazılmaz').toBe('1999');
  });
});

describe('4868 sonuç', () => {
  const k = { is: { kart: { id: 12, etiket: 'ORN-RP-12', uretimEmriId: 30 }, buradakiMalzemeler: [950] }, teslimler: [t(1), t(2)], gelmeyen: 1 };
  it('yalnız alınanların kimliği ve yazılan miktarı toplanır; alınamayan varsa tamam değildir', () => {
    expect(teslimSonucu(k, [{ t: t(1), miktar: '18.100' }, { t: t(2), miktar: '0.200' }], [], false)).toMatchObject({ alinan: 2, alinmayan: 1, alinanMiktar: '18,3', alinanTeslimIdler: [1, 2], buradakiMalzemeler: [901, 950], tamam: true });
    expect(teslimSonucu(k, [{ t: t(1), miktar: '20.000' }], ['TS-2: red'], false)).toMatchObject({ alinan: 1, alinmayan: 2, tamam: false });
    expect(teslimSonucu(k, [{ t: t(1), miktar: '20.000' }], [], true).tamam).toBe(false);
  });
  it('birimi farklı teslimler tek sayıda toplanmaz', () => {
    expect(teslimSonucu(k, [{ t: t(1, { birim: 'kg' }), miktar: '5.000' }, { t: t(2, { birim: 'boy' }), miktar: '2.000' }], [], false).alinanMiktar).toBe('5 kg ve 2 boy');
  });
});
