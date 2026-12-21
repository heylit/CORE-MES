import { describe, expect, it } from 'vitest';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { eylemAdresi, talepEylemi, talepOnayiAdresi } from './eylem-adresi.ts';

// Bütün durumlar; Record anahtarı sözleşmeye yeni durum eklenince tip hatası verir.
const DURUM_SIRASI = { taslak: 1, talep_onayda: 2, teklif_isteniyor: 3, degerlendirme: 4, onayda: 5, siparis_verildi: 6, teslim_alindi: 7, iptal: 8 } satisfies Record<Talebim['durum'], number>;
const TALEP_DURUMLARI = Object.keys(DURUM_SIRASI) as Talebim['durum'][];
const ID = '00000000-0000-4000-8000-000000000001';
const t = (durum: Talebim['durum'], kararOnayli?: boolean): Pick<Talebim, 'id' | 'durum' | 'kararOnayli' | 'talepOnayiReddi' | 'benim'> => ({ id: ID, durum, ...(kararOnayli === undefined ? {} : { kararOnayli }) });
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

  it('onaycı (onayla, yaz yok): talep onayında Talebi onayla (4542), onaysız onayda Teklifi onayla; kararOnayli gelmemişse onaysız sayılır', () => {
    expect(TALEP_DURUMLARI.map((d) => [d, etiket(d, false, ONAY), etiket(d, true, ONAY)])).toEqual([
      ['taslak', null, null], ['talep_onayda', 'İncele ve onayla', 'İncele ve onayla'], ['teklif_isteniyor', null, null], ['degerlendirme', null, null],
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

describe('4542 a: Talebi onayla', () => {
  const bekleyen = (ek: Partial<Pick<Talebim, 'talepOnayiReddi' | 'benim' | 'kendiOnaylayamaz'>> = {}) => ({ id: ID, durum: 'talep_onayda' as const, talepOnayiReddi: null, ...ek });

  it('4665 (T11): onay yetkisi olana tek tuş "İncele ve onayla"; talebin sayfasını açar (pencere yok, karar sayfadaki bantta)', () => {
    expect(talepEylemi(bekleyen(), ONAY)).toEqual({ etiket: 'İncele ve onayla', simge: 'check', adres: `/satin-alma/talepler?talep=${ID}` });
    expect(talepOnayiAdresi({ id: 'a&b' }, 'onaylar')).toBe('/satin-alma/talepler?talep=a%26b&donus=onaylar');
    expect(talepEylemi(bekleyen({ benim: false }), IKISI)?.etiket).toBe('İncele ve onayla');
  });

  it('talebi açan ya da talep eden (benim), reddedilmiş talep, onay yetkisi olmayan tuş görmez', () => {
    expect(talepEylemi(bekleyen({ benim: true }), IKISI)).toBeNull();
    expect(talepEylemi(bekleyen({ talepOnayiReddi: 'Miktar yanlış' }), ONAY)).toBeNull();
    expect([YAZ, OKU, TALEP_AC].map((i) => talepEylemi(bekleyen(), i))).toEqual([null, null, null]);
  });

  it('4577: dört göz kapalıyken (kendiOnaylayamaz false) açan da tuşu görür; açıkken görmez; eski sunucuda benim geçerli', () => {
    expect(talepEylemi(bekleyen({ benim: true, kendiOnaylayamaz: false }), ONAY)?.etiket).toBe('İncele ve onayla');
    expect(talepEylemi(bekleyen({ benim: true, kendiOnaylayamaz: true }), ONAY)).toBeNull();
    expect(talepEylemi(bekleyen({ benim: true }), ONAY)).toBeNull();
  });

  it('sıra: Talebi onayla > Teklif al > Teklifi onayla > Siparişe çevir', () => {
    expect([etiket('talep_onayda', false, IKISI), etiket('taslak', false, IKISI), etiket('onayda', false, IKISI), etiket('onayda', true, IKISI)])
      .toEqual(['İncele ve onayla', 'Teklif al', 'Teklifi onayla', 'Siparişe çevir']);
  });
});

describe('4417 T3, 4443: tuşun adresi', () => {
  it('Teklif al Teklifler sayfasında talebin teklif toplamasına, Siparişe çevir Siparişler sayfasında talebin sipariş adımına, onay Onaylar\'a', () => {
    expect([eylemAdresi(t('taslak'), 'teklif'), eylemAdresi(t('onayda'), 'siparis'), eylemAdresi(t('onayda'), 'onay')]).toEqual([
      `/satin-alma/teklifler?talep=${ID}&bolum=quotes`, `/satin-alma/siparisler?talep=${ID}&bolum=order`, `/satin-alma/onaylar?talep=${ID}`,
    ]);
    expect(talepEylemi(t('degerlendirme'), YAZ)?.adres).toBe(`/satin-alma/teklifler?talep=${ID}&bolum=quotes`);
    expect(talepEylemi(t('onayda', true), YAZ)?.adres).toBe(`/satin-alma/siparisler?talep=${ID}&bolum=order`);
  });

  it('kimlik adreste kodlanır', () => {
    expect(eylemAdresi({ id: 'a&b' }, 'onay')).toBe('/satin-alma/onaylar?talep=a%26b');
  });
});
