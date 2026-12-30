import { describe, expect, it } from 'vitest';
import type { IsKalemi } from '#paylasilan/sozlesme/pano.ts';
import type { AnaSayfaKaynagi, IsSatiri } from '../../rota/ana-sayfa.ts';
import { VARSAYILAN_CAM, camYerlesimi, camiCoz, pencereYeri } from './cam.ts';
import { ERTELEME_MS, ertelemeleriCoz, ertelemeyiUygula } from './erteleme.ts';
import { isSayisi } from './SiradakiIs.tsx';

const SIMDI = Date.parse('2026-03-04T09:00:00Z');
const satir = (anahtar: string, ek: Partial<IsKalemi> = {}): IsSatiri => ({
  kaynak: { anahtar: 'k', tur: 'is', baslik: 'K', simge: 'box', sira: 1, kaynak: () => null } as AnaSayfaKaynagi,
  kalem: { anahtar, baslik: anahtar, ayrinti: null, aciliyet: 'bugun', sonTarih: null, yol: '/x', eylem: 'Aç', neden: null, ...ek },
});
const ertele = (kalan: number, derece = 2, adet = 0) => ({ 'k/a': { bitis: SIMDI + kalan, derece, adet } });

describe('Sonra', () => {
  it('bir saat çeker, süresi dolunca kendiliğinden döner (5699 K4)', () => {
    expect(ertelemeyiUygula([satir('a'), satir('b')], ertele(ERTELEME_MS), SIMDI)).toMatchObject({ gorunen: [{ kalem: { anahtar: 'b' } }], ertelenen: 1, donus: SIMDI + ERTELEME_MS });
    expect(ertelemeyiUygula([satir('a')], ertele(0), SIMDI)).toMatchObject({ ertelenen: 0, donus: null });
  });
  it('acilleşen ya da çoğalan iş beklemez, azalan bekler (5699 K5)', () => {
    const kalan = (s: IsSatiri) => ertelemeyiUygula([s], ertele(1000, 2, 3), SIMDI).gorunen.length;
    expect(kalan(satir('a', { adet: 3, aciliyet: 'gecikmis' }))).toBe(1);
    expect(kalan(satir('a', { adet: 4 }))).toBe(1);
    expect(kalan(satir('a', { adet: 2 }))).toBe(0);
    expect(kalan(satir('a', { adet: 3, aciliyet: 'hafta' }))).toBe(0);
  });
  it('bilgisayarın saati geri alınınca iş uzun süre gizli kalmaz (5699 T6)', () => {
    expect(ertelemeyiUygula([satir('a')], ertele(3 * ERTELEME_MS), SIMDI).gorunen).toHaveLength(1);
  });
  it('bozuk kayıt erteleme sayılmaz', () => {
    for (const ham of [null, '', '{', '[]', '"x"', '{"k/a":null}', '{"k/a":{"bitis":"1"}}']) expect(ertelemeleriCoz(ham)).toEqual({});
  });
});

describe('halkadaki sayı', () => {
  it('adet, yoksa kalan gün; ikisi de yoksa sayı uydurulmaz', () => {
    expect(isSayisi({ adet: 0, sonTarih: null }, SIMDI)).toEqual({ sayi: '0', birim: 'kayıt' });
    expect(isSayisi({ adet: 1200, sonTarih: null }, SIMDI)?.sayi).toBe('999+');
    expect(isSayisi({ sonTarih: '2026-03-01T09:00:00Z' }, SIMDI)).toEqual({ sayi: '3', birim: 'gün geçti' });
    // Tesis gününde aynı gün: UTC'de ertesi gün sayılmaz.
    expect(isSayisi({ sonTarih: '2026-03-04T20:30:00Z' }, SIMDI)?.sayi).toBe('Bugün');
    expect(isSayisi({ sonTarih: '2026-03-04T21:30:00Z' }, SIMDI)).toEqual({ sayi: '1', birim: 'gün kaldı' });
    expect(isSayisi({ sonTarih: null }, SIMDI)).toBeNull();
  });
});

describe('cam', () => {
  const p = (x: number, y: number, ekran: object) => ({ screenX: x, screenY: y, innerWidth: 420, outerWidth: 436, innerHeight: 600, outerHeight: 639, screen: { width: 1920, height: 1080, ...ekran } }) as unknown as Window;
  it('içeriğin yeri kendi ekranına göredir; soldaki ekranda da (5699 K11)', () => {
    expect(pencereYeri(p(100, 50, {}))).toEqual({ x: 108, y: 81, ekranEn: 1920, ekranBoy: 1080 });
    expect(pencereYeri(p(-1500, 50, { availLeft: -1920, availTop: 0 })).x).toBe(428);
    expect(pencereYeri(p(2020, 50, { availLeft: 1920 })).x).toBe(108);
  });
  it('resim ekranı örter, taşanı ortadan kırpılır; pencere sağa kayınca resim sola kayar', () => {
    const yer = { x: 100, y: 50, ekranEn: 1920, ekranBoy: 1080 };
    expect(camYerlesimi({ en: 640, boy: 360 }, yer)).toEqual({ en: 1920, boy: 1080, sol: -100, ust: -50 });
    expect(camYerlesimi({ en: 400, boy: 400 }, yer)).toEqual({ en: 1920, boy: 1920, sol: -100, ust: -470 });
  });
  it('yalnız tarayıcıda küçültülmüş resim kabul edilir; dış adres ve bozuk kayıt düşer', () => {
    const resim = { adres: 'data:image/jpeg;base64,AAAA', en: 4, boy: 3 };
    expect(camiCoz(JSON.stringify({ saydam: 250, resim }))).toEqual({ saydam: 100, resim });
    for (const adres of ['https://ornek.invalid/a.jpg', 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,A"), url("x']) expect(camiCoz(JSON.stringify({ saydam: 10, resim: { ...resim, adres } })).resim).toBeNull();
    for (const ham of [null, '{', 'null', '3']) expect(camiCoz(ham)).toEqual(VARSAYILAN_CAM);
  });
});
