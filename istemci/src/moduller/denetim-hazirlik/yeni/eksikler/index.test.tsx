import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { EksiklerCevabi, EksikSatiri } from '#paylasilan/sozlesme/denetim-hazirlik.ts';
import { baglamlaAc, sahteSunucu } from '../test-ortak.tsx';
import { Eksikler } from './index.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const satir = (s: Partial<EksikSatiri> & Pick<EksikSatiri, 'anahtar' | 'metin' | 'durum' | 'maddeler'>): EksikSatiri =>
  ({ aciklama: null, sorumlu: null, kayitlar: [], fazla: 0, sayfa: null, ...s });
const ALET = satir({
  anahtar: 'a', durum: 'eksik', metin: '2 ölçü aletinin kalibrasyon süresi geçmiş', maddeler: [{ belge: 'iso9001', madde: '7.1.5' }, { belge: 'eydep', madde: 'Altyapı' }],
  kayitlar: [{ ad: 'ORN-KMP-1', aciklama: '3 gün geçti', yol: '/kalibrasyon?alet=1' }, { ad: 'ORN-KMP-2', aciklama: '1 gün geçti', yol: null }], fazla: 4,
  sayfa: { ad: 'Ölçü Aletleri', yol: '/kalibrasyon' },
});
const FAALIYET = satir({ anahtar: 'f', durum: 'okunamadi', metin: 'Düzeltici faaliyetler', aciklama: 'Kayıtlar okunamadı.', maddeler: [{ belge: 'iso9001', madde: '10.2' }, { belge: 'iso27001', madde: '10.2' }] });
const SAKLAMA = satir({ anahtar: 's', durum: 'gorulemiyor', metin: 'Kayıt saklama süreleri listesi', sorumlu: 'Kalite Yönetim', maddeler: [{ belge: 'iso27001', madde: '7.5.3' }] });
const TAMAM = satir({ anahtar: 't', durum: 'tamam', metin: 'Geciken iç denetim yok', maddeler: [{ belge: 'iso9001', madde: '9.2' }] });
const CEVAP: EksiklerCevabi = {
  bugun: '2030-01-15',
  belgeler: [{ belge: 'iso9001', denetim: { tarih: '2030-02-01', tur: '1. gözetim', kalanGun: 17 } }, { belge: 'as9100', denetim: null }, { belge: 'iso27001', denetim: null }, { belge: 'eydep', denetim: null }],
  satirlar: [ALET, FAALIYET, SAKLAMA, TAMAM],
};

describe('Eksikler', () => {
  it('satır belgelerinin maddelerini, kayıtları ve sayfa bağını gösterir; sayfası kapalı kayıt bağ değildir', async () => {
    sahteSunucu({ eksikler: () => CEVAP });
    await baglamlaAc(<Eksikler />, 'eksik');
    const s = (await screen.findByText(ALET.metin)).closest('.tc-dhe-satir') as HTMLElement;
    expect(within(s).getByRole('list', { name: 'Belge maddeleri' }).textContent).toBe('ISO 9001 7.1.5EYDEP Altyapı');
    expect(within(s).getByRole('link', { name: 'ORN-KMP-1' }).getAttribute('href')).toBe('/kalibrasyon?alet=1');
    expect(within(s).queryByRole('link', { name: 'ORN-KMP-2' })).toBeNull();
    expect(within(s).getByText('ve 4 kayıt daha')).toBeTruthy();
    expect(within(s).getByRole('link', { name: /^Ölçü Aletleri sayfasını aç/ }).getAttribute('href')).toBe('/kalibrasyon');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByText(/^Madde numaraları standart metninden henüz kontrol edilmedi/)).toBeTruthy();
  });

  it('belge seçilince yalnız o belgenin satırları ve sayıları kalır; okunamayan kaynak eksik sayılmaz ama listededir', async () => {
    sahteSunucu({ eksikler: () => CEVAP });
    await baglamlaAc(<Eksikler />, 'eksik');
    await screen.findByText(ALET.metin);
    expect([screen.getByText('1 eksik'), screen.getByText('1 okunamadı')]).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'ISO 27001' }));
    expect(screen.queryByText(ALET.metin)).toBeNull();
    expect(screen.getByText('0 eksik')).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Eksikler' })).getByText('Düzeltici faaliyetler')).toBeTruthy();
    expect(screen.queryByText(TAMAM.metin)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'EYDEP' }));
    expect(screen.getByText(ALET.metin)).toBeTruthy();
    expect(screen.queryByText('Düzeltici faaliyetler')).toBeNull();
  });

  it('girilmeyen denetim tarihi ve belge bitişi uydurulmaz; saklama süresi satırının sorumlusu yazar', async () => {
    sahteSunucu({ eksikler: () => CEVAP });
    await baglamlaAc(<Eksikler />, 'eksik');
    const belgeler = await screen.findByRole('list', { name: 'Belge denetimleri' });
    expect(within(belgeler).getAllByRole('listitem').map((x) => x.textContent)).toEqual([
      'ISO 9001 1. gözetim: 01.02.203017 gün kaldı', 'Denetim tarihi girilmedi: AS9100, ISO 27001, EYDEP', 'Belge bitiş tarihleri: bilinmiyor',
    ]);
    expect(screen.getByText('Sorumlu: Kalite Yönetim')).toBeTruthy();
  });

  it('liste alınamazsa hata ve yeniden deneme çıkar; "eksik yok" denmez', async () => {
    let bozuk = true;
    sahteSunucu({ eksikler: () => (bozuk ? 'hata' : { ...CEVAP, satirlar: [TAMAM] }) });
    await baglamlaAc(<Eksikler />, 'eksik');
    const yenile = await screen.findByRole('button', { name: /yenile|yeniden/i });
    expect(screen.queryByText(/eksik yok/)).toBeNull();
    bozuk = false;
    fireEvent.click(yenile);
    await waitFor(() => { expect(screen.getByText(/Okunan kayıtlarda eksik yok/)).toBeTruthy(); });
  });
});
