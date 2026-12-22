import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import type { AdetOnizlemeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayfasiAc, json, ornekDurum, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { EMIR_KOMUTLARI } from '../../emir-komutlari.ts';
import { anahtarlar } from '../veri.ts';
import { adetMenuNedeni } from './AdetPenceresi.tsx';
import { emirOkumasiniYenile } from './UretimEmirleriIcin.tsx';

// 4474: başlamamış emrin adedi. Malzeme ve uyarılar uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ONIZLEME: AdetOnizlemeCevabi = {
  surum: 1, adet: 4, engel: null,
  ihtiyac: [{ malzemeNo: 7, kod: 'ORN-HAM-1', ad: 'Deneme çubuk', birim: 'kg', eski: '20', yeni: '8' }],
  uyarilar: ['ORN-SIP-1 kaleminde 6 adet açıkta kalır.'], planBayat: true,
  serbestKalan: [{ malzemeNo: 7, kod: 'ORN-HAM-1', miktar: '12' }],
};

const ac = async (onizleme: AdetOnizlemeCevabi | (() => Response | Promise<Response>), kayit = () => json(200, {})) => {
  const istekler = sunucuKur(YONETICI, {
    durum: () => json(200, ornekDurum()),
    // Sahte sunucunun tipi eşzamanlı cevap ister; gecikmeli cevap (bayat sonuç testi) fetch içinde beklenir.
    yazmalar: {
      'GET /adimli-emirler/61/adet-onizleme': (typeof onizleme === 'function' ? onizleme : () => json(200, onizleme)) as () => Response,
      'POST /adimli-emirler/61/adet': kayit,
    },
  });
  emirSayfasiAc(61);
  const b = await screen.findByRole('region', { name: 'Emir sayfası' });
  fireEvent.click(await within(b).findByRole('button', { name: 'UE-0001 işlemleri' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Adedi değiştir' }));
  const pencere = await screen.findByRole('dialog', { name: 'UE-0001 adedini değiştir' });
  return { istekler, pencere };
};
const kaydetDugmesi = (p: HTMLElement) => within(p).getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement;
const doldur = (p: HTMLElement, adet: string, neden: string) => {
  fireEvent.change(within(p).getByLabelText(/^Yeni adet/), { target: { value: adet } });
  fireEvent.change(within(p).getByLabelText(/^Neden/), { target: { value: neden } });
};

describe('4474 adedi değiştir', () => {
  it('menü nedeni: kapalı, parti ve başlamış emirde kapalı; taslakta açık', () => {
    const o = { status: 'taslak' as const, parentId: null };
    expect(adetMenuNedeni(o, false)).toBeNull();
    expect(adetMenuNedeni({ ...o, status: 'tamam' }, false)).toBe('Kapalı emrin adedi değişmez.');
    expect(adetMenuNedeni({ ...o, status: 'iptal' }, false)).toBe('Kapalı emrin adedi değişmez.');
    expect(adetMenuNedeni({ ...o, parentId: '60' }, false)).toBe('Ana emre geri katıp yeniden bölün.');
    expect(adetMenuNedeni(o, true)).toBe('Ana emre geri katıp yeniden bölün.');
    expect(adetMenuNedeni({ ...o, ustKayit: true }, false)).toBe('Ana emre geri katıp yeniden bölün.');
    expect(adetMenuNedeni({ ...o, status: 'uretimde' }, false)).toMatch(/^Üretim başladı/);
  });

  it('bugünkü adet salt okunur; adet ve neden yokken Kaydet kapalı; sonuç ihtiyaç, serbest kalan ve uyarıyı gösterir', async () => {
    const { pencere } = await ac(ONIZLEME);
    const bugun = within(pencere).getByRole('group', { name: 'Bugünkü adet' });
    expect(bugun.textContent).toBe('10');
    expect(within(bugun).queryByRole('spinbutton')).toBeNull();
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/^Yeni adet/), { target: { value: '4' } });
    await within(pencere).findByText('Fazla ayrılan 12 ORN-HAM-1 serbest kalır.');
    expect(within(pencere).getByRole('table', { name: 'Hammadde ihtiyacı' })).toBeTruthy();
    expect(within(pencere).getByText('ORN-SIP-1 kaleminde 6 adet açıkta kalır.')).toBeTruthy();
    expect(within(pencere).getByText(/Plan “güncel değil”/)).toBeTruthy();
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    fireEvent.change(within(pencere).getByLabelText(/^Neden/), { target: { value: 'Müşteri azalttı' } });
    await waitFor(() => { expect(kaydetDugmesi(pencere).disabled).toBe(false); });
  });

  it('bugünkü adetle aynı ya da geçersiz adet kaydedilmez', async () => {
    const { pencere } = await ac({ ...ONIZLEME, adet: 10 });
    doldur(pencere, '10', 'deneme');
    expect(await within(pencere).findByText('Bugünkü adetle aynı.')).toBeTruthy();
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    doldur(pencere, '0', 'deneme');
    expect(await within(pencere).findByText('Adet 1 ile 1.000.000 arasında tam sayı olmalı.')).toBeTruthy();
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
  });

  it('engel gelince nedeni yazılı ve Kaydet kapalı', async () => {
    const { istekler, pencere } = await ac({ ...ONIZLEME, engel: 'Op 20 terminalde; önce Üretim\'den geri çekin.' });
    doldur(pencere, '4', 'deneme');
    await within(pencere).findByText('Op 20 terminalde; önce Üretim\'den geri çekin.');
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    fireEvent.click(kaydetDugmesi(pencere));
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
  });

  it('kaydet adet, neden ve sürümle gider; 409 iletisi pencerede kalır', async () => {
    const { istekler, pencere } = await ac(ONIZLEME, () => json(409, { kod: 'CAKISMA', mesaj: 'Emre malzeme çıkmış; önce geri alın.' }));
    doldur(pencere, '4', '  Müşteri azalttı ');
    await waitFor(() => { expect(kaydetDugmesi(pencere).disabled).toBe(false); });
    fireEvent.click(kaydetDugmesi(pencere));
    await waitFor(() => {
      expect(istekler.find((i) => i.yontem === 'POST' && i.yol === '/adimli-emirler/61/adet')?.govde).toEqual({ adet: 4, neden: 'Müşteri azalttı', surum: 1 });
    });
    expect(await within(pencere).findByText(/Emre malzeme çıkmış; önce geri alın\./)).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'UE-0001 adedini değiştir' })).toBeTruthy();
  });

  it('başarıda pencere kapanır ve eski ile yeni adet bildirilir', async () => {
    const { pencere } = await ac(ONIZLEME);
    doldur(pencere, '4', 'Müşteri azalttı');
    await waitFor(() => { expect(kaydetDugmesi(pencere).disabled).toBe(false); });
    fireEvent.click(kaydetDugmesi(pencere));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'UE-0001 adedini değiştir' })).toBeNull(); });
    expect(await screen.findByText('Emir adedi değişti: 10 → 4.')).toBeTruthy();
  });

  it('üretimdeki emirde menü pasif ve nedeni görünür', async () => {
    sunucuKur(YONETICI, {
      durum: () => {
        const d = ornekDurum();
        return json(200, { ...d, emirler: d.emirler && { ...d.emirler, orders: d.emirler.orders.map((o) => ({ ...o, status: 'uretimde' as const })) } });
      },
    });
    emirSayfasiAc(61);
    const b = await screen.findByRole('region', { name: 'Emir sayfası' });
    fireEvent.click(await within(b).findByRole('button', { name: 'UE-0001 işlemleri' }));
    const oge = screen.getByRole('menuitem', { name: /Adedi değiştir/ });
    expect(oge.getAttribute('aria-disabled') === 'true' || (oge as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Üretim başladı; adet değişmez/)).toBeTruthy();
  });

  // Test teslim bakışı (D2): her kapı önce açık hale getirilir, sonra tek koşul bozulur; Kaydet kapanmalı.
  const acikKaydet = async (p: HTMLElement, adet = '4') => {
    doldur(p, adet, 'Müşteri azalttı');
    await waitFor(() => { expect(kaydetDugmesi(p).disabled).toBe(false); });
  };
  const bekle = (ms: number) => new Promise((r) => { setTimeout(r, ms); });

  it('neden silinince Kaydet kapanır', async () => {
    const { pencere } = await ac(ONIZLEME);
    await acikKaydet(pencere);
    fireEvent.change(within(pencere).getByLabelText(/^Neden/), { target: { value: '   ' } });
    await bekle(700);
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
  });

  it('bugünkü adete dönülünce Kaydet kapanır', async () => {
    const { pencere } = await ac(ONIZLEME);
    await acikKaydet(pencere);
    fireEvent.change(within(pencere).getByLabelText(/^Yeni adet/), { target: { value: '10' } });
    await bekle(700);
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
  });

  it('yeni adette sunucu engel derse Kaydet kapanır', async () => {
    let engelli = false;
    const { pencere } = await ac(() => json(200, engelli ? { ...ONIZLEME, engel: 'Emre malzeme çıkmış; önce geri alın.' } : ONIZLEME));
    await acikKaydet(pencere);
    engelli = true;
    fireEvent.change(within(pencere).getByLabelText(/^Yeni adet/), { target: { value: '5' } });
    await within(pencere).findByText('Emre malzeme çıkmış; önce geri alın.');
    await bekle(300);
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
  });

  it('yeni adedin sonucu gelmeden (eski sonuçla) Kaydet kapalı', async () => {
    let tut = false;
    let birak = (): void => undefined;
    const { pencere } = await ac(async () => {
      if (tut) await new Promise<void>((r) => { birak = r; });
      return json(200, ONIZLEME);
    });
    await acikKaydet(pencere);
    tut = true;
    fireEvent.change(within(pencere).getByLabelText(/^Yeni adet/), { target: { value: '5' } });
    // Gecikme içinde eldeki sonuç 4 adedindir; 5 için kayıt açılmaz.
    await bekle(50);
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    await bekle(650);
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    birak();
    await waitFor(() => { expect(kaydetDugmesi(pencere).disabled).toBe(false); });
  });

  it('artışta "kendiliğinden ayırma yok" satırı çıkar, azalışta çıkmaz', async () => {
    const { pencere } = await ac({ ...ONIZLEME, serbestKalan: [] });
    doldur(pencere, '4', 'Deneme');
    await within(pencere).findByRole('table', { name: 'Hammadde ihtiyacı' });
    await bekle(400);
    expect(within(pencere).queryByText(/Artan adet için kendiliğinden ayırma yapılmaz/)).toBeNull();
    doldur(pencere, '12', 'Deneme');
    expect(await within(pencere).findByText('Artan adet için kendiliğinden ayırma yapılmaz; eksik görünür.')).toBeTruthy();
  });

  it('üst sınır: 1.000.000 geçer, 1.000.001 hata', async () => {
    const { pencere } = await ac(ONIZLEME);
    doldur(pencere, '1000001', 'Deneme');
    expect(await within(pencere).findByText('Adet 1 ile 1.000.000 arasında tam sayı olmalı.')).toBeTruthy();
    expect(kaydetDugmesi(pencere).disabled).toBe(true);
    doldur(pencere, '1000000', 'Deneme');
    await waitFor(() => { expect(within(pencere).queryByText('Adet 1 ile 1.000.000 arasında tam sayı olmalı.')).toBeNull(); });
    await waitFor(() => { expect(kaydetDugmesi(pencere).disabled).toBe(false); });
  });

  it('komut gövdesi: 0 adet ve boş neden reddedilir; geçerli girdi adet, kırpılmış neden ve sürümle', async () => {
    const hazirla = (g: Record<string, unknown>) => EMIR_KOMUTLARI['emir-adet']!.hazirla(g);
    await expect(hazirla({ id: '61', adet: 0, neden: 'Deneme', surum: 1 })).rejects.toThrow('Yeni adedi girin.');
    await expect(hazirla({ id: '61', adet: 2.5, neden: 'Deneme', surum: 1 })).rejects.toThrow('Yeni adedi girin.');
    await expect(hazirla({ id: '61', adet: 4, neden: '   ', surum: 1 })).rejects.toThrow('Neden yazın.');
    expect(await hazirla({ id: '61', adet: 4, neden: ' Deneme ', surum: 1 })).toMatchObject({ yol: '/adimli-emirler/61/adet', govde: { adet: 4, neden: 'Deneme', surum: 1 } });
  });

  // 4710: "Emri düzenle" penceresindeki "Değiştir" bu adrese gelir.
  it('adres ?islem=adet pencereyi açık getirir, Vazgeç kapatır; düzenleme yetkisi yoksa açılmaz', async () => {
    const yol = { durum: () => json(200, ornekDurum()), yazmalar: { 'GET /adimli-emirler/61/adet-onizleme': () => json(200, ONIZLEME) } };
    sunucuKur(YONETICI, yol);
    emirSayfasiAc(61, '?islem=adet');
    const pencere = await screen.findByRole('dialog', { name: 'UE-0001 adedini değiştir' });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    cleanup(); vi.unstubAllGlobals();
    sunucuKur({ ...YONETICI, islemler: YONETICI.islemler.filter((i) => i !== 'uretim-emirleri.duzenle') }, yol);
    emirSayfasiAc(61, '?islem=adet');
    await screen.findByRole('button', { name: 'UE-0001 işlemleri' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('emir Üretim Emirleri\'nde düzenlenince köprünün emir okuması bayatlar', async () => {
    const istemci = new QueryClient();
    istemci.setQueryData(anahtarlar.veri, {});
    await emirOkumasiniYenile(istemci);
    expect(istemci.getQueryState(anahtarlar.veri)?.isInvalidated).toBe(true);
  });
});
