import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MOTOR_HAZIRLANIYOR } from '../motor.ts';
import { IK_OKUYAN, ikAc } from '../test-ortak.tsx';

// Rota IkYeni'yi, IkYeni de parçayı tembel yükler; ilk testin findBy beklemesi (1 sn) soğuk dönüşümü de ödemesin diye
// modüller testlerden önce yüklenir.
beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });
const govdesi = (g: unknown) => g as Record<string, unknown>;

describe('P3 bordro', () => {
  it('ayın çalışanları listelenir; çıkmış kişi yoktur', async () => {
    ikAc('/ik/bordro/2026-09');
    const tablo = await screen.findByRole('table', { name: 'Eylül 2026 bordrosu' });
    expect(within(tablo).getByText('Mehmet Deneme')).toBeTruthy();
    expect(within(tablo).getByText('Ayşe Örnek')).toBeTruthy();
    expect(within(tablo).queryByText('Can Sınama')).toBeNull();
    expect(screen.queryByText(MOTOR_HAZIRLANIYOR)).toBeNull();
  });

  it('izinli: kesinleştirme ayın adıyla sorar; vazgeçilince kayıt gitmez, onaylanınca yalnız girdiler sunucuya gider', async () => {
    const { yazmalar } = ikAc('/ik/bordro/2026-09');
    fireEvent.click(await screen.findByRole('button', { name: 'Dönemi kesinleştir' }));
    const soru = await screen.findByRole('dialog', { name: 'Eylül 2026 bordrosu kesinleştirilsin mi?' });
    expect(within(soru).getByText(/^2 çalışan, bankaya ödenecek/)).toBeTruthy();
    const satir = screen.getByRole('table', { name: 'Eylül 2026 bordrosu' }).querySelector('tfoot tr')!;
    const tutar = /ödenecek (.+?)\. Kesinleşen/.exec(soru.textContent ?? '')![1]!;
    expect(satir.children[satir.children.length - 3]!.textContent).toBe(tutar);
    fireEvent.click(within(soru).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazmalar).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Dönemi kesinleştir' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Eylül 2026 bordrosunu kesinleştir' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]?.yol).toBe('/ik/bordro/2026-09/kesinlestir');
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const girdiler = govdesi(yazmalar[0]?.govde)['girdiler'] as Record<string, Record<string, unknown>>;
    expect(Object.keys(girdiler).sort()).toEqual(['emp_a', 'emp_b']);
    expect(girdiler['emp_b']?.['brut']).toBe(40000);
    expect(Object.keys(girdiler['emp_b'] ?? {})).not.toContain('net');
  });

  it('izinli: hücre değişince taslak rozeti çıkar, geri alınca kalkar', async () => {
    ikAc('/ik/bordro/2026-09');
    const hucre = await screen.findByRole('spinbutton', { name: 'Mehmet Deneme ek ödeme' });
    fireEvent.change(hucre, { target: { value: '1000' } });
    fireEvent.blur(hucre);
    expect(await screen.findByText('Kaydedilmemiş değişiklik var')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri geri al' }));
    await waitFor(() => { expect(screen.queryByText('Kaydedilmemiş değişiklik var')).toBeNull(); });
  });

  it('reddedilen: salt okuyan yazma düğmelerini görmez, hücreler kapalıdır', async () => {
    const { yazmalar } = ikAc('/ik/bordro/2026-09', { kullanici: IK_OKUYAN });
    expect(await screen.findByRole('table', { name: 'Eylül 2026 bordrosu' })).toBeTruthy();
    expect(dugme('Dönemi kesinleştir')).toBeNull();
    expect(dugme('Toplu ücret güncelle')).toBeNull();
    expect((screen.getByRole('spinbutton', { name: 'Mehmet Deneme ek ödeme' }) as HTMLInputElement).disabled).toBe(true);
    expect(yazmalar).toHaveLength(0);
  });
});

