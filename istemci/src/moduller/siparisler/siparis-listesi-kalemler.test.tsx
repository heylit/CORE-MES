import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { Islem } from '#paylasilan/islemler.ts';
import type { SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import type { SiparisListeKalemi, SiparisListeSatiri } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { csvIndir } from '../../ortak/veri/csv.ts';
import { tabloTercihleriniSifirla } from '../../ortak/veri/tablo-tercihi.ts';
import { rotalar } from './rotalar.tsx';

// 4457 D4: Satış siparişleri listesi kalem kalem. Kalemler liste cevabından, sevk edilen ve yoldaki adet akış ucundan gelir. Veri ORN-.
vi.mock('../../ortak/veri/csv.ts', async (asil) => ({ ...await asil<object>(), csvIndir: vi.fn() }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); tabloTercihleriniSifirla(); vi.mocked(csvIndir).mockClear(); });

const KOK: Islem[] = ['sayfa.siparisler', 'siparisler.oku'];
const FIYATLI: Islem[] = [...KOK, 'siparisler.fiyat-oku'];

const kalem = (id: number, sira: number, g: Partial<SiparisListeKalemi> = {}): SiparisListeKalemi => ({
  id, sira, malzemeKodu: `ORN-KOD-${String(sira)}`, malzemeAdi: `ORN Parça ${String(sira)}`, birim: 'adet', miktar: '20.000', birimFiyat: '10.0000', tutar: '200.00',
  termin: null, siparisBirimi: null, ...g,
});
const siparis = (id: number, durum: SiparisListeSatiri['durum'], kalemler: SiparisListeKalemi[]): SiparisListeSatiri => ({
  id, no: `SS-2026-00${String(id)}`, durum, firmaId: 7, firmaAd: 'ORN Müşteri A', firmaKodu: null, musteriSiparisNo: null,
  siparisTarihi: '2026-12-01', termin: '2026-12-20', paraBirimi: 'TRY', kdvOrani: '20.00', odemeKosulu: null, aciklama: null, cezaOraniGun: null, cezaTavaniOrani: null,
  odemeVadesiGun: null, araToplam: '600.00', kdvTutari: '120.00', genelToplam: '720.00', iptalNedeni: null, olusturma: '2026-12-01T09:00:00+03:00', guncelleme: null,
  onayZamani: durum === 'taslak' ? null : '2026-12-01T10:00:00+03:00', surum: 2, arsiv: null, kalemler,
});
// 11: üç kalemli onaylı (biri tam, biri kısmi + yolda, biri ölçülmeyen); 12: tek kalemli onaylı; 13: taslak.
const COK = siparis(11, 'onayli', [kalem(1, 1), kalem(2, 2, { miktar: '50.000' }), kalem(3, 3)]);
const TEK = siparis(12, 'onayli', [kalem(4, 1, { miktar: '90.000', siparisBirimi: { ad: 'ORN Koli (10)', miktar: '9.000', birimFiyat: '100.0000' } })]);
const TASLAK = siparis(13, 'taslak', [kalem(5, 1)]);
// 14: kalem sayısı simetrik değil (biri tam, biri yalnız yolda, biri kısmi); ikinci kalemin termini siparişinkinden önce.
const KARISIK = siparis(14, 'onayli', [kalem(6, 1), kalem(7, 2, { termin: '2026-12-15' }), kalem(8, 3)]);
const ASAMALAR: SiparisAsamalariCevabi = {
  asamalar: [
    { siparisId: 14, asama: 'kismi-sevk', terminRiski: null, kalemler: [{ satirId: 6, sevkEdilen: 20, yolda: 0 }, { satirId: 7, sevkEdilen: 0, yolda: 5 }, { satirId: 8, sevkEdilen: 5, yolda: 0 }] },
    { siparisId: 11, asama: 'kismi-sevk', terminRiski: null, kalemler: [{ satirId: 1, sevkEdilen: 20, yolda: 0 }, { satirId: 2, sevkEdilen: 25, yolda: 10 }, { satirId: 3, sevkEdilen: null, yolda: 0 }] },
    { siparisId: 12, asama: 'uretimde', terminRiski: null, kalemler: [{ satirId: 4, sevkEdilen: 0, yolda: 0 }] },
  ],
};

