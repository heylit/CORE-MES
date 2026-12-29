import { describe, expect, it } from 'vitest';
import type { FormKaydi, GirisBekleyeni, IlkParcaBekleyeni } from '../../../../kalite-merkezi/disari.ts';
import { bosGerekce, gerekceNotu } from './KararGerekcesi.tsx';
import { acilacakTur, akisEksikleri, formBolumleri, gkkBekliyor, gkkEksigi, kararSecenekleri, kuyrukOgeleri, kuyrukToplami, miktarMetni, ogeOzeti, taslakIcerigi, tusaBas, tusKaydirmasi, type KuyrukGirdisi } from './kurallar.ts';

// 2196: kalite terminalinin saf kuralları. Değerler uydurmadır.
const ilk: IlkParcaBekleyeni = { uretimEmriId: 3, isEmriId: 11, emirNo: 'E-1', parcaNo: 'P-1', parcaAd: 'Deneme', opNo: 20, adet: 5, kararBekleyenAdet: 1 };
const giris = (durum: GirisBekleyeni['durum']) => ({ malKabulSatirId: 9, malKabulNo: 'MK-1', miktar: '10.000', durum } as unknown as GirisBekleyeni);
const girdi = (g: Partial<KuyrukGirdisi> = {}): KuyrukGirdisi => ({ ilkParca: [], hatali: [], giris: [], formOnayi: [], ...g });

