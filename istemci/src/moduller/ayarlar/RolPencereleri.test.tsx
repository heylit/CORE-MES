import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { RolIslemleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { acikFormSinavi, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { anahtarlar as ortakAnahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { Yetkiler } from './Yetkiler.tsx';

type Rol = RolIslemleriCevabi['roller'][number];
const rol = (ek: Partial<Rol> & Pick<Rol, 'id' | 'ad'>): Rol =>
  ({ yonetici: false, islemler: [], yerlesik: true, acilisSayfasi: null, baslangicRolId: null, surum: 1, ...ek });
const DEPO = rol({ id: 1, ad: 'Depo', islemler: ['stok.giris', 'stok.cikis', 'stok.tanim', 'sayfa.stok', 'sayfa.personel'], acilisSayfasi: '/stok' });
const YONETICI = rol({ id: 2, ad: 'Yönetici', yonetici: true, islemler: ['stok.giris', 'stok.cikis', 'sayfa.stok', 'sayfa.personel'] });
const YARDIMCI = rol({ id: 3, ad: 'Depo Yardımcısı', islemler: ['stok.giris', 'sayfa.stok'], yerlesik: false, baslangicRolId: 1, surum: 4 });
const matris = (...roller: Rol[]): RolIslemleriCevabi => ({ islemler: ['stok.giris', 'stok.cikis', 'sayfa.stok', 'sayfa.personel'], roller });

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
const ISLEMLER: Islem[] = ['kisiler.rol-yonet', 'ayarlar.yaz'];

interface Gonderilen { yol: string; govde: unknown; kimlik: string | null }
function ac(ilk: RolIslemleriCevabi, cevapla: (g: Gonderilen) => Response = () => json(500, {}), kisi: Partial<Kullanici> = {}) {
  const gonderilen: Gonderilen[] = [];
  const sunucu = { matris: ilk };
  const kullanici: Kullanici = { id: 1, ad: 'Deneme', islemler: ISLEMLER, roller: ['yonetici'], ...kisi };
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek: { body?: string; headers?: HeadersInit } = {}) => {
    const yol = adres.replace('/api', '');
    if (yol === '/rol-islemleri') return json(200, sunucu.matris);
    // Komuttan sonra bütün sorgular tazelenir; oturum da yeniden okunur.
    if (yol === '/oturum') return json(200, { kullanici });
    const g = { yol, govde: JSON.parse(secenek.body ?? '{}') as unknown, kimlik: new Headers(secenek.headers).get('istek-kimligi') };
    gonderilen.push(g);
    return cevapla(g);
  }));
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData<Kullanici>(ortakAnahtarlar.oturum, kullanici);
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><Yetkiler /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return { gonderilen, sunucu, istemci };
}
const matrisGelsin = () => screen.findByRole('table', { name: 'Yetki matrisi' });
const rolSec = (id: number) => fireEvent.change(screen.getByRole('combobox', { name: 'Rol' }), { target: { value: String(id) } });
const secenekler = (kutu: HTMLElement) => within(kutu).getAllByRole('option').map((s) => s.textContent);
const yaz = (etiket: string | RegExp, value: string) => fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(etiket), { target: { value } });
const alan = (etiket: RegExp) => within(screen.getByRole('dialog')).getByLabelText(etiket) as HTMLSelectElement;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('rolü ekrandan açma, düzenleme, silme (4692)', () => {
  it('"Rol ekle" yalniz butun yetkileri veren roldeki kiside gorunur; ayarlar.yaz ya da rol yonetme islemi tek basina yetmez', async () => {
    ac(matris(DEPO, YONETICI));
    await matrisGelsin();
    expect(screen.getByRole('button', { name: 'Rol ekle' })).toBeTruthy();
    for (const kisi of [{ roller: ['ozel_yardimci_9'] }, { islemler: ['ayarlar.yaz'] satisfies Islem[] }]) {
      cleanup();
      ac(matris(DEPO, YONETICI, YARDIMCI), undefined, kisi);
      await matrisGelsin();
      expect(screen.queryByRole('button', { name: 'Rol ekle' })).toBeNull();
      rolSec(3);
      expect(screen.getByRole('region', { name: 'Depo Yardımcısı rolü' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
    }
  });

  it('baslangic rolu secilince acilis sayfasi o rolden gelir; yonetici rolu secenek degildir; acilan rol secili gelir', async () => {
    const yeni = rol({ id: 9, ad: 'Mal Kabul', islemler: DEPO.islemler, yerlesik: false, baslangicRolId: 1, acilisSayfasi: '/stok' });
    const { gonderilen, sunucu } = ac(matris(DEPO, YONETICI), () => {
      sunucu.matris = matris(DEPO, yeni, YONETICI);
      return json(200, { ...sunucu.matris, rolId: 9 });
    });
    await matrisGelsin();
    fireEvent.click(screen.getByRole('button', { name: 'Rol ekle' }));
    expect(secenekler(alan(/^Başlangıç rolü/))).toEqual(['Boş', 'Depo']);
    expect(secenekler(alan(/^Açılış sayfası/))).toEqual(['Ana sayfa']);
    yaz(/^Başlangıç rolü/, '1');
    expect(alan(/^Açılış sayfası/).value).toBe('/stok');
    expect(secenekler(alan(/^Açılış sayfası/))).toEqual(['Ana sayfa', 'Stok Merkezi', 'Personel']);
    expect(screen.getByText(/Kopyalanmaz: satın alma onay basamağı/)).toBeTruthy();
    yaz(/^Ad/, 'Mal Kabul');
    fireEvent.click(screen.getByRole('button', { name: 'Rolü aç' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gonderilen).toHaveLength(1);
    expect(gonderilen[0]).toMatchObject({ yol: '/roller', govde: { ad: 'Mal Kabul', baslangicRolId: 1, acilisSayfasi: '/stok' } });
    expect(gonderilen[0]!.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    expect((screen.getByRole('combobox', { name: 'Rol' }) as HTMLSelectElement).value).toBe('9');
    expect(screen.getByRole('region', { name: 'Mal Kabul rolü' }).textContent).toContain('Depo rolünün bütün yetkileri bunda da var.');
  });

  it('bos rol: baslangic null gider; ad bossa istek gitmez; sunucunun ad hatasi alanin altinda kalir ve pencere kapanmaz', async () => {
    const { gonderilen } = ac(matris(DEPO, YONETICI), () => json(409, { kod: 'CAKISMA', mesaj: 'Bu adla bir rol zaten var.', alan: 'ad' }));
    await matrisGelsin();
    fireEvent.click(screen.getByRole('button', { name: 'Rol ekle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rolü aç' }));
    expect(await screen.findByText('Rol adını yazın.')).toBeTruthy();
    expect(gonderilen).toHaveLength(0);
    yaz(/^Ad/, 'depo');
    fireEvent.click(screen.getByRole('button', { name: 'Rolü aç' }));
    expect(await screen.findByText('Bu adla bir rol zaten var.')).toBeTruthy();
    expect(alan(/^Ad/).getAttribute('aria-invalid')).toBe('true');
    expect(gonderilen[0]!.govde).toEqual({ ad: 'depo', baslangicRolId: null, acilisSayfasi: null });
  });

  it('rol acilinca oteki ekranlarin rol listeleri eskimis sayilir', async () => {
    const { istemci, sunucu } = ac(matris(DEPO, YONETICI), () => json(200, { ...sunucu.matris, rolId: 1 }));
    istemci.setQueryData(['kisiler', 'roller'], { roller: [] });
    await matrisGelsin();
    fireEvent.click(screen.getByRole('button', { name: 'Rol ekle' }));
    yaz(/^Ad/, 'Yeni');
    fireEvent.click(screen.getByRole('button', { name: 'Rolü aç' }));
    await waitFor(() => expect(istemci.getQueryState(['kisiler', 'roller'])?.isInvalidated).toBe(true));
  });

  it('yerlesik ve yonetici rolunde Duzenle ve Sil yoktur; ekrandan acilan rolde kaynaktan eksik yetkiler adiyla yazar', async () => {
    ac(matris(DEPO, YONETICI, YARDIMCI));
    await matrisGelsin();
    for (const id of [1, 2]) {
      rolSec(id);
      expect(screen.queryByRole('button', { name: 'Düzenle' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Sil' })).toBeNull();
    }
    rolSec(3);
    // Etkisiz eski anahtar (stok.tanim) eksik sayılmaz.
    const bolge = within(screen.getByRole('region', { name: 'Depo Yardımcısı rolü' }));
    expect(bolge.getByText('Depo rolünde olup bu rolde olmayan yetkiler')).toBeTruthy();
    expect(bolge.getAllByRole('listitem', { hidden: true }).map((s) => s.textContent)).toEqual(['Stok çıkışı', 'Personel sayfasını görme']);
  });

  it('duzenleme okunan surumu gonderir; kayit baskasinca degistiyse "Kaydi yenile" guncel adi ve surumu getirir', async () => {
    const { gonderilen, sunucu } = ac(matris(DEPO, YONETICI, YARDIMCI), (g) => {
      if ((g.govde as { surum: number }).surum === 4) {
        sunucu.matris = matris(DEPO, YONETICI, { ...YARDIMCI, ad: 'Depo Destek', surum: 5 });
        return json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başkası tarafından değiştirildi.', ayrinti: { neden: 'eski-surum' } });
      }
      return json(200, matris(DEPO, YONETICI, { ...YARDIMCI, ad: 'Depo Destek 2', surum: 6 }));
    });
    await matrisGelsin();
    rolSec(3);
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    // Rolün görmediği sayfa seçenek değildir.
    expect(secenekler(alan(/^Açılış sayfası/))).toEqual(['Ana sayfa', 'Stok Merkezi']);
    yaz(/^Ad/, 'Yardımcı');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydı yenile' }));
    await waitFor(() => expect((alan(/^Ad/) as unknown as HTMLInputElement).value).toBe('Depo Destek'));
    yaz(/^Ad/, 'Depo Destek 2');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gonderilen.map((g) => [g.yol, g.govde])).toEqual([
      ['/roller/3/duzenle', { ad: 'Yardımcı', acilisSayfasi: null, surum: 4 }],
      ['/roller/3/duzenle', { ad: 'Depo Destek 2', acilisSayfasi: null, surum: 5 }],
    ]);
  });

  it('duzenlemede rolun artik gormedigi secili sayfa kaybolmaz, adiyla ve notuyla kalir', async () => {
    ac(matris(DEPO, YONETICI, { ...YARDIMCI, acilisSayfasi: '/personel' }));
    await matrisGelsin();
    rolSec(3);
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    expect(alan(/^Açılış sayfası/).value).toBe('/personel');
    expect(secenekler(alan(/^Açılış sayfası/))).toEqual(['Ana sayfa', 'Stok Merkezi', 'Personel (rol artık görmüyor)']);
  });

  it('"Rol ekle" matriste secili rolle acilir; secili rol yonetici ise bos baslar', async () => {
    ac(matris(DEPO, YONETICI));
    await matrisGelsin();
    rolSec(1);
    fireEvent.click(screen.getByRole('button', { name: 'Rol ekle' }));
    expect([alan(/^Başlangıç rolü/).value, alan(/^Açılış sayfası/).value]).toEqual(['1', '/stok']);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Vazgeç' }));
    rolSec(2);
    fireEvent.click(screen.getByRole('button', { name: 'Rol ekle' }));
    expect(alan(/^Başlangıç rolü/).value).toBe('');
  });

  it('silme once sorar; kullanilan rolde neden pencerede kalir; silinen rol secimden duser, butun roller gorunur', async () => {
    let kullanimda = true;
    const { gonderilen, sunucu } = ac(matris(DEPO, YONETICI, YARDIMCI), () => {
      if (kullanimda) return json(409, { kod: 'BAGIMLI_KAYIT', mesaj: 'Rol kullanımda, silinmez. Kullanıldığı yerler: Rolü taşıyan kişiler 1.' });
      sunucu.matris = matris(DEPO, YONETICI);
      return json(200, sunucu.matris);
    });
    await matrisGelsin();
    rolSec(3);
    fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
    expect(gonderilen).toHaveLength(0);
    const onayla = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Sil' }));
    onayla();
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toBe('Rol kullanımda, silinmez. Kullanıldığı yerler: Rolü taşıyan kişiler 1.');
    kullanimda = false;
    onayla();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(gonderilen.map((g) => g.yol)).toEqual(['/roller/3/sil', '/roller/3/sil']);
    expect(within(await matrisGelsin()).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['İşlem', 'Depo', 'Yönetici']);
  });
});

acikFormSinavi('Rol penceresi', {
  ac: async () => {
    const m = matris(DEPO, YONETICI, YARDIMCI);
    ac(m);
    const d = cakismaSunucusu({ oku: (y) => y === '/rol-islemleri', yeni: matris(DEPO, YONETICI, { ...YARDIMCI, acilisSayfasi: '/stok', surum: 5 }), yaz: /roller\/3\/duzenle$/, yeniSurum: 5 });
    await matrisGelsin();
    rolSec(3);
    fireEvent.click(screen.getByRole('button', { name: 'Düzenle' }));
    return d;
  },
  yaz: () => { yaz(/^Ad/, 'ORN-Yeni ad'); },
  kaydet: () => { fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); },
  gorur: () => { expect(alan(/^Açılış sayfası/).value).toBe('/stok'); },
});
