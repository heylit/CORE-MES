import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FirmaCrmDurumu, FirmaSecimCevabi, LogoCariSatiri } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import type { LogoCariHazirlikCevabi } from '#paylasilan/sozlesme/logo.ts';
import { BildirimSaglayici, firmaLogoParcalariniKur } from '../../ortak/arayuz/index.ts';
import { anahtarlar } from '../../ortak/veri/anahtarlar.ts';
import { FIRMA_LOGO_PARCALARI } from '../musteri-tedarikci/disari.ts';
import type { SecilenFirma } from './FirmaSecici.tsx';
import { MusteriArama } from './MusteriArama.tsx';
import { SiparisCrmUyarisi, SiparisLogoRozeti } from './MusteriCrm.tsx';

// 4764: teklifte müşteri ararken ve seçince Logo CRM durumu. Firmalar uydurmadır (ORN-).
const firma = (id: number, ad: string, logoCrm: FirmaCrmDurumu) => ({ id, kod: `ORN-${String(id)}`, ad, tur: 'musteri', paraBirimi: 'TRY', vadeGunu: null, logoCrm });
const FIRMALAR = [firma(1, 'ORN Atlas', 'var'), firma(2, 'ORN Bora', 'yok'), firma(3, 'ORN Ceyhan', 'cari-yok'), firma(4, 'ORN Deniz', 'bilinmiyor')];
const cari = (no: number, kod: string, logoCrm: LogoCariSatiri['logoCrm']): LogoCariSatiri => ({
  logoKayitNo: no, kod, ad: `ORN Logo ${kod}`, aktif: true, vergiNo: null, il: null, telefon: null, eslesme: null, alinamaz: null, logoCrm,
  oneri: { kod, ad: `ORN ${kod}`, tur: 'musteri', ulkeKodu: 'TR', vergiNo: null, vergiDairesi: null, adres: null, ilce: null, il: null, postaKodu: null, telefon: null, ePosta: null, logoCariKodu: kod },
});
const CARILER = [cari(1, '120.ORN.01', 'var'), cari(2, '120.ORN.02', 'yok'), cari(3, '120.ORN.03', 'bilinmiyor')];
const HAZIR: LogoCariHazirlikCevabi = { durum: 'var', neden: null, teklifGider: true, engel: null };

const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200 });
function sunucu(o: { neden?: string; hazirlik?: () => LogoCariHazirlikCevabi | Promise<LogoCariHazirlikCevabi>; firmalar?: () => typeof FIRMALAR } = {}) {
  const yollar: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    const yol = decodeURIComponent(adres.replace('/api', ''));
    yollar.push(yol);
    if (yol.startsWith('/logo/cari-hazirligi')) return json(await (o.hazirlik ?? (() => HAZIR))());
    if (yol.startsWith('/musteri-tedarikci/logo-cari/ara?')) return json({ durum: 'tamam', ileti: null, cariler: CARILER });
    const liste = (o.firmalar ?? (() => FIRMALAR))();
    const crm = new URL(yol, 'http://x').searchParams.get('crm');
    const cevap = {
      firmalar: crm === 'var' ? liste.filter((f) => f.logoCrm === 'var') : liste,
      ...(crm === null ? {} : { crm: { neden: o.neden ?? null, sonOkuma: o.neden === undefined ? '2026-12-23T08:00:00.000Z' : null, bilinmeyen: crm === 'var' ? 2 : null } }),
    } as FirmaSecimCevabi;
    return json(cevap);
  }));
  return yollar;
}
function Deneme({ crm }: { crm: 'teklif' | 'rfq' | undefined }) {
  const [deger, degerYaz] = useState<SecilenFirma | null>(null);
  return <MusteriArama deger={deger} degistir={degerYaz} {...(crm === undefined ? {} : { crm })} />;
}
function ciz(crm?: 'teklif' | 'rfq', islemler = ['siparisler.yaz']) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  istemci.setQueryData(anahtarlar.oturum, { id: 3, ad: 'ORN Kişi', islemler });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Deneme crm={crm} /></BildirimSaglayici></QueryClientProvider>);
}
const kutu = () => screen.getByRole('combobox', { name: /Müşteri/ });
const yaz = (metin: string) => { fireEvent.focus(kutu()); fireEvent.change(kutu(), { target: { value: metin } }); };
const sec = async (ad: RegExp) => { fireEvent.click(await screen.findByRole('option', { name: ad })); };
const suzgec = () => screen.getByRole('checkbox', { name: 'Yalnız CRM\'i olanlar' }) as HTMLInputElement;
const satirlar = () => screen.getAllByRole('option').map((s) => s.textContent);

