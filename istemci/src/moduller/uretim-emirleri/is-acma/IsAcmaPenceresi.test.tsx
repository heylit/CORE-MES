import { afterEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { IsAcmaAramaCevabi, IsAcmaCevabi } from '#paylasilan/sozlesme/is-acma.ts';
import type { EmirAyrintiCevabi, HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi } from '../EmirAyrintisi.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from '../test-ortak.tsx';
import { bekleyenIsYap } from '../bekleyen-isler/test-ortak.ts';
import { IsAcmaPenceresi } from './IsAcmaPenceresi.tsx';
import { useIsAcmaTurleri, type IsAcmaTuru, type IsAcmaYuvalari } from './ortak.tsx';
import { isAcmaCevabiYap, isAcmaEmri } from './test-ortak.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kisi = (...islemler: string[]): Kullanici => ({ id: 8, ad: 'Deneme Kişi', islemler: ['sayfa.uretim-emirleri', ...islemler] as Kullanici['islemler'] });
const AYIRAN_KALITE = kisi('terminal.uret', 'kalite-merkezi.onayla');
const KALITE = kisi('kalite-merkezi.onayla', 'kalite-merkezi.yaz');
const HATALI: HataliCevabi = {
  kayitId: 5, adet: 2, hedefEmir: { id: 9, emirNo: 'ORN-1/1', isEmriId: 91 }, uyari: null,
} as unknown as HataliCevabi;

const YUVALAR: IsAcmaYuvalari = {
  yeniEmir: () => <label>Ürün <input /></label>,
  ekAdim: ({ emirId, ilkYer, alt }) => <p>{`Ek adım formu ${String(emirId)} yer ${String(ilkYer)}${alt === null ? '' : ' açık'}`}</p>,
  reworkOnayla: ({ is, kapat }) => <button type="button" onClick={kapat}>{`Onay penceresi ${is.emir.emirNo}`}</button>,
  reworkDoldur: ({ emirId, isEmriId, ilk, kapat }) => <button type="button" onClick={kapat}>{`Doldur ${String(emirId)}/${String(isEmriId)}${ilk == null ? '' : ` ${ilk.ad}`}`}</button>,
};
function Kutu({ ilk, emirId = null, ilkYer = null, yeni = true }: { ilk: IsAcmaTuru | null; emirId?: number | null; ilkYer?: number | null; yeni?: boolean }) {
  const [acik, acikYaz] = useState(true);
  const turler = useIsAcmaTurleri({ yeni, yuvalar: YUVALAR });
  if (turler.length === 0) return null;
  return acik ? <IsAcmaPenceresi ilk={ilk} emirId={emirId} ilkYer={ilkYer} turler={turler} yuvalar={YUVALAR} kapat={() => { acikYaz(false); }} /> : <p>Pencere kapandı</p>;
}
const Adres = () => { const l = useLocation(); return <p>Adres {l.pathname}{l.search}</p>; };
const pencereAc = async (kutu: Parameters<typeof Kutu>[0]) => {
  ac([{ yol: '/deneme', ekran: () => <Kutu {...kutu} /> }, { yol: '/kalite-merkezi/:g', ekran: Adres }], '/deneme');
  return screen.findByRole('dialog');
};
const durumUcu = (c: IsAcmaCevabi) => () => json(200, c);
const tur = (p: HTMLElement, ad: RegExp) => within(p).getByRole('button', { name: ad });
// Zorunlu alanın etiketinde yıldız vardır.
const alan = (etiket: string) => new RegExp(`^${etiket.replace('?', '\\?')}( \\*)?$`);
const sec = (p: HTMLElement, etiket: string, deger: string) => { fireEvent.change(within(p).getByLabelText(alan(etiket)), { target: { value: deger } }); };

describe('5453 iş açma penceresi', () => {
  it('kişi yalnız açabildiği işi görür; okuyucuya hiçbiri açılmaz', async () => {
    const turAdlari = async (k: Kullanici, yeni: boolean) => {
      sunucuKur(k, {});
      const p = await pencereAc({ ilk: null, yeni });
      await within(p).findAllByRole('button', { name: /^(Rework|Telafi)/ });
      const adlar = [...within(p).getAllByRole('group', { name: 'Ne açılacak' })[0]!.querySelectorAll('b')].map((b) => b.textContent);
      cleanup(); vi.unstubAllGlobals();
      return adlar;
    };
    expect(await turAdlari(YAZAR, true)).toEqual(['Yeni emir', 'Rework', 'Telafi', 'Ek adım']);
    expect(await turAdlari(KALITE, false)).toEqual(['Rework']);
    expect(await turAdlari(kisi('uretim-emirleri.emir-ac'), false)).toEqual(['Telafi']);
    sunucuKur(OKUYUCU, {});
    ac([{ yol: '/deneme', ekran: () => <><p>Hazır</p><Kutu ilk={null} yeni={false} /></> }], '/deneme');
    await screen.findByText('Hazır');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('emir aranarak seçilir; seçilen emrin özeti gelir, iş değişince yazılan ve seçilen emir kalır', async () => {
    const arama: IsAcmaAramaCevabi = { emirler: [isAcmaEmri(), isAcmaEmri({ id: 2, emirNo: 'ORN-2', siparis: { no: 'SP-9', musteri: 'Örnek Firma' } })], dahaVar: true };
    const istekler = sunucuKur(YAZAR, {
      'GET /adimli-emirler/is-acma': () => json(200, arama),
      'GET /adimli-emirler/2/is-acma': durumUcu(isAcmaCevabiYap({ emir: { id: 2, emirNo: 'ORN-2', siparis: { no: 'SP-9', musteri: 'Örnek Firma' } } })),
    });
    const p = await pencereAc({ ilk: 'yeni' });
    fireEvent.change(within(p).getByLabelText('Ürün'), { target: { value: 'yarım kalan' } });
    fireEvent.click(await within(p).findByRole('button', { name: /^Ek adım/ }));
    expect(await screen.findByRole('dialog', { name: 'Ek adım ekle' })).toBeTruthy();
    fireEvent.click(within(p).getByRole('button', { name: 'Üretim emri' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Üretim emri ara' }), { target: { value: 'SP-9' } });
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/adimli-emirler/is-acma?ara=SP-9')).toBe(true); });
    expect(await screen.findByText('Daha çok emir var; aramayı daraltın.')).toBeTruthy();
    fireEvent.click(await screen.findByRole('option', { name: /ORN-2/ }));
    expect(await within(p).findByText('Ek adım formu 2 yer null açık')).toBeTruthy();
    expect(within(p).getByText('SP-9 · Örnek Firma')).toBeTruthy();
    fireEvent.click(tur(p, /^Yeni emir/));
    expect((within(p).getByLabelText('Ürün') as HTMLInputElement).value).toBe('yarım kalan');
    fireEvent.click(tur(p, /^Rework/));
    expect(await within(p).findByText(/Hatalı parçayı operatör terminalde ayırır/)).toBeTruthy();
  });

  it('rework: eksik alanlar kendi yerinde yazar, gönderilmez; dolunca hatalı komutu gider ve kayıt kaliteye düşer', async () => {
    const istekler = sunucuKur(kisi('terminal.uret'), {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap()), 'POST /uretim-emirleri/1/hatali': () => json(200, HATALI),
    });
    const p = await pencereAc({ ilk: 'rework', emirId: 1, yeni: false });
    const gonder = await within(p).findByRole('button', { name: 'Parçaları ayır, kaliteye gönder' });
    fireEvent.click(gonder);
    for (const m of ['Adet en az 1 olan tam sayı olmalı.', 'Nedeni seçin.', 'Parçanın sayılıp sayılmadığını seçin.']) expect(within(p).getByText(m)).toBeTruthy();
    // Tek açık operasyon seçili gelir, kapalı olanın nedeni yazar.
    expect((within(p).getByLabelText(alan('Görüldüğü operasyon')) as HTMLSelectElement).value).toBe('71');
    expect(within(p).getByRole('list', { name: 'Seçilemeyen operasyonlar' }).textContent).toBe('OP 20 Frezeleme: Operasyon başlamadı.');
    sec(p, 'Hatalı adet', '21');
    fireEvent.click(gonder);
    expect(within(p).getByText('Emirde 20 adet var.')).toBeTruthy();
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    sec(p, 'Hatalı adet', '2'); sec(p, 'Neden', 'OLC'); sec(p, 'Parça sayıldı mı?', 'evet');
    fireEvent.click(gonder);
    expect(await screen.findByText('2 adet hatalıya ayrıldı (ORN-1/1), kalite kararını bekliyor.')).toBeTruthy();
    const komut = istekler.find((i) => i.yontem === 'POST')!;
    expect(komut.govde).toEqual({ isEmriId: 71, hurdaNedeniKodu: 'OLC', adet: 2, aciklama: null, lotSorulur: true, saglamdan: true });
    expect(komut.kimlik).toBeTruthy();
    expect(await screen.findByText('Pencere kapandı')).toBeTruthy();
  });

  it('rework: sunucu lot sorarsa lot alanı açılır, seçilen lotla yeniden gider; adet değişince soru kalkar', async () => {
    const istekler = sunucuKur(AYIRAN_KALITE, {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap()),
      'POST /uretim-emirleri/1/hatali': (g) => ((g as { refakatPartisiId?: number }).refakatPartisiId === undefined
        ? json(409, { kod: 'CAKISMA', mesaj: 'Lot seçin.', ayrinti: { neden: 'lot-secilmeli', lotlar: [{ id: 31, lotNo: 'LOT-A', kalan: 4 }, { id: 32, lotNo: 'LOT-B', kalan: null }] } })
        : json(200, HATALI)),
    });
    const p = await pencereAc({ ilk: 'rework', emirId: 1, yeni: false });
    const gonder = await within(p).findByRole('button', { name: 'Parçaları ayır, kaliteye gönder' });
    sec(p, 'Hatalı adet', '2'); sec(p, 'Neden', 'OLC'); sec(p, 'Parça sayıldı mı?', 'hayir');
    fireEvent.click(gonder);
    const lot = await within(p).findByLabelText(alan('Parçanın lotu')) as HTMLSelectElement;
    expect([...lot.options].map((o) => o.text)).toEqual(['Seçin', 'LOT-A · 4 adet', 'LOT-B · adedi bilinmiyor']);
    expect(within(p).queryByText('Lot seçin.')).toBeNull();
    sec(p, 'Hatalı adet', '3');
    expect(within(p).queryByLabelText(alan('Parçanın lotu'))).toBeNull();
    sec(p, 'Hatalı adet', '2');
    fireEvent.click(gonder);
    await within(p).findByLabelText(alan('Parçanın lotu'));
    sec(p, 'Parçanın lotu', '32');
    fireEvent.click(gonder);
    await screen.findByText(/hatalıya ayrıldı/);
    expect(istekler.filter((i) => i.yontem === 'POST').at(-1)!.govde).toEqual({ isEmriId: 71, hurdaNedeniKodu: 'OLC', adet: 2, aciklama: null, refakatPartisiId: 32 });
    // Kararı da veren kişinin penceresi açık kalır, form boşalır.
    expect(screen.queryByText('Pencere kapandı')).toBeNull();
    await waitFor(() => { expect((within(p).getByLabelText(alan('Hatalı adet')) as HTMLInputElement).value).toBe(''); });
  });

  it('rework: sayılmayan parça sorulunca neden alanı açılır; kısa neden gönderilmeden alanında yazar, yeterli neden gider', async () => {
    const istekler = sunucuKur(AYIRAN_KALITE, {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap()),
      'POST /uretim-emirleri/1/hatali': (g) => ((g as { sayilmayanNedeni?: string }).sayilmayanNedeni === undefined
        ? json(409, { kod: 'CAKISMA', mesaj: 'Neden yazın.', ayrinti: { neden: 'onceki-operasyonda-sayilmadi', fazla: 1, gelen: 1, onceki: { opNo: 10, ad: 'Tornalama' } } })
        : (g as { sayilmayanNedeni: string }).sayilmayanNedeni.length < 10 ? json(400, { kod: 'GECERSIZ', mesaj: 'Gerekçe en az 10 harf olmalı.' }) : json(200, HATALI)),
    });
    const p = await pencereAc({ ilk: 'rework', emirId: 1, yeni: false });
    const gonder = await within(p).findByRole('button', { name: 'Parçaları ayır, kaliteye gönder' });
    sec(p, 'Hatalı adet', '2'); sec(p, 'Neden', 'OLC'); sec(p, 'Parça sayıldı mı?', 'hayir');
    fireEvent.click(gonder);
    const neden = await within(p).findByLabelText(alan('Önceki operasyonda sayılmamış parçanın nedeni'));
    expect(within(p).queryByText('Neden yazın.')).toBeNull();
    fireEvent.change(neden, { target: { value: 'kısa' } });
    fireEvent.click(gonder);
    await waitFor(() => { expect(neden.getAttribute('aria-invalid')).toBe('true'); });
    expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1);
    fireEvent.change(neden, { target: { value: 'Etiketi düşmüş, sayılmadan geldi' } });
    fireEvent.click(gonder);
    await screen.findByText(/hatalıya ayrıldı/);
    expect(istekler.filter((i) => i.yontem === 'POST').at(-1)!.govde).toEqual({ isEmriId: 71, hurdaNedeniKodu: 'OLC', adet: 2, aciklama: null, lotSorulur: true, sayilmayanNedeni: 'Etiketi düşmüş, sayılmadan geldi' });
  });

  it('karar bekleyen kayıt kaliteciyi kararına götürür; kararı rework olan boş adımı planlama doldurur', async () => {
    const kayit = { id: 5, adet: 2, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', karar: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 91, adimDolu: false, yazilanIs: null, oneri: null };
    const cevap = isAcmaCevabiYap({ rework: { kayitlar: [kayit, { ...kayit, id: 6, karar: 'rework', reworkIsEmriId: 92 }] } });
    sunucuKur(YAZAR, { 'GET /adimli-emirler/1/is-acma': durumUcu(cevap) });
    let p = await pencereAc({ ilk: 'rework', emirId: 1 });
    fireEvent.click(await within(p).findByRole('button', { name: 'Rework adımını doldur' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Doldur 9/92' }));
    expect(screen.queryByRole('button', { name: 'Doldur 9/92' })).toBeNull();
    expect(within(p).queryByRole('button', { name: 'Karar ver' })).toBeNull();
    expect(within(p).getByText(/Hatalı parçayı operatör terminalde ayırır/)).toBeTruthy();
    expect(within(p).queryByLabelText(alan('Hatalı adet'))).toBeNull();
    cleanup();
    sunucuKur(KALITE, { 'GET /adimli-emirler/1/is-acma': durumUcu(cevap) });
    p = await pencereAc({ ilk: 'rework', emirId: 1, yeni: false });
    expect(within(p).queryByRole('button', { name: 'Rework adımını doldur' })).toBeNull();
    const kararVer = await within(p).findByRole('button', { name: 'Karar ver' });
    expect(within(p).queryByLabelText(alan('Hatalı adet'))).toBeNull();
    fireEvent.click(kararVer);
    expect(await screen.findByText('Adres /kalite-merkezi/hatali-parcalar?ac=5')).toBeTruthy();
  });

  it('makinesi seçilmeden onaylanan rework boş görünmez; pencere yazılmış işle açılır', async () => {
    const yazilanIs = { ad: 'ORN çapak alma', operasyonTipiId: 21, ayarSuresiDk: null, birimSureDk: '2.50', aciklama: null };
    const kayit = { id: 6, adet: 2, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', karar: 'rework' as const, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 92, adimDolu: false, yazilanIs, oneri: null };
    sunucuKur(YAZAR, { 'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({ rework: { kayitlar: [kayit] } })) });
    const p = await pencereAc({ ilk: 'rework', emirId: 1 });
    expect(await within(p).findByText(/ORN çapak alma\. Makinesi ya da firması seçilmedi/)).toBeTruthy();
    expect(within(p).queryByText(/Rework adımı boş/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Makine ya da firma seç' }));
    expect(await screen.findByRole('button', { name: 'Doldur 9/92 ORN çapak alma' })).toBeTruthy();
  });

  it('bekleyen işler okunamazsa öneri düğmesi nedenini söyler ve yeniden okur', async () => {
    const kayit = { id: 5, adet: 2, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', karar: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 91, adimDolu: false, yazilanIs: null, oneri: 'bekliyor' as const };
    let bozuk = true;
    sunucuKur(YAZAR, {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({ rework: { kayitlar: [kayit] } })),
      'GET /adimli-emirler/bekleyen-isler': () => (bozuk ? json(500, { kod: 'SUNUCU', mesaj: 'Okunamadı.' }) : json(200, { isler: [bekleyenIsYap()] })),
    });
    const p = await pencereAc({ ilk: 'rework', emirId: 1 });
    const dugme = await within(p).findByRole('button', { name: 'Öneri okunamadı, yeniden dene' });
    bozuk = false;
    fireEvent.click(dugme);
    await waitFor(() => { expect((within(p).getByRole('button', { name: 'İncele ve onayla' }) as HTMLButtonElement).disabled).toBe(false); });
  });

  it('kalitenin önerisi karar düğmesini kapatır; planlama onay penceresini buradan açar, imzadaki öneride düğme yoktur', async () => {
    const kayit = { id: 5, adet: 2, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', karar: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 91, adimDolu: false, yazilanIs: null, oneri: 'bekliyor' as const };
    const cevap = isAcmaCevabiYap({ rework: { kayitlar: [kayit, { ...kayit, id: 6, oneri: 'imzada' }] } });
    const uclar = { 'GET /adimli-emirler/1/is-acma': durumUcu(cevap), 'GET /adimli-emirler/bekleyen-isler': () => json(200, { isler: [bekleyenIsYap()] }) };
    sunucuKur(YAZAR, uclar);
    let p = await pencereAc({ ilk: 'rework', emirId: 1 });
    expect(await within(p).findByText(/Kurul imzaları sürüyor/)).toBeTruthy();
    const incele = await within(p).findByRole('button', { name: 'İncele ve onayla' });
    await waitFor(() => { expect((incele as HTMLButtonElement).disabled).toBe(false); });
    fireEvent.click(incele);
    fireEvent.click(await screen.findByRole('button', { name: 'Onay penceresi ORN-1' }));
    expect(screen.queryByRole('button', { name: 'Onay penceresi ORN-1' })).toBeNull();
    cleanup();
    sunucuKur(KALITE, uclar);
    p = await pencereAc({ ilk: 'rework', emirId: 1, yeni: false });
    expect(await within(p).findByText(/Planlama onaylayınca adım açılır/)).toBeTruthy();
    for (const ad of ['İncele ve onayla', 'Karar ver']) expect(within(p).queryByRole('button', { name: ad })).toBeNull();
  });

  it('biten emirde rework uygunsuzluğa gider, ek adımın nedeni yazar', async () => {
    sunucuKur(kisi('kalite-merkezi.onayla', 'kalite-merkezi.yaz', 'uretim-emirleri.adim-yaz'), {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({
        emir: { durum: 'bitti' }, rework: { yol: 'uygunsuzluk', engel: 'Emir bitti; ürün stokta.', adimlar: [] }, ekAdim: { yol: 'yok', engel: 'Emir bitti; adım eklenmez.' },
      })),
    });
    const p = await pencereAc({ ilk: 'ek', emirId: 1, yeni: false });
    expect(await within(p).findByText('Emir bitti; adım eklenmez.')).toBeTruthy();
    expect(within(p).queryByText(/Ek adım formu/)).toBeNull();
    fireEvent.click(tur(p, /^Rework/));
    fireEvent.click(await within(p).findByRole('button', { name: 'Uygunsuzluk aç' }));
    expect(await screen.findByText('Adres /kalite-merkezi/uygunsuzluklar?yeni=1&parcaNo=ORN-001&parcaAdi=Deneme+mil')).toBeTruthy();
  });

  it('bölünmüş emirde parti sorulur; iş seçilen partiye açılır', async () => {
    const hatali = { id: 5, adet: 12, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', karar: null, hedefEmir: { id: 11, emirNo: 'ORN-1-P1', surum: 2 }, reworkIsEmriId: 91, adimDolu: false, yazilanIs: null, oneri: null };
    const partiler = [{ id: 11, emirNo: 'ORN-1-P1', adet: 12, durum: 'planli' as const }, { id: 12, emirNo: 'ORN-1-P2', adet: 8, durum: 'basladi' as const }];
    sunucuKur(YAZAR, {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({ partiler, rework: { yol: 'parti', adimlar: [], kayitlar: [hatali] }, ekAdim: { yol: 'parti', engel: null } })),
      'GET /adimli-emirler/12/is-acma': durumUcu(isAcmaCevabiYap({ emir: { id: 12, emirNo: 'ORN-1-P2', ustEmirNo: 'ORN-1' } })),
    });
    const p = await pencereAc({ ilk: 'ek', emirId: 1, ilkYer: 10 });
    expect(await within(p).findByText('Emirden ayrılmış parça var; ana emre ek adım eklenmez, adım seçtiğiniz partiye girer.')).toBeTruthy();
    expect([...(within(p).getByLabelText(alan('Parti')) as HTMLSelectElement).options].map((o) => o.text)).toEqual(['Seçin', 'ORN-1-P1 · hatalı, karar bekliyor · 12 adet', 'ORN-1-P2 · Başladı · 8 adet']);
    expect(within(p).queryByText(/Ek adım formu/)).toBeNull();
    sec(p, 'Parti', '12');
    expect(await within(p).findByText('Ek adım formu 12 yer 10 açık')).toBeTruthy();
  });

  it('emir ya da parti değişince yazılanın silindiği söylenir; boş formda ve yeni yazınca söylenmez', async () => {
    const parti = (id: number) => ({ id, emirNo: `ORN-1-P${String(id)}`, adet: 10, durum: 'basladi' as const });
    const partiFormu = (id: number) => isAcmaCevabiYap({ emir: { id, emirNo: `ORN-1-P${String(id)}` } });
    sunucuKur(kisi('terminal.uret'), {
      'GET /adimli-emirler/is-acma': () => json(200, { emirler: [isAcmaEmri(), isAcmaEmri({ id: 2, emirNo: 'ORN-2' })], dahaVar: false } satisfies IsAcmaAramaCevabi),
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({ rework: { yol: 'parti' }, partiler: [parti(3), parti(4)] })),
      'GET /adimli-emirler/2/is-acma': durumUcu(isAcmaCevabiYap({ emir: { id: 2, emirNo: 'ORN-2' } })),
      'GET /adimli-emirler/3/is-acma': durumUcu(partiFormu(3)), 'GET /adimli-emirler/4/is-acma': durumUcu(partiFormu(4)),
    });
    const p = await pencereAc({ ilk: 'rework', emirId: 1, yeni: false });
    await within(p).findByLabelText(alan('Parti'));
    sec(p, 'Parti', '3');
    await within(p).findByLabelText(alan('Hatalı adet'));
    sec(p, 'Parti', '4');
    await within(p).findByLabelText(alan('Hatalı adet'));
    expect(within(p).queryByText(/yazdıklarınız silindi/)).toBeNull();
    sec(p, 'Hatalı adet', '2');
    sec(p, 'Parti', '3');
    expect(within(p).getByText('ORN-1-P4 için yazdıklarınız silindi.')).toBeTruthy();
    const adet = await within(p).findByLabelText(alan('Hatalı adet')) as HTMLInputElement;
    expect(adet.value).toBe('');
    fireEvent.change(adet, { target: { value: '3' } });
    expect(within(p).queryByText(/yazdıklarınız silindi/)).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Üretim emri' }));
    fireEvent.click(await screen.findByRole('option', { name: /ORN-2/ }));
    expect(await within(p).findByText('ORN-1-P3 için yazdıklarınız silindi.')).toBeTruthy();
  });

  it('sunucu reddi formun içinde uyarı olarak yazar; telafide alan değişince ret kalkar', async () => {
    const telafi = { kaynak: { id: 1, emirNo: 'ORN-1' }, hurda: 3, red: 1, fazla: 0, onceki: 0, onerilen: 4, kuruldaki: 0, engel: null, teslim: null, telafiler: [], telafiKaynagi: null };
    sunucuKur(YAZAR, {
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap()), 'GET /adimli-emirler/1/telafi': () => json(200, telafi),
      'POST /adimli-emirler/1/telafi-ac': () => json(409, { kod: 'CAKISMA', mesaj: 'Emir başka yerde değişti.' }),
    });
    const p = await pencereAc({ ilk: 'telafi', emirId: 1 });
    fireEvent.click(await within(p).findByRole('button', { name: 'Telafi emrini aç' }));
    expect((await within(p).findByRole('alert')).textContent).toBe('Emir başka yerde değişti.');
    fireEvent.change(within(p).getByLabelText('Adet'), { target: { value: '3' } });
    await waitFor(() => { expect(within(p).queryByRole('alert')).toBeNull(); });
  });

  it('tek iş açabilen kişide o iş seçili gelir; çok kayıt kısaltılır, düğmeyle hepsi açılır', async () => {
    const kayit = { id: 5, adet: 2, opNo: 10, opAd: 'Tornalama', neden: 'Ölçü dışı', karar: null, hedefEmir: { id: 9, emirNo: 'ORN-1/1', surum: 2 }, reworkIsEmriId: 91, adimDolu: false, yazilanIs: null, oneri: null };
    sunucuKur(KALITE, { 'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({ rework: { kayitlar: [1, 2, 3, 4, 5].map((id) => ({ ...kayit, id })) } })) });
    const p = await pencereAc({ ilk: null, emirId: 1, yeni: false });
    expect(await screen.findByRole('dialog', { name: 'Rework aç' })).toBeTruthy();
    expect(await within(p).findAllByRole('button', { name: 'Karar ver' })).toHaveLength(3);
    fireEvent.click(within(p).getByRole('button', { name: '2 kayıt daha' }));
    expect(within(p).getAllByRole('button', { name: 'Karar ver' })).toHaveLength(5);
  });
});

describe('5453 emir sayfasından iş açma', () => {
  const emir: EmirAyrintiCevabi['emir'] = {
    id: 1, emirNo: 'ORN-1', parcaNo: 'ORN-001', parcaAd: 'Deneme mil', adet: 20, durum: 'basladi', istasyon: { id: 3, ad: 'Deneme Tezgah 1' }, acan: { id: 7, ad: 'Deneme Planlamaci' },
    acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, malzemeNo: 41,
  };
  const sayfa = (adres: string) => { ac([{ yol: '/uretim-emirleri/:id', ekran: () => <><EmirAyrintisi /><Adres /></> }], adres); };

  it('Reçete ve Rota\'yı okuyamayan kaliteci menüden "Rework aç" ile pencereyi emir seçili açar; kapatınca adres temizlenir', async () => {
    sunucuKur(AYIRAN_KALITE, { 'GET /uretim-emirleri/1': () => json(200, { emir, kayitlar: [] }), 'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap()) });
    sayfa('/uretim-emirleri/1');
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-1 işlemleri' }));
    expect(screen.queryByRole('menuitem', { name: 'Ek adım ekle' })).toBeNull();
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rework aç' }));
    const p = await screen.findByRole('dialog', { name: 'Rework aç' });
    expect(screen.getByText('Adres /uretim-emirleri/1?islem=rework')).toBeTruthy();
    fireEvent.click(await within(p).findByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.getByText('Adres /uretim-emirleri/1')).toBeTruthy();
  });

  it('rework açılamayan emirde madde pasiftir ve nedenini yazar; yetkisiz kişide adresle de pencere açılmaz', async () => {
    const uclar = {
      'GET /uretim-emirleri/1': () => json(200, { emir, kayitlar: [] }),
      'GET /adimli-emirler/1/is-acma': durumUcu(isAcmaCevabiYap({ rework: { yol: 'yok', engel: 'Emirde üretilmiş parça yok.', adimlar: [] } })),
    };
    sunucuKur(KALITE, uclar);
    sayfa('/uretim-emirleri/1');
    fireEvent.click(await screen.findByRole('button', { name: 'ORN-1 işlemleri' }));
    const madde = await screen.findByRole('menuitem', { name: /Rework aç/ });
    await waitFor(() => { expect(madde.getAttribute('aria-disabled')).toBe('true'); });
    expect(within(madde).getByText('Emirde üretilmiş parça yok.')).toBeTruthy();
    cleanup();
    sunucuKur(OKUYUCU, uclar);
    sayfa('/uretim-emirleri/1?islem=rework');
    await screen.findByText('Adres /uretim-emirleri/1?islem=rework');
    await screen.findAllByText('ORN-1');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'ORN-1 işlemleri' })).toBeNull();
  });
});
