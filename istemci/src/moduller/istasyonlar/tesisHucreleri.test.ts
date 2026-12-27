import { describe, expect, it } from 'vitest';
import { hucreKapali, hucreOku, hucreYaz, KAPAT, tesisDuzenSutunlari } from './tesisHucreleri.ts';
import { suzgecSayisi, TESIS_SUZGECLERI, tesisAdresi, tesisSatirlari, type TesisSatiri } from './tesisSatirlari.ts';
import type { TesisVerisi } from './tesisVerisi.ts';

const istasyon = (id: number, kod: string, ek: object = {}) => ({
  id, kod, ad: `İstasyon ${kod}`, isMerkeziId: 1, tip: 'talasli', aktif: true, surum: 4, sorumluKisiId: null, sorumluAd: null, kapasiteKaynagi: 'makine', uretimAlani: false, sayimKaynagi: 'terminal', elleGiris: false, ...ek,
});
const makine = (id: number, kod: string, ek: object = {}) => ({
  id, kod, ad: `Makine ${kod}`, tur: null, markaModel: null, seriNo: null, istasyonId: 10, baglantiTuru: null, baglantiAdresi: null, aktif: true, surum: 7, ...ek,
});
const veri = (ek: object = {}) => ({
  merkezler: [{ id: 1, kod: 'A', ad: 'Bir', aciklama: null, aktif: true, surum: 1 }, { id: 2, kod: 'B', ad: 'İki', aciklama: null, aktif: false, surum: 1 }],
  istasyonlar: [istasyon(10, 'T-1'), istasyon(11, 'T-2', { kapasiteKaynagi: 'insan', sorumluKisiId: 6, sorumluAd: 'Deneme Kişi' })],
  makineler: [makine(20, 'M-10'), makine(21, 'M-9'), makine(22, 'M-1', { istasyonId: null }), makine(23, 'M-2', { aktif: false })],
  durumlar: [{ makineId: 20, durum: 'ariza', aciklama: 'Mil', surum: 3 }], ayarlar: [], ekipler: [], istasyonKisileri: [], makineKisileri: [], ekipUyeleri: [],
  kisiler: [{ id: 5, ad: 'Deneme Kişi', aktif: true }, { id: 6, ad: 'Deneme Kişi', aktif: false }, { id: 7, ad: 'Deneme Kişi', aktif: true }, { id: 8, ad: 'Deneme Ayrılan', aktif: false }],
  ...ek,
}) as unknown as TesisVerisi;
const satir = (v: TesisVerisi, k: string): TesisSatiri => tesisSatirlari(v).flatMap((r) => [r, ...r.altlar]).find((r) => r.k === k)!;
const TAM = { istasyon: true, merkez: true, makine: true, makineDurumu: true };

describe('tesis satırları', () => {
  it('makineler doğal sırayla gelir; pasif makine açılan satırda durur, süzgeçlerde sayılmaz', () => {
    const v = veri();
    expect(satir(v, 'ist:10').altlar.map((x) => x.makine.kod)).toEqual(['M-2', 'M-9', 'M-10']);
    const sayi = (d: string) => suzgecSayisi(TESIS_SUZGECLERI.find((s) => s.deger === d)!, tesisSatirlari(v), true);
    expect(['', 'makine', 'ariza', 'girilmemis', 'istasyonsuz', 'pasif-makine', 'pasif-istasyon'].map(sayi)).toEqual([2, 3, 1, 2, 1, 1, 1]);
    expect(suzgecSayisi(TESIS_SUZGECLERI.find((s) => s.deger === 'ariza')!, tesisSatirlari(v), false)).toBeNull();
  });

  it('insan kapasiteli istasyonda makine eksik sayılmaz (1888 b); kişi atamaları okunamadıysa kişi eksik denmez', () => {
    expect(satir(veri(), 'ist:11').eksik).toEqual(['Kişi']);
    expect(satir(veri({ istasyonKisileri: null }), 'ist:11').eksik).toEqual([]);
    expect(satir(veri({ makineler: [] }), 'ist:10').eksik).toEqual(['Sorumlu', 'Makine', 'Kişi']);
  });

  it('adres: verilen süzgeç korunur, değişmeyen adres null döner, bilinmeyen bölüm dokunulmaz', () => {
    const git = (bolum: string | undefined, sorgu: string) => tesisAdresi(bolum, new URLSearchParams(sorgu), veri());
    expect(git('makineler', 'suzgec=ariza')).toBe('/istasyonlar?suzgec=ariza');
    expect(git(undefined, 'suzgec=ariza')).toBeNull();
    expect(git('personel', 'kisi=5')).toBeNull();
    expect(git(undefined, 'istasyon=10&suzgec=ariza')).toBe('/istasyonlar?istasyon=10');
    expect(git(undefined, 'makine=20&suzgec=ariza')).toBe('/istasyonlar?makine=20&suzgec=makine');
    expect(git(undefined, 'istasyon=10&makine=20')).toBe('/istasyonlar?istasyon=10');
  });
});

