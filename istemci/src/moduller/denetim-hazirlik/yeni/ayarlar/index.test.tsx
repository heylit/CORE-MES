import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { ORNEK_PROFIL_ADI, ornekProfil } from '../kurallar/profil.ts';
import { baglamlaAc, ornekDepo, sahteSunucu } from '../test-ortak.tsx';
import type { Depo } from '../tipler.ts';
import { Ayarlar } from './index.tsx';

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:deneme');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const dolu = (): Depo => {
  const d = ornekDepo();
  d.data[d.active] = ornekProfil();
  return d;
};

describe('Ayarlar (izinli: yönetici)', () => {
  it('firma bilgisi yazdıkça değişir; firma adı girilmez, Sistem Ayarları\'ndan gelir; profil eklenir, açılır ve onayla silinir', async () => {
    sahteSunucu({ depo: dolu() });
    await baglamlaAc(<Ayarlar />, 'profil');
    const tesis = await screen.findByLabelText('Tesis / saha');
    expect(screen.queryByLabelText('Firma adı')).toBeNull();
    expect(screen.getByText("Firma adı Sistem Ayarları > Firma bilgileri'nden gelir; henüz girilmedi.")).toBeTruthy();
    fireEvent.change(tesis, { target: { value: 'Deneme Saha' } });
    expect((screen.getByLabelText('Tesis / saha') as HTMLInputElement).value).toBe('Deneme Saha');
    fireEvent.click(screen.getByRole('button', { name: 'Yeni profil' }));
    expect(await screen.findByText('Yeni profil açıldı')).toBeTruthy();
    expect(screen.getByText('Adsız profil')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Aç' }));
    expect(await screen.findByText(`${ORNEK_PROFIL_ADI} açıldı`)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Adsız profil profilini sil' }));
    // Prototipteki gibi satırda sorulur; pencere açılmaz.
    expect(screen.queryByRole('dialog')).toBeNull();
    const onay = screen.getByRole('alert');
    expect(onay.textContent).toContain('Silinsin mi?');
    fireEvent.click(within(onay).getByRole('button', { name: 'Sil' }));
    expect(screen.queryByText('Adsız profil')).toBeNull();
    expect(screen.queryByRole('button', { name: /profilini sil$/ })).toBeNull();
  });

  it('seçerek sıfırlama onayla yapılır ve geri alınabilir', async () => {
    sahteSunucu({ depo: dolu() });
    await baglamlaAc(<Ayarlar />, 'profil');
    expect((await screen.findByLabelText('Tesis / saha') as HTMLInputElement).value).not.toBe('');
    expect((screen.getByRole('button', { name: 'Seçilenleri sıfırla' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Firma bilgileri'));
    fireEvent.click(screen.getByRole('button', { name: 'Seçilenleri sıfırla' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(screen.getByRole('alert')).getByRole('button', { name: 'Sıfırla' }));
    expect((screen.getByLabelText('Tesis / saha') as HTMLInputElement).value).toBe('');
    expect(await screen.findByText('Seçilen alanlar sıfırlandı')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    expect((screen.getByLabelText('Tesis / saha') as HTMLInputElement).value).not.toBe('');
  });
});

describe('Ayarlar (reddedilen)', () => {
  it('yazarda yıkıcı işlemler (sil, sıfırla, yedek yükle) yok; yedek indirme ve yeni profil var', async () => {
    const depo = dolu();
    depo.order.push('ikinci');
    depo.data['ikinci'] = ornekProfil();
    sahteSunucu({ depo, yazabilir: true, yonetici: false });
    await baglamlaAc(<Ayarlar />, 'profil');
    await screen.findByLabelText('Tesis / saha');
    expect(screen.queryByRole('heading', { name: 'Sıfırlama' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Yedek yükle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /profilini sil$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Tüm profilleri yedekle' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeni profil' })).toBeTruthy();
  });

  it('okuyucuda alanlar kilitli, profil ve yazma düğmeleri yok; program değiştirme açık', async () => {
    sahteSunucu({ depo: dolu(), yazabilir: false, yonetici: false });
    await baglamlaAc(<Ayarlar />, 'profil');
    expect((await screen.findByLabelText('Tesis / saha') as HTMLInputElement).disabled).toBe(true);
    for (const ad of ['Yeni profil', 'Bu profili kopyala', 'Yedek yükle']) expect(screen.queryByRole('button', { name: ad })).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Bu programa geç' })[0] as HTMLElement);
    expect(screen.getAllByText('Açık').length).toBeGreaterThan(0);
  });
});
