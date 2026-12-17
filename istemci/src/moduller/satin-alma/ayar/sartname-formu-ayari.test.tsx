import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TeklifIstekFormuCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { SartnameFormuAyari } from './SartnameFormuAyari.tsx';
import type * as Cikarici from './sartname-cikar.ts';
import type { MetinParcasi } from './sartname-cikar.ts';

// PDF okuma (pdf.js) tarayıcı tuvali ister; burada metin parçaları verilir, ayıklama (sartnameCikar) gerçek koddur.
const pdf = vi.hoisted(() => ({ parcalar: vi.fn<(veri: Uint8Array) => Promise<MetinParcasi[][]>>() }));
vi.mock('./sartname-cikar.ts', async (asil) => ({ ...await asil<typeof Cikarici>(), pdfMetinParcalari: pdf.parcalar }));

const SIPARIS_EMRI = { dokNo: 'ORN-SE', revTarihi: '', revNo: '', gizlilik: 'ORN Hizmete özel', uyari: '', teslimYeri: '', kdvOrani: '', sartname: '', genelSartlar: [] };
const FORM: TeklifIstekFormuCevabi = {
  icerik: { baslik: 'TEKLİF İSTEME FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '', siparisEmri: SIPARIS_EMRI },
  surum: 3, kurum: { unvan: 'ORN- Atölye', adres: '', telefon: '', eposta: '', vergi: '' },
};
const KAYITLI = { baslik: '', dokNo: 'ORN-SRT', revTarihi: '', revNo: '', bolum: '', metin: '1- ORN MADDE\nORN metin.' };

const DOSYA = { ozet: 'a'.repeat(64), ad: 'orn-sartname.pdf', sayfa: 2, boyut: 2048 };
const ORN_UNVAN = 'ORN Örnek Makina A.Ş.';
const bantli = (n: number, govde: [number, string][]): MetinParcasi[] => [
  { x: 216, y: 74, w: 180, h: 11, s: 'ORN GENEL ŞARTNAME' }, { x: 419, y: 46, w: 26, h: 8, s: 'Dok. No' }, { x: 484, y: 46, w: 50, h: 8, s: 'ORN.SRT.002' },
  { x: 419, y: 88, w: 17, h: 8, s: 'Sayfa' }, { x: 484, y: 88, w: 15, h: 8, s: `${String(n)} / 2` },
  { x: 40, y: 772, w: 400, h: 6, s: `Bu doküman, ${ORN_UNVAN} tarafından oluşturulmuştur.` },
  ...govde.map(([y, s]) => ({ x: 36, y, w: 300, h: 11, s })),
];
const ORN_PDF = [bantli(1, [[130, '1- SİPARİŞ'], [145, 'SATICI siparişi ORN’ye teyit eder.']]), bantli(2, [[130, '2- FİYATLAR'], [145, `Fiyatlar ${ORN_UNVAN} için sabittir.`]])];

function sun(form: TeklifIstekFormuCevabi, gonderilen: unknown[] = [], dosya: typeof DOSYA | null = null, istenen: string[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = String(adres);
    if (yol.includes('/satin-alma-teklif-istek-formu')) {
      if (ayar?.method === 'POST') { gonderilen.push(JSON.parse(String(ayar.body))); return new Response(JSON.stringify({ ...form, surum: 4 }), { status: 200 }); }
      return new Response(JSON.stringify(form), { status: 200 });
    }
    if (yol.includes('/satin-alma-siparis-emri-sartnamesi/')) { istenen.push(yol); return new Response(new Uint8Array([37, 80, 68, 70]), { status: 200 }); }
    if (yol.includes('/satin-alma-siparis-emri-sartnamesi')) return new Response(JSON.stringify({ dosya, form: null }), { status: 200 });
    if (yol.includes('/kurum-logosu')) return new Response(JSON.stringify({ logo: null }), { status: 200 });
    return new Response('', { status: 404 });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><SartnameFormuAyari /></BildirimSaglayici></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); pdf.parcalar.mockReset(); });

