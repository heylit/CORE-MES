import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { CizimSeciciCevabi, EmirMalzemeOnerisi, EmirOnerileriCevabi, FasonOnTalep, HizliAcGovdesi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { listedenSec } from './secim-test-ortak.ts';
import { TalepAc } from './TalepAc.tsx';
import { DOP, kategoriCevabi, URT } from './kategori-test-ortak.ts';

// 5442: emir seçilince kalan ihtiyaç önerilir; kalem kendiliğinden eklenmez. Karar a: hizmet ayrı taleptir, malzeme gönderilince form ona geçer.
const satir = (no: number, miktar: number, ek: Partial<EmirMalzemeOnerisi> = {}): EmirMalzemeOnerisi => ({
  malzeme: { no, kod: `ORN-M-${String(no)}`, ad: `ORN malzeme ${String(no)}` }, miktar, birim: 'kg', acik: [], baskaEmir: 0, anaIs: 0, bagsiz: 0, baskaBirim: [], ...ek,
});
const adim: FasonOnTalep = {
  kaynak: 'fason', isEmriId: 70, uretimEmriId: 1, emirNo: 'ORN-UE-1', opNo: 40, adim: 'ORN kaplama', parca: { no: 9, kod: 'ORN-P-9', ad: 'ORN burç' }, urun: null,
  miktar: 12, birim: 'adet', gerekenTarih: null, terminGun: null, firmaAdi: null,
};
type Hesap = Extract<EmirOnerileriCevabi['malzeme'], { durum: 'hesaplandi' }>;
const cevap = (emirId: number, satirlar: EmirMalzemeOnerisi[], ek: Partial<EmirOnerileriCevabi> = {}, hesap: Partial<Hesap> = {}): EmirOnerileriCevabi => ({
  emirId, emirNo: `ORN-UE-${String(emirId)}`, malzeme: { durum: 'hesaplandi', gerekenTarih: null, satirlar, uyarilar: [], listeDisi: [], kartsiz: 0, ...hesap }, hizmet: [], sabitCizim: null, ...ek,
});
const EMIRLER = [1, 2].map((id) => ({ id, emirNo: `ORN-UE-${String(id)}`, parcaNo: `ORN-P-${String(id)}`, parcaAd: 'ORN parça', durum: 'planli', proje: null }));
const cizim = { belgeId: 5, revizyonId: 52, ad: 'ORN-CZ-5', revKodu: 'B', kullanim: null, emirNo: 'ORN-UE-1', pdf: true } as unknown as CizimSeciciCevabi['oneriler'][number];

let oneriler: Record<string, EmirOnerileriCevabi | 'hata' | Promise<EmirOnerileriCevabi>> = {};
let gonderilen: HizliAcGovdesi[] = [];
let acCevabi: () => Response | Promise<Response>;
let cizimler: CizimSeciciCevabi['oneriler'] = [];
let baglanan: string[] = [];
let kategoriler = kategoriCevabi(URT, DOP);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); oneriler = {}; gonderilen = []; cizimler = []; baglanan = []; kategoriler = kategoriCevabi(URT, DOP); });

