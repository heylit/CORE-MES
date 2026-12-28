import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { AgHatasi, ApiHatasi } from '../../ortak/veri/api.ts';
import { OKUYUCU, json, sunucuKur } from './test-ortak.tsx';
import {
  BOS_TASLAK, SAAT_ORNEGI, duzeltmeAdayi, duzeltmeGovdesi, duzeltmeHatalari, elleEngelleri, emirSecenekBasligi, elleKomutGonder, hatadanSonraKimlik, taslakGovdesi, taslakHatalari, elleZamanCoz, elleZamanMetni, tarihCoz, yazilanEmir, zamanCoz,
  type ElleKomut,
} from './uretim-akisi-giris.ts';

// Sabit an: tarayıcı saat dilimiyle kurulur, karşılaştırma da aynı dilimle.
const SIMDI = new Date(2026, 11, 6, 15, 0, 0, 0);
const yerel = (ay: number, gun: number, saat: number, dk: number, yil = 2026) => new Date(yil, ay, gun, saat, dk).toISOString();

describe('Üretim akışı elle giriş taslağı (4248 E1)', () => {
  it('emir seçici başlığı aynı emrin partilerini parça ve adetle ayırır (4561)', () => {
    expect(emirSecenekBasligi({ no: 'ORN-UE-1/1', parca: 'ORN-Mil', adet: 40 })).toBe('ORN-UE-1/1 · ORN-Mil · 40 adet');
    expect(emirSecenekBasligi({ no: 'ORN-UE-1/2', parca: 'ORN-Mil', adet: 60 })).toBe('ORN-UE-1/2 · ORN-Mil · 60 adet');
    expect(emirSecenekBasligi({ no: 'ORN-UE-2', parca: null, adet: 5 })).toBe('ORN-UE-2 · 5 adet');
  });
  it('yazılan metin emir no ya da başlıkla eşlenir; noktalaması farklı numara eşlenmez (4809)', () => {
    const l = [{ no: 'ORN-UE-1/12', parca: 'ORN-Mil', adet: 40 }, { no: 'ORN-UE-11/2', parca: null, adet: 5 }];
    expect(yazilanEmir(' orn-ue-11/2 ', l)).toBe(l[1]);
    expect(yazilanEmir('ORN-UE-1/12 · ORN-Mil · 40 adet', l)).toBe(l[0]);
    for (const m of ['', 'ORN-UE-1', 'ORN-UE-112', 'ORN-Mil']) expect(yazilanEmir(m, l)).toBeUndefined();
  });
  it('kayıt düzeltme formu kayıtlı zamanı tam tarihle doldurur ve geri aynı ana çözülür (4401 D2)', () => {
    const iso = yerel(10, 30, 7, 5);
    expect(elleZamanMetni(iso)).toBe('30.11.2026 07:05');
    expect(zamanCoz(elleZamanMetni(iso), SIMDI)).toBe(iso);
    expect(elleZamanMetni(null)).toBe('');
  });
  it('saat bugün, gün.ay bu yıl, tam tarih olduğu gibi; okunamayan null', () => {
    expect(zamanCoz('08:30', SIMDI)).toBe(yerel(11, 6, 8, 30));
    expect(zamanCoz('05.12 22:15', SIMDI)).toBe(yerel(11, 5, 22, 15));
    expect(zamanCoz('30.11.2026 7.05', SIMDI)).toBe(yerel(10, 30, 7, 5));
    for (const m of ['', '8', '24:00', '12:60', '31.02 08:00', 'dün 08:00']) expect(zamanCoz(m, SIMDI)).toBeNull();
  });

  it('4275: yalnız tarih gün olarak; boş null; okunamayan undefined', () => {
    expect(tarihCoz('05.12', SIMDI)).toBe('2026-12-05');
    expect(tarihCoz('30.11.2025', SIMDI)).toBe('2025-11-30');
    for (const m of ['31.02', '5', '05.12 08:00', '']) expect(tarihCoz(m, SIMDI)).toBeNull();
    expect(elleZamanCoz('', SIMDI)).toBeNull();
    expect(elleZamanCoz('  ', SIMDI)).toBeNull();
    expect(elleZamanCoz('05.12', SIMDI)).toBe('2026-12-05');
    expect(elleZamanCoz('08:30', SIMDI)).toBe(yerel(11, 6, 8, 30));
    expect(elleZamanCoz('dün', SIMDI)).toBeUndefined();
  });

  it('4275: saatsiz ve yalnız tarihli taslak geçerli; okunamayan, ileri gün ve ileri saat işaretlenir', () => {
    const dolu = { ...BOS_TASLAK, emir: '7', adim: '21', ureten: '3', saglam: '40' };
    expect(taslakHatalari(dolu, SIMDI)).toEqual({});
    expect(taslakGovdesi(dolu, SIMDI)?.govde).toMatchObject({ baslangic: null, bitis: null });
    expect(taslakGovdesi({ ...dolu, bitis: '05.12' }, SIMDI)?.govde).toMatchObject({ baslangic: null, bitis: '2026-12-05' });
    expect(taslakGovdesi({ ...dolu, baslangic: '04.12', bitis: '05.12 10:00' }, SIMDI)?.govde).toMatchObject({ baslangic: '2026-12-04', bitis: yerel(11, 5, 10, 0) });
    expect(taslakHatalari({ ...dolu, bitis: 'dün' }, SIMDI)).toEqual({ bitis: SAAT_ORNEGI });
    expect(taslakHatalari({ ...dolu, bitis: '07.12' }, SIMDI)).toEqual({ bitis: 'Bitiş şu andan ileri olamaz' });
    expect(taslakHatalari({ ...dolu, baslangic: '16:00' }, SIMDI)).toEqual({ baslangic: 'Başlangıç şu andan ileri olamaz' });
    expect(taslakHatalari({ ...dolu, bitis: '06.12' }, SIMDI), 'bugün ileri değil').toEqual({});
  });

  it('eksik hücreler işaretlenir; hurda varsa neden zorunlu; bitiş ileri ya da başlangıçtan önce olamaz', () => {
    expect(taslakHatalari(BOS_TASLAK, SIMDI)).toEqual({
      emir: 'Emir seçin', adim: 'Operasyon seçin', ureten: 'Üreteni seçin', saglam: 'Sağlam ya da hurda girin',
    });
    const dolu = { ...BOS_TASLAK, emir: '7', adim: '21', ureten: '3', baslangic: '08:00', bitis: '10:00', saglam: '40' };
    expect(taslakHatalari(dolu, SIMDI)).toEqual({});
    expect(taslakHatalari({ ...dolu, hurda: '2' }, SIMDI)).toEqual({ neden: 'Hurda nedeni seçin' });
    expect(taslakHatalari({ ...dolu, bitis: '07:00' }, SIMDI)).toEqual({ bitis: 'Bitiş başlangıçtan sonra olmalı' });
    expect(taslakHatalari({ ...dolu, bitis: '16:00' }, SIMDI)).toEqual({ bitis: 'Bitiş şu andan ileri olamaz' });
    expect(taslakHatalari({ ...dolu, saglam: '4,5' }, SIMDI)).toEqual({ saglam: 'Tam sayı yazın' });
  });

  it('hatasız taslak sunucu gövdesine çevrilir; hurdasızda neden gitmez', () => {
    const dolu = { ...BOS_TASLAK, emir: '7', adim: '21', ureten: '3', baslangic: '08:00', bitis: '10:00', saglam: '40', neden: '5' };
    expect(taslakGovdesi(dolu, SIMDI)).toEqual({
      emirId: 7,
      govde: { isEmriId: 21, baslangic: yerel(11, 6, 8, 0), bitis: yerel(11, 6, 10, 0), saglam: 40, hurda: 0, hurdaNedeniId: null, operatorId: 3, makineId: null, not: null },
    });
    expect(taslakGovdesi({ ...dolu, hurda: '2' }, SIMDI)?.govde.hurdaNedeniId).toBe(5);
    expect(taslakGovdesi({ ...dolu, makine: '9' }, SIMDI)?.govde.makineId).toBe(9);
    expect(taslakGovdesi({ ...dolu, ureten: '' }, SIMDI)).toBeNull();
  });
});

