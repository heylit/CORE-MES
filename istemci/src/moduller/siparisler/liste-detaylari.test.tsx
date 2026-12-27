import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { KayitIzi, KayitOnayi } from '#paylasilan/kayit-izi.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { SiparisListeKalemi, SiparisListeSatiri } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisCevabi, BirlesikTeklifCevabi, TeklifListeKalemi, TeklifListeSatiri } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { rotalar } from './rotalar.tsx';

// 5045: satış siparişleri ve teklifler listesinde üstte arama kutusu, proje, müşteri sipariş no ve kalem bilgileri. Veri ORN-.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); });

const OKUR: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const FIYATLI: Islem[] = [...OKUR, 'siparisler.fiyat-oku'];
const GOVDE = { id: 31, kod: '26-ORN-001', ad: 'ORN gövde hattı' };
const KAPAK = { id: 32, kod: '26-ORN-002', ad: 'ORN kapak hattı' };

const sKalem = (id: number, sira: number, ek: Partial<SiparisListeKalemi> = {}): SiparisListeKalemi => ({
  id, sira, malzemeKodu: `ORN-KOD-${String(sira)}`, malzemeAdi: `ORN Parça ${String(sira)}`, birim: 'adet', miktar: '20.000', birimFiyat: '10.0000', tutar: '200.00',
  termin: null, siparisBirimi: null, proje: null, ...ek,
});
const siparis = (id: number, ek: Partial<SiparisListeSatiri> = {}): SiparisListeSatiri => ({
  id, no: `SS-2026-00${String(id)}`, durum: 'taslak', firmaId: 7, firmaAd: 'ORN Müşteri A', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2026-12-01', termin: '2026-12-20', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null,
  odemeVadesiGun: null, araToplam: '600.00', kdvTutari: '120.00', genelToplam: '720.00', iptalNedeni: null, olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null,
  onayZamani: null, surum: 1, arsiv: null, proje: null, kalemler: [sKalem(id * 10, 1)], ...ek,
});
const tKalem = (id: number, sira: number, ek: Partial<TeklifListeKalemi> = {}): TeklifListeKalemi => ({
  id, sira, malzemeKodu: null, malzemeAdi: null, tanim: `ORN tanım ${String(sira)}`, birim: 'adet', miktar: '5.000', siparisBirimi: null, proje: null, ...ek,
});
const teklif = (id: number, ek: Partial<TeklifListeSatiri> = {}): TeklifListeSatiri => ({
  id, no: `TK-2026-00${String(id)}`, durum: 'yeni', firmaId: 7, firmaAd: 'ORN Müşteri A', firmaKodu: null, baslik: `ORN talep ${String(id)}`, paraBirimi: 'TRY',
  istenenTarih: null, aciklama: null, not: null, sonSurumNo: null, kabulSurumu: null, siparisId: null, rfqId: null, rfqNo: null, olusturma: '2026-12-01T09:00:00+03:00',
  guncelleme: null, surum: 1, arsiv: null, proje: null, kalemler: [tKalem(id * 10, 1)], tutar: null, tutarSurumNo: null, musteriRfqNo: null, siparisNo: null, musteriSiparisNo: null, ...ek,
} as TeklifListeSatiri);

