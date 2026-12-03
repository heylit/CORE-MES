import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { OnRotaMaddeleriCevabi } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { OnRotaMaddeleri } from './OnRotaMaddeleri.tsx';

vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));

// Biçim sunucunun cevabından (on-rota-madde.test.ts); örnek veri uydurmadır.
const madde = (maddeNo: number, ek: Partial<OnRotaMaddeleriCevabi['maddeler'][number]> = {}): OnRotaMaddeleriCevabi['maddeler'][number] => ({
  maddeNo, kritiklik: null, tur: null, aciklama: `ORN- madde ${String(maddeNo)}`, islemTuru: null, islem: null, adet: null, stokOlculeri: null, operasyon: null,
  ayarDk: null, islemDk: null, notlar: null, tezgah: null, standart: null, talimat: null, ...ek,
});
const CEVAP: OnRotaMaddeleriCevabi = {
  id: 10, surum: 4, durum: 'taslak',
  maddeler: [madde(1, { kritiklik: 1, tur: 'Malzeme', islem: 'Freze', adet: '1.000', ayarDk: '45.00' }), madde(2, { islemTuru: 'Dış operasyon' })],
};
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(cevap: OnRotaMaddeleriCevabi = CEVAP) {
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    if (istek?.method === 'POST') { govdeler.push(JSON.parse(String(istek.body))); return json(200, { id: 10, surum: 5 }); }
    if (adres.endsWith('/proses/on-rotalar/10/maddeler')) return json(200, cevap);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return govdeler;
}

function cizdir(yazabilir: boolean) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={istemci}><BildirimSaglayici><OnRotaMaddeleri id={10} tanim="ORN gövde" yazabilir={yazabilir} /></BildirimSaglayici></QueryClientProvider>);
}
const tablo = () => screen.findByRole('table', { name: 'eBOM maddeleri' });
const hucre = (madde: number, sutun: string) => screen.getByRole('button', { name: new RegExp(`^Madde ${String(madde)} ${sutun}:`) });

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.mocked(csvIndir).mockClear(); });