describe('Üretim akışı satırda Düzelt (4248 E1b)', () => {
  const satir = (ek: Partial<UretimAkisiSatiri>): UretimAkisiSatiri => ({
    id: 's12', zaman: '2026-12-06T08:00:00.000Z', asama: 'uretim', islem: 'Sağlam sayım', emir: { id: 7, no: 'ORN-UE-7' }, parca: null, adim: null,
    makine: null, istasyon: null, ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: 40, hurda: null, kaynak: 'elle',
    sonuc: 'yazildi', sahip: null, neden: null, giren: null, nereden: null, cikan: null, nereye: null, ...ek,
  });

  it('aday: yazılmış elle sayımı; terminal sayımı yalnız sayım düzeltme yetkisiyle; başka satır ya da kaynak değil', () => {
    expect(duzeltmeAdayi(satir({}), false)).toEqual({ sayimId: 12, tur: 'saglam' });
    expect(duzeltmeAdayi(satir({ islem: 'Hurda', saglam: null, hurda: 2 }), false)).toEqual({ sayimId: 12, tur: 'hurda' });
    expect(duzeltmeAdayi(satir({ kaynak: 'terminal' }), false)).toBeNull();
    expect(duzeltmeAdayi(satir({ kaynak: 'terminal' }), true)).toEqual({ sayimId: 12, tur: 'saglam' });
    for (const ek of [{ kaynak: 'smartes' }, { kaynak: 'gecmis' }, { id: 'k12' }, { islem: 'Sayım düzeltmesi' }, { sonuc: 'reddedildi' }] as const) {
      expect(duzeltmeAdayi(satir(ek as Partial<UretimAkisiSatiri>), true)).toBeNull();
    }
  });

  it('yeni adet tam sayı ve etkin adetten farklı, neden zorunlu; gövde nedeni kırpar', () => {
    expect(duzeltmeHatalari('', '', 40)).toEqual({ adet: 'Tam sayı yazın', aciklama: 'Düzeltme nedenini yazın' });
    expect(duzeltmeHatalari('40', 'ORN', 40)).toEqual({ adet: 'Adet aynı; yeni adedi yazın' });
    expect(duzeltmeHatalari('38', '  ', 40)).toEqual({ aciklama: 'Düzeltme nedenini yazın' });
    expect(duzeltmeGovdesi(12, '38', ' ORN sayım hatası ', 40)).toEqual({ sayimId: 12, adet: 38, hurdaNedeniId: null, neden: 'ORN sayım hatası' });
    expect(duzeltmeGovdesi(12, '40', 'ORN', 40)).toBeNull();
  });
});

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