function ciz(islemler: Islem[], satirlar: SiparisListeSatiri[], asamalar: (yol: string) => Response = () => new Response(JSON.stringify(ASAMALAR), { status: 200 })) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (a: string) => {
    const yol = a.replace('/api', '');
    istekler.push(yol);
    if (yol === '/oturum') return new Response(JSON.stringify({ kullanici: { id: 1, ad: 'ORN Kullanıcı', islemler } } satisfies OturumCevabi), { status: 200 });
    if (yol.startsWith('/siparisler/birlesik?')) {
      return new Response(JSON.stringify({
        satirlar: satirlar.map((x) => ({ ...x, kaynak: 'core' as const, eksik: null })), toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, kumeler: [], senkronOncesi: 0,
      } satisfies BirlesikSiparisCevabi), { status: 200 });
    }
    if (yol.startsWith('/akis/siparis-asamalari?')) return asamalar(yol);
    return new Response(JSON.stringify({ kod: 'BULUNAMADI', mesaj: 'Yok' }), { status: 404 });
  }));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <BildirimSaglayici>
        <MemoryRouter initialEntries={['/siparisler']}>
          <Routes>{rotalar.map((r) => <Route key={r.yol} path={r.yol} element={<r.ekran />} />)}</Routes>
        </MemoryRouter>
      </BildirimSaglayici>
    </QueryClientProvider>,
  );
  return istekler;
}
const satir = (metin: string) => within(screen.getAllByRole('row').find((r) => r.textContent?.includes(metin))!);

