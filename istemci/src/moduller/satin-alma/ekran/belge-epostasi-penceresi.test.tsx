import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { BelgeGonderimSatiri } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { BelgeEpostasiPenceresi, type BelgeEpostasiIstegi } from './BelgeEpostasiPenceresi.tsx';

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });
type Isleyici = (govde: unknown) => Response;
interface Istek { yontem: string; yol: string; govde: unknown; kimlik: string | null }
function sunucuKur(yollar: Record<string, Isleyici>) {
  const istekler: Istek[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    const govde = secenek?.body ? JSON.parse(String(secenek.body)) as unknown : undefined;
    istekler.push({ yontem, yol, govde, kimlik: new Headers(secenek?.headers).get('istek-kimligi') });
    const isle = yollar[`${yontem} ${yol}`];
    return isle ? isle(govde) : json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return istekler;
}

const TALEP = '6f1b1c1e-0000-4000-8000-000000000001';
const ISTEK: BelgeEpostasiIstegi = { tur: 'teklif-talebi', talepId: TALEP, firmaId: 7, firma: 'ORN Tedarik A' };
const YOL = `/satin-alma-talepleri/${TALEP}/belge-epostasi/teklif-talebi`;
const MB = 1024 * 1024;
const HAZIRLIK = {
  acik: true, engel: null, hesapVar: true, alanAdlari: ['ornek.local'], firma: 'ORN Tedarik A', kime: 'teklif@orn-a.example',
  konu: 'Teklif Talebi - ORN-RFQ-26-001', metin: 'Sayın ORN Tedarik A,\nEkteki formu iletiriz.', cc: ['satinalma@ornek.local'],
  belge: { ad: 'Teklif Talep Formu ORN-RFQ-26-001.pdf', no: 'ORN-RFQ-26-001', boyut: 2 * MB }, surum: 4,
  sablonEkleri: [{ ozet: 'a'.repeat(64), ad: 'ORN Genel Şartlar.pdf', boyut: 2048 }],
  talepDosyalari: [{ ozet: 'b'.repeat(64), ad: 'ORN-cizim.pdf', boyut: 19 * MB }],
} satisfies BelgeEpostasiHazirligiCevabi;
const satir = (id: number, durum: BelgeGonderimSatiri['durum'], neden: string | null = null): BelgeGonderimSatiri => ({
  id, kisi: 'Örnek Satınalma', firma: 'ORN Tedarik A', kime: 'teklif@orn-a.example', cc: ['satinalma@ornek.local'], belgeNo: 'ORN-RFQ-26-001',
  ekler: [{ ad: 'Teklif Talep Formu ORN-RFQ-26-001.pdf', boyut: 2 * MB }, { ad: 'ORN Genel Şartlar.pdf', boyut: 2048 }], durum, neden,
  zaman: '2026-12-13T09:12:00.000+03:00', sonuclandi: durum === 'bekliyor' ? null : '2026-12-13T09:12:30.000+03:00',
});

function pencereAc() {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><BelgeEpostasiPenceresi istek={ISTEK} kapat={() => undefined} /></BildirimSaglayici></QueryClientProvider>);
}
const gonderDugmesi = () => screen.getByRole('button', { name: 'Gönder' }) as HTMLButtonElement;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4425 E6 (KURGU Testler: EpostaGonder, T10): pencere sunucunun hazırladığını gösterir; kime yazılmaz, gönderim kuyruğa girer.
describe('Belge e-postası penceresi (4425 E6)', () => {
  it('kime firma kartından, konu ve metin şablondan; PDF sabit, şablon eki seçili, talep dosyası seçimle; gönderimde kime gitmez', async () => {
    let gonderimler: BelgeGonderimSatiri[] = [];
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler } satisfies BelgeEpostasiGecmisiCevabi),
      [`POST ${YOL}/gonder`]: () => { gonderimler = [satir(gonderimler.length + 1, 'gonderildi'), ...gonderimler]; return json(200, { gonderimler }); },
    });
    pencereAc();
    const dialog = await screen.findByRole('dialog', { name: 'Teklif talebi e-postası: ORN Tedarik A' });
    expect(await within(dialog).findByText('teklif@orn-a.example')).toBeTruthy();
    expect(within(dialog).queryByRole('textbox', { name: 'Kime' })).toBeNull();
    expect((within(dialog).getByLabelText(/^Konu/) as HTMLInputElement).value).toBe('Teklif Talebi - ORN-RFQ-26-001');
    expect((within(dialog).getByLabelText('CC') as HTMLInputElement).value).toBe('satinalma@ornek.local');
    const pdf = within(dialog).getByLabelText(/Teklif Talep Formu ORN-RFQ-26-001\.pdf/) as HTMLInputElement;
    expect([pdf.checked, pdf.disabled]).toEqual([true, true]);
    expect((within(dialog).getByLabelText(/ORN Genel Şartlar\.pdf/) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText(/ORN-cizim\.pdf/) as HTMLInputElement).checked).toBe(false);
    expect(await within(dialog).findByText('Bu belge bu firmaya henüz gönderilmedi.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('CC'), { target: { value: 'satinalma@ornek.local, mudur@ornek.local' } });
    fireEvent.click(gonderDugmesi());
    await waitFor(() => { expect(within(dialog).getByText('Gönderildi')).toBeTruthy(); });
    const gonderim = istekler.find((i) => i.yontem === 'POST');
    expect(gonderim?.govde).toEqual({
      firmaId: 7, surum: 4, cc: ['satinalma@ornek.local', 'mudur@ornek.local'], konu: 'Teklif Talebi - ORN-RFQ-26-001', metin: HAZIRLIK.metin,
      sablonEkleri: ['a'.repeat(64)], talepDosyalari: [], yuklenenler: [],
    });
    expect(gonderim?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    // T10: ikinci gönderim ikinci satır; her gönderim kendi istek kimliğiyle.
    fireEvent.click(gonderDugmesi());
    await waitFor(() => { expect(within(dialog).getAllByText('Gönderildi')).toHaveLength(2); });
    const kimlikler = istekler.filter((i) => i.yontem === 'POST').map((i) => i.kimlik);
    expect(new Set(kimlikler).size).toBe(2);
  });

  it('işaretlenen talep dosyası ve çıkarılan şablon eki gönderim gövdesine yansır', async () => {
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, talepDosyalari: [{ ozet: 'b'.repeat(64), ad: 'ORN-cizim.pdf', boyut: MB }] }),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${YOL}/gonder`]: () => json(200, { gonderimler: [satir(1, 'bekliyor')] }),
    });
    pencereAc();
    fireEvent.click(await screen.findByLabelText(/ORN-cizim\.pdf/));
    fireEvent.click(screen.getByLabelText(/ORN Genel Şartlar\.pdf/));
    fireEvent.click(gonderDugmesi());
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    const govde = istekler.find((i) => i.yontem === 'POST')?.govde as { talepDosyalari: string[]; sablonEkleri: string[] };
    expect([govde.talepDosyalari, govde.sablonEkleri]).toEqual([['b'.repeat(64)], []]);
  });

  it('20 MB üstü eklerde neden yazılır ve Gönder pasif olur; dosya çıkarılınca açılır', async () => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    const cizim = await screen.findByLabelText(/ORN-cizim\.pdf/);
    expect(gonderDugmesi().disabled).toBe(false);
    fireEvent.click(cizim);
    expect(screen.getByRole('note').textContent).toMatch(/Eklerin toplamı 21 MB; en çok 20 MB gönderilir\./);
    expect(gonderDugmesi().disabled).toBe(true);
    fireEvent.click(cizim);
    expect(screen.queryByRole('note')).toBeNull();
    expect(gonderDugmesi().disabled).toBe(false);
  });

  it.each([
    ['özellik kapalı', { acik: false, engel: 'Belge e-postası kapalı.' }],
    ['hesap yok', { hesapVar: false, engel: 'Önce Profilim > E-posta hesabı\'nda parolanızı girin.' }],
    ['firma e-postası yok', { kime: null, engel: 'Firma kartında e-posta adresi yok; adresi firma kartına yazın.' }],
  ] as const)('%s: sunucunun nedeni yazılır, Gönder pasif', async (_ad, ek) => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, ...ek }), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    expect((await screen.findByRole('note')).textContent).toBe(ek.engel);
    expect(gonderDugmesi().disabled).toBe(true);
  });

  it('gönderilemeyen satır nedeniyle görünür', async () => {
    sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [satir(3, 'gonderilemedi', 'Sunucu kullanıcı adı ve parolayı reddetti (535)')] }),
    });
    pencereAc();
    const gecmis = await screen.findByRole('region', { name: 'Gönderim geçmişi' });
    expect(await within(gecmis).findByText('Gönderilemedi')).toBeTruthy();
    expect(within(gecmis).getByText('Sunucu kullanıcı adı ve parolayı reddetti (535)')).toBeTruthy();
    expect(within(gecmis).getByText(/ORN-RFQ-26-001 teklif@orn-a\.example adresine, 2 ek/)).toBeTruthy();
  });
});
