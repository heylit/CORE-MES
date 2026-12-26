import { describe, expect, it } from 'vitest';
import { SAYFALAR } from '#paylasilan/sayfalar.ts';
import type { IkinciMenu } from './ikinci-menu.ts';
import { ara, aramaDizini, sadelestir } from './arama-dizini.ts';

const MENU: IkinciMenu = {
  kok: '/stok',
  baslik: 'Stok Merkezi',
  simge: 'box',
  gruplar: [
    { maddeler: [
      { anahtar: 'is', baslik: 'İş kutusu', yol: '/stok', simge: 'dash', islem: 'ornek.oku' },
      { anahtar: 'cek', baslik: 'Çek ve senet', yol: '/stok/cek', simge: 'layers', islem: 'ornek.oku' },
    ] },
    { baslik: 'Sistem', maddeler: [{ anahtar: 'ayar', baslik: 'Ayarlar', yol: '/stok/ayar', simge: 'gear', islem: 'ornek.yonet' }] },
  ],
};
const STOK = SAYFALAR.filter((s) => s.yol === '/stok' || s.yol === '/recete-rota');
const yollar = (sonuc: { yol: string }[]) => sonuc.map((s) => s.yol);

describe('aramaDizini', () => {
  it('görülen sayfalar ve yetkisi yeten maddeler dizine girer; kök maddesi sayfanın kendisidir, adı sayfaya yazılır', () => {
    const dizin = aramaDizini(STOK, [MENU], ['ornek.oku']);
    expect(yollar(dizin).sort()).toEqual(['/recete-rota', '/stok', '/stok/cek']);
    expect(dizin.find((d) => d.yol === '/stok/cek')).toMatchObject({ ust: 'Stok Merkezi', grup: null, baslik: 'Çek ve senet' });
    expect(dizin.find((d) => d.yol === '/stok')).toMatchObject({ baslik: 'Stok Merkezi', kokAdi: 'İş kutusu' });
  });

  it('reddedilen: işlemi olmayan madde ve kişinin görmediği sayfanın maddeleri dizine girmez', () => {
    expect(yollar(aramaDizini(STOK, [MENU], ['ornek.oku']))).not.toContain('/stok/ayar');
    const rotasiz = SAYFALAR.filter((s) => s.yol === '/recete-rota');
    expect(yollar(aramaDizini(rotasiz, [MENU], ['ornek.oku', 'ornek.yonet']))).toEqual(['/recete-rota']);
  });

  it('4246: sekmeli maddenin sekmeleri adıyla dizine girer ve sekmenin yolunu açar; maddenin işlemi yoksa sekmeleri de girmez', () => {
    const sekmeli: IkinciMenu = { ...MENU, gruplar: [{ maddeler: [
      { anahtar: 'is', baslik: 'İş kutusu', yol: '/stok', simge: 'dash', islem: 'ornek.oku' },
      { anahtar: 'mal', baslik: 'Maliyet', yol: '/stok/mal', simge: 'lira', islem: 'ornek.yonet', bolumler: [
        { anahtar: 'mal-liste', baslik: 'Maliyetler', yol: '/stok/mal', simge: 'lira' },
        { anahtar: 'gider', baslik: 'Genel gider', yol: '/stok/mal?bolum=gider', simge: 'layers' },
      ] },
    ] }] };
    const dizin = aramaDizini(STOK, [sekmeli], ['ornek.oku', 'ornek.yonet']);
    expect(ara(dizin, 'genel gider')[0]).toMatchObject({ baslik: 'Genel gider', ust: 'Stok Merkezi', grup: 'Maliyet', yol: '/stok/mal?bolum=gider' });
    expect(new Set(dizin.map((d) => d.anahtar)).size).toBe(dizin.length);
    expect(yollar(aramaDizini(STOK, [sekmeli], ['ornek.oku']))).not.toContain('/stok/mal?bolum=gider');
  });

  it('5121: bölümün kendi işlemi varsa o bölüm yalnız o işlemi taşıyana çıkar, maddesi ve öteki bölümleri kalır', () => {
    const sekmeli: IkinciMenu = { ...MENU, gruplar: [{ maddeler: [
      { anahtar: 'sip', baslik: 'Siparişler', yol: '/stok/sip', simge: 'list', islem: 'ornek.oku', bolumler: [
        { anahtar: 'liste', baslik: 'Sipariş listesi', yol: '/stok/sip', simge: 'list' },
        { anahtar: 'para', baslik: 'Sipariş maliyeti', yol: '/stok/sip?bakis=maliyet', simge: 'lira', islem: 'ornek.yonet' },
      ] },
    ] }] };
    const adlar = (islemler: string[]): string[] => aramaDizini(STOK, [sekmeli], islemler).filter((d) => d.yol.startsWith('/stok/sip')).map((d) => d.baslik);
    expect(adlar(['ornek.oku', 'ornek.yonet'])).toEqual(['Siparişler', 'Sipariş listesi', 'Sipariş maliyeti']);
    expect(adlar(['ornek.oku'])).toEqual(['Siparişler', 'Sipariş listesi']);
  });

  it('reddedilen: menüde gizli (bekletilen) sayfa dizinde yoktur', () => {
    const gizli = STOK.map((s) => (s.yol === '/recete-rota' ? { ...s, menudeGizli: true as const } : s));
    expect(yollar(aramaDizini(gizli, [], []))).toEqual(['/stok']);
  });
});

describe('ara', () => {
  const dizin = aramaDizini(STOK, [MENU], ['ornek.oku', 'ornek.yonet']);

  it('Türkçe harf ve büyük-küçük farkı yok sayılır', () => {
    expect(sadelestir('  Çek  ve ŞENET ')).toBe('cek ve senet');
    expect(sadelestir('İŞ')).toBe('is');
    expect(yollar(ara(dizin, 'cek'))).toEqual(['/stok/cek']);
    expect(yollar(ara(dizin, 'IS KUTU'))).toEqual(['/stok']);
  });

  it('her sözcük ad ya da sayfa adında geçmeli; sayfa adıyla maddeleri de bulunur, sayfanın kendisi önce gelir', () => {
    expect(yollar(ara(dizin, 'stok'))).toEqual(['/stok', '/stok/cek', '/stok/ayar']);
    expect(yollar(ara(dizin, 'stok ayar'))).toEqual(['/stok/ayar']);
  });

  it('ikinci menüdeki grup ve ana menü grubu adıyla da bulunur; adıyla eşleşenler önde', () => {
    expect(yollar(ara(dizin, 'sistem'))).toEqual(['/stok/ayar']);
    const rota = STOK.find((s) => s.yol === '/recete-rota')!;
    expect(yollar(ara(dizin, rota.grup))).toContain('/recete-rota');
    const ayarDahil = aramaDizini(STOK, [{ ...MENU, gruplar: [...MENU.gruplar, { baslik: 'Stok raporu', maddeler: [
      { anahtar: 'rapor', baslik: 'Hareket listesi', yol: '/stok/rapor', simge: 'list', islem: 'ornek.oku' },
    ] }] }], ['ornek.oku', 'ornek.yonet']);
    expect(yollar(ara(ayarDahil, 'rapor'))).toEqual(['/stok/rapor']);
  });

  it('reddedilen: boş sorgu ve eşleşmeyen sözcük sonuç vermez', () => {
    expect(ara(dizin, '   ')).toEqual([]);
    expect(ara(dizin, 'cek fatura')).toEqual([]);
  });
});