describe('Satış siparişleri kalem kalem (4457 D4)', () => {
  it('telefonda sipariş karttır: firma, kalem, miktar, termin ve tutar görünür, kalemler kartın altında açılır (4867)', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    ciz(FIYATLI, [COK, TEK]);
    const kart = (await screen.findByText('SS-2026-0012')).closest('tr')!;
    expect(kart.closest('.tc-tablo-kap')?.getAttribute('data-kip')).toBe('kart');
    const gorunen = (tr: HTMLElement) => [...tr.querySelectorAll('td[data-baslik]:not([data-kart-gizli])')].map((h) => h.getAttribute('data-baslik')).filter(Boolean);
    expect(gorunen(kart)).toEqual(expect.arrayContaining(['Sipariş', 'Firma', 'Kalem', 'Miktar', 'Termin', 'Durum', 'Tutar (KDV dahil)']));
    expect(gorunen(kart)).not.toContain('Tarih');
    const cok = screen.getByText('SS-2026-0011').closest('tr')!;
    fireEvent.click(cok.querySelector('.tc-tablo-ac button')!);
    const kalemler = document.querySelectorAll<HTMLElement>('tr[data-alt-satir]');
    expect(kalemler).toHaveLength(3);
    expect(kalemler[0]?.querySelector('td[data-baslik="Kalem"]:not([data-kart-gizli])')?.textContent).toBe('ORN-KOD-1 · ORN Parça 1');
  });

  it('tek kalemli sipariş satırında kalem, sipariş birimiyle miktar ve fiyat, sevk edilen ve kalan; açılacak alt satır yok', async () => {
    ciz(FIYATLI, [TEK]);
    await screen.findByText('SS-2026-0012');
    await waitFor(() => expect(satir('SS-2026-0012').getByText('0 / 90 adet')).toBeTruthy());
    const s = satir('SS-2026-0012');
    expect(s.getByText('ORN-KOD-1 · ORN Parça 1')).toBeTruthy();
    expect(s.getByText('9 ORN Koli (10)')).toBeTruthy();
    expect(s.getByText(/100,00.*\/ ORN Koli \(10\)/)).toBeTruthy();
    expect(s.getByText('90 adet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Aç: SS-2026-0012/ })).toBeNull();
  });

  it('çok kalemli siparişin üst satırı kalem sayısını ve tamamlanan kalemi yazar; açınca her kalem sevk, yolda, kalan ve durumla görünür, ölçülmeyen kalemde sevk boş', async () => {
    ciz(FIYATLI, [COK]);
    await screen.findByText('SS-2026-0011');
    await waitFor(() => expect(satir('SS-2026-0011').getByText('1 / 2 kalem')).toBeTruthy());
    expect(satir('SS-2026-0011').getByText('3 kalem')).toBeTruthy();
    expect(satir('SS-2026-0011').getByText('1 kalem')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Aç: SS-2026-0011/ }));
    const k1 = satir('ORN Parça 1');
    expect(k1.getByText('20 / 20 adet')).toBeTruthy();
    expect(k1.getByText('Sevk edildi')).toBeTruthy();
    const k2 = satir('ORN Parça 2');
    expect(k2.getByText('25 / 50 adet')).toBeTruthy();
    expect(k2.getByText('10 yolda')).toBeTruthy();
    expect(k2.getByText('25 adet')).toBeTruthy();
    expect(k2.getByText('Kısmi sevk')).toBeTruthy();
    const k3 = satir('ORN Parça 3');
    expect(k3.queryByText(/\/ 20 adet/)).toBeNull();
    expect(k3.queryByText(/sevk/i)).toBeNull();
  });

  it('üst satırda kalan bitmemiş kalem sayısıdır; alt satırda kalemin kendi termini, yalnız yoldaki kalemde Yolda rozeti, kalem tutarında + KDV', async () => {
    ciz(FIYATLI, [KARISIK]);
    await screen.findByText('SS-2026-0014');
    await waitFor(() => expect(satir('SS-2026-0014').getByText('1 / 3 kalem')).toBeTruthy());
    expect(satir('SS-2026-0014').getByText('2 kalem')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Aç: SS-2026-0014/ }));
    const k1 = satir('ORN Parça 1');
    expect(k1.getByText('20.12.2026')).toBeTruthy();
    expect(k1.getByText(/200,00.*\+ KDV/)).toBeTruthy();
    const k2 = satir('ORN Parça 2');
    expect(k2.getByText('15.12.2026')).toBeTruthy();
    expect(k2.queryByText('20.12.2026')).toBeNull();
    expect(k2.getByText('Yolda')).toBeTruthy();
    expect(k2.queryByText('Kısmi sevk')).toBeNull();
    const k3 = satir('ORN Parça 3');
    expect(k3.getByText('Kısmi sevk')).toBeTruthy();
    expect(k3.queryByText('Yolda')).toBeNull();
  });

  it('CSV Sevk edilen sütunu tamamlanan ve ölçülen kalem sayısını yazar', async () => {
    ciz(FIYATLI, [KARISIK, COK]);
    await screen.findByText('SS-2026-0014');
    await waitFor(() => expect(satir('SS-2026-0014').getByText('1 / 3 kalem')).toBeTruthy());
    const kok = screen.getByTitle('Tablo seçenekleri').closest('details')!;
    kok.open = true;
    fireEvent(kok, new Event('toggle'));
    fireEvent.click(screen.getByRole('button', { name: 'CSV dışa aktar' }));
    await waitFor(() => expect(csvIndir).toHaveBeenCalled());
    const [, basliklar, satirlar] = vi.mocked(csvIndir).mock.calls[0]!;
    const sevk = basliklar.indexOf('Sevk edilen');
    const no = basliklar.indexOf('Sipariş');
    expect(sevk).toBeGreaterThan(-1);
    const deger = (n: string) => satirlar.find((r) => String(r[no]).startsWith(n))?.[sevk];
    expect(deger('SS-2026-0014')).toBe('1/3');
    expect(deger('SS-2026-0011')).toBe('1/2');
  });

  it('taslak akışa sorulmaz ve sevki boştur; 100den çok sipariş iki istekte sorulur', async () => {
    const cok = Array.from({ length: 101 }, (_, i) => ({ ...TEK, id: 100 + i, no: `SS-2026-${String(100 + i)}`, kalemler: [] }));
    const istekler = ciz(FIYATLI, [TASLAK, ...cok]);
    await screen.findByText('SS-2026-0013');
    await waitFor(() => expect(istekler.filter((y) => y.startsWith('/akis/siparis-asamalari?'))).toHaveLength(2));
    const sorulan = istekler.filter((y) => y.startsWith('/akis/siparis-asamalari?')).flatMap((y) => decodeURIComponent(y.split('idler=')[1] ?? '').split(','));
    expect(sorulan).toHaveLength(101);
    expect(sorulan).not.toContain('13');
    expect(satir('SS-2026-0013').queryByText(/\/ 20 adet/)).toBeNull();
  });

  it('fiyat görmeyen birim fiyat ve tutar sütunlarını görmez; not iki sütunu söyler', async () => {
    ciz(KOK, [{ ...TEK, araToplam: null, kdvTutari: null, genelToplam: null, kalemler: TEK.kalemler!.map((k) => ({ ...k, birimFiyat: null, tutar: null, siparisBirimi: k.siparisBirimi && { ...k.siparisBirimi, birimFiyat: null } })) }]);
    await screen.findByText('SS-2026-0012');
    expect(screen.queryByRole('columnheader', { name: /Birim fiyat/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: /Tutar/ })).toBeNull();
    expect(screen.getByText(/Birim fiyat ve tutar sütunları/)).toBeTruthy();
  });

  it('akış okunamazsa liste durur, sevk hücreleri boş kalır (sıfır yazılmaz)', async () => {
    ciz(FIYATLI, [TEK], () => new Response(JSON.stringify({ kod: 'SUNUCU', mesaj: 'Hata' }), { status: 500 }));
    await screen.findByText('SS-2026-0012');
    await waitFor(() => expect(screen.getByText('ORN-KOD-1 · ORN Parça 1')).toBeTruthy());
    expect(satir('SS-2026-0012').queryByText(/\/ 90 adet/)).toBeNull();
  });

  const fazla = (n: string, durum: FazlaOzeti['durum'] = 'acik'): FazlaOzeti => ({ istenen: '20', gerceklesen: String(20 + Number(n)), birim: 'adet', fazla: n, bildirilen: 0, durum, kabul: null });
  const fazlali = (...f: [number, FazlaOzeti][]) => () => new Response(JSON.stringify({ asamalar: ASAMALAR.asamalar.map((a) => ({ ...a, kalemler: a.kalemler?.map((k) => ({ ...k, fazla: f.find(([id]) => id === k.satirId)?.[1] ?? null })) })) } satisfies SiparisAsamalariCevabi), { status: 200 });

  it('4827: fazla yoksa "Fazla" sütunu çizilmez; tek kalemde sayı, çok kalemde kalem sayısı ve açılan satırda kalemin kendi rozeti', async () => {
    ciz(KOK, [TEK, COK]);
    await waitFor(() => expect(satir('SS-2026-0012').getByText('0 / 90 adet')).toBeTruthy());
    expect(screen.queryByRole('columnheader', { name: /Fazla/ })).toBeNull();
    cleanup();
    ciz(KOK, [TEK, COK], fazlali([4, fazla('5')], [1, fazla('2')], [2, fazla('1', 'kabul')]));
    expect(await screen.findByRole('button', { name: 'ORN-KOD-1 · ORN Parça 1: Fazla +5 adet. Ayrıntı' })).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: /Fazla/ })).toBeTruthy();
    expect(satir('SS-2026-0011').getByText('Fazla: 2 kalem')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Aç: SS-2026-0011/ }));
    expect(satir('1. kalem').getByText('Fazla +2 adet')).toBeTruthy();
    expect(satir('2. kalem').getByText('Fazla +1 adet, kabul edildi')).toBeTruthy();
    expect(satir('3. kalem').queryByText(/Fazla/)).toBeNull();
  });

  it('4827: "Fazla olanlar" sekmesi sunucudan süzer, arşivdekileri getirmez; fazla sütunu sipariş numarasının yanına gelir', async () => {
    const istekler = ciz(KOK, [TEK], fazlali([4, fazla('5')]));
    const basliklar = () => screen.getAllByRole('columnheader').map((b) => b.dataset['sutun'] ?? b.textContent ?? '');
    await waitFor(() => expect(basliklar().findIndex((b) => /fazla/i.test(b))).toBeGreaterThan(3));
    fireEvent.click(screen.getByRole('tab', { name: 'Fazla olanlar' }));
    await waitFor(() => expect(istekler.some((y) => /[?&]fazla=evet/.test(y))).toBe(true));
    const son = istekler.filter((y) => y.startsWith('/siparisler/birlesik?')).at(-1)!;
    expect(son).toMatch(/arsiv=hayir/);
    expect(son).not.toMatch(/durum=/);
    await waitFor(() => expect(basliklar().findIndex((b) => /fazla/i.test(b)) - basliklar().findIndex((b) => /^(no$|sipariş)/i.test(b))).toBe(1));
  });
});
