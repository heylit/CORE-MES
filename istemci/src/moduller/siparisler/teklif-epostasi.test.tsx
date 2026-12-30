import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BelgeGonderimSatiri } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { TeklifEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import * as aktarim from '../../ortak/veri/dosya-aktarimi.ts';
import { TeklifEpostasiPenceresi, type TeklifEpostasiIstegi } from './TeklifEpostasiPenceresi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
interface Istek { yontem: string; yol: string; govde: unknown }
function sunucuKur(yollar: Record<string, (govde: unknown) => Response>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde });
    const isle = yollar[`${yontem} ${yol}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

const ISTEK: TeklifEpostasiIstegi = { teklifId: 12, teklifNo: 'ORN-TK-26-001', surumNo: 2, pdf: new Uint8Array([37, 80, 68, 70]), pdfAdi: 'ORN-TK-26-001-S2.pdf' };
const YOL = '/siparisler/teklifler/12/eposta';
const HAZIRLIK = {
  acik: false, engel: 'Belge e-postası kapalı.', hesapVar: false, alanAdlari: ['ornek.local'], firma: 'ORN Müşteri A', kime: 'alim@orn-a.example',
  konu: 'Teklif - ORN-TK-26-001 · Sürüm 2', metin: 'Sayın ORN Müşteri A,\nTeklifimiz ektedir.', cc: ['satis@ornek.local'],
  sablonEkleri: [{ ozet: 'a'.repeat(64), ad: 'ORN Satış Şartları.pdf', boyut: 2048 }],
} satisfies TeklifEpostasiHazirligiCevabi;

function pencereAc() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><TeklifEpostasiPenceresi istek={ISTEK} kapat={() => undefined} /></BildirimSaglayici></QueryClientProvider>);
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// 4516 a (D1): teklif e-postası penceresi. Solda düzenleme, sağda müşterinin göreceği e-posta; "E-postayı indir ve aç" .eml indirir.
describe('Teklif e-postası penceresi (4516)', () => {
  it('Kime müşteri kartından, konu ve metin şablondan; ön izleme alanlarla birlikte değişir; teklif PDF\'i sabit ek', async () => {
    sunucuKur({ [`GET ${YOL}?surumNo=2`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    const dialog = await screen.findByRole('dialog', { name: 'Teklif e-postası · ORN-TK-26-001 · Sürüm 2' });
    const kime = await within(dialog).findByRole('textbox', { name: /^Kime/ }) as HTMLInputElement;
    expect(kime.value).toBe('alim@orn-a.example');
    expect((within(dialog).getByLabelText(/^Konu/) as HTMLInputElement).value).toBe('Teklif - ORN-TK-26-001 · Sürüm 2');
    expect((within(dialog).getByLabelText('CC') as HTMLInputElement).value).toBe('satis@ornek.local');
    const pdf = within(dialog).getByRole('checkbox', { name: /ORN-TK-26-001-S2\.pdf/ }) as HTMLInputElement;
    expect([pdf.checked, pdf.disabled]).toEqual([true, true]);
    expect((within(dialog).getByLabelText(/ORN Satış Şartları\.pdf/) as HTMLInputElement).checked).toBe(true);
    const oniz = within(dialog).getByRole('article', { name: 'E-postanın ön izlemesi' });
    expect(within(oniz).getByText('ORN Müşteri A <alim@orn-a.example>')).toBeTruthy();
    expect(within(oniz).getByText('2 ek · 2 KB')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText(/^Konu/), { target: { value: 'ORN yeni konu' } });
    expect(within(oniz).getByRole('heading', { name: 'ORN yeni konu' })).toBeTruthy();
    // Sistemden gönderilemezken Gönder kapalıdır, neden yazılır; .eml yolu açık kalır.
    expect((within(dialog).getByRole('button', { name: 'Gönder' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialog).getByRole('note').textContent).toBe('Sistemden gönderilemez: Belge e-postası kapalı. E-postayı indirip kendi programınızdan gönderebilirsiniz.');
    expect(await within(dialog).findByText('Bu teklif henüz e-postayla gönderilmedi.')).toBeTruthy();
  });

  it('Kime değişince karttaki adres ipucuda görünür ve tek tıkla geri gelir; geçersiz adreste düğme kapalıdır', async () => {
    sunucuKur({ [`GET ${YOL}?surumNo=2`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    const dialog = await screen.findByRole('dialog');
    const kime = await within(dialog).findByRole('textbox', { name: /^Kime/ }) as HTMLInputElement;
    fireEvent.change(kime, { target: { value: 'baska@orn-a.example' } });
    expect(within(dialog).getByText('Müşteri kartındaki adres: alim@orn-a.example')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Karttaki adrese dön' }));
    expect(kime.value).toBe('alim@orn-a.example');
    fireEvent.change(kime, { target: { value: 'adres-degil' } });
    expect((within(dialog).getByRole('button', { name: 'E-postayı indir ve aç' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('"E-postayı indir ve aç": PDF yüklenir, taslak ekrandaki alanlarla istenir ve .eml olarak kaydedilir', async () => {
    const istekler = sunucuKur({
      [`GET ${YOL}?surumNo=2`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis`]: () => json(200, { gonderimler: [] }),
      [`POST ${YOL}/taslak`]: () => json(200, { ad: 'ORN-TK-26-001-S2.eml', veri: btoa('To: x') }),
    });
    const yukle = vi.spyOn(aktarim, 'dosyaYukle').mockResolvedValue('b'.repeat(64));
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    pencereAc();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('textbox', { name: /^Kime/ });
    fireEvent.click(within(dialog).getByLabelText(/ORN Satış Şartları\.pdf/));
    fireEvent.change(within(dialog).getByLabelText('CC'), { target: { value: 'satis@ornek.local, mudur@ornek.local' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'E-postayı indir ve aç' }));
    await waitFor(() => { expect(kaydet).toHaveBeenCalledTimes(1); });
    expect(yukle.mock.calls[0]?.[0]).toEqual(ISTEK.pdf);
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({
      surumNo: 2, kime: 'alim@orn-a.example', cc: ['satis@ornek.local', 'mudur@ornek.local'], konu: HAZIRLIK.konu, metin: HAZIRLIK.metin,
      belge: { ozet: 'b'.repeat(64), ad: 'ORN-TK-26-001-S2.pdf' }, sablonEkleri: [], yuklenenler: [],
    });
    expect(kaydet.mock.calls[0]?.slice(1)).toEqual(['ORN-TK-26-001-S2.eml', 'message/rfc822']);
    expect(await within(dialog).findByText('İnen dosyayı açın; e-posta programınızda taslak olarak gelir. Göndermeden önce ekleri kontrol edin.')).toBeTruthy();
    // 5700: indirdikten sonra değişen içerik: inen dosya eskidir; geri alınınca ya da yeniden indirilince satır döner.
    const metin = within(dialog).getByRole('textbox', { name: /^Metin/ });
    fireEvent.change(metin, { target: { value: 'ORN yeni metin' } });
    expect(within(dialog).getByText('Değişiklik yaptınız; inen dosya eski. Yeniden indirin.')).toBeTruthy();
    expect(within(dialog).queryByText(/^İnen dosyayı açın/)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'E-postayı indir ve aç' }));
    expect(await within(dialog).findByText(/^İnen dosyayı açın/)).toBeTruthy();
    expect(kaydet).toHaveBeenCalledTimes(2);
    fireEvent.click(within(dialog).getByLabelText(/ORN Satış Şartları\.pdf/));
    expect(within(dialog).getByText('Değişiklik yaptınız; inen dosya eski. Yeniden indirin.')).toBeTruthy();
  });

  it('Gönder: onaydan sonra kuyruğa alınır, geçmiş satırı görünür; Kime karttan farklıysa onay uyarır; PDF bir kez yüklenir', async () => {
    let gonderimler: BelgeGonderimSatiri[] = [];
    const istekler = sunucuKur({
      [`GET ${YOL}?surumNo=2`]: () => json(200, { ...HAZIRLIK, acik: true, engel: null, hesapVar: true }),
      [`GET ${YOL}/gecmis`]: () => json(200, { gonderimler }),
      [`POST ${YOL}/gonder`]: () => {
        gonderimler = [{
          id: 1, kisi: 'Örnek Satış', firma: 'ORN Müşteri A', kime: 'baska@orn-a.example', cc: [], belgeNo: 'ORN-TK-26-001 · Sürüm 2',
          ekler: [{ ad: 'ORN-TK-26-001-S2.pdf', boyut: 4 }], durum: 'bekliyor', neden: null, zaman: '2026-12-16T09:00:00.000+03:00', sonuclandi: null,
        }];
        return json(200, { gonderimler });
      },
    });
    const yukle = vi.spyOn(aktarim, 'dosyaYukle').mockResolvedValue('c'.repeat(64));
    pencereAc();
    const dialog = await screen.findByRole('dialog', { name: /^Teklif e-postası/ });
    fireEvent.change(await within(dialog).findByRole('textbox', { name: /^Kime/ }), { target: { value: 'baska@orn-a.example' } });
    expect(within(dialog).queryByRole('note')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Gönder' }));
    const onay = await screen.findByRole('dialog', { name: 'E-posta gönderilsin mi?' });
    expect(within(onay).getByText('Bu adres müşteri kartındakinden (alim@orn-a.example) farklı.')).toBeTruthy();
    fireEvent.click(within(onay).getByRole('button', { name: 'Gönder' }));
    expect(await within(dialog).findByText('Sırada')).toBeTruthy();
    const post = istekler.find((i) => i.yontem === 'POST');
    expect(post?.yol).toBe(`${YOL}/gonder`);
    expect((post?.govde as { kime: string; belge: { ozet: string } }).kime).toBe('baska@orn-a.example');
    expect((post?.govde as { belge: { ozet: string } }).belge.ozet).toBe('c'.repeat(64));
    expect(yukle).toHaveBeenCalledTimes(1);
  });
});