function ciz(adres: string, islemler: Islem[], veri: { siparisler?: SiparisListeSatiri[]; teklifler?: TeklifListeSatiri[] }) {
  const istekler: string[] = [];
  const cevap = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
  const kap = { sayfa: 1, sayfaBoyu: 50, kumeler: [], senkronOncesi: 0 };
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    istekler.push(yol);
    if (yol === '/oturum') return cevap({ kullanici: { id: 1, ad: 'ORN Kullanıcı', islemler } } satisfies OturumCevabi);
    if (yol.startsWith('/siparisler/birlesik?')) {
      const l = veri.siparisler ?? [];
      return cevap({ ...kap, satirlar: l.map((x) => ({ ...x, kaynak: 'core' as const, eksik: null })), toplam: l.length } satisfies BirlesikSiparisCevabi);
    }
    if (yol.startsWith('/siparisler/teklifler/birlesik?')) {
      const l = veri.teklifler ?? [];
      return cevap({ ...kap, satirlar: l.map((x) => ({ ...x, kaynak: 'core' as const, eksik: null })), toplam: l.length } satisfies BirlesikTeklifCevabi);
    }
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Yok' }), { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={[adres]}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istekler;
}
const satir = (metin: string): HTMLElement => screen.getAllByRole('row').find((r) => r.textContent?.includes(metin))!;
const basliklar = (): string[] => screen.getAllByRole('columnheader').map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '');
const hucre = (metin: string, sutun: string): string => satir(metin).querySelector(`td[data-sutun="${sutun}"]`)?.textContent ?? 'sütun yok';

describe('Satış siparişleri listesinin ayrıntıları (5045)', () => {
  it('müşteri sipariş no ve proje ayrı sütunda; boş olan "—" yazar; ödeme koşulu ve açıklama yalnız dolu satır varken çizilir', async () => {
    ciz('/siparisler', FIYATLI, { siparisler: [siparis(11, { musteriSiparisNo: 'ORN-PO-1', proje: GOVDE }), siparis(12)] });
    await screen.findByText('SS-2026-0011');
    expect([hucre('SS-2026-0011', 'musteriSiparisNo'), hucre('SS-2026-0012', 'musteriSiparisNo')]).toEqual(['ORN-PO-1', '—']);
    expect(hucre('SS-2026-0011', 'proje')).toContain('ORN gövde hattı');
    expect(hucre('SS-2026-0011', 'proje')).toContain('26-ORN-001');
    expect(hucre('SS-2026-0012', 'proje')).toBe('—');
    expect(basliklar()).not.toContain('Ödeme koşulu');
    cleanup();
    ciz('/siparisler', FIYATLI, { siparisler: [siparis(11, { odemeKosulu: '60 gün', aciklama: 'ORN not' })] });
    await screen.findByText('SS-2026-0011');
    expect([hucre('SS-2026-0011', 'odemeKosulu'), hucre('SS-2026-0011', 'aciklama')]).toEqual(['60 gün', 'ORN not']);
  });

  it('adı satırda zaten yazan projenin yalnız kodu yazılır; Durum kaynağın, Termin kalemin hemen yanındadır', async () => {
    ciz('/siparisler', FIYATLI, { siparisler: [siparis(11, { musteriSiparisNo: 'ORN-PO-1', proje: { ...GOVDE, ad: 'ORN-PO-1' } }), siparis(12, { proje: { ...KAPAK, ad: 'SS-2026-0012' } })] });
    await screen.findByText('SS-2026-0011');
    expect([hucre('SS-2026-0011', 'proje'), hucre('SS-2026-0012', 'proje')]).toEqual(['26-ORN-001', '26-ORN-002']);
    const sira = [...satir('SS-2026-0011').querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
    expect(sira.slice(sira.indexOf('no'), sira.indexOf('no') + 3)).toEqual(['no', 'kaynak', 'durum']);
    expect(sira.slice(sira.indexOf('kalem'), sira.indexOf('kalem') + 3)).toEqual(['kalem', 'termin', 'miktar']);
    cleanup();
    ciz('/siparisler/teklifler', FIYATLI, { teklifler: [teklif(21, { proje: { ...GOVDE, ad: 'ORN talep 21' } })] });
    await screen.findByText('TK-2026-0021');
    expect(hucre('TK-2026-0021', 'proje')).toBe('26-ORN-001');
  });

  it('başka projeye bağlı kalem üst satırda sayılır, açılan kalem satırında adıyla görünür', async () => {
    ciz('/siparisler', FIYATLI, { siparisler: [siparis(11, { proje: GOVDE, kalemler: [sKalem(1, 1, { proje: GOVDE }), sKalem(2, 2, { proje: KAPAK })] })] });
    await screen.findByText('SS-2026-0011');
    expect(hucre('SS-2026-0011', 'proje')).toContain('+1 proje kalemlerde');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: SS-2026-0011/ }));
    expect(hucre('ORN Parça 2', 'proje')).toContain('ORN kapak hattı');
  });

  it('T11 üstteki kutu sunucuda arar; çok kalemli siparişte eşleşen kalem yazılır; temizleyince bütün liste istenir', async () => {
    const istekler = ciz('/siparisler', FIYATLI, { siparisler: [siparis(11, { kalemler: [sKalem(1, 1), sKalem(2, 2, { malzemeAdi: 'ORN Çelik flanş' })] })] });
    await screen.findByText('SS-2026-0011');
    expect(hucre('SS-2026-0011', 'kalem')).toBe('2 kalem');
    const kutu = screen.getByRole('searchbox', { name: 'Siparişlerde ara' });
    expect(kutu.getAttribute('placeholder')).toContain('malzeme');
    fireEvent.change(kutu, { target: { value: 'CELIK' } });
    await waitFor(() => expect(istekler.some((y) => y.startsWith('/siparisler/birlesik?') && y.includes('ara=CELIK'))).toBe(true));
    await waitFor(() => expect(hucre('SS-2026-0011', 'kalem')).toBe('2 kalemEşleşen: ORN-KOD-2 · ORN Çelik flanş'));
    fireEvent.change(kutu, { target: { value: '' } });
    await waitFor(() => expect(hucre('SS-2026-0011', 'kalem')).toBe('2 kalem'));
  });
});