const ac = async (ozellikler: Parameters<typeof TalepAc>[0] = {}) => {
  acCevabi = () => new Response(JSON.stringify({ id: `t${String(gonderilen.length)}`, no: `TLP-ORN-${String(gonderilen.length)}`, durum: 'acik' }));
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const u = new URL(adres, 'http://ornek');
    const json = (x: unknown) => new Response(JSON.stringify(x));
    if (u.pathname.endsWith('/kategori-secenekleri')) return json(kategoriler);
    if (u.pathname.endsWith('/satin-alma-acik-emirler')) return json({ emirler: EMIRLER });
    if (u.pathname.endsWith('/oturum')) return json({ kullanici: { id: 1, ad: 'ORN', islemler: ['sayfa.cizimler', 'satin-alma.talep-ac'] } });
    if (u.pathname.endsWith('/emir-onerileri')) {
      const c = await oneriler[u.searchParams.get('emir') ?? ''];
      return c === undefined || c === 'hata' ? new Response(JSON.stringify({ kod: 'HATA', mesaj: 'ORN' }), { status: 500 }) : json(c);
    }
    if (u.pathname.endsWith('/cizimler') && istek?.method !== 'POST') return json({ oneriler: cizimler, projeCizimleri: [], bulunan: [] });
    if (u.pathname.endsWith('/cizim-sec')) { baglanan.push(u.pathname.split('/').at(-2)!); return json({}); }
    if (u.pathname.endsWith('/hizli-ac')) { gonderilen.push(JSON.parse(String(istek?.body)) as HizliAcGovdesi); return acCevabi(); }
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' }), { status: 404 });
  }));
  render(
    <MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici><TalepAc duzenlenen={null} {...ozellikler} /></BildirimSaglayici>
    </QueryClientProvider></MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Üretim emri' });
};
const emirSec = (no: number | null) => listedenSec(screen.getByRole('button', { name: 'Üretim emri' }), no === null ? /bağlı değil/ : new RegExp(`ORN-UE-${String(no)}`));
const bolum = () => screen.findByRole('region', { name: 'Bu emrin ihtiyaçları' });
const dugme = (ad: string | RegExp) => screen.findByRole('button', { name: ad });
const bas = async (ad: string | RegExp) => { fireEvent.click(await dugme(ad)); };
const miktarlar = () => screen.queryAllByLabelText(/^Miktar/).map((x) => (x as HTMLInputElement).value);
const gonder = () => bas('Talebi gönder');
const kalemler = (i = 0) => gonderilen[i]!.kalemler.map((k) => [k.malzemeNo, k.miktar, k.uretimEmriId === undefined ? gonderilen[i]!.uretimEmriId : k.uretimEmriId]);