describe('4581 Sistem Ayarları > Formlar > Sipariş emri: Şartname bölümü', () => {
  it('metin boşken ön izleme yerine not; alanlar kırpılıp (satır sonu boşlukları ve CRLF dahil) sürümle sartnameFormu olarak kaydedilir; öteki bölümler olduğu gibi', async () => {
    const gonderilen: unknown[] = [];
    sun(FORM, gonderilen);
    const metin = await screen.findByLabelText('Şartname metni');
    expect(screen.getByText('Şartname metni boş; ön izleme metin yazılınca görünür.')).toBeTruthy();
    const kaydet = screen.getByRole('button', { name: 'Şartnameyi kaydet' }) as HTMLButtonElement;
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Doküman no'), { target: { value: ' ORN-SRT-001 ' } });
    fireEvent.change(screen.getByLabelText('Bölüm'), { target: { value: 'ORN Bölüm' } });
    fireEvent.change(metin, { target: { value: '\r\n1- ORN MADDE  \r\nORN paragraf.   \r\n' } });
    expect(screen.queryByText('Şartname metni boş; ön izleme metin yazılınca görünür.')).toBeNull();
    fireEvent.click(kaydet);
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect(gonderilen[0]).toEqual({ surum: 3, icerik: { ...FORM.icerik, sartnameFormu: { baslik: '', dokNo: 'ORN-SRT-001', revTarihi: '', revNo: '', bolum: 'ORN Bölüm', kisaAd: '', metin: '1- ORN MADDE\nORN paragraf.' } } });
  });

  it('kayıtlı metin alanlara gelir; yalnız satır sonu boşluğu değişiklik sayılmaz; metin varken PDF kartı kullanılmadığını söyler', async () => {
    sun({ ...FORM, icerik: { ...FORM.icerik, sartnameFormu: KAYITLI } });
    const metin = await screen.findByLabelText('Şartname metni');
    expect((metin as HTMLTextAreaElement).value).toBe(KAYITLI.metin);
    fireEvent.change(metin, { target: { value: `${KAYITLI.metin}   ` } });
    expect((screen.getByRole('button', { name: 'Şartnameyi kaydet' }) as HTMLButtonElement).disabled).toBe(true);
    expect(await screen.findByText(/buradaki PDF\s+kullanılmaz/)).toBeTruthy();
  });

  it('PDF yüklü değilken "Yüklü PDF\'ten al" kapalı; yüklüyse dosya indirilip metin, bant alanları ve kısa ad taslağa gelir, firma adları yer tutucu; kaydedilince gider', async () => {
    pdf.parcalar.mockResolvedValue(ORN_PDF);
    const gonderilen: unknown[] = [], istenen: string[] = [];
    sun(FORM, gonderilen, DOSYA, istenen);
    const al = await screen.findByRole('button', { name: 'Yüklü PDF\'ten al' }) as HTMLButtonElement;
    await waitFor(() => expect(al.disabled).toBe(false));
    fireEvent.click(al);
    const metin = screen.getByLabelText('Şartname metni') as HTMLTextAreaElement;
    await waitFor(() => expect(metin.value).toBe('1- SİPARİŞ\nSATICI siparişi {FIRMA_KISA}’ye teyit eder.\n2- FİYATLAR\nFiyatlar {FIRMA} için sabittir.'));
    expect(istenen).toEqual([`/api/satin-alma-siparis-emri-sartnamesi/${DOSYA.ozet}/dosya`]);
    expect(pdf.parcalar.mock.calls[0]?.[0]).toEqual(new Uint8Array([37, 80, 68, 70]));
    expect((screen.getByLabelText('Doküman no') as HTMLInputElement).value).toBe('ORN.SRT.002');
    expect((screen.getByLabelText('Kısa ad') as HTMLInputElement).value).toBe('ORN');
    expect(screen.getByText(/paragraf alındı/).textContent).toMatch(/4 paragraf alındı.*"ORN Örnek Makina A\.Ş\." \{FIRMA\}, "ORN" \{FIRMA_KISA\} yapıldı\. Gözden geçirip kaydedin\./);
    const alinanMetin = metin.value;
    fireEvent.click(screen.getByRole('button', { name: 'Şartnameyi kaydet' }));
    await waitFor(() => expect(gonderilen).toHaveLength(1));
    expect((gonderilen[0] as { icerik: { sartnameFormu: unknown } }).icerik.sartnameFormu).toEqual({
      baslik: 'ORN GENEL ŞARTNAME', dokNo: 'ORN.SRT.002', revTarihi: '', revNo: '', bolum: '', kisaAd: 'ORN', metin: alinanMetin,
    });
    expect(screen.queryByText(/paragraf alındı/)).toBeNull();
  });

  it('yüklü PDF yokken düğme kapalı; seçilen dosyadan alınır; metinsiz PDF ve okunamayan PDF hata verir, taslak değişmez', async () => {
    sun(FORM);
    const al = await screen.findByRole('button', { name: 'Yüklü PDF\'ten al' }) as HTMLButtonElement;
    expect(al.disabled).toBe(true);
    const sec = screen.getByLabelText('Başka PDF\'ten al');
    // jsdom'un File'ında arrayBuffer yok; tarayıcıdaki gibi verilir.
    const dosya = Object.assign(new File([], 'orn.pdf', { type: 'application/pdf' }), { arrayBuffer: () => Promise.resolve(new Uint8Array([37, 80, 68, 70]).buffer) });
    pdf.parcalar.mockResolvedValueOnce([[], []]);
    fireEvent.change(sec, { target: { files: [dosya] } });
    expect((await screen.findByRole('alert')).textContent).toMatch(/okunabilir metin bulunamadı/);
    pdf.parcalar.mockRejectedValueOnce(new Error('bozuk'));
    fireEvent.change(sec, { target: { files: [dosya] } });
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/PDF okunamadı/));
    expect((screen.getByLabelText('Şartname metni') as HTMLTextAreaElement).value).toBe('');
    pdf.parcalar.mockResolvedValueOnce(ORN_PDF);
    fireEvent.change(sec, { target: { files: [dosya] } });
    await waitFor(() => expect((screen.getByLabelText('Şartname metni') as HTMLTextAreaElement).value).toContain('{FIRMA}'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