beforeAll(() => { firmaLogoParcalariniKur(FIRMA_LOGO_PARCALARI); });
afterAll(() => { firmaLogoParcalariniKur(null); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4764 müşteri aramasında CRM durumu', () => {
  it('dört durum ayrı metinle yazar; "Al" satırlarında da vardır; ipucunda son okuma zamanı', async () => {
    const yollar = sunucu();
    ciz('teklif', ['siparisler.yaz', 'musteri-tedarikci.yaz']);
    yaz('ORN');
    await waitFor(() => {
      expect(satirlar()).toEqual([
        'ORN-1ORN AtlasMüşteriCRM var', 'ORN-2ORN BoraMüşteriCRM yok', 'ORN-3ORN CeyhanMüşteriLogo cari yok', 'ORN-4ORN DenizMüşteriCRM bilinmiyor',
        '120.ORN.01ORN Logo 120.ORN.01Logo · AlCRM var', '120.ORN.02ORN Logo 120.ORN.02Logo · AlCRM yok', '120.ORN.03ORN Logo 120.ORN.03Logo · AlCRM bilinmiyor',
      ]);
    });
    expect(screen.getAllByText('CRM yok')[0]?.closest('[title]')?.getAttribute('title')).toMatch(/^Logo'dan son okuma: .*23/);
    expect(yollar.some((y) => y.startsWith('/logo/'))).toBe(false);
  });

  it('sipariş formunda (crm verilmeden) durum, süzgeç ve uyarı yoktur, sunucudan istenmez', async () => {
    const yollar = sunucu({ hazirlik: () => ({ ...HAZIR, durum: 'yok' }) });
    ciz();
    yaz('ORN');
    await sec(/ORN Bora/);
    expect(screen.queryByText(/CRM/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(yollar.some((y) => y.includes('crm=') || y.startsWith('/logo/'))).toBe(false);
  });

  it('süzgeç kapalı gelir; açılınca yalnız CRM\'liler kalır, bilinmeyen sayısı (Logo satırları dahil) yazar; yeniden açılışta kapalıdır', async () => {
    const yollar = sunucu();
    ciz('teklif', ['siparisler.yaz', 'musteri-tedarikci.yaz']);
    expect(suzgec().checked).toBe(false);
    yaz('ORN');
    await screen.findByRole('option', { name: /120\.ORN\.02/ });
    expect(screen.queryByText(/durumu bilinmiyor/)).toBeNull();
    fireEvent.click(suzgec());
    await waitFor(() => { expect(satirlar()).toEqual(['ORN-1ORN AtlasMüşteriCRM var', '120.ORN.01ORN Logo 120.ORN.01Logo · AlCRM var']); });
    expect(yollar.some((y) => y.includes('crm=var'))).toBe(true);
    expect(screen.getByText('3 firmanın durumu bilinmiyor')).toBeTruthy();
    cleanup();
    ciz('teklif');
    expect(suzgec().checked).toBe(false);
  });

  it('süzgeç kutu ile açılan liste arasındadır; işaretlemek odağı kutudan almaz, liste açık kalır', async () => {
    sunucu();
    ciz('teklif');
    yaz('ORN');
    await screen.findByRole('option', { name: /ORN Bora/ });
    const sira = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    expect(sira(kutu(), suzgec()) && sira(suzgec(), screen.getByRole('listbox'))).toBe(true);
    expect(suzgec().closest('.tc-sp-arama')).toBe(screen.getByRole('listbox').closest('.tc-sp-arama'));
    // Basma varsayılanı durdurulmazsa odak kutudan çıkar ve liste kapanır.
    expect(fireEvent.mouseDown(suzgec())).toBe(false);
    fireEvent.click(suzgec());
    await waitFor(() => { expect(satirlar()).toEqual(['ORN-1ORN AtlasMüşteriCRM var']); });
  });

  it('durumlar okunamıyorsa süzgeç pasiftir ve nedeni yazar', async () => {
    sunucu({ neden: 'ORN okuma kapalı.' });
    ciz('teklif');
    expect(await screen.findByText('ORN okuma kapalı.')).toBeTruthy();
    expect(suzgec().disabled).toBe(true);
  });
});

describe('4764 seçimde CRM uyarısı', () => {
  it('CRM\'i olmayan seçilince uyarır; form cevabı beklemez; bağ eklenip yeniden seçilince uyarı kalkar ve liste yenilenir', async () => {
    let bagli = false;
    // Sunucu gibi: aramadaki durum ancak tek firma okuması cevap verince düzelir.
    let saklanan: FirmaCrmDurumu = 'yok';
    let birak: () => void = () => undefined;
    let bekle = new Promise<void>((r) => { birak = r; });
    const yollar = sunucu({
      hazirlik: async () => { await bekle; saklanan = bagli ? 'var' : 'yok'; return { ...HAZIR, durum: saklanan }; },
      firmalar: () => FIRMALAR.map((f) => (f.id === 2 ? { ...f, logoCrm: saklanan } : f)),
    });
    const bosAramalar = () => yollar.filter((y) => y.startsWith('/musteri-tedarikci/firmalar/secim') && !y.includes('ara=')).length;
    ciz('teklif');
    yaz('ORN');
    await sec(/ORN Bora/);
    expect((kutu() as HTMLInputElement).value).toBe('ORN-2 · ORN Bora');
    expect(screen.getByText('Seçili müşteri')).toBeTruthy();
    expect(screen.queryByText(/Logo'ya gitmez/)).toBeNull();
    birak();
    expect(await screen.findByText('Bu teklif Logo\'ya gitmez, önce Logo\'da CRM kaydına bağlayın.')).toBeTruthy();
    bagli = true;
    bekle = new Promise<void>((r) => { birak = r; });
    yaz('ORN B');
    expect(screen.queryByText(/Logo'ya gitmez/)).toBeNull();
    await waitFor(() => { expect(yollar.at(-1)).toMatch(/ara=ORN\+B&/); });
    const once = bosAramalar();
    await sec(/ORN Bora/);
    // Yavaş yardımcı: arama kutusu kendi sorgusunu eski durumla çoktan yenilemiş olur.
    await waitFor(() => { expect(bosAramalar()).toBeGreaterThan(once); });
    birak();
    fireEvent.focus(kutu());
    expect(await screen.findByRole('option', { name: /ORN Bora.*CRM var/ })).toBeTruthy();
    expect(screen.queryByText(/Logo'ya gitmez/)).toBeNull();
    expect(yollar.filter((y) => y.startsWith('/logo/cari-hazirligi'))).toHaveLength(2);
  });

  it.each([
    [{ ...HAZIR, durum: 'cari-yok' }, 'teklif', 'Bu teklif Logo\'ya gitmez, firma kartında Logo cari kodu yok; önce firmayı Logo\'ya bağlayın.'],
    [{ ...HAZIR, engel: 'ORN kod artık bağlı değil.' }, 'teklif', 'Bu teklif Logo\'ya gitmez. ORN kod artık bağlı değil.'],
    [{ ...HAZIR, durum: 'yok' }, 'rfq', 'Bu RFQ\'dan verilecek teklif Logo\'ya gitmez, önce Logo\'da CRM kaydına bağlayın.'],
    [HAZIR, 'teklif', null],
    [{ ...HAZIR, durum: 'okunamadi', neden: 'ORN kapalı' }, 'teklif', null],
    [{ ...HAZIR, durum: 'yok', teklifGider: false }, 'teklif', null],
  ] as const)('%o (%s): %s', async (hazirlik, belge, beklenen) => {
    const yollar = sunucu({ hazirlik: () => hazirlik });
    ciz(belge);
    yaz('ORN');
    await sec(/ORN Bora/);
    if (beklenen !== null) { expect(await screen.findByText(beklenen)).toBeTruthy(); return; }
    await waitFor(() => { expect(yollar.some((y) => y.startsWith('/logo/cari-hazirligi'))).toBe(true); });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText(/Logo'ya gitmez/)).toBeNull();
  });
});

describe('4764 uyarı alt şeridin altında kalmaz', () => {
  it('kişi müşteri kutusundayken uyarı görünür yere kayar; başka alana geçtiyse sayfa oynamaz', async () => {
    const kaydir = vi.fn();
    const onceki = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = kaydir;
    try {
      for (const kutuda of [true, false]) {
        kaydir.mockClear();
        let birak: () => void = () => undefined;
        const bekle = new Promise<void>((r) => { birak = r; });
        sunucu({ hazirlik: async () => { await bekle; return { ...HAZIR, durum: 'yok' }; } });
        ciz('teklif');
        kutu().focus();
        yaz('ORN');
        await sec(/ORN Bora/);
        if (!kutuda) kutu().blur();
        birak();
        await screen.findByText(/Logo'ya gitmez/);
        expect(kaydir).toHaveBeenCalledTimes(kutuda ? 1 : 0);
        cleanup();
      }
    } finally { Element.prototype.scrollIntoView = onceki; }
  });
});

describe('4764 siparişte CRM uyarısı', () => {
  const band = (hazirlik: LogoCariHazirlikCevabi, logoda: boolean | null = false) => {
    const yollar = sunucu({ hazirlik: () => hazirlik });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><SiparisCrmUyarisi firmaId={2} siparisId={12} logoda={logoda} /></QueryClientProvider>);
    return yollar;
  };
  it('teklifi bekleyen siparişte CRM yoksa yazar; siparişi sunucuya bildirir', async () => {
    const yollar = band({ ...HAZIR, durum: 'yok' });
    expect(await screen.findByText('Müşterinin CRM kaydı yok; teklif Logo\'ya gitmediği için bu sipariş de gitmez.')).toBeTruthy();
    expect(yollar).toEqual(['/logo/cari-hazirligi?firma=2&siparis=12']);
    cleanup();
    band({ ...HAZIR, engel: 'ORN kod artık bağlı değil.' });
    expect(await screen.findByText('ORN kod artık bağlı değil. Teklif Logo\'ya gitmediği için bu sipariş de gitmez.')).toBeTruthy();
  });
  it('CRM engeli varken "Sırada" rozeti neyi beklediğini yazar; engel yokken ve başka durumlarda rozet değişmez; istek uyarıyla ortaktır', async () => {
    const ciz2 = (hazirlik: LogoCariHazirlikCevabi, durum: 'sirada' | 'durdu') => {
      const yollar = sunucu({ hazirlik: () => hazirlik });
      const ortak = { firmaId: 2, siparisId: 12, logoda: false };
      render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <SiparisLogoRozeti {...ortak} hata={false} bilgi={{ id: 12, durum, kayitNo: null, neden: null, elle: false }} /><SiparisCrmUyarisi {...ortak} />
        </QueryClientProvider>,
      );
      return yollar;
    };
    const yollar = ciz2({ ...HAZIR, durum: 'yok' }, 'sirada');
    expect(await screen.findByText('Logo: CRM bekliyor')).toBeTruthy();
    expect(screen.queryByText('Logo: Sırada')).toBeNull();
    expect(yollar).toHaveLength(1);
    cleanup();
    ciz2({ ...HAZIR, durum: 'yok' }, 'durdu');
    await screen.findByRole('status');
    expect(screen.getByText('Logo: Durdu')).toBeTruthy();
    cleanup();
    const sorulan = ciz2(HAZIR, 'sirada');
    await waitFor(() => { expect(sorulan).toHaveLength(1); });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.getByText('Logo: Sırada')).toBeTruthy();
  });
  it('teklif beklemiyorsa ya da CRM varsa yazmaz; sipariş Logo\'daysa sorulmaz', async () => {
    for (const h of [{ ...HAZIR, durum: 'yok' as const, teklifGider: false }, HAZIR, { ...HAZIR, durum: 'cari-yok' as const }]) {
      const yollar = band(h);
      await waitFor(() => { expect(yollar).toHaveLength(1); });
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByRole('status')).toBeNull();
      cleanup();
    }
    const yollar = band({ ...HAZIR, durum: 'yok' }, true);
    await new Promise((r) => setTimeout(r, 0));
    expect(yollar).toEqual([]);
  });
});
