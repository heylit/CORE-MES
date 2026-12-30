import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { BelgeGonderimSatiri } from '#paylasilan/sozlesme/bildirim-belge-epostasi.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import * as aktarim from '../../../ortak/veri/dosya-aktarimi.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import { S } from '../merkez/store.ts';
import { transport } from '../merkez/tasiyici.ts';
import * as gorunum from '../merkez/views.ts';
import type { PurchaseRequest } from '../merkez/tipler.ts';
import { todayStr } from '../merkez/util.ts';
import { BelgeEpostasiPenceresi, oncekiGonderim, postaProgramiAdresi, type BelgeEpostasiIstegi } from './BelgeEpostasiPenceresi.tsx';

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

function pencereAc(istek: BelgeEpostasiIstegi = ISTEK) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={istemci}><BildirimSaglayici><BelgeEpostasiPenceresi istek={istek} kapat={() => undefined} /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
}
// Pencerenin Gönder'i ilk sıradadır; onay penceresi açılınca ikinci Gönder onundur (4441 E8).
const gonderDugmesi = () => screen.getAllByRole('button', { name: 'Gönder' })[0] as HTMLButtonElement;
const onayPenceresi = () => screen.findByRole('dialog', { name: 'E-posta gönderilsin mi?' });
async function gonderVeOnayla() {
  fireEvent.click(gonderDugmesi());
  fireEvent.click(within(await onayPenceresi()).getByRole('button', { name: 'Gönder' }));
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); S.requests = {}; });

