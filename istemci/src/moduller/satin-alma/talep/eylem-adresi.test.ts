import { describe, expect, it } from 'vitest';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { eylemAdresi, talepEylemi } from './eylem-adresi.ts';

// Bütün durumlar; Record anahtarı sözleşmeye yeni durum eklenince tip hatası verir.
const DURUM_SIRASI = { taslak: 1, talep_onayda: 2, teklif_isteniyor: 3, degerlendirme: 4, onayda: 5, siparis_verildi: 6, teslim_alindi: 7, iptal: 8 } satisfies Record<Talebim['durum'], number>;
const TALEP_DURUMLARI = Object.keys(DURUM_SIRASI) as Talebim['durum'][];
const ID = '00000000-0000-4000-8000-000000000001';
const t = (durum: Talebim['durum'], kararOnayli?: boolean): Pick<Talebim, 'id' | 'durum' | 'kararOnayli'> => ({ id: ID, durum, ...(kararOnayli === undefined ? {} : { kararOnayli }) });
const etiket = (durum: Talebim['durum'], kararOnayli: boolean | undefined, islemler: readonly string[]) => talepEylemi(t(durum, kararOnayli), islemler)?.etiket ?? null;

const YAZ = ['satin-alma.oku', 'satin-alma.yaz'];
const ONAY = ['satin-alma.oku', 'satin-alma.onayla'];
const IKISI = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.onayla'];
const OKU = ['sayfa.satin-alma', 'satin-alma.oku'];
const TALEP_AC = ['sayfa.taleplerim', 'satin-alma.talep-ac'];

describe('4417 T2: tuş matrisi (durum x karar onayı x işlem)', () => {
  it('satın almacı (yaz): teklif adımlarında Teklif al, onaylı kararda Siparişe çevir; onaysız onayda ve sonraki durumlarda tuş yok', () => {
    expect(TALEP_DURUMLARI.map((d) => [d, etiket(d, false, YAZ), etiket(d, true, YAZ)])).toEqual([
      ['taslak', 'Teklif al', 'Teklif al'], ['talep_onayda', null, null], ['teklif_isteniyor', 'Teklif al', 'Teklif al'], ['degerlendirme', 'Teklif al', 'Teklif al'],
      ['onayda', null, 'Siparişe çevir'], ['siparis_verildi', null, null], ['teslim_alindi', null, null], ['iptal', null, null],
    ]);
  });

  it('onaycı (onayla, yaz yok): yalnız onaysız onayda Teklifi onayla; kararOnayli gelmemişse onaysız sayılır', () => {
    expect(TALEP_DURUMLARI.map((d) => [d, etiket(d, false, ONAY), etiket(d, true, ONAY)])).toEqual([
      ['taslak', null, null], ['talep_onayda', null, null], ['teklif_isteniyor', null, null], ['degerlendirme', null, null],
      ['onayda', 'Teklifi onayla', null], ['siparis_verildi', null, null], ['teslim_alindi', null, null], ['iptal', null, null],
    ]);
    expect(etiket('onayda', undefined, ONAY)).toBe('Teklifi onayla');
  });

  it('hem yazan hem onaylayan: onaysız onayda Teklifi onayla, onaylıda Siparişe çevir', () => {
    expect([etiket('onayda', false, IKISI), etiket('onayda', true, IKISI), etiket('taslak', false, IKISI)]).toEqual(['Teklifi onayla', 'Siparişe çevir', 'Teklif al']);
  });

  it('yalnız okuyan (planlama) ve yalnız talep açan hiçbir durumda tuş almaz', () => {
    for (const islemler of [OKU, TALEP_AC, []]) {
      expect(TALEP_DURUMLARI.flatMap((d) => [etiket(d, false, islemler), etiket(d, true, islemler)]).filter((x) => x !== null)).toEqual([]);
    }
  });

  it('tuşun simgesi adımına göre', () => {
    expect([talepEylemi(t('taslak'), YAZ)?.simge, talepEylemi(t('onayda', false), ONAY)?.simge, talepEylemi(t('onayda', true), YAZ)?.simge]).toEqual(['tag', 'check', 'cart']);
  });
});

describe('4417 T3: tuşun adresi', () => {
  it('4418 sayfaları yokken teklif ve sipariş merkezin talep adımına, onay Onaylar\'a gider', () => {
    expect([eylemAdresi(t('taslak'), 'teklif'), eylemAdresi(t('onayda'), 'siparis'), eylemAdresi(t('onayda'), 'onay')]).toEqual([
      `/satin-alma/talepler?talep=${ID}&bolum=rfq`, `/satin-alma/talepler?talep=${ID}&bolum=order`, `/satin-alma/onaylar?talep=${ID}`,
    ]);
    expect(talepEylemi(t('onayda', true), YAZ)?.adres).toBe(`/satin-alma/talepler?talep=${ID}&bolum=order`);
  });

  it('4418 sayfaları açılınca teklif toplama sayfası ve Siparişler\'in talep satırı; onay değişmez', () => {
    const yeni = { teklifToplama: true, siparisSatiri: true };
    expect([eylemAdresi(t('taslak'), 'teklif', yeni), eylemAdresi(t('onayda'), 'siparis', yeni), eylemAdresi(t('onayda'), 'onay', yeni)]).toEqual([
      `/satin-alma/teklifler?talep=${ID}&bolum=tedarikci-ekle`, `/satin-alma/siparisler?talep=${ID}`, `/satin-alma/onaylar?talep=${ID}`,
    ]);
    expect(talepEylemi(t('degerlendirme'), YAZ, { teklifToplama: true, siparisSatiri: false })?.adres).toBe(`/satin-alma/teklifler?talep=${ID}&bolum=tedarikci-ekle`);
  });

  it('kimlik adreste kodlanır', () => {
    expect(eylemAdresi({ id: 'a&b' }, 'onay')).toBe('/satin-alma/onaylar?talep=a%26b');
  });
});