describe('5442 emir önerisi', () => {
  it('5672: alınacağı kalmayan malzemenin beklenen malı gecikmişse bölüm açık gelir ve neden yazar; gecikme yoksa kapalı kalır', async () => {
    const bekleyen = (termin: string) => satir(3, 0, { baskaEmir: 5, baskaAlimlar: { dusulen: 5, satirlar: [{ tur: 'siparis', no: 'SP-ORN-1', emirNo: 'ORN-UE-9', emirHali: 'iptal', miktar: 5, termin }] } });
    oneriler = { 1: cevap(1, [bekleyen('2020-02-03')]), 2: cevap(2, [bekleyen('2999-01-01')]) };
    await ac();
    await emirSec(1);
    const metin = 'İptal edilen ORN-UE-9 için verilen SP-ORN-1 siparişinden 5 kg bekleniyor';
    await waitFor(async () => { expect((await bolum()).textContent).toContain(`${metin}, termini 03.02.2020 tarihinde geçti; öneriden düşüldü.`); });
    const acik = () => screen.getByText('Alınacağı kalmayan malzeme').closest('details')!.open;
    expect(acik()).toBe(true);
    await emirSec(2);
    await waitFor(() => { expect(acik()).toBe(false); });
    expect((await bolum()).textContent).toContain(`${metin}; öneriden düşüldü.`);
  });

  it('kalem kendiliğinden eklenmez; Ekle boş kaleme yazar, ikinci basış ikinci kalem açmaz; kalem silinince yeniden eklenir', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60, { hesap: { gereken: 120, verilen: 20, stoktan: 10 }, acik: [{ tur: 'talep', no: 'TLP-ORN-9', miktar: 30 }] })], {}, { gerekenTarih: '2026-11-03' }) };
    await ac();
    expect(screen.queryByRole('region', { name: 'Bu emrin ihtiyaçları' })).toBeNull();
    await emirSec(1);
    const b = await bolum();
    const ekle = await dugme('ORN-M-3: 60 kg ekle');
    expect(b.textContent).toContain('Gereken 120 · verilen 20 · stoktan 10 · bu emre açık talep 30 (TLP-ORN-9)');
    expect(miktarlar()).toEqual(['']);
    ekle.focus();
    fireEvent.click(ekle);
    // Kalkan düğmenin odağı aynı satırda kalır.
    expect(document.activeElement?.textContent).toContain('ORN-M-3');
    fireEvent.click(ekle);
    expect(miktarlar()).toEqual(['60']);
    expect((screen.getByLabelText('Kalemin ihtiyaç tarihi') as HTMLInputElement).value).toBe('2026-11-03');
    expect(within(b).getByText('Eklendi')).toBeTruthy();
    await bas(/Kalem 1.*sil|1.*kaldır/i);
    expect(miktarlar()).toEqual(['']);
    await bas('ORN-M-3: 60 kg ekle');
    await gonder();
    await waitFor(() => { expect(kalemler()).toEqual([[3, '60', 1]]); });
  });

  it('T3: azaltılan öneri kalemi tamamlanır; kişinin yazdığı kaleme dokunulmaz, toplam öneriyi geçmez', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60.5)]) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60,5 kg ekle');
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '20' } });
    expect((await bolum()).textContent).toContain('Formda 20'.toLocaleLowerCase('tr-TR'));
    await bas('ORN-M-3: 40,5 kg ekle');
    expect(miktarlar()).toEqual(['60,5']);
  });

  it('Hepsini ekle belirsiz satırı atlar ve kaç satır atladığını yazar', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60), satir(4, 5, { bagsiz: 40 }), satir(5, 7), satir(6, 0, { acik: [{ tur: 'siparis', no: 'SIP-ORN-1', miktar: 9 }] })], {}, { kartsiz: 1, listeDisi: [{ kod: 'ORN-M-8', miktar: 2, birim: 'kg', no: 'TLP-ORN-7' }] }) };
    await ac();
    await emirSec(1);
    await bas('Hepsini ekle');
    expect(miktarlar()).toEqual(['60', '7']);
    expect((await screen.findByText(/^2 malzeme eklendi\. 1 malzeme atlandı/))).toBeTruthy();
    const b = (await bolum()).textContent;
    for (const m of ['Emre bağlı olmayan 40 kg açık alım var; düşülmedi.', 'kartsız 1 kalem', 'ORN-M-8 için 2 kg açık alım var (TLP-ORN-7)', 'Alınacağı kalmayan malzeme', 'Bu emre siparişte 9 (SIP-ORN-1)']) expect(b).toContain(m);
  });

  it('emir değişince öneriden gelen kalem eski emrinde kalır, elle yazılan izler; Kaldır yalnız önerileri siler', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)]), 2: cevap(2, [satir(3, 8)]) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    await bas('Kalem ekle');
    fireEvent.change(screen.getAllByLabelText(/^Miktar/)[1]!, { target: { value: '4' } });
    await emirSec(2);
    expect((await bolum()).textContent).toContain('Önceki emirden 1 kalem var');
    expect(screen.getAllByRole('button', { name: 'Kalemin üretim emri' }).map((x) => x.textContent)).toEqual(['ORN-UE-1', 'ORN-UE-2']);
    await emirSec(1);
    expect(within(await bolum()).getByText('Eklendi')).toBeTruthy();
    await emirSec(null);
    expect(screen.queryByRole('region', { name: 'Bu emrin ihtiyaçları' })).toBeNull();
    expect(miktarlar()).toEqual(['60', '4']);
    await emirSec(2);
    await bas('Önceki emrin kalemlerini kaldır');
    expect(miktarlar()).toEqual(['4']);
  });

  it('eski emrin geç gelen cevabı yazılmaz; okuma hatasında form çalışır', async () => {
    let birak = (_: EmirOnerileriCevabi) => {};
    oneriler = { 1: new Promise((r) => { birak = r; }), 2: 'hata' };
    await ac();
    await emirSec(1);
    await emirSec(2);
    expect(await screen.findByText(/İhtiyaçlar okunamadı/)).toBeTruthy();
    await act(async () => { birak(cevap(1, [satir(3, 60)])); });
    expect(screen.queryByRole('button', { name: 'ORN-M-3: 60 kg ekle' })).toBeNull();
    oneriler[2] = cevap(2, [satir(4, 8)]);
    await bas('Yeniden dene');
    expect(await dugme('ORN-M-4: 8 kg ekle')).toBeTruthy();
  });

  it('gönderirken öneri azalmışsa bir kez söyler, ikinci basış aynı kimlikle gönderir; okuma sürerken çift basış iki talep açmaz', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)]) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    oneriler[1] = cevap(1, [satir(3, 20)]);
    await gonder();
    expect(await screen.findByText(/ORN-M-3 60 yerine 20 kg \(formda 60\)/)).toBeTruthy();
    expect(gonderilen).toHaveLength(0);
    // Düğme kilitlenmeden önce art arda iki basış: ekran daha yeniden çizilmemiştir.
    const form = (await dugme('Talebi gönder')).closest('form')!;
    act(() => { for (let i = 0; i < 2; i += 1) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    await waitFor(() => { expect(kalemler()).toEqual([[3, '60', 1]]); });
    expect(gonderilen).toHaveLength(1);
  });

  it('kişinin kendi azalttığı miktar durdurmaz; öneri okunamazsa gönderim durmaz', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)]) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '15' } });
    oneriler[1] = cevap(1, [satir(3, 20)]);
    await gonder();
    await waitFor(() => { expect(kalemler()).toEqual([[3, '15', 1]]); });
    cleanup();
    gonderilen = [];
    oneriler = { 1: cevap(1, [satir(3, 60)]) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    oneriler[1] = 'hata';
    await gonder();
    await waitFor(() => { expect(gonderilen).toHaveLength(1); });
  });

  it('gönderirken okuma sürerken form değişirse talep gitmez ve nedeni yazar', async () => {
    let birak = (_: EmirOnerileriCevabi) => {};
    oneriler = { 1: cevap(1, [satir(3, 60)]) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    oneriler[1] = new Promise((r) => { birak = r; });
    await gonder();
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '15' } });
    await act(async () => { birak(cevap(1, [satir(3, 60)])); });
    expect(await screen.findByText('Form değişti, talep gönderilmedi. Yeniden gönderin.')).toBeTruthy();
    expect(gonderilen).toHaveLength(0);
    await gonder();
    await waitFor(() => { expect(kalemler()).toEqual([[3, '15', 1]]); });
  });

  it('sıradaki elle yazılmış kalem emir değişince formdaki gibi yeni emri izler; öneriden gelen hizmette tür değişir', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)], { hizmet: [adim] }), 2: cevap(2, []) };
    await ac();
    await emirSec(1);
    fireEvent.change(screen.getByLabelText(/^Miktar/), { target: { value: '4' } });
    await bas('Op 40 · ORN kaplama: hizmet talebi aç');
    await bas('DOP · Hizmet');
    expect(((await dugme('URT · Üretim')) as HTMLButtonElement).disabled).toBe(false);
    await emirSec(2);
    await bas('URT · Üretim');
    expect(miktarlar()).toEqual(['4']);
    expect(screen.getAllByRole('button', { name: 'Kalemin üretim emri' }).map((x) => x.textContent)).toEqual(['ORN-UE-2']);
  });

  it('karar a: malzeme doluyken seçilen hizmet sırada bekler; malzeme gönderilince form aynı emirle Hizmet olur, gönderilince pencere kapanır', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)], { hizmet: [adim] }) };
    cizimler = [cizim];
    const bitti = vi.fn(); const notlar: (string | null)[] = [];
    await ac({ taslakBitti: bitti, kirliBildir: (_, not) => { notlar.push(not); } });
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    await bas('Op 40 · ORN kaplama: hizmet talebi aç');
    expect(screen.getByText('1 hizmet kalemi sırada bekliyor.')).toBeTruthy();
    expect(notlar.at(-1)).toBe('Sırada bekleyen 1 hizmet kalemi de gönderilmedi.');
    acCevabi = () => new Response(JSON.stringify({ kod: 'HATA', mesaj: 'ORN ret' }), { status: 400 });
    await gonder();
    expect(await screen.findByText('ORN ret')).toBeTruthy();
    expect(miktarlar()).toEqual(['60']);
    expect(screen.getByText('1 hizmet kalemi sırada bekliyor.')).toBeTruthy();
    acCevabi = () => new Response(JSON.stringify({ id: 'm1', no: 'TLP-ORN-1', durum: 'acik' }));
    await gonder();
    expect(await screen.findByText('TLP-ORN-1 açıldı; satın almaya düştü.')).toBeTruthy();
    // Hızlı ikinci basış, daha görülmemiş hizmet talebini göndermez; odak yeni kalemlerdedir.
    fireEvent.submit(screen.getByRole('button', { name: /^Talebi gönder/ }).closest('form')!);
    expect((screen.getByRole('button', { name: /^Talebi gönder/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Talebin kalemleri' }));
    expect(bitti).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'DOP · Hizmet' }).getAttribute('aria-pressed')).toBe('true');
    expect(miktarlar()).toEqual(['12']);
    expect(notlar.at(-1)).toBe('TLP-ORN-1 açıldı; ekrandaki hizmet talebi daha gönderilmedi.');
    acCevabi = () => new Response(JSON.stringify({ id: 'h1', no: 'TLP-ORN-2', durum: 'acik' }));
    await waitFor(() => { expect((screen.getByRole('button', { name: /^Talebi gönder/ }) as HTMLButtonElement).disabled).toBe(false); }, { timeout: 4000 });
    expect(gonderilen).toHaveLength(2);
    await gonder();
    await waitFor(() => { expect(bitti).toHaveBeenCalledWith(true); });
    const [ret, malzeme, hizmet] = gonderilen;
    expect([ret!.tur, malzeme!.tur, hizmet!.tur, hizmet!.uretimEmriId, hizmet!.kalemler.map((k) => [k.isEmriId, k.uygulananMalzemeNo, k.miktar])]).toEqual(['malzeme', 'malzeme', 'hizmet', 1, [[70, 9, '12']]]);
    expect(malzeme!.kalemler).toHaveLength(1);
    expect(hizmet!.id).not.toBe(malzeme!.id);
  });

  it('boş formda hizmet hemen eklenir ve tür Hizmet olur; sıradaki talep çıkarılabilir, tür düğmesi iki talebi değiştirir', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)], { hizmet: [adim] }) };
    await ac();
    await emirSec(1);
    await bas('Op 40 · ORN kaplama: ekle');
    expect(screen.getByRole('button', { name: 'DOP · Hizmet' }).getAttribute('aria-pressed')).toBe('true');
    expect(miktarlar()).toEqual(['12']);
    await bas('ORN-M-3: 60 kg ekle');
    expect(screen.getByText('1 malzeme kalemi sırada bekliyor.')).toBeTruthy();
    expect(miktarlar()).toEqual(['12']);
    await bas('ORN-M-3: sıradan çıkar');
    expect(screen.queryByText(/sırada bekliyor\./)).toBeNull();
  });

  it('tür değişince yazılmış kalem silinmez, sıraya geçer; boş formdan eklenen malzeme sıradakilerin yanına gelir', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60), satir(4, 8), satir(5, 7)], { hizmet: [adim] }) };
    await ac();
    await emirSec(1);
    await bas('ORN-M-3: 60 kg ekle');
    await bas('ORN-M-4: 8 kg ekle');
    await bas('DOP · Hizmet');
    expect(screen.getByText('2 malzeme kalemi sırada bekliyor.').parentElement!.textContent).toContain('Göndermek için malzeme kategorisi seçin.');
    await bas('URT · Üretim');
    expect(miktarlar()).toEqual(['60', '8']);
    await bas('DOP · Hizmet');
    await bas('ORN-M-5: 7 kg ekle');
    expect(screen.getByRole('button', { name: 'URT · Üretim' }).getAttribute('aria-pressed')).toBe('true');
    expect(miktarlar()).toEqual(['60', '8', '7']);
    expect(screen.queryByText(/sırada bekliyor\./)).toBeNull();
    await bas('DOP · Hizmet');
    await bas('Sıradakini sil');
    await bas('URT · Üretim');
    expect(miktarlar()).toEqual(['']);
  });

  it('5450: hizmet kategorisi açamayan kişide öneriden eklenen hizmet formda kalır; malzemenin ardından kategorisiz gider', async () => {
    kategoriler = kategoriCevabi(URT);
    oneriler = { 1: cevap(1, [satir(3, 60)], { hizmet: [adim] }) };
    await ac();
    await emirSec(1);
    await bas('Op 40 · ORN kaplama: ekle');
    expect(miktarlar()).toEqual(['12']);
    await bas('ORN-M-3: 60 kg ekle');
    await gonder();
    await waitFor(() => { expect(miktarlar()).toEqual(['60']); });
    await waitFor(() => { expect((screen.getByRole('button', { name: /^Talebi gönder/ }) as HTMLButtonElement).disabled).toBe(false); }, { timeout: 4000 });
    await gonder();
    await waitFor(() => { expect(gonderilen.map((g) => [g.tur, g.kategori])).toEqual([['hizmet', ''], ['malzeme', 'Üretim']]); });
  });

  it('50 kalem sınırında gerçek sayı yazılır, sığmayan satırın düğmesi kapanır; uzun liste kısa açılır', async () => {
    oneriler = { 1: cevap(1, Array.from({ length: 53 }, (_, i) => satir(i + 1, i + 1))) };
    await ac();
    await emirSec(1);
    const b = await bolum();
    await dugme('ORN-M-1: 1 kg ekle');
    expect(within(b).getAllByRole('listitem')).toHaveLength(10);
    await bas('Hepsini ekle');
    expect(await screen.findByText('50 malzeme eklendi. 3 malzeme sığmadı: bir talepte en çok 50 kalem olur, kalanı ikinci taleple isteyin.')).toBeTruthy();
    expect(miktarlar()).toHaveLength(50);
    await bas('Tümünü göster (53)');
    const sigmayan = (await dugme('ORN-M-51: 51 kg ekle')) as HTMLButtonElement;
    expect([sigmayan.disabled, sigmayan.title]).toEqual([true, 'Talep dolu; kalanı ikinci taleple isteyin.']);
  }, 20_000);

  it('yetkisi olmayana ve hesaplanamayana sıfır yazılmaz; hizmet görmeyene hizmet bölümü çıkmaz', async () => {
    oneriler = { 1: cevap(1, [], { malzeme: { durum: 'yetki-yok' }, hizmet: null }), 2: cevap(2, [], { malzeme: { durum: 'hesaplanamadi' } }) };
    await ac();
    await emirSec(1);
    expect(await screen.findByText(/üretim emirlerini görme yetkisi gerekir/)).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Önerilen hizmet' })).toBeNull();
    await emirSec(2);
    expect(await screen.findByText(/hesaplanamadı/)).toBeTruthy();
  });

  it('çizim önerisi yalnız Çizim bölümündedir; emre başka revizyon sabitlenmişse yazar', async () => {
    oneriler = { 1: cevap(1, [satir(3, 60)], { sabitCizim: { belgeId: 5, revizyonId: 51, revKodu: 'A' } }) };
    cizimler = [cizim];
    await ac();
    await emirSec(1);
    const cizim_ = within(screen.getByRole('region', { name: 'Çizim' }));
    fireEvent.click(await cizim_.findByRole('button', { name: 'ORN-CZ-5: ekle' }));
    expect(cizim_.getByRole('group', { name: 'Önerilen çizimler' }).textContent).toContain('Emir Rev A ile açıldı; burada yayındaki revizyon eklenir.');
    expect((await bolum()).textContent).not.toContain('ORN-CZ-5');
    expect(screen.queryByRole('button', { name: 'ORN-CZ-5: ekle' })).toBeNull();
    await bas('ORN-M-3: 60 kg ekle');
    await gonder();
    await waitFor(() => { expect(baglanan).toEqual(['t1']); });
  });
});
