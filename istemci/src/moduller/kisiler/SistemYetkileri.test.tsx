import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { ETKISIZ_ISLEMLER, VERI_ISLEMLERI, islemMi } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { RolIslemleriCevabi } from '#paylasilan/sozlesme/kisiler.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { SistemYetkileri } from './SistemYetkileri.tsx';
import { ONAY_ISLEMLERI, SISTEM_ISLERI, onaylayaniYok } from './sistem-yetkileri.ts';

// 4100 a: Personel > Sistem yetkileri. Onaylama yetkisi A, uygulama yetkisi R; harf rol_islemi'den okunur. Harfe basmak yetkiyi
// verir ya da alır (madde 2 b), yalnız bütün yetkileri veren role sahip kişi (ayarlar.yaz işareti, kart #684).
const YONETEN: Kullanici = { id: 1, ad: 'ORN-Yonetici', islemler: ['kisiler.rol-yonet', 'ayarlar.yaz', 'sayfa.personel'] };
const GOREN: Kullanici = { id: 2, ad: 'ORN-Insan Kaynaklari', islemler: ['kisiler.rol-yonet', 'sayfa.personel'] };

const MATRIS: RolIslemleriCevabi = {
  islemler: [],
  roller: [
    { id: 1, ad: 'Yönetici', yonetici: true, islemler: [...VERI_ISLEMLERI], yerlesik: true, acilisSayfasi: null, baslangicRolId: null, surum: 1 },
    { id: 5, ad: 'Satın alma', yonetici: false, islemler: ['satin-alma.oku', 'satin-alma.talep-ac', 'satin-alma.yaz'], yerlesik: true, acilisSayfasi: null, baslangicRolId: null, surum: 1 },
    { id: 6, ad: 'Üretim müdürü', yonetici: false, islemler: ['satin-alma.onayla', 'satin-alma.talep-ac', 'rota.onayla'], yerlesik: true, acilisSayfasi: null, baslangicRolId: null, surum: 1 },
    { id: 7, ad: 'Operatör', yonetici: false, islemler: ['terminal.uret'], yerlesik: true, acilisSayfasi: null, baslangicRolId: null, surum: 1 },
  ],
};

function sunucuKur(kullanici: Kullanici) {
  const istekler: { yol: string; govde: unknown }[] = [];
  let matris = MATRIS;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: { body?: string }) => {
    const yol = adres.replace('/api', '');
    const govde = secenek?.body === undefined ? undefined : JSON.parse(secenek.body) as { islem: string; verildi: boolean };
    istekler.push({ yol, govde });
    const cevap = (g: unknown) => new Response(JSON.stringify(g), { status: 200 });
    if (yol === '/oturum') return cevap({ kullanici } satisfies OturumCevabi);
    if (yol === '/rol-islemleri') return cevap(matris);
    const m = /^\/roller\/(\d+)\/islem-degistir$/.exec(yol);
    if (m && govde) {
      matris = { ...matris, roller: matris.roller.map((r) => (r.id !== Number(m[1]) ? r : {
        ...r, islemler: govde.verildi ? [...r.islemler, govde.islem] : r.islemler.filter((i) => i !== govde.islem),
      })) };
      return cevap(matris);
    }
    return new Response('{}', { status: 404 });
  }));
  return istekler;
}