describe('Kaydın kaynağı (5050)', () => {
  it.each([
    ['/siparisler', 'birlesik', { siparisler: [siparis(11, { proje: GOVDE, odemeKosulu: 'ORN peşin', aciklama: 'ORN not' })] }, 'SS-2026-0011', ['kaynak', 'musteriSiparisNo', 'proje', 'odemeKosulu', 'aciklama']],
    ['/siparisler/teklifler', 'teklifler/birlesik', { teklifler: [teklif(11, { proje: GOVDE, tutar: '10.00', siparisNo: 'SS-1', musteriSiparisNo: 'ORN-PO-1', musteriRfqNo: 'ORN-R-1' })] }, 'TK-2026-0011',
      ['kaynak', 'proje', 'tutar', 'siparis', 'musteriSiparisNo', 'musteriRfqNo']],
  ])('%s: yeni sütunların başlığına basınca sıra sunucudan istenir (4814)', async (adres, uc, veri, no, alanlar) => {
    const istekler = ciz(adres, FIYATLI, veri);
    await screen.findByText(no);
    for (const alan of alanlar) {
      const dugme = document.querySelector<HTMLElement>(`th[data-sutun="${alan}"] .tc-tablo-sirala`);
      expect(dugme, alan).not.toBeNull();
      fireEvent.click(dugme!);
      await waitFor(() => expect(istekler.filter((y) => y.startsWith(`/siparisler/${uc}?`)).at(-1)).toContain(`sirala=${alan}`));
      await screen.findByText(no);
    }
  });

  it('teklif numarasının yanındaki dar ekran işareti yalnız Logo\'dan gelen teklifte vardır', async () => {
    ciz('/siparisler/teklifler', FIYATLI, { teklifler: [teklif(11, { logodanAlindi: true }), teklif(12, { logodanAlindi: false })] });
    await screen.findByText(/^TK-2026-0012/);
    expect(['TK-2026-0011', 'TK-2026-0012'].map((no) => satir(no).querySelector('.tc-kaynak-dar')?.textContent ?? null)).toEqual(["Logo'dan", null]);
  });

  it.each([
    ['/siparisler', 'birlesik', { siparisler: [siparis(11, { logodanAlindi: true, kalemler: [sKalem(1, 1), sKalem(2, 2)] }), siparis(12, { logodanAlindi: false })] }, 'SS-2026-0011', 'SS-2026-0012'],
    ['/siparisler/teklifler', 'teklifler/birlesik', { teklifler: [teklif(11, { logodanAlindi: true, kalemler: [tKalem(1, 1), tKalem(2, 2)] }), teklif(12, { logodanAlindi: false })] }, 'TK-2026-0011', 'TK-2026-0012'],
  ])('%s: Kaynak numaranın hemen yanında; kalem satırında boş; süzgeç sunucudan ister, yeniden basınca kalkar', async (adres, uc, veri, logodan, core) => {
    const istekler = ciz(adres, FIYATLI, veri);
    await screen.findByText(logodan);
    expect([hucre(logodan, 'kaynak'), hucre(core, 'kaynak')]).toEqual(["Logo'dan", 'CORE']);
    expect(satir(logodan).querySelector('td[data-sutun="no"]')?.nextElementSibling?.getAttribute('data-sutun')).toBe('kaynak');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    expect(hucre('2. kalem', 'kaynak')).toBe('');
    const son = () => istekler.filter((y) => y.startsWith(`/siparisler/${uc}?`)).at(-1) ?? '';
    const cip = (ad: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Kaynak' })).getByRole('button', { name: ad }));
    cip("Logo'dan gelen");
    await waitFor(() => expect(son()).toContain('kaynak=logo'));
    cip("CORE'da açılan");
    await waitFor(() => expect(son()).toContain('kaynak=core'));
    cip("CORE'da açılan");
    await waitFor(() => expect(istekler.length).toBeGreaterThan(3));
    expect(screen.getByRole('group', { name: 'Kaynak' }).querySelector('[aria-pressed="true"]')).toBeNull();
  });
});

describe('Teklifler listesinin ayrıntıları (5045)', () => {
  it('proje, kalem, miktar ve tutar sütunları; kartsız kalemi tanımı anlatır; boş bağ sütunları çizilmez', async () => {
    ciz('/siparisler/teklifler', FIYATLI, { teklifler: [
      teklif(21, { proje: GOVDE, sonSurumNo: 2, tutar: '1250.00', tutarSurumNo: 2, durum: 'verildi', kalemler: [tKalem(1, 1, { malzemeKodu: 'ORN-KOD-9', malzemeAdi: 'ORN Mil' })] }), teklif(22)] });
    await screen.findByText('TK-2026-0021');
    expect([hucre('TK-2026-0021', 'kalem'), hucre('TK-2026-0021', 'miktar'), hucre('TK-2026-0021', 'tutar')]).toEqual(['ORN-KOD-9 · ORN Mil', '5 adet', '1.250,00 TRY']);
    expect(hucre('TK-2026-0021', 'proje')).toContain('ORN gövde hattı');
    expect([hucre('TK-2026-0022', 'kalem'), hucre('TK-2026-0022', 'proje')]).toEqual(['ORN tanım 1', '—']);
    expect(hucre('TK-2026-0022', 'tutar')).toMatch(/^—/);
    for (const b of ['Sipariş', 'Müşteri sipariş no', 'Müşteri talep no']) expect(basliklar()).not.toContain(b);
  });

  it('siparişe dönen teklifte sipariş, müşteri sipariş ve müşteri talep no görünür; tutar son sürümün değilse sürümü yazılır', async () => {
    ciz('/siparisler/teklifler', FIYATLI, { teklifler: [teklif(23, {
      durum: 'siparis', siparisNo: 'SS-2026-0077', musteriSiparisNo: 'ORN-PO-7', musteriRfqNo: 'ORN-RFQ-7', tutar: '95.00', tutarSurumNo: 1, sonSurumNo: 2 })] });
    await screen.findByText('TK-2026-0023');
    expect(['siparis', 'musteriSiparisNo', 'musteriRfqNo'].map((s) => hucre('TK-2026-0023', s))).toEqual(['SS-2026-0077', 'ORN-PO-7', 'ORN-RFQ-7']);
    expect(hucre('TK-2026-0023', 'tutar')).toBe('95,00 TRYSürüm 1');
  });

  it('T8 fiyat yetkisi olmayan tutar sütununu görmez', async () => {
    ciz('/siparisler/teklifler', OKUR, { teklifler: [teklif(21)] });
    await screen.findByText('TK-2026-0021');
    expect(basliklar().some((b) => b.startsWith('Tutar'))).toBe(false);
    expect(hucre('TK-2026-0021', 'kalem')).toBe('ORN tanım 1');
  });

  it('T11 çok kalemli teklif açılır; arama eşleşen kalemi tanımından gösterir ve alt satırda yalnız kalemin değerleri durur', async () => {
    const istekler = ciz('/siparisler/teklifler', FIYATLI, { teklifler: [teklif(24, { tutar: '10.00', kalemler: [tKalem(1, 1), tKalem(2, 2, { tanim: 'ORN yatak', proje: KAPAK })] })] });
    await screen.findByText('TK-2026-0024');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Tekliflerde ara' }), { target: { value: 'yatak' } });
    await waitFor(() => expect(istekler.some((y) => y.startsWith('/siparisler/teklifler/birlesik?') && y.includes('ara=yatak'))).toBe(true));
    await waitFor(() => expect(hucre('TK-2026-0024', 'kalem')).toBe('2 kalemEşleşen: ORN yatak'));
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const alt = within(satir('2. kalem'));
    expect(alt.getByText('ORN yatak')).toBeTruthy();
    expect(['miktar', 'tutar', 'durum', 'firma'].map((s) => hucre('2. kalem', s))).toEqual(['5 adet', '', '', '']);
    expect(hucre('2. kalem', 'proje')).toContain('ORN kapak hattı');
  });
});

describe('Listelerde açan, düzenleyen ve onaylayan (5047)', () => {
  const IZ: KayitIzi = { acan: { ad: 'ORN Açan', zaman: '2024-12-01T09:00:00+03:00' }, duzenleyen: { ad: 'ORN Düzenleyen', zaman: '2024-12-02T09:00:00+03:00' } };
  const ONAY: KayitOnayi = { ad: 'ORN Onaylayan', zaman: '2024-12-03T10:00:00+03:00', vekaleten: null, ne: null };
  const sirasi = (no: string) => [...satir(no).querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));

  it('siparişte iki sütun yan yanadır; onayı olmayanda çizgi; başlığa basınca bütün listede sıralanır', async () => {
    const istekler = ciz('/siparisler', FIYATLI, { siparisler: [siparis(11, { durum: 'onayli', iz: IZ, onaylar: [ONAY] }), siparis(12, { iz: IZ, onaylar: [] })] });
    await screen.findByText('SS-2026-0011');
    const sira = sirasi('SS-2026-0011');
    expect(sira[sira.indexOf('kayitIzi') + 1]).toBe('onaylayan');
    expect(hucre('SS-2026-0011', 'kayitIzi')).toContain('ORN Açan');
    expect([hucre('SS-2026-0011', 'onaylayan'), hucre('SS-2026-0012', 'onaylayan')]).toEqual(['ORN Onaylayan03.12.2024', '—']);
    fireEvent.click(within(screen.getByRole('columnheader', { name: /Onaylayan/ })).getAllByRole('button')[0]!);
    await waitFor(() => { expect(istekler.some((i) => i.startsWith('/siparisler/birlesik?') && i.includes('sirala=onaylayan'))).toBe(true); });
  });

  it('teklifte onaylayan kapalı gelir, Tablo seçenekleri\'nden açılır; açan / düzenleyen açıktır', async () => {
    ciz('/siparisler/teklifler', FIYATLI, { teklifler: [teklif(21, { iz: IZ, onaylar: [ONAY] })] });
    await screen.findByText('TK-2026-0021');
    expect([hucre('TK-2026-0021', 'kayitIzi').includes('ORN Düzenleyen'), hucre('TK-2026-0021', 'onaylayan')]).toEqual([true, 'sütun yok']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Onaylayan', hidden: true }));
    expect(hucre('TK-2026-0021', 'onaylayan')).toBe('ORN Onaylayan03.12.2024');
  });
});
