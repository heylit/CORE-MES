import { describe, expect, it } from 'vitest';
import { kuralBaglami } from '../kurallar/index.ts';
import { ORNEK_AYAR, ornekKayit } from '../ornek-veri.ts';
import type { KartKaydi, KatalogKarti } from '../tipler.ts';
import { ortamKur } from '../veri.ts';
import { malzemeYetkisi } from '../yetki.ts';
import {
  dogrusalAgirlik, erpKodu, formMetni, grupSayilari, grupYolu, kaliteMetni, kategoriAdi, KATEGORISIZ, musteriKodu, resimNo, resimRevizyonu, tabloSirasi, yerlilikMetni,
} from './kategori.ts';

const kart = (kimlik: string, kayit: Record<string, unknown>, t = 0): KatalogKarti =>
  ({ kimlik, no: 1, surum: 1, kayit: { ...kayit, updatedAt: t } as unknown as KartKaydi });
const hm = (k: string, fam: string, t = 0) => kart(k, { ...ornekKayit(k, `ORN-${k}`, 'ORN'), fam }, t);
const sf = (k: string, kat: string | null) => kart(k, { ...ornekKayit(k, `ORN-${k}`, 'ORN', 'sarf'), g: kat ? { kat } : {} });
const ym = (k: string, tip: string) => kart(k, { ...ornekKayit(k, `ORN-${k}`, 'ORN', 'yarimamul'), g: { tip } });

const ortam = ortamKur(ORNEK_AYAR);
const b = kuralBaglami({ ortam, kartlar: [], kisi: { id: 1, ad: 'Deneme' }, birim: 'met', yetki: malzemeYetkisi(() => true, ortam) });

describe('3275 katalog kategorisi', () => {
  it('hammaddede aile, sarfta kategori, yarı mamulde parça tipi; tanımsızda yok', () => {
    expect(kategoriAdi(hm('a', 'metal').kayit, b)).toBe('Metal');
    expect(kategoriAdi(sf('b', 'takim').kayit, b)).toBe('Kesici takım');
    expect(kategoriAdi(ym('c', 'Montaj grubu').kayit, b)).toBe('Montaj grubu');
    expect(kategoriAdi(sf('d', null).kayit, b)).toBeNull();
  });

  it('grup yolu gruplamaya göre; kategorisiz kart kendi başlığına düşer', () => {
    expect(grupYolu(hm('a', 'metal').kayit, b, 'tur-kategori')).toEqual(['hammadde', 'Metal']);
    expect(grupYolu(sf('d', null).kayit, b, 'tur-kategori')).toEqual(['sarf', KATEGORISIZ]);
    expect(grupYolu(hm('a', 'metal').kayit, b, 'tur')).toEqual(['hammadde']);
    expect(grupYolu(hm('a', 'metal').kayit, b, 'yok')).toEqual([]);
  });

  it('sıra: tür tanım sırası, kategori adı, kategorisiz sonda; grup içinde gelen sıra korunur', () => {
    const l = [sf('s1', null), sf('s2', 'takim'), hm('h1', 'plastik'), hm('h2', 'metal'), ym('y1', 'Montaj grubu'), hm('h3', 'metal')];
    expect(tabloSirasi(l, b, 'tur-kategori', null).map((k) => k.kimlik)).toEqual(['h2', 'h3', 'h1', 'y1', 's2', 's1']);
    expect(tabloSirasi(l, b, 'yok', null).map((k) => k.kimlik)).toEqual(['s1', 's2', 'h1', 'h2', 'y1', 'h3']);
  });

  it('sütun sıralaması grubu bozmaz', () => {
    const l = [hm('h1', 'metal', 1), sf('s1', 'takim'), hm('h2', 'metal', 5)];
    expect(tabloSirasi(l, b, 'tur', { alan: 'guncelleme', yon: 'azalan' }).map((k) => k.kimlik)).toEqual(['h2', 'h1', 's1']);
    expect(tabloSirasi(l, b, 'tur', { alan: 'guncelleme', yon: 'artan' }).map((k) => k.kimlik)).toEqual(['h1', 'h2', 's1']);
  });

  it('grup sayısı süzülmüş listenin tamamıdır', () => {
    const say = grupSayilari([hm('h1', 'metal'), hm('h2', 'plastik'), sf('s1', 'takim')], b, 'tur-kategori');
    expect([say(['hammadde']), say(['hammadde', 'Metal']), say(['sarf']), say(['mamul'])]).toEqual([2, 1, 1, 0]);
  });

  it('kalite ve form yalnız hammaddede; ölçü genel türde de yazılır', () => {
    expect(kaliteMetni(hm('a', 'metal').kayit, b)?.kalite).toBeTruthy();
    expect(formMetni(hm('a', 'metal').kayit, b)?.form).toBe('Yuvarlak çubuk');
    expect(kaliteMetni(sf('b', 'takim').kayit, b)).toBeNull();
  });
});