function ac() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}>
      <MemoryRouter><BildirimSaglayici><SistemYetkileri /></BildirimSaglayici></MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Sistem yetkileri (RACI)', () => {
  it('onaylama yetkisi A, uygulama yetkisi R; okuma yetkisi ve bayraklı rol matrise girmez', async () => {
    sunucuKur(GOREN);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Sistem yetkileri matrisi' });
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['İş (sistem yetkisi)', 'Satın alma', 'Üretim müdürü', 'Operatör']);
    expect(within(tablo).getByLabelText('Satın almayı onaylama, Üretim müdürü: Onaylama yetkisi var').textContent).toBe('A');
    expect(within(tablo).getByLabelText('Satın almayı onaylama, Satın alma: yetkisi yok')).toBeTruthy();
    expect(within(tablo).getByLabelText('Satın alma talebi açma, Satın alma: Uygulama yetkisi var').textContent).toBe('R');
    expect(within(tablo).queryByText('Satın almayı görme')).toBeNull();
  });

  it('düzenleyemeyen hücreye basamaz; yetkileri yalnız bütün yetkileri veren kişinin değiştirdiği yazar', async () => {
    sunucuKur(GOREN);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Sistem yetkileri matrisi' });
    expect(within(tablo).queryAllByRole('button')).toEqual([]);
    expect(screen.getByText(/Yetkiyi yalnız bütün yetkileri veren role sahip kişi değiştirir/)).toBeTruthy();
  });

  it('4100 madde 2 b: düzenleyen harfe basınca rolün yetkisi alınır, boş hücreye basınca verilir; aynı uç kullanılır', async () => {
    const istekler = sunucuKur(YONETEN);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: /^Satın almayı onaylama, Üretim müdürü: Onaylama yetkisi var/ }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/roller/6/islem-degistir')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/roller/6/islem-degistir')?.govde).toEqual({ islem: 'satin-alma.onayla', verildi: false });
    fireEvent.click(await screen.findByRole('button', { name: /^Satın almayı onaylama, Satın alma: yetkisi yok/ }));
    await waitFor(() => { expect(istekler.some((i) => i.yol === '/roller/5/islem-degistir')).toBe(true); });
    expect(istekler.find((i) => i.yol === '/roller/5/islem-degistir')?.govde).toEqual({ islem: 'satin-alma.onayla', verildi: true });
    expect(await screen.findByRole('button', { name: /^Satın almayı onaylama, Satın alma: Onaylama yetkisi var/ })).toBeTruthy();
  });

  it('onaylayanı olmayan onay işleri uyarıda sayılır; modül süzgeci daraltır', async () => {
    sunucuKur(GOREN);
    ac();
    await screen.findByRole('table', { name: 'Sistem yetkileri matrisi' });
    expect(screen.getByRole('status').textContent).toMatch(new RegExp(`^${String(ONAY_ISLEMLERI.length - 2)} onaylama işinde onaylayan rol yok`));
    fireEvent.change(screen.getByLabelText('Modül'), { target: { value: 'satin-alma' } });
    await waitFor(() => { expect(screen.queryByRole('status')).toBeNull(); });
    expect(screen.queryByText('Rotayı onaylama')).toBeNull();
  });

  it('KIS-5: uyarıdaki düğme yalnız onaylayanı olmayan işleri bütün rollerle açar; rol buradan seçilir ve satır görünür kalır', async () => {
    const istekler = sunucuKur(YONETEN);
    ac();
    fireEvent.click(await screen.findByRole('button', { name: 'Bu işlere rol seç' }));
    expect(screen.queryByText('Satın almayı onaylama')).toBeNull();
    expect(screen.queryByText('Uygulama', { selector: 'small' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /^Malzeme kartını onaylama, Satın alma: yetkisi yok/ }));
    await waitFor(() => { expect(istekler.find((i) => i.yol === '/roller/5/islem-degistir')?.govde).toEqual({ islem: 'malzemeler.onayla', verildi: true }); });
    expect(await screen.findByRole('button', { name: /^Malzeme kartını onaylama, Satın alma: Onaylama yetkisi var/ })).toBeTruthy();
    expect([screen.getByLabelText('Tür'), screen.getByLabelText('Kimsede olmayan işler')].map((e) => (e as HTMLInputElement).disabled)).toEqual([true, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Bütün işlere dön' }));
    expect(screen.getByText('Satın almayı onaylama')).toBeTruthy();
  });

  it('tür süzgeci satırları daraltır; rol sütunu yalnız görünen işlerde yetkisi olan role açılır', async () => {
    sunucuKur(GOREN);
    ac();
    const tablo = await screen.findByRole('table', { name: 'Sistem yetkileri matrisi' });
    const sutunlar = () => within(tablo).getAllByRole('columnheader').map((h) => h.textContent);
    expect(within(tablo).getByText('Satın alma talebi açma')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: 'onay' } });
    await waitFor(() => { expect(within(tablo).queryByText('Satın alma talebi açma')).toBeNull(); });
    expect(within(tablo).getByText('Satın almayı onaylama')).toBeTruthy();
    expect(sutunlar()).toEqual(['İş (sistem yetkisi)', 'Üretim müdürü']);
    fireEvent.change(screen.getByLabelText('Tür'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Modül'), { target: { value: 'satin-alma' } });
    await waitFor(() => { expect(sutunlar()).toEqual(['İş (sistem yetkisi)', 'Satın alma', 'Üretim müdürü']); });
  });
});

describe('Sistem yetkileri kuralları', () => {
  it('onay listesi kayıtlı, etkisiz olmayan işlemlerdir; okuma işi listede yok; onaylayanı yok yalnız onay işine bakar', () => {
    for (const i of ONAY_ISLEMLERI) {
      expect(islemMi(i), i).toBe(true);
      expect(ETKISIZ_ISLEMLER.includes(i), i).toBe(false);
    }
    expect(SISTEM_ISLERI.some((i) => i.islem.endsWith('.oku'))).toBe(false);
    expect(ETKISIZ_ISLEMLER.length).toBeGreaterThan(0);
    for (const e of ETKISIZ_ISLEMLER) expect(SISTEM_ISLERI.some((i) => i.islem === e), e).toBe(false);
    expect(SISTEM_ISLERI.find((i) => i.islem === 'finans.onay-ayar')?.tur).toBe('uygulama');
    expect(SISTEM_ISLERI.find((i) => i.islem === 'satin-alma.onayla')?.tur).toBe('onay');
    const isler = SISTEM_ISLERI.filter((i) => i.islem === 'satin-alma.onayla' || i.islem === 'satin-alma.yaz');
    expect(onaylayaniYok(isler, [{ islemler: ['satin-alma.yaz'] }]).map((i) => i.islem)).toEqual(['satin-alma.onayla']);
    expect(onaylayaniYok(isler, [{ islemler: ['satin-alma.onayla'] }])).toEqual([]);
  });
});