describe('eBOM madde listesi (4187 a)', () => {
  it('okuyucu: 15 sütun Excel sırasıyla (madde başta), sayı virgülle; hücre düğme değil, yazma düğmesi yok', async () => {
    sunucuKur();
    cizdir(false);
    const t = await tablo();
    expect(within(t).getAllByRole('columnheader').map((h) => h.textContent?.trim()).filter(Boolean)).toEqual([
      'Madde', 'Kritiklik', 'Tür', 'Açıklama', 'İşlem türü', 'İşlem', 'Adet', 'Stok ölçüleri', 'Operasyon', 'Ayar (dk)', 'İşlem (dk/ad)', 'Notlar', 'Tezgâh', 'Standart', 'Talimat',
    ]);
    expect(within(t).getByText('45')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Madde 1 Açıklama/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(screen.queryByRole('button', { name: "Excel'den yapıştır" })).toBeNull();
    expect(screen.queryByRole('button', { name: /Yeni madde:/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "Excel'e indir" }));
    expect(csvIndir).toHaveBeenCalledTimes(1);
    const [ad, basliklar, satirlar] = vi.mocked(csvIndir).mock.lastCall!;
    expect(ad).toBe('ORN gövde eBOM maddeleri');
    expect(basliklar.slice(0, 4)).toEqual(['Madde', 'Kritiklik', 'Tür', 'Açıklama']);
    expect(satirlar[0]?.slice(0, 4)).toEqual([1, 1, 'Malzeme', 'ORN- madde 1']);
    expect(satirlar[0]?.[9]).toBe(45);
    expect(satirlar[1]?.[1]).toBeNull();
  });

  it('hücrede yazma: basınca girdi, Enter alttaki satırın aynı hücresine geçer, Kaydet bütün listeyi sürümle gönderir', async () => {
    const govdeler = sunucuKur();
    cizdir(true);
    await tablo();
    expect((screen.getByRole('button', { name: 'Kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(hucre(1, 'İşlem türü'));
    const girdi = screen.getByRole('textbox', { name: 'Madde 1 İşlem türü' });
    fireEvent.change(girdi, { target: { value: 'Üretim' } });
    fireEvent.keyDown(girdi, { key: 'Enter' });
    const alt = screen.getByRole('textbox', { name: 'Madde 2 İşlem türü' });
    expect((alt as HTMLTextAreaElement).value).toBe('Dış operasyon');
    fireEvent.keyDown(alt, { key: 'Tab' });
    expect(screen.getByRole('textbox', { name: 'Madde 2 İşlem' })).toBeTruthy();
    // Esc vazgeçer: yazılan değer hücreye geçmez, değişiklik sayılmaz.
    fireEvent.change(screen.getByRole('textbox', { name: 'Madde 2 İşlem' }), { target: { value: 'ORN- vazgeçilen' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Madde 2 İşlem' }), { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: /^Madde 2/ })).toBeNull();
    expect(hucre(2, 'İşlem').textContent).not.toContain('ORN- vazgeçilen');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (1 değişiklik)' }));
    await waitFor(() => { expect(govdeler).toHaveLength(1); });
    const g = govdeler[0] as { surum: number; maddeler: { maddeNo: number; islemTuru: string | null; adet: number | null; ayarDk: number | null }[] };
    expect(g.surum).toBe(4);
    expect(g.maddeler.map((m) => [m.maddeNo, m.islemTuru, m.adet, m.ayarDk])).toEqual([[1, 'Üretim', 1, 45], [2, 'Dış operasyon', null, null]]);
  });

  it('hatalı hücre kırmızı ve kaydı durdurur: boş açıklama, tekrar eden madde no', async () => {
    const govdeler = sunucuKur();
    cizdir(true);
    await tablo();
    fireEvent.click(hucre(2, 'Madde'));
    fireEvent.change(screen.getByRole('textbox', { name: 'Madde 2 Madde' }), { target: { value: '1' } });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Madde 2 Madde' }), { key: 'Enter' });
    expect(screen.getAllByRole('button', { name: /^Madde 1 Madde: 1\. Madde 1 tekrar ediyor\.$/ }).map((b) => b.getAttribute('data-hata'))).toEqual(['', '']);
    expect(screen.getByRole('alert').textContent).toContain('2 maddede hatalı hücre var');
    expect(screen.getByRole('alert').textContent, 'dokunmatikte de ileti görünür').toContain('Madde 1 · Madde 1 tekrar ediyor.');
    fireEvent.click(screen.getByRole('button', { name: /^Kaydet/ }));
    expect(govdeler).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: /Yeni madde:/ }));
    const yeni = screen.getByRole('textbox', { name: 'Madde 2 Açıklama' });
    fireEvent.keyDown(yeni, { key: 'Enter' });
    expect(screen.getByRole('button', { name: 'Madde 2 Açıklama: boş. Açıklama boş olamaz.' }).getAttribute('data-hata')).toBe('');
    expect(screen.getByText(/^3 maddede hatalı hücre var/)).toBeTruthy();
  });

  it("Excel'den yapıştır: başlıktan eşler, hatalı satırı eklemez; eklenenler listeye girer", async () => {
    sunucuKur();
    cizdir(true);
    await tablo();
    fireEvent.click(screen.getByRole('button', { name: "Excel'den yapıştır" }));
    fireEvent.change(screen.getByRole('textbox', { name: "Excel'den kopyaladığınız satırlar" }), {
      target: { value: 'MADDE\tAÇIKLAMA\tADET\n8\tORN- yüzey pürüzlülüğü\t1\n9\tORN- kaplama\tiki' },
    });
    expect(screen.getByRole('status').textContent).toContain('2 satır, 3 sütun tanındı (başlıktan) · 1 satır hatalı, eklenmez');
    fireEvent.click(screen.getByRole('button', { name: '1 satırı ekle' }));
    expect(hucre(8, 'Açıklama').textContent).toBe('ORN- yüzey pürüzlülüğü');
    expect(screen.queryByRole('button', { name: /^Madde 9 / })).toBeNull();
  });

  it('son satırdaki "Yeni madde" üstünde Ctrl+V yapıştırma penceresini panodaki satırlarla açar', async () => {
    sunucuKur();
    cizdir(true);
    await tablo();
    const giris = screen.getByRole('button', { name: /Yeni madde:/ });
    expect(giris.textContent).toContain('3');
    fireEvent.paste(giris, { clipboardData: { getData: () => '\tORN- çapak alınacak' } });
    expect((screen.getByRole('textbox', { name: "Excel'den kopyaladığınız satırlar" }) as HTMLTextAreaElement).value).toBe('\tORN- çapak alınacak');
    expect(screen.getByRole('status').textContent).toContain('1 satır');
  });

  it('seçim ve toplu işlem: seçilen maddeler silinir ya da sona kopyalanır', async () => {
    sunucuKur();
    cizdir(true);
    const t = await tablo();
    const kutular = within(t).getAllByRole('checkbox');
    fireEvent.click(kutular[2]!);
    fireEvent.click(screen.getByRole('button', { name: 'Kopyala' }));
    expect(hucre(3, 'Açıklama').textContent).toBe('ORN- madde 2');
    fireEvent.click(within(t).getAllByRole('checkbox')[1]!);
    fireEvent.click(screen.getByRole('button', { name: 'Sil' }));
    expect(screen.queryByRole('button', { name: /^Madde 1 / })).toBeNull();
    expect(screen.getByText(/kaydedilmemiş değişiklik var/)).toBeTruthy();
    // Seçim kopyadan sonra da durur: madde 1 ve 2 silindi, 3 eklendi; Kaydet satır başına sayar.
    expect(screen.queryByRole('button', { name: /^Madde 2 / })).toBeNull();
    expect(screen.getByRole('button', { name: 'Kaydet (3 değişiklik)' })).toBeTruthy();
  });

  it('toplu işlem türü: seçilen iki maddenin işlem türü değişir, Kaydet iki değişiklik sayar', async () => {
    sunucuKur();
    cizdir(true);
    const t = await tablo();
    const kutular = within(t).getAllByRole('checkbox');
    fireEvent.click(kutular[1]!);
    fireEvent.click(kutular[2]!);
    fireEvent.click(screen.getByRole('button', { name: 'İşlem türünü değiştir' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'İşlem türü' }), { target: { value: 'Markalama' } });
    fireEvent.click(screen.getByRole('button', { name: 'Uygula' }));
    expect(hucre(1, 'İşlem türü').textContent).toBe('Markalama');
    expect(hucre(2, 'İşlem türü').textContent).toBe('Markalama');
    expect(screen.getByRole('button', { name: 'Kaydet (2 değişiklik)' })).toBeTruthy();
  });

  it('rotaya aktarılmış ön rotanın maddeleri yazana da salt okunur', async () => {
    sunucuKur({ ...CEVAP, durum: 'aktarildi' });
    cizdir(true);
    await tablo();
    expect(screen.getByText('Rotaya aktarılmış ön rotanın maddeleri değişmez.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Madde 1 Açıklama/ })).toBeNull();
  });
});
