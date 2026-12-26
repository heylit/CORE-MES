import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { LogoRozetCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { OnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import type { LogoBekleyenlerCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { ekranOlsun, kisaKayitFarki } from '../../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { TalepListesi, type Durum } from './TalepListesi.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const kimlik = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const talep = (n: number, ek: Partial<Talebim> = {}): Talebim => ({
  id: kimlik(n), sayi: n, no: `ORN-ST-${String(n)}`, baslik: `ORN talep ${String(n)}`, durum: 'taslak', ihtiyacTarihi: '2027-01-12', olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  talepEdenAdi: `ORN Kişi ${String(n)}`, oncelik: 'normal', kategori: 'ORN Sarf',
  kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }], ...ek,
});
const TALEPLER: Talebim[] = [
  talep(1, { oncelik: 'acil', benim: true, emirIptali: { iptal: 1, emirli: 1 }, uretimEmriNo: 'ORN-UE-1', proje: { id: 4, kod: 'ORN-P4', ad: 'ORN proje' } as Talebim['proje'] }),
  // İhtiyaç tarihi ve talep edeni olmayan talep; siparişi ve teklifi var.
  talep(2, { ihtiyacTarihi: null, durum: 'siparis_verildi', rfqNo: 'ORN-RFQ-2', teklifOzeti: { soruldu: 3, fiyatVeren: 2 }, siparisler: [{ no: 'ORN-SA-2', teslimDurumu: 'bekliyor' as never }], talepEdenAdi: null }),
  talep(3, { baslik: 'ORN Logo talebi' }),
  // İhtiyaç tarihi boş, bağlı siparişinin termini belli.
  talep(4, { ihtiyacTarihi: null, kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null, musteriTermini: '2027-01-20' }] }),
];
const FASON: OnTalep = {
  kaynak: 'fason', isEmriId: 30, emirNo: 'ORN-UE-3', opNo: 30, adim: 'Isıl işlem', miktar: 24, birim: 'adet', gerekenTarih: '2026-01-05', terminGun: 5, firmaAdi: 'ORN Isıl', gidis: '2026-01-02',
  parca: { no: 9, kod: 'ORN-P-9', ad: 'ORN flanş' }, stokBilinmiyor: false,
} as unknown as OnTalep;
// Siparişsiz gönderilmiş adım: parça firmadadır, gidişi gecikmiş sayılmaz.
const FIRMADA = { ...FASON, isEmriId: 31, emirNo: 'ORN-UE-4', firmada: 24 } as OnTalep;
const PLAN: OnTalep = {
  kaynak: 'plan', malzeme: { no: 7, kod: 'ORN-HM-7', ad: 'ORN rulman' }, miktar: 6, birim: 'adet', gerekenTarih: '2027-02-10', emirler: ['ORN-UE-31'], stokBilinmiyor: true,
  hesap: { eksik: 6, siparis: 0, talep: 0, yoksayilan: 0 },
};
const EKSIK_YOK = { malzeme: 0, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const LOGO: LogoBekleyenlerCevabi = {
  belgeler: [{ logoKayitNo: 502, no: 'ORN-ST-70', logoNo: 'ORN-LT-502', tarih: '2026-12-20', termin: '2027-01-08', hal: 'eksik', eksik: { ...EKSIK_YOK, malzeme: 2 }, nedenler: ['ORN neden'], cariKodu: null, cariAdi: null,
    coreFirma: null, musteriSiparisNo: null, net: null, paraBirimi: null, kalemler: ['ORN-K-1', 'ORN-K-2'].map((kod) => ({ kod, ad: `ORN ad ${kod}`, miktar: '3.000', birim: 'adet', birimFiyat: null, tutar: null, eksik: 'CORE\'da yok' })) }],
  senkronOncesi: 0, eksikler: [{ siparisId: 3, eksik: { ...EKSIK_YOK, malzeme: 1 } }],
};
const rozet = (id: number, durum: LogoRozetCevabi['durumlar'][number]['durum'], neden: string | null = null) => ({ id, durum, neden, kayitNo: null }) as LogoRozetCevabi['durumlar'][number];
const SATIN_ALMA = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac'];

let basilan: string[] = [];
const sayfa = async ({ islemler = SATIN_ALMA, durum = 'hepsi' as Durum, cevir = null as ((l: readonly OnTalep[]) => void) | null } = {}) => {
  basilan = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => (a.includes('/logo/belge-durumlari')
    ? new Response(JSON.stringify({ durumlar: [rozet(1, 'logoda'), rozet(2, 'sirada'), rozet(3, 'durdu', 'ORN Logo nedeni')] } satisfies LogoRozetCevabi)) : new Response('{}', { status: 404 }))));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi 1', islemler });
  render(
    <MemoryRouter><QueryClientProvider client={q}><BildirimSaglayici>
      <TalepListesi talepler={TALEPLER} onTalepler={[FASON, FIRMADA, PLAN]} yukleniyor={false} logo={{ veri: LOGO, belgeAc: (b) => { basilan.push(b.logoNo); }, tazele: () => undefined }}
        durum={durum} durumYaz={() => undefined} sec={(t) => { basilan.push(t.no); }} cevir={cevir} yoksay={null} birlestir={null} />
    </BildirimSaglayici></QueryClientProvider></MemoryRouter>,
  );
  await screen.findByRole('table', { name: 'Talepler' });
  if (islemler.includes('satin-alma.oku')) await screen.findAllByText(/Durdu$/);
};
const satir = (k: string) => document.querySelector<HTMLElement>(`tr[data-satir="${k}"]`)!;
const oku = (k: string) => {
  const y = (s: string) => [...satir(k).querySelectorAll(s)].map((x) => x.textContent?.replace(/\u00a0/g, ' '));
  return { baslik: y('.tc-kisa-baslik')[0], alt: y('.tc-kisa-alt')[0], satirlar: y('.tc-kisa-satir') };
};
const acilan = (k: string) => {
  fireEvent.click(within(satir(k)).getByRole('button', { name: /^Ayrıntı: / }));
  return [...satir(k).querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
};

describe('Talepler, telefonda kısa kayıt (5238)', () => {
  it('"Ayrıntı" açılınca geniş ekranda yazan her şey telefonda da yazar; uyarılar ve düğmeler kapalıyken de görünür', async () => {
    expect(await kisaKayitFarki(() => sayfa())).toEqual({ yazmayan: [], gizliUyari: [], eksikEylem: [], kaybolan: [] });
  });

  it('kapalı talep: ne, durum, numara ve tarih, kaç kalem nerede, ihtiyaç ve kim; acil ve emir iptali görünür, kalanı "Ayrıntı"da', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(kimlik(1))).toEqual({
      baslik: 'ORN talep 1', alt: 'ORN-ST-1Satın almada · 12.12.2026', satirlar: ['Acil · 1 kalem · 1 açık', 'İhtiyaç 12.01.2027 · ORN Kişi 1Siz', 'Emri iptal edildi'],
    });
    expect(acilan(kimlik(1))).toEqual(['kaynak', 'proje', 'sebep', 'kategori', 'rfq', 'teklif', 'genel-form', 'siparis', 'logo', 'islem']);
  });

  it('normal öncelik, sipariş ve teklif "Ayrıntı"da; talep edeni ve ihtiyaç tarihi olmayanda boş satır yok', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(kimlik(2)).satirlar).toEqual(['1 kalem · 1 siparişte']);
    expect(acilan(kimlik(2))).toEqual(expect.arrayContaining(['oncelik', 'rfq', 'teklif', 'siparis', 'logo']));
    expect(satir(kimlik(2)).querySelector('td[data-sutun="logo"]')?.textContent).toContain('Sırada');
  });

  it('ihtiyaç tarihi boş talepte sipariş termini kendi adıyla yazar, "Ayrıntı"da yinelenmez', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(kimlik(4)).satirlar).toEqual(['1 kalem · 1 açık', 'Sipariş termini 20.01.2027 · ORN Kişi 4']);
    // Hücrenin alt yazısı (`small`) kısa kayıtta başına ayraç alır; satır onunla başlamaz.
    expect(satir(kimlik(4)).querySelector('.tc-kisa-satir small')).toBeNull();
    expect(acilan(kimlik(4))).not.toContain('ihtiyac');
  });

  it('Logo yalnız sorun varken yazar: "Logo: Durdu" ve Logo eksiği kapalıyken görünür; düğmeleri kaydı açmaz, kayda basmak talebi açar', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(kimlik(3)).satirlar.slice(2)).toEqual(['1 malzeme', 'Logo: Durdu']);
    expect([oku(kimlik(1)), oku(kimlik(2))].flatMap((x) => x.satirlar).join(' ')).not.toContain('Logo');
    fireEvent.click(within(satir(kimlik(3))).getByRole('button', { name: /^Logo: Durdu/ }));
    expect(await screen.findByText('ORN Logo nedeni')).toBeTruthy();
    fireEvent.click(within(satir(kimlik(3))).getByRole('button', { name: 'ORN-ST-3 eksiği: 1 malzeme' }));
    expect(basilan).toEqual([]);
    fireEvent.click(satir(kimlik(3)).querySelector('.tc-kisa')!);
    expect(basilan).toEqual(['ORN-ST-3']);
    expect(acilan(kimlik(3))).toContain('logo');
    expect(oku(kimlik(3)).satirlar.slice(2), 'açılınca uyarı yalnız kendi sütunundadır').toEqual(['1 malzeme']);
    expect(satir(kimlik(3)).querySelector('td[data-sutun="logo"]')?.textContent).toContain('Durdu');
  });

  it('Logo\'dan gelip talep olmamış belge: iki numarası, tarihi, kalemi ve eksiği kapalıyken yazar', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku('logo:502')).toEqual({
      baslik: 'ORN-K-1 · ORN ad ORN-K-1, ORN-K-2 · ORN ad ORN-K-2', alt: 'ORN-ST-70Eksik belge · Logo no: ORN-LT-502 · 20.12.2026', satirlar: ['2 kalem', 'İhtiyaç 08.01.2027', '2 malzeme'],
    });
  });

  it('ön talep numara yerine sebebini yazar; geç kalan, gidişi geciken ve stok kaydı olmayan kapalıyken görünür, parçası firmada olan uyarmaz, hesabı "Ayrıntı"da', async () => {
    ekranOlsun(true);
    const cevrilen: OnTalep[] = [];
    await sayfa({ cevir: (l) => { cevrilen.push(...l); } });
    const satirlar = [...document.querySelectorAll<HTMLElement>('tr[data-satir^="on-"]')].map((s) => s.getAttribute('data-satir')!);
    const [fason, firmada, plan] = ['ORN-UE-3', 'ORN-UE-4', 'ORN-HM-7'].map((b) => satirlar.find((s) => oku(s).baslik?.startsWith(b))!) as [string, string, string];
    expect(oku(fason)).toEqual({ baslik: 'ORN-UE-3 Op 30 Isıl işlem', alt: 'Fason adımÖn talep', satirlar: ['24 adet · ORN-P-9', 'İhtiyaç 05.01.2026', 'Geç kalıyor · Gidiş gecikti'] });
    expect(oku(firmada)).toMatchObject({ satirlar: ['24 adet · ORN-P-9', 'İhtiyaç 05.01.2026'] });
    expect(oku(plan)).toMatchObject({ alt: 'Plan ihtiyacıÖn talep', satirlar: ['6 adet · ORN-UE-31', 'İhtiyaç 10.02.2027', 'Stok kaydı yok'] });
    // Ön talepte hiç dolmayan sütunların (tarih, talep eden, emir iptali, Logo eksiği) etiketi "Ayrıntı"da durmaz.
    expect(acilan(fason)).toEqual(['kaynak', 'proje', 'ayrinti', 'oncelik', 'kategori', 'rfq', 'teklif', 'genel-form', 'siparis', 'logo', 'islem']);
    expect(satir(fason).querySelector('td[data-sutun="ayrinti"]')?.textContent).toContain('ORN Isıl');
    fireEvent.click(within(satir(plan)).getByRole('button', { name: 'Talebe çevir' }));
    await waitFor(() => { expect(cevrilen).toEqual([PLAN]); });
  });

  it('satın almayı göremeyen kişide Logo yazmaz, numaralar bağlantısızdır', async () => {
    ekranOlsun(true);
    await sayfa({ islemler: ['satin-alma.talep-ac'] });
    expect(oku(kimlik(3)).satirlar.join(' ')).not.toContain('Logo');
    expect(acilan(kimlik(2))).not.toContain('logo');
    expect(within(satir(kimlik(2))).queryByRole('link')).toBeNull();
  });
});
