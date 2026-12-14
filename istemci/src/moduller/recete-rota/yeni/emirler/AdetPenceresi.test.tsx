import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdetOnizlemeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayfasiAc, json, ornekDurum, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adetMenuNedeni } from './AdetPenceresi.tsx';

// 4474: başlamamış emrin adedi. Malzeme ve uyarılar uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const ONIZLEME: AdetOnizlemeCevabi = {
  surum: 1, adet: 4, engel: null,
  ihtiyac: [{ malzemeNo: 7, kod: 'ORN-HAM-1', ad: 'Deneme çubuk', birim: 'kg', eski: '20', yeni: '8' }],
  uyarilar: ['ORN-SIP-1 kaleminde 6 adet açıkta kalır.'], planBayat: true,
  serbestKalan: [{ malzemeNo: 7, kod: 'ORN-HAM-1', miktar: '12' }],
};

const ac = async (onizleme: AdetOnizlemeCevabi, kayit = () => json(200, {})) => {
  const istekler = sunucuKur(YONETICI, {
    durum: () => json(200, ornekDurum()),
    yazmalar: { 'GET /adimli-emirler/61/adet-onizleme': () => json(200, onizleme), 'POST /adimli-emirler/61/adet': kayit },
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
    const bugun = within(pencere).getByLabelText(/^Bugünkü adet/) as HTMLInputElement;
    expect(bugun.readOnly).toBe(true);
    expect(bugun.value).toBe('10');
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
    const { istekler, pencere } = await ac({ ...ONIZLEME, engel: 'Op 20 terminalde; önce Üretim Hazırlık\'tan geri çekin.' });
    doldur(pencere, '4', 'deneme');
    await within(pencere).findByText('Op 20 terminalde; önce Üretim Hazırlık\'tan geri çekin.');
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
});
