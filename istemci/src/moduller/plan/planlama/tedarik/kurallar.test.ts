import { describe, expect, it } from 'vitest';
import type { AlimPlaniSatiri } from '../malzeme/kurallar.ts';
import { malzemeListesi, type MalzemeListeSatiri } from '../malzeme/liste.ts';
import type { MalzemeDurumu } from '../malzeme/plan-kancasi.ts';
import type { FasonGunu } from '../satis/nedenler.ts';
import { calismaKur } from '../satis/test-veri.ts';
import { talepTaslagi } from './MalzemeVeFason.tsx';
import { malzemeNedeni } from './Panel.tsx';
import { acilisListesi, fasonHali, fasonKararlari, fasoncuGunleri, listeOku, sonGelisGunu, tedarikKayitlari, type TedarikKaydi } from './kurallar.ts';

// Uydurma veri. Plan 2026-10-19 Pazartesi 00:00'da başlar, şimdi 7; saatler o andan sayılır.
const { D } = calismaKur([]);
const SIMDI = 7;
const alim = (ek: Partial<AlimPlaniSatiri>): AlimPlaniSatiri => ({
  tur: 'sa', alimNo: null, src: null, tm: 'siparis-yok', kod: '11', miktar: 10, tedarikci: null, no: null, verildi: null, ref: null, isler: ['1'], gerekli: 80, enGec: 90, soz: null, etkin: null, siparisGun: 50, tb: true, durum: 'verilmeli', ...ek,
});
const gelen = (ek: Partial<AlimPlaniSatiri>): AlimPlaniSatiri => alim({ src: 0, alimNo: 0, tm: 'termin', tb: false, siparisGun: null, soz: 60, etkin: 60, durum: 'karsiliyor', ...ek });
const durum = (liste: MalzemeListeSatiri[]): MalzemeDurumu => ({ liste, kod: (no: string) => `HM-${no}`, ad: () => 'ORNEK', birim: () => 'kg', stok: () => 0 } as unknown as MalzemeDurumu);
const kayit = (l: AlimPlaniSatiri[], talep = 0): TedarikKaydi => tedarikKayitlari({ D, bugun: '2026-10-19', d: durum(malzemeListesi(l, [], SIMDI)), talepler: new Map([['11', talep]]), fason: [], emirNo: (j) => j, yer: (m) => m })[0]!;
const fason = (ek: { gun?: string | null; gitti?: boolean; T?: number | null; yakin?: boolean; ger?: number; enGec?: number | null; S?: number; C?: number; m?: string; kapasite?: number | null } = {}): FasonGunu => ({
  gun: ek.gun ?? null, gitti: ek.gitti ?? false, siparisten: false,
  f: { id: '1.a2', adet: 10, T: ek.T ?? null, yakin: ek.yakin ?? false, ger: ek.ger ?? 80, enGec: ek.enGec ?? null, r: { id: '1.a2', job: '1', m: ek.m ?? '@F1', S: ek.S ?? 20, C: ek.C ?? 80 }, f: { id: 'F1', ad: 'ORNEK Fason', ...(ek.kapasite === undefined ? {} : { kapasite: ek.kapasite }) } },
}) as unknown as FasonGunu;

describe('malzeme satırı', () => {
  it('durum, ton ve düğme: günü geçen ve süresi bilinmeyen eksik acildir, günü gelmemiş uyarıdır', () => {
    for (const [l, durumu, ton] of [[alim({ siparisGun: 5 }), 'Satın alma günü geçti', 'hata'], [alim({ siparisGun: null }), 'Eksik', 'hata'], [alim({ siparisGun: 50 }), 'Satın alınmalı', 'uyari']] as const) {
      expect(kayit([l])).toMatchObject({ durum: durumu, ton, eylem: 'talep', yapilacak: true, yolda: false, ayrinti: '10 kg alınmalı' });
    }
    expect(kayit([alim({ kod: 'KODSUZ' })]).eylem).toBeNull();
  });
  it('açık talep eksikten düşülür: tamamı karşılanırsa yapılacak iş kalmaz, bir kısmıysa kalan yazar', () => {
    expect(kayit([alim({})], 10)).toMatchObject({ durum: 'Talep açıldı', eylem: null, yapilacak: false, yolda: true });
    expect(kayit([alim({})], 4)).toMatchObject({ ayrinti: '6 kg alınmalı, 4 kg için talep açık', eylem: 'talep', yapilacak: true });
  });
  it('yolda olan: işi geciktirecekse acil, günü yoksa uyarı, yetişiyorsa yapılacak iş değildir', () => {
    expect(kayit([gelen({ durum: 'geciktirir', etkin: 200 })])).toMatchObject({ durum: 'Geç geliyor', ton: 'hata', yapilacak: true, yolda: true });
    expect(kayit([gelen({ tb: true, etkin: null })])).toMatchObject({ durum: 'Geliş günü yok', ton: 'uyari', yapilacak: true });
    expect(kayit([gelen({})])).toMatchObject({ durum: 'Geliyor 21.10 Çar', ton: 'tamam', yapilacak: false });
  });
  it('gereken gün stoğun yetmediği ilk işindir; cümle o işi anar', () => {
    const m = [alim({ isler: ['geç'], gerekli: 120 }), alim({ isler: ['ilk'], gerekli: 80, siparisGun: 30 }), gelen({ isler: ['yolda'], gerekli: 10 })];
    const x = kayit(m); expect(x.gerekli).toBe(80);
    expect(malzemeNedeni({ D, emirNo: (j) => j }, x.m!)).toBe('ilk 22.10 Per başlıyor, stok yetmiyor. Siparişi geciktirmemek için en geç 20.10 Sal satın alınmalı.');
  });
});