describe('P3 bordro ayı', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-10-06T10:00:00+03:00')); });
  afterEach(() => { vi.useRealTimers(); });

  it('geçen ayın bordro işi geçen ayı açar; bitmiş ayda uyarı yoktur', async () => {
    ikAc('/ik/yapilacaklar');
    const is = (await screen.findByText('Eylül 2026 bordrosunu kesinleştirin')).closest('li') as HTMLElement;
    fireEvent.click(within(is).getByRole('button', { name: 'Bordroyu aç' }));
    expect(await screen.findByRole('table', { name: 'Eylül 2026 bordrosu' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dönemi kesinleştir' }));
    expect(within(await screen.findByRole('dialog')).queryByText(/Bu ay daha bitmedi/)).toBeNull();
  });

  it('bitmemiş ay kesinleştirilirken uyarı gösterilir', async () => {
    ikAc('/ik/bordro/2026-10');
    fireEvent.click(await screen.findByRole('button', { name: 'Dönemi kesinleştir' }));
    expect(within(await screen.findByRole('dialog')).getByText(/Bu ay daha bitmedi/)).toBeTruthy();
  });
});

describe('P3 hesaplamalar ve maliyet planı', () => {
  it('brüt → net sonucu motordan gelir; sekme adresten açılır', async () => {
    ikAc('/ik/hesaplamalar/netbrut');
    expect(await screen.findByRole('button', { name: 'Net → brüt', pressed: true })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Brüt → net' }));
    expect(await screen.findAllByText('Toplam işveren maliyeti')).not.toHaveLength(0);
  });

  it('maliyet planı kişileri ve yükümlülükleri gösterir', async () => {
    ikAc('/ik/maliyet-plani');
    expect(await screen.findByRole('heading', { name: 'Maliyet planı', level: 2 })).toBeTruthy();
    expect(await screen.findByText('Kıdem tazminatı karşılığı')).toBeTruthy();
  });
});

describe('P3 ayarlar', () => {
  it('1942 a: şirket adı alanı yoktur; ad Sistem Ayarları\'ndan gelir, İK ayarındaki eski ad okunmaz', async () => {
    ikAc('/ik/ayarlar');
    expect(await screen.findByText("Şirket adı Sistem Ayarları > Firma adı'ndan gelir: Deneme Firma.")).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Şirket adı' })).toBeNull();
  });

  it('izinli: genel ayar kaydı sürümle gider', async () => {
    const { yazmalar } = ikAc('/ik/ayarlar');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Cumartesi iş günü sayılsın' }));
    expect(screen.getByText('1 kaydedilmemiş değişiklik')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ayarları kaydet' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    expect(yazmalar[0]?.yol).toBe('/ik/ayarlar/kaydet');
    const g = govdesi(yazmalar[0]?.govde);
    expect(g['surum']).toBe(7);
    expect(govdesi(g['govde'])['cumartesiIsGunu']).toBe(true);
  });

  it('izinli: dönemli değer seçili dönemin parametresine yazılır', async () => {
    const { yazmalar } = ikAc('/ik/ayarlar');
    fireEvent.click(await screen.findByRole('button', { name: 'Ücret, vergi ve SGK' }));
    fireEvent.change(await screen.findByRole('spinbutton', { name: /Brüt asgari ücret/ }), { target: { value: '12345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ayarları kaydet' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
    const govde = govdesi(govdesi(yazmalar[0]?.govde)['govde']);
    const donemler = govde['donemler'] as { params: Record<string, unknown> }[];
    expect(donemler.some((d) => d.params['asgariBrut'] === 12345)).toBe(true);
  });

  it('reddedilen: salt okuyan kaydet ve dönem düğmelerini görmez, alanlar kapalıdır', async () => {
    ikAc('/ik/ayarlar', { kullanici: IK_OKUYAN });
    expect((await screen.findByRole('checkbox', { name: 'Cumartesi iş günü sayılsın' }) as HTMLInputElement).disabled).toBe(true);
    expect(dugme('Ayarları kaydet')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ücret, vergi ve SGK' }));
    expect(await screen.findByRole('button', { name: 'Bu dönemle hesap dene' })).toBeTruthy();
    expect(dugme('Yeni dönem')).toBeNull();
    expect(dugme('Dönemleri yönet')).toBeNull();
  });
});

describe('P3 kişi sayfası parçaları', () => {
  it('ücret sekmesinde bu ayın bordro tahmini görünür', async () => {
    ikAc('/ik/calisan/emp_b');
    fireEvent.click(await screen.findByRole('tab', { name: 'Ücret' }));
    expect(await screen.findByRole('region', { name: /bordro tahmini$/ })).toBeTruthy();
  });
});