// 4425 E6 (KURGU Testler: EpostaGonder, T10): pencere sunucunun hazırladığını gösterir, gönderim kuyruğa girer. 4452: Kime düzenlenir.
describe('Belge e-postası penceresi (4425 E6)', () => {
  it('kime firma kartından, konu ve metin şablondan; PDF sabit, şablon eki seçili, talep dosyası seçimle; Kime alanı firma kartıyla dolu ve gönderimde gider (4452)', async () => {
    let gonderimler: BelgeGonderimSatiri[] = [];
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler } satisfies BelgeEpostasiGecmisiCevabi),
      [`POST ${YOL}/gonder`]: () => { gonderimler = [satir(gonderimler.length + 1, 'gonderildi'), ...gonderimler]; return json(200, { gonderimler }); },
    });
    pencereAc();
    const dialog = await screen.findByRole('dialog', { name: 'Teklif talebi e-postası: ORN Tedarik A' });
    expect((await within(dialog).findByRole('textbox', { name: /^Kime/ }) as HTMLInputElement).value).toBe('teklif@orn-a.example');
    expect(within(dialog).queryByText(/Firma kartındaki adresten farklı/)).toBeNull();
    expect((within(dialog).getByLabelText(/^Konu/) as HTMLInputElement).value).toBe('Teklif Talebi - ORN-RFQ-26-001');
    expect((within(dialog).getByLabelText('CC') as HTMLInputElement).value).toBe('satinalma@ornek.local');
    const pdf = within(dialog).getByRole('checkbox', { name: /Teklif Talep Formu ORN-RFQ-26-001\.pdf/ }) as HTMLInputElement;
    expect([pdf.checked, pdf.disabled]).toEqual([true, true]);
    expect((within(dialog).getByLabelText(/ORN Genel Şartlar\.pdf/) as HTMLInputElement).checked).toBe(true);
    expect((within(dialog).getByLabelText(/ORN-cizim\.pdf/) as HTMLInputElement).checked).toBe(false);
    expect(await within(dialog).findByText('Bu belge bu firmaya henüz gönderilmedi.')).toBeTruthy();
    fireEvent.change(within(dialog).getByLabelText('CC'), { target: { value: 'satinalma@ornek.local, mudur@ornek.local' } });
    await gonderVeOnayla();
    await waitFor(() => { expect(within(dialog).getByText('Gönderildi')).toBeTruthy(); });
    const gonderim = istekler.find((i) => i.yontem === 'POST');
    expect(gonderim?.govde).toEqual({
      firmaId: 7, surum: 4, kime: 'teklif@orn-a.example', cc: ['satinalma@ornek.local', 'mudur@ornek.local'], konu: 'Teklif Talebi - ORN-RFQ-26-001', metin: HAZIRLIK.metin,
      sablonEkleri: ['a'.repeat(64)], talepDosyalari: [], yuklenenler: [],
    });
    expect(gonderim?.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    // T10: ikinci gönderim ikinci satır; her gönderim kendi istek kimliğiyle.
    await gonderVeOnayla();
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
    await gonderVeOnayla();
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
  ] as const)('%s: sunucunun nedeni yazılır, Gönder pasif', async (_ad, ek) => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, ...ek }), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    expect((await screen.findByRole('note')).textContent).toContain(ek.engel);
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

  // 4441 madde 8-9 (KURGU Testler 10, 11, 15-18).
  it('Test 10: özellik kapalı: neden ve Bildirim ayarları bağlantısı, Gönder pasif; PDF indir çalışır, e-posta yazılmaz (4517: PDF Ortak Dosyalara yazılır)', async () => {
    const istekler = sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, acik: false, engel: 'Belge e-postası kapalı.' }), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    const not = await screen.findByRole('note');
    expect(within(not).getByRole('link', { name: 'Bildirim ayarları > E-posta' }).getAttribute('href')).toBe('/bildirim-merkezi/yonetim?sekme=eposta');
    expect(gonderDugmesi().disabled).toBe(true);
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    fireEvent.click(screen.getByRole('button', { name: 'PDF indir' }));
    await waitFor(() => { expect(kaydet).toHaveBeenCalledWith(new Uint8Array([37, 80, 68, 70]), HAZIRLIK.belge.ad, 'application/pdf'); });
    // 4517 a: tek yazma indirilen PDF'in Ortak Dosyalar kaydıdır (tekrar korumalı); e-posta yazılmaz. Sunucu 404 dönse de indirme bozulmaz.
    await waitFor(() => { expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual([`/satin-alma-talepleri/${TALEP}/belgeler/teklif-talebi/ortak-dosyaya-kaydet`]); });
    const kayit = istekler.find((i) => i.yontem === 'POST');
    expect(kayit?.govde).toEqual({ firmaId: 7 });
    expect(kayit?.kimlik).not.toBeNull();
  });

  // mailto ek taşıyamaz: belge varken "E-postayı indir ve aç" PDF ve seçili eklerle taslak dosyası (.eml) indirir; gönderim yazılmaz.
  it('E-postayı indir ve aç: belge varken ekli taslak (.eml) indirilir, ne yapılacağı pencerede yazar, gövde Gönder ile aynı; belge yokken mailto "E-posta programında aç"', async () => {
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, acik: false, engel: 'Belge e-postası kapalı.' }),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${YOL}/taslak`]: () => json(200, { ad: 'Teklif Talep Formu ORN-RFQ-26-001.eml', veri: btoa('X-Unsent: 1') }),
    });
    pencereAc();
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    const indir = await screen.findByRole('button', { name: 'E-postayı indir ve aç' });
    expect(screen.queryByText(/İnen dosyayı açın/)).toBeNull();
    fireEvent.click(indir);
    await waitFor(() => {
      expect(kaydet).toHaveBeenCalledWith(Uint8Array.from('X-Unsent: 1', (k) => k.charCodeAt(0)), 'Teklif Talep Formu ORN-RFQ-26-001.eml', 'message/rfc822');
    });
    expect((await screen.findByRole('status')).textContent).toBe('İnen dosyayı açın; e-posta programınızda taslak olarak gelir. Göndermeden önce ekleri kontrol edin.');
    // 5700: indirdikten sonra ek ya da metin değişirse inen dosya eskidir; geri alınınca satır döner.
    const ek = screen.getByLabelText(/ORN Genel Şartlar\.pdf/);
    fireEvent.click(ek);
    expect(screen.getByRole('status').textContent).toBe('Değişiklik yaptınız; inen dosya eski. Yeniden indirin.');
    fireEvent.click(ek);
    expect(screen.getByRole('status').textContent).toMatch(/^İnen dosyayı açın/);
    fireEvent.change(screen.getByLabelText(/^Metin/), { target: { value: 'ORN yeni metin' } });
    expect(screen.getByRole('status').textContent).toBe('Değişiklik yaptınız; inen dosya eski. Yeniden indirin.');
    const taslak = istekler.find((i) => i.yontem === 'POST');
    expect(taslak?.yol).toBe(`${YOL}/taslak`);
    expect(taslak?.govde).toEqual({
      firmaId: 7, surum: 4, kime: 'teklif@orn-a.example', cc: ['satinalma@ornek.local'], konu: HAZIRLIK.konu, metin: HAZIRLIK.metin,
      sablonEkleri: ['a'.repeat(64)], talepDosyalari: [], yuklenenler: [],
    });
    expect(istekler.some((i) => i.yol.endsWith('/gonder'))).toBe(false);
    cleanup();
    sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, belge: null, engel: 'Bu firmadan teklif istenmemiş.' }),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
    });
    pencereAc();
    const program = (await screen.findByRole('link', { name: 'E-posta programında aç' })).getAttribute('href') ?? '';
    expect(program).toBe(postaProgramiAdresi('teklif@orn-a.example', ['satinalma@ornek.local'], HAZIRLIK.konu, HAZIRLIK.metin));
    expect(program.startsWith('mailto:teklif%40orn-a.example?cc=satinalma%40ornek.local&subject=')).toBe(true);
  });

  it('hesap yok: neden Profil > E-posta hesabı bağlantısıyla; gönderilebilirken neden yazılmaz', async () => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, hesapVar: false, engel: 'Önce Profilim > E-posta hesabı\'nda parolanızı girin.' }), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    expect(within(await screen.findByRole('note')).getByRole('link', { name: 'Profil > E-posta hesabı' }).getAttribute('href')).toBe('/profil#eposta-hesabi');
    cleanup();
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    await screen.findByLabelText('CC');
    expect(screen.queryByRole('note')).toBeNull();
  });

  // 5673: sistemden gönderilebilen siparişte de kişi kendi programını seçebilir; Kime boşken düğme kaybolmaz, pasif durur.
  it('Sipariş Emri gönderilebilirken "E-postayı indir ve aç" ekli taslağı indirir, e-posta göndermez; Kime boşken pasif, yazınca açılır', async () => {
    const SYOL = `/satin-alma-talepleri/${TALEP}/belge-epostasi/siparis-emri`;
    const istekler = sunucuKur({
      [`GET ${SYOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, kime: null, belge: { ad: 'Satinalma-Siparis-Emri-SP-ORN-1.pdf', no: 'SP-ORN-1', boyut: MB }, talepDosyalari: [],
        sartname: { ad: 'ORN Genel Şartname.pdf', sayfa: 5, boyut: 3 * MB } } satisfies BelgeEpostasiHazirligiCevabi),
      [`GET ${SYOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${SYOL}/taslak`]: () => json(200, { ad: 'Satinalma-Siparis-Emri-SP-ORN-1.eml', veri: btoa('X-Unsent: 1') }),
    });
    const kaydet = vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    pencereAc({ ...ISTEK, tur: 'siparis-emri' });
    const program = await screen.findByRole('button', { name: 'E-postayı indir ve aç' }) as HTMLButtonElement;
    expect([program.disabled, program.title]).toEqual([true, 'Kime adresini yazın.']);
    fireEvent.change(screen.getByRole('textbox', { name: /^Kime/ }), { target: { value: 'satis@orn-a.example' } });
    expect([program.disabled, gonderDugmesi().disabled]).toEqual([false, false]);
    fireEvent.click(program);
    await waitFor(() => { expect(kaydet).toHaveBeenCalledWith(expect.any(Uint8Array), 'Satinalma-Siparis-Emri-SP-ORN-1.eml', 'message/rfc822'); });
    expect(istekler.filter((i) => i.yontem === 'POST').map((i) => i.yol)).toEqual([`${SYOL}/taslak`]);
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ kime: 'satis@orn-a.example', sartname: true });
  });

  it('Test 16: onay penceresi adresi söyler; Vazgeç yazma yapmaz, pencere açık kalır', async () => {
    const istekler = sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    await screen.findByLabelText('CC');
    fireEvent.click(gonderDugmesi());
    const onay = await onayPenceresi();
    expect(onay.textContent).toContain('Teklif talebi teklif@orn-a.example adresine gönderilsin mi?');
    fireEvent.click(within(onay).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'E-posta gönderilsin mi?' })).toBeNull(); });
    expect(istekler.some((i) => i.yontem === 'POST')).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Teklif talebi e-postası: ORN Tedarik A' })).toBeTruthy();
  });

  it('4452 Test bakışı: taslak ve yandaki ön izleme düzenlenen Kime\'yi taşır; boşta "Kime yazılmadı"; büyük harfli aynı adres farklı sayılmaz', async () => {
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, acik: false, engel: 'Belge e-postası kapalı.' }), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${YOL}/taslak`]: () => json(200, { ad: 'ORN.eml', veri: '' }),
    });
    vi.spyOn(aktarim, 'kaydet').mockImplementation(() => undefined);
    pencereAc();
    const kime = await screen.findByRole('textbox', { name: /^Kime/ });
    const onizlemeKime = () => {
      const dl = within(screen.getByRole('article', { name: 'E-postanın ön izlemesi' })).getByText('Kime');
      return dl.nextElementSibling?.textContent ?? '';
    };
    expect(onizlemeKime()).toBe('teklif@orn-a.example');
    fireEvent.change(kime, { target: { value: 'satis@orn-a.example' } });
    expect(onizlemeKime()).toBe('satis@orn-a.example');
    fireEvent.click(screen.getByRole('button', { name: 'E-postayı indir ve aç' }));
    await waitFor(() => { expect(istekler.find((i) => i.yol.endsWith('/taslak'))?.govde).toMatchObject({ kime: 'satis@orn-a.example' }); });
    fireEvent.change(kime, { target: { value: '' } });
    expect(onizlemeKime()).toBe('Kime yazılmadı');
    fireEvent.change(kime, { target: { value: 'TEKLIF@ORN-A.example' } });
    expect(screen.queryByText(/Firma kartındaki adresten farklı/)).toBeNull();
  });

  it('4452: Kime değiştirilince kart uyarısı ve Karttakine dön; onay farkı söyler, gövdede yeni adres', async () => {
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${YOL}/gonder`]: () => json(200, { gonderimler: [satir(1, 'bekliyor')] }),
    });
    pencereAc();
    const kime = await screen.findByRole('textbox', { name: /^Kime/ });
    fireEvent.change(kime, { target: { value: 'satis@orn-a.example' } });
    expect(screen.getByText(/Firma kartındaki adresten farklı\. Kartta: teklif@orn-a\.example/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Karttakine dön' }));
    expect((kime as HTMLInputElement).value).toBe('teklif@orn-a.example');
    expect(screen.queryByText(/Firma kartındaki adresten farklı/)).toBeNull();
    fireEvent.change(kime, { target: { value: 'satis@orn-a.example' } });
    fireEvent.click(gonderDugmesi());
    const onay = await onayPenceresi();
    expect(onay.textContent).toContain('Teklif talebi satis@orn-a.example adresine gönderilsin mi?');
    expect(onay.textContent).toContain('Bu adres firma kartındakinden (teklif@orn-a.example) farklı.');
    fireEvent.click(within(onay).getByRole('button', { name: 'Gönder' }));
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect((istekler.find((i) => i.yontem === 'POST')?.govde as { kime: string }).kime).toBe('satis@orn-a.example');
  });

  it('4452: firma kartında adres yoksa Kime boş gelir, Gönder pasif; geçersiz adreste alan hatası; yazınca açılır', async () => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, { ...HAZIRLIK, kime: null }), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    const kime = await screen.findByRole('textbox', { name: /^Kime/ });
    expect((kime as HTMLInputElement).value).toBe('');
    expect(screen.getByText('Firma kartında e-posta yok; adresi yazın.')).toBeTruthy();
    expect(gonderDugmesi().disabled).toBe(true);
    fireEvent.change(kime, { target: { value: 'satis@orn-a' } });
    expect(screen.getByText('Geçerli bir e-posta adresi yazın.')).toBeTruthy();
    expect(gonderDugmesi().disabled).toBe(true);
    fireEvent.change(kime, { target: { value: 'satis@orn-a.example' } });
    expect(gonderDugmesi().disabled).toBe(false);
  });

  it('Test 11, 17: önce gönderildiyse zamanıyla uyarı (Gönder açık); gönderilemeyen sayılmaz', async () => {
    sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [satir(2, 'gonderilemedi', 'ORN'), satir(1, 'gonderildi')] }),
    });
    pencereAc();
    const not = await screen.findByText(/yeniden gönderirseniz ikinci e-posta gider/);
    expect(not.textContent).toContain(new Date('2026-12-13T09:12:00.000+03:00').toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }));
    expect(not.textContent).toContain('gönderildi');
    expect(gonderDugmesi().disabled).toBe(false);
    expect((screen.getByLabelText('CC') as HTMLInputElement).value).toBe('satinalma@ornek.local');
    expect(oncekiGonderim([satir(1, 'gonderilemedi')])).toBeNull();
    expect(oncekiGonderim([{ ...satir(1, 'gonderildi'), zaman: '2026-12-01T10:00:00.000+03:00' }, satir(2, 'bekliyor')])?.id).toBe(2);
  });

  it('Test 18: ek satırında belge adı ve Önizle; Önizle PDF\'i yeni sekmede açar', async () => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    const sekme = { location: { href: '' }, close: vi.fn() };
    const ac = vi.spyOn(window, 'open').mockReturnValue(sekme as unknown as Window);
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: () => 'blob:orn-1', revokeObjectURL: () => undefined }));
    const oku = vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    pencereAc();
    expect(await screen.findByRole('checkbox', { name: /Teklif Talep Formu ORN-RFQ-26-001\.pdf/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Teklif talebi PDF'ini önizle" }));
    await waitFor(() => { expect(sekme.location.href).toBe('blob:orn-1'); });
    expect(ac).toHaveBeenCalledWith('', '_blank');
    expect(oku).toHaveBeenCalledWith(`/satin-alma-talepleri/${TALEP}/belgeler/teklif-talebi/pdf?firmaId=7`);
  });

  // 4441 referans 2b: Sipariş Emri e-postasında şartname sipariş başına seçilir; yüklüyse açık gelir, toplam boyuta girer, kapatılınca
  // önizleme ve gönderim şartnamesiz; yüklü değilse kutu pasif ve Formlar bağlantısı.
  it('Sipariş Emri: "Şartnameyi ekle" açık gelir; kapatılınca Önizle ve gönderim şartnamesiz; yüklü değilse pasif ve ayar bağlantısı', async () => {
    const SE: BelgeEpostasiIstegi = { ...ISTEK, tur: 'siparis-emri' };
    const SYOL = `/satin-alma-talepleri/${TALEP}/belge-epostasi/siparis-emri`;
    const hazir = { ...HAZIRLIK, konu: 'Satınalma Sipariş Emri - SP-ORN-1', belge: { ad: 'Satinalma-Siparis-Emri-SP-ORN-1.pdf', no: 'SP-ORN-1', boyut: MB }, talepDosyalari: [],
      sartname: { ad: 'ORN Genel Şartname.pdf', sayfa: 5, boyut: 3 * MB } } satisfies BelgeEpostasiHazirligiCevabi;
    const istekler = sunucuKur({
      [`GET ${SYOL}?firmaId=7`]: () => json(200, hazir), [`GET ${SYOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${SYOL}/gonder`]: () => json(200, { gonderimler: [satir(1, 'bekliyor')] }),
    });
    const sekme = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(sekme as unknown as Window);
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: () => 'blob:orn-2', revokeObjectURL: () => undefined }));
    const oku = vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    pencereAc(SE);
    const kutu = await screen.findByRole('checkbox', { name: /Şartnameyi ekle: ORN Genel Şartname\.pdf \(5 sayfa, 3 MB\)/ }) as HTMLInputElement;
    expect([kutu.checked, kutu.disabled]).toEqual([true, false]);
    expect(screen.getByText(/Toplam 3,1 MB|Toplam 4 MB/)).toBeTruthy();
    fireEvent.click(kutu);
    expect(screen.getByText(/Toplam 1 MB/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Sipariş emri PDF'ini önizle" }));
    await waitFor(() => { expect(oku).toHaveBeenCalledWith(`/satin-alma-talepleri/${TALEP}/belgeler/siparis-emri/pdf?firmaId=7&sartname=hayir`); });
    await gonderVeOnayla();
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect((istekler.find((i) => i.yontem === 'POST')?.govde as { sartname?: boolean }).sartname).toBe(false);
    cleanup();
    sunucuKur({ [`GET ${SYOL}?firmaId=7`]: () => json(200, { ...hazir, sartname: null }), [`GET ${SYOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc(SE);
    const pasif = await screen.findByRole('checkbox', { name: 'Şartnameyi ekle' }) as HTMLInputElement;
    expect([pasif.checked, pasif.disabled]).toEqual([false, true]);
    expect(screen.getByRole('link', { name: /Sistem Ayarları > Belge ve numaralar/ }).getAttribute('href')).toBe('/ayarlar?bolum=belge&konu=siparis-emri-formu');
  });

  // Test bakışı (D9): ön izlemedeki ek çipleri düzenlemedeki seçimi izler: seçilmeyen şablon eki yok, yüklenen dosya var, çıkarılan gider;
  // Sipariş Emri'nde şartname ekliyken belge çipi şartnameli boyutu notuyla gösterir.
  it('D9: ön izleme ek çipleri seçimi izler: şablon eki, yüklenen dosya ve şartnameli belge boyutu', async () => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    vi.spyOn(aktarim, 'dosyaYukle').mockResolvedValue('c'.repeat(64));
    const cipler = () => within(within(screen.getByRole('article', { name: 'E-postanın ön izlemesi' })).getByRole('list', { name: 'Ekler' }))
      .getAllByRole('listitem').map((li) => li.querySelector('.sa-eposta-oniz-ek-ad')?.textContent);
    pencereAc();
    await screen.findByLabelText('CC');
    expect(cipler()).toEqual(['Teklif Talep Formu ORN-RFQ-26-001.pdf2 MB', 'ORN Genel Şartlar.pdf2 KB']);
    fireEvent.click(screen.getByLabelText(/ORN Genel Şartlar\.pdf/));
    expect(cipler()).toEqual(['Teklif Talep Formu ORN-RFQ-26-001.pdf2 MB']);
    fireEvent.change(screen.getByLabelText('Bilgisayardan dosya ekle'), { target: { files: [{ name: 'ORN-not.pdf', size: 3072, type: 'application/pdf', arrayBuffer: () => Promise.resolve(new ArrayBuffer(3072)) }] } });
    await waitFor(() => { expect(cipler()).toEqual(['Teklif Talep Formu ORN-RFQ-26-001.pdf2 MB', 'ORN-not.pdf3 KB']); });
    fireEvent.click(screen.getByRole('button', { name: 'ORN-not.pdf çıkar' }));
    expect(cipler()).toEqual(['Teklif Talep Formu ORN-RFQ-26-001.pdf2 MB']);
    cleanup();
    const SYOL = `/satin-alma-talepleri/${TALEP}/belge-epostasi/siparis-emri`;
    const hazir = { ...HAZIRLIK, konu: 'Satınalma Sipariş Emri - SP-ORN-1', belge: { ad: 'Satinalma-Siparis-Emri-SP-ORN-1.pdf', no: 'SP-ORN-1', boyut: MB }, sablonEkleri: [], talepDosyalari: [],
      sartname: { ad: 'ORN Genel Şartname.pdf', sayfa: 5, boyut: 3 * MB } } satisfies BelgeEpostasiHazirligiCevabi;
    sunucuKur({ [`GET ${SYOL}?firmaId=7`]: () => json(200, hazir), [`GET ${SYOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc({ ...ISTEK, tur: 'siparis-emri' });
    const kutu = await screen.findByRole('checkbox', { name: /Şartnameyi ekle: ORN Genel Şartname\.pdf/ });
    expect(cipler()).toEqual(['Satinalma-Siparis-Emri-SP-ORN-1.pdf4 MB, şartname arkasında']);
    fireEvent.click(kutu);
    expect(cipler()).toEqual(['Satinalma-Siparis-Emri-SP-ORN-1.pdf1 MB']);
  });

  it('4450 Test bakışı 6: pencereden gönderilince sorulmamış firma ekranda bugün sorulur; gönderimi sunucu yazdığı için kayıt yazımı yok', async () => {
    S.requests = { [TALEP]: { id: TALEP, status: 'rfq', rfqs: [{ supplierId: '7', sentAt: null, dueDate: '2099-01-01' }, { supplierId: '8', sentAt: null, dueDate: '2099-01-01' }], quotes: [], items: [], log: [] } as unknown as PurchaseRequest };
    vi.spyOn(gorunum, 'render').mockImplementation(() => undefined);
    vi.spyOn(transport, 'canWrite').mockReturnValue(true);
    const yaz = vi.spyOn(transport, 'write').mockImplementation(() => undefined);
    sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      [`POST ${YOL}/gonder`]: () => json(200, { gonderimler: [satir(1, 'bekliyor')] }),
    });
    pencereAc();
    await screen.findByLabelText('CC');
    await gonderVeOnayla();
    await waitFor(() => { expect(S.requests[TALEP]!.rfqs!.map((x) => x.sentAt)).toEqual([todayStr(), null]); });
    expect(yaz).not.toHaveBeenCalled();
  });

  // 4441 D9 (kullanıcı 17:31Z madde 7, karar 4462 b): CC ve konu düzenlenir; firmanın göreceği e-posta ekleriyle düzenlemenin yanında
  // ön izlenir ve yazdıkça değişir.
  it('D9: ön izleme düzenlemenin yanında: düzenleneni kimden, kime, CC, konu, metin ve ek çipleriyle gösterir; gönderim düzenleneni taşır', async () => {
    const istekler = sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }),
      'GET /bildirimler/posta-hesabim': () => json(200, { adres: 'ornek.satinalma@ornek.local', kayitli: true, kaydedildi: null, sonDeneme: null, sonSonuc: null, sonHata: null, ozellik: { acik: true } }),
      [`POST ${YOL}/gonder`]: () => json(200, { gonderimler: [satir(1, 'bekliyor')] }),
    });
    const sekme = { location: { href: '' }, close: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(sekme as unknown as Window);
    vi.stubGlobal('URL', Object.assign(Object.create(URL) as typeof URL, { createObjectURL: () => 'blob:orn-3', revokeObjectURL: () => undefined }));
    const oku = vi.spyOn(aktarim, 'ikiliOku').mockResolvedValue(new Uint8Array([37, 80, 68, 70]));
    pencereAc();
    fireEvent.change(await screen.findByLabelText('CC'), { target: { value: 'satinalma@ornek.local; mudur@ornek.local' } });
    fireEvent.change(screen.getByLabelText(/^Konu/), { target: { value: 'ORN teklif isteği' } });
    fireEvent.change(screen.getByLabelText(/^Metin/), { target: { value: 'Sayın yetkili,\nFormu ekte bulabilirsiniz.' } });
    fireEvent.click(screen.getByLabelText(/ORN-cizim\.pdf/));
    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.getByLabelText('CC')).toBeTruthy();
    const oniz = within(screen.getByRole('article', { name: 'E-postanın ön izlemesi' }));
    expect(oniz.getByRole('heading', { name: 'ORN teklif isteği' })).toBeTruthy();
    expect(await oniz.findByText('ornek.satinalma@ornek.local')).toBeTruthy();
    expect(oniz.getByText('teklif@orn-a.example')).toBeTruthy();
    expect(oniz.getByText('satinalma@ornek.local, mudur@ornek.local')).toBeTruthy();
    expect(oniz.getByText(/Formu ekte bulabilirsiniz\./).textContent).toBe('Sayın yetkili,\nFormu ekte bulabilirsiniz.');
    const ekler = within(oniz.getByRole('list', { name: 'Ekler' })).getAllByRole('listitem').map((li) => li.firstElementChild?.nextElementSibling?.firstChild?.textContent);
    expect(ekler).toEqual(['Teklif Talep Formu ORN-RFQ-26-001.pdf', 'ORN Genel Şartlar.pdf', 'ORN-cizim.pdf']);
    expect(oniz.getByText('3 ek · 21 MB')).toBeTruthy();
    fireEvent.click(oniz.getByRole('button', { name: 'Teklif Talep Formu ORN-RFQ-26-001.pdf önizle' }));
    await waitFor(() => { expect(oku).toHaveBeenCalledWith(`/satin-alma-talepleri/${TALEP}/belgeler/teklif-talebi/pdf?firmaId=7`); });
    // 20 MB'ı aşınca ön izlemede de Gönder pasif; çizim çıkarılınca gider.
    expect(gonderDugmesi().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/ORN-cizim\.pdf/));
    expect(oniz.getByText('2 ek · 2 MB')).toBeTruthy();
    await gonderVeOnayla();
    await waitFor(() => { expect(istekler.some((i) => i.yontem === 'POST')).toBe(true); });
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toMatchObject({ konu: 'ORN teklif isteği', cc: ['satinalma@ornek.local', 'mudur@ornek.local'], metin: 'Sayın yetkili,\nFormu ekte bulabilirsiniz.' });
  });

  it('D9: konu boşken Gönder pasif; ön izlemede "(Konu yok)"', async () => {
    sunucuKur({ [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [] }) });
    pencereAc();
    fireEvent.change(await screen.findByLabelText(/^Konu/), { target: { value: '  ' } });
    expect(gonderDugmesi().disabled).toBe(true);
    expect(screen.getByRole('heading', { name: '(Konu yok)' })).toBeTruthy();
    // Gönderen adresi okunamazsa hesap durumu yazar.
    expect(within(screen.getByRole('article', { name: 'E-postanın ön izlemesi' })).getByText('Kendi e-posta hesabınız')).toBeTruthy();
  });

  // Teklif tablosundaki eski taslağın "Hatırlatma metni" (4442) bu pencerede: daha önce gönderilmiş teklif talebinde bir tıkla.
  it('D9: önce gönderilmiş teklif talebinde "Hatırlatma olarak yaz" konuyu ve metni hatırlatmaya çevirir; Sipariş Emri\'nde yok', async () => {
    sunucuKur({
      [`GET ${YOL}?firmaId=7`]: () => json(200, HAZIRLIK),
      [`GET ${YOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [satir(1, 'gonderildi')] }),
    });
    pencereAc();
    fireEvent.click(await screen.findByRole('button', { name: 'Hatırlatma olarak yaz' }));
    expect((screen.getByLabelText(/^Konu/) as HTMLInputElement).value).toBe('Hatırlatma: Teklif Talebi - ORN-RFQ-26-001');
    const tarih = new Date('2026-12-13T09:12:00.000+03:00').toLocaleDateString('tr-TR');
    expect((screen.getByLabelText(/^Metin/) as HTMLTextAreaElement).value).toBe(`${tarih} tarihinde gönderdiğimiz teklif talebimize cevabınızı bekliyoruz.\n\nSayın ORN Tedarik A,\nEkteki formu iletiriz.`);
    expect(screen.queryByRole('button', { name: 'Hatırlatma olarak yaz' })).toBeNull();
    cleanup();
    const SYOL = `/satin-alma-talepleri/${TALEP}/belge-epostasi/siparis-emri`;
    sunucuKur({ [`GET ${SYOL}?firmaId=7`]: () => json(200, HAZIRLIK), [`GET ${SYOL}/gecmis?firmaId=7`]: () => json(200, { gonderimler: [satir(1, 'gonderildi')] }) });
    pencereAc({ ...ISTEK, tur: 'siparis-emri' });
    expect(await screen.findByText(/yeniden gönderirseniz ikinci e-posta gider/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hatırlatma olarak yaz' })).toBeNull();
  });
});
