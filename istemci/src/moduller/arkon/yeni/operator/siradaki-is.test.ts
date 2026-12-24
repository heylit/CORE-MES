import { describe, expect, it } from 'vitest';
import type { IsTakibiCevabi, TakipAdimi } from '#paylasilan/sozlesme/is-takibi.ts';
import type { Is } from './tipler.ts';
import { ekrandakiBiteniTut } from './kurallar.ts';
import { bekleyenIsMetni, ekrandakiBekleyen, siradakiIs, type TakipOzeti } from './siradaki-is.ts';

const is = (isEmriId: number, state: string, emirId = 1): Is => ({ no: `UE-DENEME-${String(emirId)}`, state, pkg: { id: `tmi-ie-${String(isEmriId)}`, tmi: { emirId, isEmriId } } }) as unknown as Is;
const adim = (isEmriId: number, opNo: number, durum: TakipAdimi['durum'], fason = false): TakipAdimi =>
  ({ isEmriId, opNo, ad: fason ? 'Kaplama' : 'Torna', durum, fason }) as TakipAdimi;
const takip = (sutunlar: Record<number, string>, adimlar: TakipAdimi[]): TakipOzeti => ({
  isler: Object.entries(sutunlar).map(([id, sutun]) => ({ isEmriId: Number(id), emirId: Number(id) >= 90 ? 9 : 1, sutun })) as IsTakibiCevabi['isler'],
  emirler: [{ emirId: 1, adimlar }],
});

describe('sıradaki iş seçimi', () => {
  const rota = (ilk: TakipAdimi['durum']) => [adim(10, 10, ilk), adim(20, 20, 'bekliyor', true), adim(30, 30, 'bekliyor')];

  it('önceki adımı bitmemiş işi atlar, sırası gelmiş ilk işi seçer', () => {
    const s = siradakiIs([is(10, 'done'), is(30, 'queued'), is(90, 'queued', 9)], 0, takip({ 30: 'onceki', 90: 'baslayabilir' }, rota('tamam')));
    expect(s.sira).toBe(2);
  });

  it('uygun iş yoksa seçmez, beklenen fason adımı söyler', () => {
    const s = siradakiIs([is(10, 'done'), is(30, 'queued')], 0, takip({ 30: 'onceki' }, rota('tamam')));
    expect(s.sira).toBe(-1);
    expect(bekleyenIsMetni(s.bekleyen!)).toBe('Op 20 Kaplama (fason) bekleniyor · UE-DENEME-1');
  });

  it('bu terminalde yeni biten adım pano okunmadan bitmiş sayılır; ardındaki iş seçilir', () => {
    const s = siradakiIs([is(10, 'done'), is(20, 'queued')], 0, takip({ 20: 'onceki' }, [adim(10, 10, 'calisiyor'), adim(20, 20, 'bekliyor')]));
    expect(s.sira).toBe(1);
  });

  it('rotasında açık adım görünmeden bekleyen iş (birleşen kol) seçilmez, neden uydurulmaz', () => {
    const s = siradakiIs([is(10, 'done'), is(20, 'queued')], 0, takip({ 20: 'onceki' }, [adim(10, 10, 'tamam'), adim(20, 20, 'bekliyor')]));
    expect(s.sira).toBe(-1);
    expect(bekleyenIsMetni(s.bekleyen!)).toBe('Önceki adım bekleniyor · UE-DENEME-1');
  });

  it('ekrandaki başlamamış işin beklediği adım söylenir; başlamış işte ve sırası gelmiş işte söylenmez', () => {
    const t = takip({ 30: 'onceki', 90: 'baslayabilir' }, rota('tamam'));
    const isler = [is(30, 'queued'), is(90, 'queued', 9), is(30, 'running')];
    expect(ekrandakiBekleyen(isler, 0, t)?.adim?.opNo).toBe(20);
    expect(ekrandakiBekleyen(isler, 1, t)).toBeNull();
    expect(ekrandakiBekleyen(isler, 2, t)).toBeNull();
    expect(ekrandakiBekleyen(isler, 0, null)).toBeNull();
  });

  it('pano okunamadıysa ya da işi içermiyorsa ilk başlamamış iş seçilir', () => {
    const isler = [is(10, 'done'), is(30, 'queued')];
    expect(siradakiIs(isler, 0, null).sira).toBe(1);
    expect(siradakiIs(isler, 0, takip({}, [])).sira).toBe(1);
  });
});

describe('ekrandaki biten iş', () => {
  const biten = is(10, 'done');
  const sonraki = is(30, 'queued');
  const sonuc = (at: number) => ({ [biten.pkg!.id]: { at } }) as unknown as Parameters<typeof ekrandakiBiteniTut>[2];

  it('listeden düşse de bu vardiyada kalır, sonucu henüz yazılmamışsa da kalır', () => {
    expect(ekrandakiBiteniTut([sonraki], biten, sonuc(200), 100)).toEqual([biten, sonraki]);
    expect(ekrandakiBiteniTut([sonraki], biten, {}, 100)).toEqual([biten, sonraki]);
  });

  it('önceki vardiyada bittiyse, bitmediyse ya da zaten listedeyse eklenmez', () => {
    expect(ekrandakiBiteniTut([sonraki], biten, sonuc(50), 100)).toEqual([sonraki]);
    expect(ekrandakiBiteniTut([sonraki], is(10, 'queued'), {}, 100)).toEqual([sonraki]);
    expect(ekrandakiBiteniTut([biten, sonraki], biten, {}, 100)).toEqual([biten, sonraki]);
  });
});
