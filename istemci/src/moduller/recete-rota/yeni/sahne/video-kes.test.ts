import { describe, expect, it } from 'vitest';
import {
  AZAMI_VIDEO_ISARETI, anYazi, basYaz, bosKesim, degistiMi, gorunenIsaretler, kayitBoyutu, kesimeSigdir, kesimHatasi, sonYaz, videoIsaretiEkle, videoIsaretiSil,
  type KesDurumu,
} from './video-kes.ts';
import type { Isaret } from './resim.ts';

const ok: Isaret = { tur: 'ok', bas: { x: 0, y: 0 }, son: { x: 50, y: 0 } };
const tamam = (r: KesDurumu | { hata: string }): KesDurumu => { if ('hata' in r) throw new Error(r.hata); return r; };

describe('talimat videosu kesme ve işaretleme (3846 dilim 3)', () => {
  it('başlangıç ve bitiş video içinde kalır, aralık en az 1 sn olur', () => {
    const d = bosKesim(24.04);
    expect(d).toEqual({ bas: 0, son: 24, isaretler: [] });
    expect(tamam(basYaz(d, 6)).bas).toBe(6);
    expect(basYaz({ ...d, son: 6.5 }, 6)).toEqual({ hata: 'Başlangıç bitişten en az 1 sn önce olmalı.' });
    expect(tamam(sonYaz(d, 99, 24)).son).toBe(24);
    expect(sonYaz({ ...d, bas: 10 }, 10.5, 24)).toEqual({ hata: 'Bitiş başlangıçtan en az 1 sn sonra olmalı.' });
    expect(tamam(basYaz(d, -3)).bas).toBe(0);
  });

  it('kopya talimat video sınırını geçemez; değişmemiş kesim bilinir', () => {
    expect(kesimHatasi({ bas: 0, son: 200, isaretler: [] }, 180)).toBe('Kesilen bölüm 3:20; talimat videosu en çok 3:00 olur. Başlangıç ya da bitişi yaklaştırın.');
    expect(kesimHatasi({ bas: 20, son: 200, isaretler: [] }, 180)).toBeNull();
    expect(degistiMi(bosKesim(24), 24)).toBe(false);
    expect(degistiMi({ ...bosKesim(24), bas: 1 }, 24)).toBe(true);
    expect(anYazi(74.9)).toBe('1:14');
  });

  it('işaret bölüm içinde, o andan 3 sn (bölüm sonunu geçmeden) görünür; boş yazı ve sınır üstü eklenmez', () => {
    const d = { bas: 2, son: 10, isaretler: [] };
    const r = tamam(videoIsaretiEkle(d, ok, 8.5));
    expect(r.isaretler).toEqual([{ isaret: ok, an: 8.5, sure: 1.5 }]);
    expect(gorunenIsaretler(r.isaretler, 9)).toEqual([ok]);
    expect(gorunenIsaretler(r.isaretler, 10)).toEqual([]);
    expect(videoIsaretiEkle(d, ok, 1)).toEqual({ hata: 'İşaret kesilen bölümün içinde olmalı; oynatıcıyı bölümün içine getirin.' });
    expect(videoIsaretiEkle(d, { tur: 'yazi', yer: { x: 0, y: 0 }, metin: ' ' }, 3)).toEqual({ hata: 'Yazı boş olamaz; önce kutuya yazın.' });
    const dolu = { ...d, isaretler: Array.from({ length: AZAMI_VIDEO_ISARETI }, () => ({ isaret: ok, an: 3, sure: 3 })) };
    expect(videoIsaretiEkle(dolu, ok, 3)).toEqual({ hata: `Bir videoda en çok ${String(AZAMI_VIDEO_ISARETI)} işaret olur.` });
    expect(videoIsaretiSil(r, 0).isaretler).toEqual([]);
  });

  it('kesim daralınca bölüm dışındaki işaret düşer, kalanın süresi bölüme sığar', () => {
    const d: KesDurumu = { bas: 5, son: 7, isaretler: [{ isaret: ok, an: 2, sure: 3 }, { isaret: ok, an: 6, sure: 3 }] };
    expect(kesimeSigdir(d).isaretler).toEqual([{ isaret: ok, an: 6, sure: 1 }]);
  });

  it('kayıt boyutu uzun kenarda 1280 pikseli geçmez ve çifttir', () => {
    expect(kayitBoyutu(1920, 1080)).toEqual({ en: 1280, boy: 720 });
    expect(kayitBoyutu(641, 361)).toEqual({ en: 642, boy: 362 });
  });
});