describe('tesis hücreleri', () => {
  it('aynı adlı kişiler numarayla ayrılır; pasif olan yalnız bir satırda duruyorsa listededir ve yeniden seçilemez', () => {
    const v = veri();
    const kisiler = tesisDuzenSutunlari(v, false).find((s) => s.anahtar === 'sorumlu')!.secenekler!;
    expect(kisiler.map((k) => k.baslik)).toEqual(['Deneme Kişi (5)', 'Deneme Kişi (pasif)', 'Deneme Kişi (7)']);
    expect(hucreYaz(satir(v, 'ist:10'), 'sorumlu', 'kimlik-6', v)).toEqual({ tur: 'hata', ileti: 'Pasif kişi sorumlu seçilemez.' });
    expect(hucreYaz(satir(v, 'ist:10'), 'sorumlu', '5', v)).toMatchObject({ tur: 'hata' });
    expect(hucreYaz(satir(v, 'ist:10'), 'sorumlu', 'kimlik-7', v)).toMatchObject({ tur: 'gonder', govde: { sorumluKisiId: 7, surum: 4 } });
  });

  it('değişmeyen değer null döner; pasife alma önce sorar, onaydan sonra gider', () => {
    const v = veri();
    const r = satir(v, 'ist:10');
    for (const s of tesisDuzenSutunlari(v, false)) expect(hucreYaz(r, s.anahtar, hucreOku(r, s.anahtar), v), s.anahtar).toBeNull();
    expect(hucreYaz(r, 'durum', 'pasif', v)).toEqual({ tur: 'kapat' });
    expect(hucreYaz(r, KAPAT, '', v)).toMatchObject({ yol: '/istasyonlar/10/guncelle', govde: { aktif: false } });
  });

  it('geçersiz değer nedenini söyler: boş kod, uzun ad, pasif iş merkezi, boşaltılan durum, durumsuz not', () => {
    const v = veri();
    const ileti = (k: string, sutun: string, deger: string) => { const s = hucreYaz(satir(v, k), sutun, deger, v); return s?.tur === 'hata' ? s.ileti : s; };
    expect(ileti('ist:10', 'kod', ' ')).toBe('Kod boş olamaz.');
    expect(ileti('ist:10', 'ad', 'a'.repeat(121))).toBe('Ad en çok 120 karakter olabilir.');
    expect(ileti('ist:10', 'merkez', 'kimlik-2')).toBe('Pasif iş merkezine istasyon taşınamaz.');
    expect(ileti('ist:10', 'verim', '0')).toBe('Verim 1 ile 200 arasında bir sayı olmalı.');
    expect(ileti('mak:20', 'calisma', 'girilmemis')).toContain('Girilmiş durum boşaltılamaz');
    expect(ileti('mak:21', 'not', 'x')).toBe('Önce çalışma durumunu girin.');
  });

  it('okunamayan veri ve yetkisiz hücre kapalıdır; pasif makinenin durumu yazılmaz', () => {
    const v = veri({ ayarlar: null, durumlar: null, kisiler: null });
    for (const [k, s] of [['ist:10', 'verim'], ['ist:10', 'sorumlu'], ['mak:20', 'calisma'], ['mak:20', 'not'], ['ist:10', 'not']] as const) expect(hucreKapali(satir(v, k), s, v, TAM), `${k} ${s}`).toBe(true);
    const tam = veri();
    expect(hucreKapali(satir(tam, 'mak:23'), 'calisma', tam, TAM)).toBe(true);
    expect(hucreKapali(satir(tam, 'mak:20'), 'kod', tam, { ...TAM, makine: false })).toBe(true);
    expect(hucreKapali(satir(tam, 'mak:20'), 'calisma', tam, { ...TAM, makine: false })).toBe(false);
  });
});