describe('karar kuyruğu', () => {
  it('boş tür açılmaz, sıradaki dolu tür açılır; toplam dört listenin toplamıdır', () => {
    const g = girdi({ giris: [giris('karar_bekliyor')], formOnayi: [{ _id: 'f1' } as FormKaydi] });
    expect(acilacakTur(g, 'ilk')).toBe('giris');
    expect(acilacakTur(g, 'form')).toBe('form');
    expect(kuyrukToplami(g)).toBe(2);
    expect(kuyrukOgeleri(girdi({ ilkParca: [ilk] }), 'ilk')[0]).toMatchObject({ tur: 'ilk', anahtar: '3:11' });
  });

  it('geri alınmaz kararlar basılı tutulur; hatalı ve giriş kararı gerekçe adımı açar', () => {
    const [onay, ret] = kararSecenekleri({ tur: 'ilk', anahtar: 'a', kayit: ilk });
    expect(onay).toMatchObject({ deger: 'onay', tehlikeli: false, gerekce: false });
    expect(ret).toMatchObject({ deger: 'ret', tehlikeli: true, gerekce: true });
    const olcu = { durum: 'sinirDisi' as const, beklenen: 5, girilen: 4, sinirDisi: 1, gerekceGerekli: true, olcen: 'Örnek Kaliteci' };
    expect(kararSecenekleri({ tur: 'ilk', anahtar: 'a', kayit: { ...ilk, olcu } })[0]).toMatchObject({ deger: 'onay', gerekce: true });
    expect(ogeOzeti({ tur: 'ilk', anahtar: 'a', kayit: { ...ilk, olcu } }).satirlar).toEqual(expect.arrayContaining([
      { ad: 'İlk parça', deger: '4/5 ölçü, 1 sınır dışı', ton: 'kotu' }, { ad: 'Ölçen', deger: 'Örnek Kaliteci' }]));
    expect(kararSecenekleri({ tur: 'ilk', anahtar: 'a', kayit: { ...ilk, bekledigi: 'periyodik' } })).toEqual([]);
    const g = kararSecenekleri({ tur: 'giris', anahtar: 'g', kayit: giris('karar_bekliyor') });
    expect(g.map((s) => s.deger)).toEqual(['kabul', 'sartli_kabul', 'red']);
    expect(g.every((s) => s.gerekce)).toBe(true);
    expect(g.filter((s) => s.tehlikeli).map((s) => s.deger)).toEqual(['sartli_kabul', 'red']);
  });

  it('5453: planlamanın geri verdiği rework önerisinin nedeni özetin altında yazar', () => {
    const kayit = (oneri: unknown) => ({ uretimEmri: { emirNo: 'E-1', parcaNo: 'P-1' }, isEmri: { opNo: 20 }, hedefEmir: { emirNo: 'E-1/1' }, hurdaNedeni: { ad: 'Ölçü dışı' }, kisi: { ad: null }, adet: 2, aciklama: null, oneri });
    const ozet = (oneri: unknown) => ogeOzeti({ tur: 'hatali', anahtar: 'h', kayit: kayit(oneri) } as unknown as Parameters<typeof ogeOzeti>[0]).kapsam;
    expect(ozet({ durum: 'geri_verildi', kapanis: { neden: 'Ölçü yazılmamış' } })).toBe('Planlama rework önerisini geri verdi: Ölçü yazılmamış');
    expect([ozet({ durum: 'geri_cekildi', kapanis: { neden: 'x' } }), ozet(null), ozet(undefined)]).toEqual([undefined, undefined, undefined]);
  });

  it('4892: müşteri iadesinde red ve geri gönderme terminalde yoktur; yalnız yeniden işlenen adedi kalan iade kuyruğa girmez', () => {
    const iade = (bekleyen: string, yenidenIslenen: string): GirisBekleyeni => ({ ...giris('karar_bekliyor'), iade: true, iadeKarari: { bekleyen, yenidenIslenen, ozet: null, satirlar: [] } });
    const s = kararSecenekleri({ tur: 'giris', anahtar: 'g', kayit: iade('3', '0') });
    expect(s.map((x) => x.deger)).toEqual(['kabul', 'sartli_kabul', 'yeniden_isle', 'hurda']);
    expect(s.every((x) => x.gerekce)).toBe(true);
    const g = girdi({ giris: [iade('3', '0'), iade('0', '2'), giris('gkk_bekliyor')] });
    expect([kuyrukOgeleri(g, 'giris').length, kuyrukToplami(g)]).toEqual([2, 2]);
    expect(ogeOzeti({ tur: 'giris', anahtar: 'g', kayit: iade('1.5', '0') }).satirlar).toContainEqual({ ad: 'Karar bekleyen', deger: '1,5', ton: 'uyari' });
    expect(ogeOzeti({ tur: 'giris', anahtar: 'g', kayit: iade('1.5', '0') }).kapsam).toMatch(/^Karar 1,5 adet hatalının tamamına yazılır/);
    expect(ogeOzeti({ tur: 'giris', anahtar: 'g', kayit: giris('karar_bekliyor') }).kapsam).toBeUndefined();
    expect(ogeOzeti({ tur: 'giris', anahtar: 'g', kayit: { ...giris('karar_bekliyor'), kabulMiktar: '7.500', hataliMiktar: null } }).satirlar.slice(0, 3).map((x) => x.deger)).toEqual(['10', '7,5', '—']);
  });

  it('GKK bekleyen giriş önce miktar ister', () => {
    expect(gkkBekliyor({ tur: 'giris', anahtar: 'g', kayit: giris('gkk_bekliyor') })).toBe(true);
    expect(gkkBekliyor({ tur: 'giris', anahtar: 'g', kayit: giris('karar_bekliyor') })).toBe(false);
  });

  it('gerekçe notu kusur, hazır cümle ve yazılanı birleştirir; 500 karakteri geçmez', () => {
    expect(gerekceNotu({ ...bosGerekce(), kusur: 'Çapak', hazir: 'Müşteri sapma izniyle', serbest: '  ek  ' })).toBe('Çapak · Müşteri sapma izniyle · ek');
    expect(gerekceNotu(bosGerekce())).toBe('');
    expect(gerekceNotu({ ...bosGerekce(), serbest: 'x'.repeat(600) })).toHaveLength(500);
  });
});