it('talep taslağı: açık talep düşülür, gün stoğun yetmediği ilk işindir, geçmiş gün bugüne çekilir', () => {
  const taslak = (l: AlimPlaniSatiri[], talep = 0, simdi = SIMDI) => {
    const d = { ...durum(malzemeListesi(l, [], simdi)), taban: Date.parse('2026-10-19T00:00:00Z') }; const talepler = new Map([['11', talep]]);
    const k = tedarikKayitlari({ D, bugun: '2026-10-19', d, talepler, fason: [], emirNo: (j) => j, yer: (m) => m });
    return talepTaslagi({ d, simdi, talepler, emirNo: (j: string) => j } as never, k).map((x) => [x.miktar, x.gerekenTarih]);
  };
  expect([taslak([alim({})]), taslak([alim({})], 4), taslak([alim({})], 10)]).toEqual([[[10, '2026-10-22']], [[6, '2026-10-22']], []]);
  expect(taslak([alim({ gerekli: 5 })], 0, 55)).toEqual([[10, '2026-10-21']]);
  expect(taslak([alim({ gerekli: 120 }), alim({ gerekli: 80 }), gelen({ gerekli: 10, soz: 5, etkin: 5 })])).toEqual([[20, '2026-10-22']]);
});

describe('fason satırı', () => {
  it('geliş günü yoksa ya da geçtiyse yapılacak iştir; parça fasondaysa acildir', () => {
    expect(fasonHali(D, fason(), '2026-10-19')).toEqual({ ton: 'uyari', durum: 'Geliş günü yok' });
    expect(fasonHali(D, fason({ gitti: true }), '2026-10-19').ton).toBe('hata');
    expect(fasonHali(D, fason({ yakin: true }), '2026-10-19').ton).toBe('hata');
    expect(fasonHali(D, fason({ gun: '2026-10-18', T: -8 }), '2026-10-19')).toEqual({ ton: 'hata', durum: 'Geliş günü geçti' });
    // Bugün gelecek parça geçmiş sayılmaz.
    expect(fasonHali(D, fason({ gun: '2026-10-19', T: 16 }), '2026-10-19').durum).not.toBe('Geliş günü geçti');
  });
  it('gelmesi gereken gün, saat 16:00 gelişinin yetiştiği son gündür', () => {
    // 88 = 22.10 Perşembe 16:00; bir saat erken gerekiyorsa çarşamba.
    expect([sonGelisGunu(88), sonGelisGunu(87), sonGelisGunu(null)]).toEqual([72, 48, null]);
  });
  it('14 gün: parça gidişle geliş arasındaki günlerde sayılır; sınır aşımı ve günü geçmiş parça', () => {
    const gunler = [0, 24, 48, 72, 96]; const oku = (l: FasonGunu[]) => fasoncuGunleri(D, l, gunler, '2026-10-19', (m) => m)[0]!;
    const s = oku([fason({ S: 30, C: 80 }), fason({ S: 50, C: 80, kapasite: 1 })]);
    expect(gunler.map((g) => s.gunler.get(g)?.isler.length ?? 0)).toEqual([0, 1, 2, 1 + 1, 0]);
    expect(s.sinir).toBeNull();
    // Sınırı girilmemiş fasoncunun sınırı sıfır değildir.
    expect(oku([fason({ S: 30, C: 80, kapasite: null })]).sinir).toBeNull();
    const k = oku([fason({ S: 30, C: 80, kapasite: 1 }), fason({ S: 50, C: 80 })]);
    expect([k.sinir, k.gunler.get(24)?.sinirAsildi, k.gunler.get(48)?.sinirAsildi]).toEqual([1, false, true]);
    // Günü geçmiş ama dönmemiş parça bugün de oradadır, sonraki günlerde sayılmaz.
    const g = oku([fason({ S: -50, C: -8, gun: '2026-10-18', T: -8 })]);
    expect([...g.gunler.keys()]).toEqual([0]);
  });
  it('müdür kararı: kabul dışarı, ret içeride; karar yoksa boş liste', () => {
    expect(fasonKararlari({ ...D, fasonKarar: { a: { karar: 'kabul', kim: 'ORNEK' }, b: { karar: 'ret' } } } as never)).toEqual([{ id: 'a', disarida: true, kim: 'ORNEK' }, { id: 'b', disarida: false, kim: '' }]);
    expect(fasonKararlari(D)).toEqual([]);
  });
});

it('süzgeç adresten okunur, tanınmayan ad yok sayılır; yapılacak iş yoksa Hepsi açılır', () => {
  expect([listeOku('yolda'), listeOku('yok'), listeOku(null)]).toEqual(['yolda', null, null]);
  expect([acilisListesi([kayit([alim({})])]), acilisListesi([kayit([gelen({})])]), acilisListesi([])]).toEqual(['yapilacak', 'hepsi', 'hepsi']);
});
