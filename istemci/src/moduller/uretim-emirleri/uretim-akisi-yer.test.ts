import { describe, expect, test } from 'vitest';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { geriAlma, ilkMiktar, islemMetni, neredenPasifi, nereyePasifi, onayHatalari, onayIstegi, yerMetni, yerSecilir, type AkisOnayi, type AkisYeri } from './uretim-akisi-yer.ts';

// 4248 D6: Nereden/Nereye hücresinin seçim, onay gövdesi ve Geri al kuralları (STK-UA1..5, madde 10 bırakınca teslim).
const satir: UretimAkisiSatiri = {
  id: 's1', zaman: '2026-12-07T08:00:00.000Z', asama: 'uretim', islem: 'Çalışma', emir: { id: 5, no: 'ORN-UE-1' }, parca: null,
  adim: { id: 51, opNo: 10, ad: 'ORN Torna' }, makine: null, istasyon: { id: 3, ad: 'ORN İst A' }, ureten: null, baslangic: null, bitis: null,
  sureDk: null, saglam: 8, hurda: 0, kaynak: 'terminal', sonuc: 'yazildi', sahip: null, neden: null,
  giren: { malzemeId: 70, ad: 'ORN-HM', miktar: null, birim: 'kg' }, nereden: null, cikan: 8, nereye: null,
};
const yer = (o: Partial<AkisYeri>): AkisYeri => ({ tur: 'istasyon', ad: 'ORN İst B', konumId: 21, istasyonId: 4, firmaId: null, rota: false, serbest: null, pasif: null, ...o });
const nereyeOnayi: AkisOnayi = { malzemeId: 70, statuId: 9, istasyonId: 3, kaynakKonumId: 20, serbest: '4.8', fasonIsEmriId: null };
const neredenOnayi: AkisOnayi = { malzemeId: 70, statuId: null, istasyonId: 3, kaynakKonumId: null, serbest: null, fasonIsEmriId: null };
const girdi = { satir, miktar: '2', gerekce: '', kimlik: 'k-1' };