const HAREKET: ElleKomut = {
  tur: 'hareket', emirId: 41,
  govde: { isEmriId: 5, baslangic: '2026-01-05T08:00:00.000Z', bitis: '2026-01-05T09:00:00.000Z', saglam: 3, hurda: 0, hurdaNedeniId: null, operatorId: 7, makineId: null, not: null },
};
const DUZELTME: ElleKomut = { tur: 'duzeltme', emirId: 41, govde: { sayimId: 12, adet: 2, hurdaNedeniId: null, neden: 'ORN- yanlis sayim' } };

describe('4269 elle giriş ve düzeltme istek kimliği', () => {
  it('iki komut da istek kimliği başlığıyla gider (uç tekrar korumalı, kimliksiz istek reddedilir)', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'POST /adimli-emirler/41/elle-hareket': () => json(201, { hareketId: 1, uyari: null }),
      'POST /adimli-emirler/41/elle-duzeltme': () => json(201, { hareketId: 2, uyari: null }),
    });
    await elleKomutGonder(HAREKET, 'a1b2c3d4-0000-4000-8000-000000000001');
    await elleKomutGonder(DUZELTME, 'a1b2c3d4-0000-4000-8000-000000000002');
    expect(istekler.map((i) => [i.yol, i.kimlik])).toEqual([
      ['/adimli-emirler/41/elle-hareket', 'a1b2c3d4-0000-4000-8000-000000000001'],
      ['/adimli-emirler/41/elle-duzeltme', 'a1b2c3d4-0000-4000-8000-000000000002'],
    ]);
    expect(istekler[0]!.govde).toEqual(HAREKET.govde);
  });

  it('ağ hatasından sonra aynı taslak aynı kimlikle yeniden gider; sunucu tek hareket yazar', async () => {
    vi.useFakeTimers();
    const yazilan = new Map<string, number>();
    let kopuk = 1;
    vi.stubGlobal('fetch', vi.fn(async (_adres: string, secenek?: RequestInit) => {
      const kimlik = (secenek?.headers as Record<string, string>)['istek-kimligi'] ?? '';
      if (kopuk > 0) { kopuk -= 1; throw new TypeError('Failed to fetch'); }
      if (!yazilan.has(kimlik)) yazilan.set(kimlik, yazilan.size + 1);
      return json(201, { hareketId: yazilan.get(kimlik), uyari: null });
    }));
    const kimlik = 'a1b2c3d4-0000-4000-8000-000000000003';
    const ilk = elleKomutGonder(HAREKET, kimlik);
    await vi.runAllTimersAsync();
    expect((await ilk).hareketId).toBe(1);
    // Kullanıcı yanıtı göremeden Kaydet'e yeniden basar: taslağın kimliği aynıdır.
    expect((await elleKomutGonder(HAREKET, kimlik)).hareketId).toBe(1);
    expect(yazilan.size).toBe(1);
  });

  it('sonucu bilinmeyen hatada kimlik korunur, kesin redde yenilenir', () => {
    const k = 'a1b2c3d4-0000-4000-8000-000000000004';
    expect(hatadanSonraKimlik(new AgHatasi(new Error('x')), k)).toBe(k);
    expect(hatadanSonraKimlik(new ApiHatasi(503, { kod: 'SUNUCU', mesaj: 'x' }), k)).toBe(k);
    const yeni = hatadanSonraKimlik(new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'x' }), k);
    expect(yeni).not.toBe(k);
    expect(yeni).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('4275 elle engel listesi', () => {
  const hata = (durum: number, ayrinti: unknown) => new ApiHatasi(durum, { kod: 'CAKISMA', mesaj: 'ORN', ayrinti });
  it('yalnız 409 ayrıntısındaki tanınan kodlu liste okunur; boş, tanınmayan kod, başka durum ve ağ hatası liste değildir', () => {
    const liste = [{ kod: 'makine-dolu', metin: 'ORN-CNC girilen aralıkta' }, { kod: 'ilk-parca', metin: 'ORN karar bekliyor' }];
    expect(elleEngelleri(hata(409, { elleEngelleri: liste }))).toEqual(liste);
    expect(elleEngelleri(hata(409, { elleEngelleri: [] }))).toBeNull();
    expect(elleEngelleri(hata(409, { elleEngelleri: [{ kod: 'xyz', metin: 'ORN' }] }))).toBeNull();
    expect(elleEngelleri(hata(409, { elleEngelleri: [{ kod: 'makine-dolu' }] }))).toBeNull();
    expect(elleEngelleri(hata(403, { elleEngelleri: liste }))).toBeNull();
    expect(elleEngelleri(hata(409, { kuralGecisi: liste }))).toBeNull();
    expect(elleEngelleri(new AgHatasi('ORN'))).toBeNull();
  });
});
