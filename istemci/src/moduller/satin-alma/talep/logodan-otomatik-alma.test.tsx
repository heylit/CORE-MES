import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { LogoOtomatikAlmaCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { Talebim, TaleplerimCevabi, TalepSureci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { LogoBekleyenBelge, LogoBekleyenlerCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../../ortak/arayuz/index.ts';
import { TaleplerimSayfasi } from './TaleplerimSayfasi.tsx';

// 4419 S3 (4434 düğme): Talepler başlığında Logo senkronu düğmesi (satın alma talebi türü) ve "son alınanlar" bağlantısının (?talepNo=) talebi açması. Veri ORN-.
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
const talep = (n: number): Talebim => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`, no: `ORN-ST-${String(n)}`, baslik: `ORN talep ${String(n)}`, durum: 'taslak',
  ihtiyacTarihi: null, olusturma: '2026-12-12T08:00:00Z', uretimEmriNo: null, kaynak: 'elle',
  kalemler: [{ ad: 'ORN rulman', miktar: '3', birim: 'adet', kartBekliyor: false, uygulanan: null, fasonAdim: null }],
});
const SERIT: LogoOtomatikAlmaCevabi = {
  durum: 'calisiyor', sonTur: '2026-12-12T09:00:00.000+03:00', acanKisi: 'ORN Kişi', durduNedeni: null, bugunAlinan: 1,
  alinamayanlar: [{
    logoKayitNo: 502, logoNo: 'ORN-LT-2', tarih: '2026-11-28', cariKodu: null, firmaAdi: null, durum: 'salt',
    nedenler: ['Malzeme ORN-YOK-1 CORE\'da yok. Önce Logo geçişinden alın.'], sonDeneme: '2026-12-12T09:00:00.000+03:00', net: null, paraBirimi: null, satirlar: [],
  }],
  sonAlinanlar: [{ logoNo: 'ORN-LT-1', coreId: 41, coreNo: 'ORN-ST-2', zaman: '2026-12-12T09:00:00.000+03:00' }],
};
const EKSIK: LogoBekleyenBelge['eksik'] = { malzeme: 1, satir: 0, eklenecek: 0, fiyat: 0, firma: false, termin: false, diger: false, logodaDegisti: false };
const BEKLEYENLER: LogoBekleyenlerCevabi = {
  belgeler: [{
    logoKayitNo: 502, no: 'ORN-ST-7', logoNo: 'ORN-LT-2', tarih: '2026-11-28', termin: null, hal: 'eksik', eksik: EKSIK, nedenler: ['ORN neden'], cariKodu: null, cariAdi: null,
    coreFirma: null, musteriSiparisNo: null, net: null, paraBirimi: null, kalemler: [],
  }],
  senkronOncesi: 0, eksikler: [],
};
const SATIN_ALMA = ['satin-alma.oku', 'satin-alma.yaz', 'satin-alma.talep-ac'];

const adresler: string[] = [];
function Adres() { adresler.push(useLocation().search); return null; }
function ciz(adres: string, islemler: readonly string[]) {
  const istenen: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (yol: string) => {
    istenen.push(yol);
    if (yol.startsWith('/api/satin-alma-taleplerim?')) return json({ talepler: [talep(1), talep(2)], toplam: 2 } satisfies TaleplerimCevabi);
    if (yol === '/api/logo/ayna/satin-alma-talebi/bekleyenler') return json(BEKLEYENLER);
    if (yol === '/api/logo/ayna?tur=satin-alma-talebi') return json(SERIT);
    if (yol === '/api/satin-alma-on-talepleri') return json({ onTalepler: [], yoksayilanlar: [] });
    if (yol.endsWith('/surec')) return json({ talepId: talep(2).id, satinAlmaGorur: true, fiyatGorur: false, teklifler: null, siparisler: [], gecmis: [] } satisfies TalepSureci);
    return json({ acik: false });
  }));
  const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler });
  render(<MemoryRouter initialEntries={[adres]}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /><Adres /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
  return istenen;
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); adresler.length = 0; });

describe('4419 S3 Talepler: Logo senkronu düğmesi', () => {
  it('satın almaya düğme ve penceresi: taslak talep açıldığı, alınamayan nedeni ve son alınana numarayla bağlantı', async () => {
    ciz('/satin-alma/talepler', SATIN_ALMA);
    fireEvent.click(await screen.findByRole('button', { name: /^Logo senkronu:/ }));
    expect(await screen.findByText(/Logo senkronu açık · son tur .* · bugün 1 alındı · 1 bekliyor/)).toBeTruthy();
    expect(screen.getByText(/ORN Kişi adına taslak talep açılır/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'ORN-ST-2' }).getAttribute('href')).toBe('/satin-alma/talepler?talepNo=ORN-ST-2');
    expect(screen.getByText(/kendiliğinden talep olur/)).toBeTruthy();
    // 4763: bekleyenler pencerede dökülmez; düğme listede eksiği olanları süzer.
    fireEvent.click(screen.getByRole('button', { name: 'Eksiği olanları göster' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Eksiği olanlar 1' }).getAttribute('aria-pressed')).toBe('true'));
    expect(within(await screen.findByRole('table', { name: 'Talepler' })).getByText('ORN-ST-7')).toBeTruthy();
    expect(screen.queryByText('ORN-ST-1')).toBeNull();
  });

  it('yalnız talep açana düğme çizilmez, ayna sorulmaz', async () => {
    const istenen = ciz('/satin-alma/talepler', ['satin-alma.talep-ac']);
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    expect(screen.queryByRole('button', { name: /^Logo senkronu/ })).toBeNull();
    expect(istenen.some((y) => y.startsWith('/api/logo/ayna'))).toBe(false);
  });

  it('?talepNo= talepler gelince o talebin adresine çevrilir; bilinmeyen numara adresi değiştirmez', async () => {
    ciz('/satin-alma/talepler?talepNo=ORN-ST-2', SATIN_ALMA);
    // Adres önce ?talep=<id> olur, sayfa talebi açıp adresi temizler (TaleplerimSayfasi ?talep= etkisi).
    await vi.waitFor(() => { expect(adresler).toContain(`?talep=${talep(2).id}`); }, { timeout: 5000 });
    await vi.waitFor(() => { expect(screen.queryByText('ORN-ST-1')).toBeNull(); expect(screen.getAllByText(/ORN-ST-2/).length).toBeGreaterThan(0); }, { timeout: 5000 });
    cleanup();
    adresler.length = 0;
    ciz('/satin-alma/talepler?talepNo=ORN-ST-9', SATIN_ALMA);
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    expect(adresler.at(-1)).toBe('?talepNo=ORN-ST-9');
  });
});

// 4458 (kullanıcı 13.12): "Logodan al" düğmesi kalktı; yazan, Logo durum düğmesinin yanındaki "Logo'dan yenile" ile turu hemen ister.
describe('4458 Talepler: Logo\'dan yenile', () => {
  function cizYenile(islemler: readonly string[], a: { serit?: LogoOtomatikAlmaCevabi; ret?: string; sonra?: Partial<LogoOtomatikAlmaCevabi>; donmez?: boolean } = {}) {
    const istekler: { yol: string; yontem: string; kimlik: string | null }[] = [];
    let serit = a.serit ?? SERIT;
    vi.stubGlobal('fetch', vi.fn(async (yol: string, init?: RequestInit) => {
      istekler.push({ yol, yontem: init?.method ?? 'GET', kimlik: new Headers(init?.headers).get('istek-kimligi') });
      if (yol === '/api/logo/ayna/satin-alma-talebi/simdi-al') {
        if (a.ret !== undefined) return new Response(JSON.stringify({ kod: 'CAKISMA', mesaj: a.ret }), { status: 409 });
        // Tur döndü: şeridin son turu ilerler (sayfa sık okur, değişince listeyi tazeler).
        if (a.donmez !== true) serit = { ...serit, sonTur: '2026-12-12T09:01:00.000+03:00', bugunAlinan: 2, ...a.sonra };
        return json({ sonuc: 'tamam', ileti: 'Logo\'dan birkaç saniye içinde okunacak.' });
      }
      if (yol.startsWith('/api/satin-alma-taleplerim?')) return json({ talepler: [talep(1)], toplam: 1 } satisfies TaleplerimCevabi);
      if (yol === '/api/logo/ayna/satin-alma-talebi/bekleyenler') return json(BEKLEYENLER);
      if (yol === '/api/logo/ayna?tur=satin-alma-talebi') return json(serit);
      if (yol === '/api/satin-alma-on-talepleri') return json({ onTalepler: [], yoksayilanlar: [] });
      return json({ acik: false });
    }));
    const q = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    q.setQueryData(['oturum'], { id: 5, ad: 'ORN Kişi', islemler });
    render(<MemoryRouter initialEntries={['/satin-alma/talepler']}><QueryClientProvider client={q}><BildirimSaglayici><TaleplerimSayfasi /></BildirimSaglayici></QueryClientProvider></MemoryRouter>);
    return istekler;
  }
  const listeOkumasi = (l: readonly { yol: string }[]) => l.filter((i) => i.yol.startsWith('/api/satin-alma-taleplerim?')).length;

  it('yazanda "Logodan al" yok; Logo durumunun yanında Logo\'dan yenile var; okuyanda yenile yok', async () => {
    cizYenile(SATIN_ALMA);
    await screen.findByRole('button', { name: /^Logo senkronu:/ });
    expect(screen.getByRole('button', { name: 'Logo\'dan yenile' })).toBeTruthy();
    expect(screen.queryByText('Logodan al')).toBeNull();
    expect(screen.queryByRole('button', { name: /Logodan al/ })).toBeNull();
    cleanup();
    cizYenile(['satin-alma.oku']);
    await screen.findByRole('button', { name: /^Logo senkronu:/ });
    expect(screen.queryByRole('button', { name: 'Logo\'dan yenile' })).toBeNull();
  });

  it('senkron kapalıyken ya da yardımcı eskiyken yenile çizilmez; durdu iken çizilir (yeniden deneme)', async () => {
    for (const [durum, var_] of [['kapali', false], ['yardimci-eski', false], ['durdu', true]] as const) {
      cizYenile(SATIN_ALMA, { serit: { ...SERIT, durum, durduNedeni: durum === 'durdu' ? 'ORN Logo okunamadı' : null } });
      await screen.findByRole('button', { name: /^Logo senkronu:/ });
      expect(screen.queryByRole('button', { name: 'Logo\'dan yenile' }) !== null, durum).toBe(var_);
      cleanup();
    }
  });

  it('basınca tekrar korumalı istek gider; tur dönünce (son tur değişir) talep listesi yeniden okunur ve "Logo\'dan yenilendi" der', async () => {
    const istekler = cizYenile(SATIN_ALMA);
    const dugme = await screen.findByRole('button', { name: 'Logo\'dan yenile' });
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    const once = listeOkumasi(istekler);
    fireEvent.click(dugme);
    await vi.waitFor(() => { expect(screen.getByText('Logo\'dan yenilendi.')).toBeTruthy(); }, { timeout: 8000 });
    const post = istekler.filter((i) => i.yontem === 'POST');
    expect(post.map((i) => i.yol)).toEqual(['/api/logo/ayna/satin-alma-talebi/simdi-al']);
    expect(post[0]!.kimlik).toMatch(/^[0-9a-f-]{36}$/);
    await vi.waitFor(() => { expect(listeOkumasi(istekler)).toBeGreaterThan(once); });
    expect(screen.getByRole('button', { name: 'Logo\'dan yenile' }).hasAttribute('disabled')).toBe(false);
  });

  it('tur döner ama Logo okunamadıysa (durdu) "yenilendi" denmez; neden hata bildiriminde', async () => {
    cizYenile(SATIN_ALMA, { sonra: { durum: 'durdu', durduNedeni: 'Logo okunamadı: ORN bağlantı yok' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Logo\'dan yenile' }));
    expect(await screen.findByText('Logo\'dan alınamadı. Logo okunamadı: ORN bağlantı yok', {}, { timeout: 8000 })).toBeTruthy();
    expect(screen.queryByText('Logo\'dan yenilendi.')).toBeNull();
  });

  it('tur bir dakikada dönmezse uyarı çıkar, düğme dönmeyi bırakır; liste yeniden okunmaz (sahte saat)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], shouldAdvanceTime: true });
    try {
      const istekler = cizYenile(SATIN_ALMA, { donmez: true });
      const dugme = await screen.findByRole('button', { name: 'Logo\'dan yenile' });
      await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
      const once = listeOkumasi(istekler);
      fireEvent.click(dugme);
      // Bekleme istek dönünce başlar: şeridin sık okunması (2 sn) başladıysa istek dönmüştür.
      const ayna = () => istekler.filter((i) => i.yol === '/api/logo/ayna?tur=satin-alma-talebi').length;
      const aynaOnce = ayna();
      await vi.waitFor(async () => { await act(async () => { await vi.advanceTimersByTimeAsync(500); }); expect(ayna()).toBeGreaterThan(aynaOnce); });
      expect(screen.getByRole('button', { name: 'Logo\'dan yenile' }).getAttribute('aria-busy')).toBe('true');
      await act(async () => { await vi.advanceTimersByTimeAsync(55_000); });
      expect(screen.queryByText(/Logo turu bir dakikada dönmedi/)).toBeNull();
      expect(screen.getByRole('button', { name: 'Logo\'dan yenile' }).getAttribute('aria-busy')).toBe('true');
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      expect(screen.getByText('Logo turu bir dakikada dönmedi; liste sonraki turda yenilenir.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Logo\'dan yenile' }).hasAttribute('aria-busy')).toBe(false);
      expect(screen.queryByText('Logo\'dan yenilendi.')).toBeNull();
      expect(listeOkumasi(istekler)).toBe(once);
    } finally {
      vi.useRealTimers();
    }
  });

  it('sunucu reddederse (ör. son tur az önce) nedeni bildirimde; liste yeniden okunmaz', async () => {
    const istekler = cizYenile(SATIN_ALMA, { ret: 'Son tur az önce yapıldı; 40 sn sonra yeniden deneyin.' });
    const dugme = await screen.findByRole('button', { name: 'Logo\'dan yenile' });
    await screen.findByText('ORN-ST-1', {}, { timeout: 5000 });
    const once = listeOkumasi(istekler);
    fireEvent.click(dugme);
    expect(await screen.findByText(/Son tur az önce yapıldı; 40 sn sonra yeniden deneyin\./)).toBeTruthy();
    expect(screen.queryByText('Logo\'dan yenilendi.')).toBeNull();
    expect(listeOkumasi(istekler)).toBe(once);
  });
});