describe('ondalık tuşlar ve GKK miktarı', () => {
  it('tek virgül, baştaki sıfır silinir, sil son karakteri alır', () => {
    expect(tusaBas('0', '5')).toBe('5');
    expect(tusaBas('', ',')).toBe('0,');
    expect(tusaBas('1,5', ',')).toBe('1,5');
    expect(tusaBas('12', 'sil')).toBe('1');
    expect(tusaBas('123456789012', '3')).toBe('123456789012');
    expect(miktarMetni('2,5')).toBe('2.5');
  });

  it('kabul ve hatalı toplamı gelen miktara eşit olmalı', () => {
    expect(gkkEksigi('10.000', '8', '2')).toBeNull();
    expect(gkkEksigi('10.5', '10', '0,5')).toBeNull();
    expect(gkkEksigi('10.000', '8', '1')).toMatch(/eşit/);
    expect(gkkEksigi('10', '', '0')).toMatch(/girin/);
    expect(gkkEksigi('10', '1,2345', '0')).toMatch(/üç ondalık/);
  });
});

describe('form taslağı', () => {
  it('Kalite Merkezi\'nde başlanan taslak aynı anahtarlarla açılır; bozuk alan atılır', () => {
    const k = { _id: 'f1', veri: { '0_0': '4,2' }, liste: { '0_0': 'Hayır', x: 3 }, listeNot: { '0_0': 'Çapak var' }, tablo: { 1: [{ c0: 'Ø25' }], 2: 'bozuk' } } as unknown as FormKaydi;
    expect(taslakIcerigi(k)).toEqual({ veri: { '0_0': '4,2' }, liste: { '0_0': 'Hayır' }, listeNot: { '0_0': 'Çapak var' }, tablo: { 1: [{ c0: 'Ø25' }] } });
    expect(taslakIcerigi({ _id: 'f2' })).toEqual({ veri: {}, liste: {}, listeNot: {}, tablo: {} });
  });
});

describe('form akışı (4060-3 a)', () => {
  const ad = (bolum: number, baslik: string, anahtar: string, zorunlu = true) =>
    ({ tur: 'alan', bolum, baslik, anahtar, alan: { etiket: anahtar, tur: 'sayi', zorunlu } }) as const;
  const madde = (bolum: number, baslik: string, anahtar: string) => ({ tur: 'madde', bolum, baslik, anahtar, metin: anahtar }) as const;
  const bos = { veri: {}, liste: {}, listeNot: {}, tablo: {} };

  it('adımlar bölüme göre gruplanır; sıra korunur', () => {
    const g = formBolumleri([ad(0, 'A', 'a1'), madde(0, 'A', 'm1'), ad(1, 'B', 'b1')]);
    expect(g.map((b) => [b.baslik, b.adimlar.length])).toEqual([['A', 2], ['B', 1]]);
  });

  it('eksikler tek tek kipin adım denetimidir; "Hayır" açıklamasız eksik sayılır', () => {
    const g = formBolumleri([ad(0, 'A', 'a1'), ad(0, 'A', 'a2', false), madde(1, 'B', 'm1')]);
    expect(akisEksikleri(g, bos).map((e) => e.bolumSira)).toEqual([0, 1]);
    const ic = { ...bos, veri: { a1: '3' }, liste: { m1: 'Hayır' } };
    expect(akisEksikleri(g, ic).map((e) => e.metin)).toEqual(['"Hayır" için açıklama seçin ya da yazın.']);
    expect(akisEksikleri(g, { ...ic, listeNot: { m1: 'Yeniden yapıldı' } })).toEqual([]);
  });
});

describe('tuş takımı kaydırması (4060-3-3)', () => {
  it('çubuk örtmüyorsa 0; örtüyorsa örttüğü kadar ve pay kadar', () => {
    expect(tusKaydirmasi(80, 400, 700, 8, 0)).toBe(0);
    expect(tusKaydirmasi(267, 587, 401, 8, 0)).toBe(194);
    expect(tusKaydirmasi(380, 700.2, 700, 0, 0)).toBe(1);
  });
  it('üst satırı kabın üstünden çıkaracak kadar kaydırmaz; kaba sığmayan tuş takımında üst satırlar öndedir', () => {
    expect(tusKaydirmasi(252, 587, 401, 8, 132)).toBe(120);
    expect(tusKaydirmasi(74, 490, 434, 8, 132)).toBe(-58);
  });
});