// 4350: tek satırlı katalogun ayrı sütunları ve sıraları.
describe('4350 katalog sütun değerleri', () => {
  const ymR = (k: string, g: Record<string, unknown>, erp?: string) => {
    const x = ornekKayit(k, `ORN-${k}`, 'ORN', 'yarimamul');
    return kart(k, { ...x, g: { tip: 'Montaj grubu', ...g }, com: { ...(x['com'] as object), ...(erp === undefined ? {} : { eskiKod: erp }) } });
  };

  it('teknik resim, revizyon, müşteri ve ERP kodu kart alanlarından; boş ya da boşluk değer yok', () => {
    const y = ymR('y1', { resim: ' ORN-TR-1 ', rev: 'B', musteri: 'ORN-MPN-1' }, 'ORN-ERP-1').kayit;
    expect([resimNo(y), resimRevizyonu(y), musteriKodu(y), erpKodu(y)]).toEqual(['ORN-TR-1', 'B', 'ORN-MPN-1', 'ORN-ERP-1']);
    const bos = ymR('y2', { resim: '  ', rev: '' }, ' ').kayit;
    expect([resimNo(bos), resimRevizyonu(bos), musteriKodu(bos), erpKodu(bos)]).toEqual([null, null, null, null]);
    expect(resimNo(hm('a', 'metal').kayit)).toBeNull();
    expect(resimRevizyonu(ymR('y3', { rev: 0 }).kayit)).toBe('0');
  });

  it('yerlilik "%80" yazılır, sıfır "%0"dır; sütun sayıyla sıralanır, yazılmamış artan sırada sondadır', () => {
    const l = [ymR('bos', {}), ymR('yuz', { yerlilik: 100 }), ymR('sifir', { yerlilik: 0 }), ymR('kesir', { yerlilik: 9.5 }), ymR('seksen', { yerlilik: 80 })];
    expect(l.map((k) => yerlilikMetni(k.kayit))).toEqual([null, '%100', '%0', '%9,5', '%80']);
    expect(tabloSirasi(l, b, 'yok', { alan: 'yerlilik', yon: 'artan' }).map((k) => k.kimlik)).toEqual(['sifir', 'kesir', 'seksen', 'yuz', 'bos']);
  });

  it('kalite ile sınıf, form ile ölçü ayrı değerlerdir; çubukta metre ağırlığı, sarfta boş', () => {
    const x = hm('a', 'metal').kayit;
    expect(kaliteMetni(x, b)?.sinif).toBeTruthy();
    expect(formMetni(x, b)?.olcu).toBeTruthy();
    expect(dogrusalAgirlik(x, b)).toMatch(/kg\/m$/);
    expect(dogrusalAgirlik(sf('s', 'takim').kayit, b)).toBe('');
  });

  it('yeni sütunlar sıralanır; değeri olmayan kart artan sırada sonda', () => {
    const l = [ymR('y1', { resim: 'ORN-TR-2' }), ymR('y2', {}), ymR('y3', { resim: 'ORN-TR-1' })];
    expect(tabloSirasi(l, b, 'yok', { alan: 'resim', yon: 'artan' }).map((k) => k.kimlik)).toEqual(['y3', 'y1', 'y2']);
    expect(tabloSirasi(l, b, 'yok', { alan: 'resim', yon: 'azalan' }).map((k) => k.kimlik)).toEqual(['y2', 'y1', 'y3']);
    const e = [ymR('e1', {}, 'ORN-ERP-9'), ymR('e2', {}), ymR('e3', {}, 'ORN-ERP-1')];
    expect(tabloSirasi(e, b, 'yok', { alan: 'erp', yon: 'artan' }).map((k) => k.kimlik)).toEqual(['e3', 'e1', 'e2']);
  });
});