describe('üretim akışı yer hücresi (4248 D6)', () => {
  test('yalnız adımı ve emri olan üretim satırında seçilir; yer metni türü ve rotayı söyler', () => {
    expect(yerSecilir(satir)).toBe(true);
    expect(yerSecilir({ ...satir, asama: 'stok' })).toBe(false);
    expect(yerSecilir({ ...satir, adim: null })).toBe(false);
    expect(yerSecilir({ ...satir, emir: null })).toBe(false);
    expect(yerMetni(yer({ rota: true }))).toBe('İstasyon · ORN İst B (rota)');
    expect(yerMetni(yer({ tur: 'fason', ad: 'ORN Fason' }))).toBe('Dış · ORN Fason');
  });

  test('Nereden: depo ve başka istasyon istenir; kendi istasyonu, akış yeri ve sunucunun pasifi seçilmez', () => {
    expect(neredenPasifi(yer({ tur: 'depo', istasyonId: null }), neredenOnayi)).toBeNull();
    expect(neredenPasifi(yer({}), neredenOnayi)).toBeNull();
    expect(neredenPasifi(yer({ istasyonId: 3 }), neredenOnayi)).toBe('Zaten bu istasyonda');
    expect(neredenPasifi(yer({ tur: 'ara_alan', istasyonId: null }), neredenOnayi)).toBe('Adım buradan kendisi tüketir');
    expect(neredenPasifi(yer({ tur: 'depo', pasif: 'Kalite kararı bekliyor' }), neredenOnayi)).toBe('Kalite kararı bekliyor');
  });

  test('Nereye: çıktı yoksa iç yer, fason adımı yoksa dış yer seçilmez', () => {
    expect(nereyePasifi(yer({}), null)).toBe('Adımın çıktısı yok');
    expect(nereyePasifi(yer({}), nereyeOnayi)).toBeNull();
    expect(nereyePasifi(yer({ tur: 'fason', konumId: null, istasyonId: null, firmaId: 8 }), nereyeOnayi)).toBe('Fason adımı bulunamadı');
    expect(nereyePasifi(yer({ tur: 'fason', konumId: null, istasyonId: null, firmaId: 8 }), { ...nereyeOnayi, fasonIsEmriId: 52 })).toBeNull();
    // Sunucunun pasifi (firmasız fason) fason adımı bulunsa da seçimi kapatır.
    expect(nereyePasifi(yer({ tur: 'fason', konumId: null, istasyonId: null, firmaId: null, pasif: 'Fason firması seçilmedi' }), { ...nereyeOnayi, fasonIsEmriId: 52 }))
      .toBe('Fason firması seçilmedi');
    expect(nereyePasifi(yer({ pasif: 'Kalite kararı bekliyor' }), nereyeOnayi)).toBe('Kalite kararı bekliyor');
  });

  test('ilk miktar: Nereye istasyondaki serbest çıktı, fasonda çıkan adet, Nereden boş', () => {
    expect(ilkMiktar('nereye', yer({}), nereyeOnayi, 8)).toBe('4.8');
    expect(ilkMiktar('nereye', yer({}), { ...nereyeOnayi, serbest: '0' }, 8)).toBe('');
    expect(ilkMiktar('nereye', yer({ tur: 'fason' }), nereyeOnayi, 8)).toBe('8');
    expect(ilkMiktar('nereden', yer({ tur: 'depo' }), neredenOnayi, 8)).toBe('');
  });

  test('Nereye iç: bırakınca teslim gövdesi; rota içinde gerekçe yazılmaz, rota dışında zorunlu ve kırpılır', () => {
    const rota = onayIstegi({ ...girdi, yon: 'nereye', yer: yer({ rota: true }), onay: nereyeOnayi, gerekce: 'ORN not' });
    expect(rota).toEqual({
      yol: '/stok/teslimler/gonder',
      govde: {
        malzemeId: 70, miktar: '2', statuId: 9, kaynak: { konumId: 20 }, hedef: { konumId: 21 }, uretimEmriId: 5, birak: true, not: null,
        kaynakKimligi: 'k-1', akis: { isEmriId: 51, gerekce: null },
      },
    });
    const disi = { ...girdi, yon: 'nereye' as const, yer: yer({ tur: 'ara_alan', istasyonId: null }), onay: nereyeOnayi };
    expect(onayHatalari({ ...disi, gerekce: '  a ' }).gerekce).toBeDefined();
    expect(onayIstegi({ ...disi, gerekce: '  a ' })).toBeNull();
    expect(onayIstegi({ ...disi, gerekce: '  ORN tezgah dolu ' })?.govde.akis).toEqual({ isEmriId: 51, gerekce: 'ORN tezgah dolu' });
    expect(onayIstegi({ ...disi, miktar: '1,25', gerekce: 'ORN not' })?.govde.miktar).toBe('1.25');
  });

  test('Nereden: depodan istek kaynaksız, başka istasyondan kaynakIstasyonId ile; miktar zorunlu', () => {
    expect(onayIstegi({ ...girdi, yon: 'nereden', yer: yer({ tur: 'depo', istasyonId: null }), onay: neredenOnayi })).toEqual({
      yol: '/stok/malzeme-istekleri/ac', govde: { malzemeId: 70, miktar: '2', istasyonId: 3, uretimEmriId: 5, not: null, kaynakKimligi: 'k-1' },
    });
    expect(onayIstegi({ ...girdi, yon: 'nereden', yer: yer({}), onay: neredenOnayi })?.govde.kaynakIstasyonId).toBe(4);
    for (const m of ['', '0', '-1', 'abc', '1.2345']) {
      expect(onayHatalari({ yon: 'nereden', yer: yer({ tur: 'depo' }), onay: neredenOnayi, miktar: m, gerekce: '' }).miktar, m).toBeDefined();
    }
    expect(onayIstegi({ ...girdi, yon: 'nereden', yer: yer({ tur: 'depo', istasyonId: null }), onay: neredenOnayi, miktar: ' 2 ' })?.govde.miktar, 'boşluk kırpılır').toBe('2');
    expect(onayIstegi({ ...girdi, yon: 'nereden', yer: yer({ istasyonId: 3 }), onay: neredenOnayi }), 'kendi istasyonundan istenmez').toBeNull();
  });

  test('Nereye dış: fason gidiş sonraki fason adımına tam adetle; kesirli adet reddedilir; rota gerekçesi istenmez', () => {
    const f = { ...girdi, yon: 'nereye' as const, yer: yer({ tur: 'fason', konumId: null, istasyonId: null, firmaId: 8, rota: true }), onay: { ...nereyeOnayi, fasonIsEmriId: 52 } };
    expect(onayIstegi({ ...f, miktar: '8' })).toEqual({ yol: '/adimli-emirler/5/is-emirleri/52/fason-gidis', govde: { adet: 8 } });
    expect(onayHatalari({ ...f, miktar: '2.5' }).miktar).toBe('Fasona tam adet gönderilir.');
    expect(onayHatalari({ ...f, miktar: '8' }).gerekce).toBeUndefined();
  });

  test('hal ve Geri al: teslim hareketi stok.geri-al ile, açık istek stok.transfer ile; alınmış istek ve hareketsiz teslim geri alınmaz', () => {
    const yetki = { geriAl: true, istekIptal: true };
    expect(islemMetni('nereye', { tur: 'teslim', id: 1, durum: 'alindi', hareketId: 7 })).toBe('Taşındı');
    expect(islemMetni('nereden', { tur: 'istek', id: 2, durum: 'istendi', hareketId: null })).toBe('İstendi');
    expect(geriAlma({ tur: 'teslim', id: 1, durum: 'alindi', hareketId: 7 }, yetki)).toEqual({ tur: 'hareket', id: 7 });
    expect(geriAlma({ tur: 'teslim', id: 1, durum: 'alindi', hareketId: 7 }, { ...yetki, geriAl: false })).toBeNull();
    expect(geriAlma({ tur: 'teslim', id: 1, durum: 'yolda', hareketId: null }, yetki)).toBeNull();
    expect(geriAlma({ tur: 'istek', id: 2, durum: 'istendi', hareketId: null }, yetki)).toEqual({ tur: 'istek', id: 2 });
    expect(geriAlma({ tur: 'istek', id: 2, durum: 'alindi', hareketId: null }, yetki)).toBeNull();
    expect(geriAlma({ tur: 'istek', id: 2, durum: 'istendi', hareketId: null }, { ...yetki, istekIptal: false })).toBeNull();
    expect(geriAlma(null, yetki)).toBeNull();
  });
});
