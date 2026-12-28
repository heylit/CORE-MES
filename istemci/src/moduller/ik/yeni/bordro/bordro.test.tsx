import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MOTOR_HAZIRLANIYOR } from '../motor.ts';
import { IK_OKUYAN, ikAc, ornekVeri } from '../test-ortak.tsx';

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
    const tutar = /ödenecek (.+?)\. Kesinleşen/.exec(soru.textContent ?? '')![1]!;
    const kurus = (metin: string | null | undefined) => Number((metin ?? '').replace(/[^\d,-]/g, '').replace(',', '.'));
    const tablo = screen.getByRole('table', { name: 'Eylül 2026 bordrosu' });
    const sutun = within(tablo).getAllByRole('columnheader').findIndex((h) => h.textContent === 'Bankaya');
    const bankalar = within(tablo).getAllByRole('row').slice(1).map((r) => kurus(r.children[sutun]?.textContent));
    expect(bankalar).toHaveLength(2);
    expect(bankalar.reduce((t, x) => t + x, 0)).toBeCloseTo(kurus(tutar), 2);
    const toplamlar = document.querySelector('dl[aria-label="Ay toplamları"]')!;
    expect([...toplamlar.querySelectorAll('dt')].find((x) => x.textContent === 'Bankaya ödenecek')?.nextElementSibling?.textContent).toBe(tutar);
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

  const kisiAc = async (ad: string) => {
    fireEvent.click(await screen.findByText(ad));
    return screen.findByRole('dialog', { name: `${ad}, Eylül 2026` });
  };
  const ekOdeme = (pencere: HTMLElement) => within(pencere).getByRole('spinbutton', { name: 'Ek ödeme' }) as HTMLInputElement;
  const bankaya = (ad: string) => (screen.getByText(ad).closest('tr') as HTMLElement).textContent;

  it('izinli: kişinin penceresinde yazılan değer dökümü hemen yeniler, Tamam ile tutulur; geri alınca kalkar', async () => {
    ikAc('/ik/bordro/2026-09');
    const pencere = await kisiAc('Mehmet Deneme');
    const once = bankaya('Mehmet Deneme');
    fireEvent.change(ekOdeme(pencere), { target: { value: '1000' } });
    expect(await within(pencere).findByText('Ek ödeme (prim, ikramiye)')).toBeTruthy();
    expect(ekOdeme(pencere).value).toBe('1000');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamam' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.getByText('Kaydedilmemiş değişiklik var')).toBeTruthy();
    expect(bankaya('Mehmet Deneme')).not.toBe(once);
    expect(bankaya('Mehmet Deneme')).toContain('Kaydedilmedi');
    fireEvent.click(screen.getByRole('button', { name: 'Değişiklikleri geri al' }));
    await waitFor(() => { expect(screen.queryByText('Kaydedilmemiş değişiklik var')).toBeNull(); });
    expect(bankaya('Mehmet Deneme')).toBe(once);
  });

  it('Vazgeç ve Kapat (X) yazılanı atar, önceki kişinin tutulan değeri kalır', async () => {
    ikAc('/ik/bordro/2026-09');
    const ilk = await kisiAc('Ayşe Örnek');
    fireEvent.change(ekOdeme(ilk), { target: { value: '500' } });
    fireEvent.click(within(ilk).getByRole('button', { name: 'Tamam' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const tutulan = bankaya('Ayşe Örnek');
    const once = bankaya('Mehmet Deneme');
    for (const ad of ['Vazgeç', 'Kapat']) {
      const pencere = await kisiAc('Mehmet Deneme');
      fireEvent.change(ekOdeme(pencere), { target: { value: '1000' } });
      fireEvent.click(within(pencere).getByRole('button', { name: ad }));
      await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
      expect(bankaya('Mehmet Deneme'), ad).toBe(once);
    }
    expect(bankaya('Ayşe Örnek')).toBe(tutulan);
  });

  it('30 günden fazla prim günü ve eksi tutar tutulamaz', async () => {
    ikAc('/ik/bordro/2026-09');
    const pencere = await kisiAc('Mehmet Deneme');
    const gun = within(pencere).getByRole('spinbutton', { name: 'Prim günü' });
    fireEvent.change(gun, { target: { value: '31' } });
    expect(within(pencere).getByText('0 ile 30 arasında tam sayı yazın.')).toBeTruthy();
    expect((within(pencere).getByRole('button', { name: 'Tamam' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(gun, { target: { value: '1.5' } });
    expect(within(pencere).getByText('0 ile 30 arasında tam sayı yazın.')).toBeTruthy();
    fireEvent.change(gun, { target: { value: '20' } });
    fireEvent.change(ekOdeme(pencere), { target: { value: '-1' } });
    expect(within(pencere).getByText('Eksi olamaz.')).toBeTruthy();
    fireEvent.change(ekOdeme(pencere), { target: { value: '0' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Tamam' }));
    await waitFor(() => { expect(bankaya('Mehmet Deneme')).toContain('20 gün'); });
    fireEvent.click(screen.getByRole('button', { name: 'Göster' }));
    expect(screen.queryByText('Ayşe Örnek')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsi' }));
    expect(screen.getByText('Ayşe Örnek')).toBeTruthy();
  });

  it('kesinleşmiş ayda kişinin penceresi yalnız gösterir: hücreler kapalı, Tamam yok', async () => {
    const veri = ornekVeri();
    const kilitli = { ...veri, kayitlar: veri.kayitlar.map((k) => (k.tur === 'pay' ? { ...k, govde: { ...k.govde, snap: { net: 1, toplam: 1, matrah: 1, aMat: 1 } } } : k)) };
    ikAc('/ik/bordro/2026-09', { veri: kilitli });
    fireEvent.click(await screen.findByRole('row', { name: /^Mehmet Deneme/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Mehmet Deneme, Eylül 2026' });
    expect(ekOdeme(pencere).disabled).toBe(true);
    expect(within(pencere).queryByRole('button', { name: 'Tamam' })).toBeNull();
  });

  it('bekleyen izin adımda ve kesinleştirme sorusunda söylenir, kesinleştirmeyi engellemez', async () => {
    const { yazmalar } = ikAc('/ik/bordro/2026-11');
    const adimlar = await screen.findByRole('list', { name: 'Kesinleştirme adımları' });
    expect(within(adimlar).getByText('1 talep bekliyor')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dönemi kesinleştir' }));
    const soru = await screen.findByRole('dialog', { name: 'Kasım 2026 bordrosu kesinleştirilsin mi?' });
    expect(within(soru).getByText(/^1 izin talebi onay bekliyor.*bordrodan düşülmez/)).toBeTruthy();
    fireEvent.click(within(soru).getByRole('button', { name: 'Kasım 2026 bordrosunu kesinleştir' }));
    await waitFor(() => { expect(yazmalar).toHaveLength(1); });
  });

  it('IK-33: onay bekleyen mesai tutara girer, kesinleştirme sorusu bunu söyler', async () => {
    ikAc('/ik/bordro/2026-10');
    const satir = (await screen.findByText('2 saat mesai')).closest('tr')!;
    expect(within(satir).getByText('Mehmet Deneme')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dönemi kesinleştir' }));
    const soru = await screen.findByRole('dialog', { name: 'Ekim 2026 bordrosu kesinleştirilsin mi?' });
    expect(within(soru).getByText('1 mesai kaydı onay bekliyor. Onaylanmamış olsa da saatleri bu bordronun tutarına girdi.')).toBeTruthy();
    expect(within(soru).queryByText(/izin talebi/)).toBeNull();
  });

  it('dik tablette kesinti sütunu yerini "Bu ay farklı olan"a bırakır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 768px') && q.includes('max-width: 1099px'), addEventListener: () => undefined, removeEventListener: () => undefined }));
    ikAc('/ik/bordro/2026-10');
    const tablo = await screen.findByRole('table', { name: 'Ekim 2026 bordrosu' });
    expect(within(tablo).getByRole('columnheader', { name: /Bu ay farklı olan/ })).toBeTruthy();
    expect(within(tablo).queryByRole('columnheader', { name: /Vergi ve SGK/ })).toBeNull();
  });

  it('reddedilen: salt okuyan yazma düğmelerini görmez, hücreler kapalıdır', async () => {
    const { yazmalar } = ikAc('/ik/bordro/2026-09', { kullanici: IK_OKUYAN });
    expect(await screen.findByRole('table', { name: 'Eylül 2026 bordrosu' })).toBeTruthy();
    expect(dugme('Dönemi kesinleştir')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Eylül 2026 bordrosu: diğer işlemler' }));
    expect(await screen.findByRole('menuitem', { name: 'Dışa aktar' })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: 'Toplu ücret güncelle' })).toBeNull();
    fireEvent.click(await screen.findByRole('row', { name: /^Mehmet Deneme/ }));
    const pencere = await screen.findByRole('dialog', { name: 'Mehmet Deneme, Eylül 2026' });
    expect(ekOdeme(pencere).disabled).toBe(true);
    expect(within(pencere).queryByRole('button', { name: 'Tamam' })).toBeNull();
    expect(yazmalar).toHaveLength(0);
  });
});

describe('P3 bordro ayı', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(Date.parse('2026-10-06T10:00:00+03:00')); });
  afterEach(() => { vi.useRealTimers(); });

  it('geçen ayın bordro işi geçen ayı açar; bitmiş ayda uyarı yoktur', async () => {
    ikAc('/ik');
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
    expect(await screen.findByText("Şirket adı Sistem Ayarları > Firma bilgileri'nden gelir: Deneme Firma.")).toBeTruthy();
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
  it('Bilgiler alanında bu ayın bordro tahmini görünür', async () => {
    ikAc('/ik/calisan/emp_b');
    fireEvent.click(await screen.findByRole('tab', { name: 'Bilgiler' }));
    expect(await screen.findByRole('region', { name: /bordro tahmini$/ })).toBeTruthy();
  });
});
