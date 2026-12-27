import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { AyarlarCevabi, DosyalarCevabi, KaynakKlasoruCevabi, Klasor, KlasorlerCevabi, MevcutAcCevabi, MevcutCevabi } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import type { OturumCevabi } from '#paylasilan/sozlesme/oturum.ts';
import { BildirimSaglayici, KlasorBaglantisi } from '../../ortak/arayuz/index.ts';
import { OrtakDosyalar, type Gorunum } from './OrtakDosyalar.tsx';

// Kayda bağlı klasörler (kart 3288). ORN- adlar uydurmadır.
vi.mock('../belge-merkezi/disari.ts', () => ({ DosyaHatasi: class extends Error {}, dosyaYukle: vi.fn(async () => 'a'.repeat(64)),
  sha256: vi.fn(async () => 'a'.repeat(64)), ayniDosyaYerleri: vi.fn(async () => []), AyniDosyaPenceresi: () => null,
}));

const klasor = (k: Partial<Klasor> & { id: number; ad: string }): Klasor =>
  ({ ustId: null, ozelYetki: false, duzey: 'yonetir', dosyaSayisi: 0, surum: 1, kaynak: null, ...k });
const KOK = klasor({ id: 1, ad: 'Müşteriler', ozelYetki: true, kaynak: { tur: 'kok', id: null } });
const FIRMA = klasor({ id: 2, ustId: 1, ad: 'ORN-M001 ORN Hidrolik', kaynak: { tur: 'firma', id: 41 } });
const SIPARIS = klasor({ id: 3, ustId: 2, ad: 'SS-2026-0412 (ORN-PO-7781)', kaynak: { tur: 'siparis', id: 77 } });
const CIZIM = klasor({ id: 4, ustId: 3, ad: 'Çizim ve model' });
// Sipariş klasörü ve altı kayda bağlıdır: yüklemede müşteri ve proje klasörün kaydından gelir (3443 a, 2).
const KAYIT_SECIMI: DosyalarCevabi['kayitSecimi'] = { firma: { id: 7, ad: 'ORN-Musteri A' }, proje: null };
const DIGER = klasor({ id: 5, ustId: 1, ad: 'ORN-M002 ORN Makina', kaynak: { tur: 'firma', id: 42 } });
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

interface Cagri { yol: string; yontem: string; govde: unknown }

function sunucuKur(ayar: Partial<AyarlarCevabi> = {}, mevcut?: MevcutCevabi) {
  const cagrilar: Cagri[] = [];
  let acmaSayisi = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const yontem = secenek?.method ?? 'GET';
    cagrilar.push({ yol, yontem, govde: typeof secenek?.body === 'string' ? JSON.parse(secenek.body) : undefined });
    if (yol === '/ortak-dosyalar/klasorler') {
      return json(200, { klasorler: [KOK, FIRMA, SIPARIS, CIZIM, DIGER], yonetici: true, arsivSayisi: 0 } satisfies KlasorlerCevabi);
    }
    if (yol === '/ortak-dosyalar/klasorler/1/dosyalar') {
      return json(200, { klasor: KOK, altKlasorler: [FIRMA, DIGER], dosyalar: [], adOnerisi: null, kayitSecimi: null } satisfies DosyalarCevabi);
    }
    if (yol === '/ortak-dosyalar/klasorler/3/dosyalar') {
      return json(200, { klasor: SIPARIS, altKlasorler: [CIZIM], dosyalar: [], adOnerisi: { onek: 'SS-2026-0412', altKlasor: null }, kayitSecimi: KAYIT_SECIMI } satisfies DosyalarCevabi);
    }
    if (yol === '/ortak-dosyalar/klasorler/4/dosyalar') {
      return json(200, { klasor: CIZIM, altKlasorler: [], dosyalar: [], adOnerisi: { onek: 'SS-2026-0412', altKlasor: 'Çizim-ve-model' }, kayitSecimi: KAYIT_SECIMI } satisfies DosyalarCevabi);
    }
    if (yol === '/ortak-dosyalar/klasorler/4/yukle') return json(200, {});
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Deneme Yönetici', islemler: ['sayfa.ortak-dosyalar'] } } satisfies OturumCevabi);
    if (yol === '/ortak-dosyalar/kayit/siparis/77') return json(200, { klasorId: 3 } satisfies KaynakKlasoruCevabi);
    if (yol === '/ortak-dosyalar/kayit/proje/5') return json(200, { klasorId: null } satisfies KaynakKlasoruCevabi);
    if (yol === '/ortak-dosyalar/ayarlar' || yol === '/ortak-dosyalar/ayarlar/kok-ac' || yol === '/ortak-dosyalar/ayarlar/sablon') {
      return json(200, {
        kok: yol.endsWith('kok-ac') ? { id: 1, ad: 'Müşteriler' } : null, sablon: { siparis: ['Teklif'], proje: [] }, acilamayan: [], topluIsler: [], silmeDortGoz: false, ...ayar,
      } satisfies AyarlarCevabi);
    }
    if (yol === '/ortak-dosyalar/ayarlar/mevcut') return json(200, mevcut ?? { bagli: false, kokVar: false, klasorsuz: { firma: 0, siparis: 0, proje: 0 } });
    if (yol === '/ortak-dosyalar/ayarlar/mevcut/ac') {
      acmaSayisi += 1;
      return json(200, (acmaSayisi === 1 ? { acilan: 100, acilamayan: 0, kalan: 20 } : { acilan: 20, acilamayan: 0, kalan: 0 }) satisfies MevcutAcCevabi);
    }
    const denenen = /^\/ortak-dosyalar\/ayarlar\/acilamayan\/siparis\/(\d+)\/yeniden-dene$/.exec(yol);
    if (denenen !== null) {
      // 73 yine açılamaz; ötekiler listeden düşer.
      ayar.acilamayan = (ayar.acilamayan ?? []).filter((a) => String(a.id) !== denenen[1] || a.id === 73);
      return json(200, { kok: null, sablon: { siparis: [], proje: [] }, acilamayan: ayar.acilamayan, topluIsler: [], silmeDortGoz: false } satisfies AyarlarCevabi);
    }
    if (yol === '/ayarlar/ortak-dosyalar.silme-dort-goz/degistir') return json(200, {});
    return json(404, { kod: 'BULUNAMADI', mesaj: yol });
  }));
  return cagrilar;
}

function ciz(gorunum: Gorunum = 'klasorler', adres = '/ortak-dosyalar?klasor=1', icerik = <OrtakDosyalar gorunum={gorunum} />) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={istemci}>
      <BildirimSaglayici><MemoryRouter initialEntries={[adres]}>{icerik}</MemoryRouter></BildirimSaglayici>
    </QueryClientProvider>,
  );
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4096 a: ağaç katlıdır; derin klasöre dal dal açılarak gidilir.
async function dalAc(...adlar: RegExp[]) {
  for (const ad of adlar) {
    const li = (await screen.findByRole('button', { name: ad })).closest('li') as HTMLElement;
    fireEvent.click(within(li).getAllByRole('button', { name: 'Dalı aç' })[0] as HTMLElement);
  }
}

describe('açılamayan klasörler (4974)', () => {
  const kayit = (id: number, neden: string): AyarlarCevabi['acilamayan'][number] => ({ tur: 'siparis', id, etiket: `ORN-SS-${String(id)}`, neden, zaman: '2026-12-01T08:00:00Z' });

  it('KK-14 aynı nedenli kayıtlar tek satırdır; "Hepsini yeniden dene" yalnız o grubu dener ve kalanı sayar', async () => {
    const cagrilar = sunucuKur({ acilamayan: [kayit(71, 'ORN kök kapalı'), kayit(72, 'ORN kök kapalı'), kayit(73, 'ORN kök kapalı'), kayit(74, 'ORN ad çok uzun')] });
    ciz('ayarlar');
    expect(await screen.findAllByText('ORN kök kapalı')).toHaveLength(1);
    expect(screen.queryByText('ORN-SS-71')).toBeNull();
    expect(screen.getByText('ORN-SS-74')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '3 kayıt' }));
    expect(screen.getByText('ORN-SS-71')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hepsini yeniden dene' }));
    expect(await screen.findByText('2 klasör açıldı, 1 yine açılamadı; nedeni listede.')).toBeTruthy();
    expect(cagrilar.filter((c) => c.yontem === 'POST').map((c) => c.yol.split('/').at(-2))).toEqual(['71', '72', '73']);
    await waitFor(() => expect(screen.queryByText('ORN-SS-71')).toBeNull());
    expect(screen.getByText('ORN-SS-73')).toBeTruthy();
  });

  it('KK-15 klasör görünümünde kutu "Bu klasörde ara", son eklenenlerde "Dosya ara" der; aramayı kullanmayan Arşiv\'de kutu yoktur', async () => {
    sunucuKur();
    ciz();
    expect(await screen.findByLabelText('Bu klasörde ara')).toBeTruthy();
    cleanup();
    ciz('son');
    expect(await screen.findByLabelText('Dosya ara')).toBeTruthy();
    cleanup();
    ciz('arsiv');
    expect(await screen.findByRole('heading', { name: 'Ortak Dosyalar' })).toBeTruthy();
    expect(screen.queryByLabelText(/Dosya ara|klasörde ara/)).toBeNull();
  });
});

describe('kayda bağlı klasörler (kart 3288)', () => {
  it('sistem klasörü "Kayda bağlı" işaretiyle çizilir; sipariş klasöründe kayda bağlantı vardır', async () => {
    sunucuKur();
    ciz();
    expect((await screen.findAllByLabelText(/Kayda bağlı/)).length).toBeGreaterThan(0);
    await dalAc(/ORN-M001/);
    fireEvent.click(screen.getByRole('button', { name: /SS-2026-0412/ }));
    const bag = await screen.findByRole('link', { name: /Sipariş SS-2026-0412 aç/ });
    expect(bag.getAttribute('href')).toBe('/siparisler/77');
  });

  it('ağaç araması uyan klasörü, üstlerini ve altlarını bırakır; eşleşme yoksa söyler', async () => {
    sunucuKur();
    ciz();
    const agac = await screen.findByRole('navigation', { name: 'Klasör ağacı' });
    await within(agac).findByRole('button', { name: /ORN-M002/ });
    fireEvent.change(screen.getByLabelText('Klasör ara'), { target: { value: '0412' } });
    const suzulmus = screen.getByRole('navigation', { name: 'Klasör ağacı' });
    expect(within(suzulmus).queryByRole('button', { name: /ORN-M002/ })).toBeNull();
    expect(within(suzulmus).getByRole('button', { name: /SS-2026-0412/ })).toBeTruthy();
    expect(within(suzulmus).getByRole('button', { name: /ORN-M001/ })).toBeTruthy();
    expect(within(suzulmus).getByRole('button', { name: /Çizim ve model/ })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Klasör ara'), { target: { value: 'ORN-M001' } });
    const musteri = screen.getByRole('navigation', { name: 'Klasör ağacı' });
    expect(within(musteri).getByRole('button', { name: /SS-2026-0412/ })).toBeTruthy();
    expect(within(musteri).getByRole('button', { name: /Çizim ve model/ })).toBeTruthy();
    expect(within(musteri).queryByRole('button', { name: /ORN-M002/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Klasör ara'), { target: { value: 'ORN-YOK' } });
    expect(screen.getByText('Eşleşen klasör yok')).toBeTruthy();
  });

  it('tek dosyada ad önerisi gelir; kişi değiştirebilir; yükleme verilen adla gider', async () => {
    const cagrilar = sunucuKur();
    ciz();
    await dalAc(/ORN-M001/, /SS-2026-0412/);
    fireEvent.click(await screen.findByRole('button', { name: /Çizim ve model/ }));
    await screen.findByRole('button', { name: /Dosya yükle/ });
    const girdi = document.querySelector('input[type="file"][multiple]');
    expect(girdi).toBeTruthy();
    fireEvent.change(girdi as HTMLInputElement, { target: { files: [Object.assign(new File(['x'], 'ORN-valf.step'), { arrayBuffer: async () => new ArrayBuffer(1) })] } });
    const ad = await screen.findByRole('textbox', { name: /Dosya adı/ });
    expect((ad as HTMLInputElement).value).toBe('SS-2026-0412_Çizim-ve-model_r1.step');
    fireEvent.click(screen.getByRole('button', { name: 'Özgün adı kullan' }));
    expect((ad as HTMLInputElement).value).toBe('ORN-valf.step');
    // Kayda bağlı klasörde müşteri ve proje seçilmez; klasörün kaydından yazılır (3443 a, 2).
    expect(screen.queryByRole('button', { name: /^Müşteri \(isteğe bağlı\)$/ })).toBeNull();
    expect(screen.getByText(/klasörün kaydından yazılır: ORN-Musteri A/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^Yükle$/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/ortak-dosyalar/klasorler/4/yukle')).toBe(true));
    expect(cagrilar.find((c) => c.yol === '/ortak-dosyalar/klasorler/4/yukle')?.govde).toEqual({ ad: 'ORN-valf.step', ozet: 'a'.repeat(64) });
  });

  it('kayda bağlı klasörde birden çok dosya pencere açmadan kendi adlarıyla yüklenir (3443 a, 2)', async () => {
    const cagrilar = sunucuKur();
    ciz();
    await dalAc(/ORN-M001/, /SS-2026-0412/);
    fireEvent.click(await screen.findByRole('button', { name: /Çizim ve model/ }));
    await screen.findByRole('button', { name: /Dosya yükle/ });
    const f = (ad: string) => Object.assign(new File(['x'], ad), { arrayBuffer: async () => new ArrayBuffer(1) });
    fireEvent.change(document.querySelector('input[type="file"][multiple]') as HTMLInputElement, { target: { files: [f('ORN-a.step'), f('ORN-b.step')] } });
    await waitFor(() => expect(cagrilar.filter((c) => c.yol === '/ortak-dosyalar/klasorler/4/yukle')).toHaveLength(2));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Ayarlar: kalıcı silmede dört göz yalnız gösterilir; değiştirme Sistem Ayarları > Onay kuralları\'ndadır', async () => {
    const cagrilar = sunucuKur();
    ciz('ayarlar');
    await screen.findByText('Dört göz kapalı');
    expect(screen.queryByRole('checkbox', { name: /kalıcı silmeye dört göz/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Onay kurallarında değiştir/ }).getAttribute('href')).toBe('/ayarlar?ayar=ortak-dosyalar.silme-dort-goz');
    expect(cagrilar.some((c) => c.yol.includes('/degistir'))).toBe(false);
  });

  it('Ayarlar: kök yokken yönetici "Müşteriler" klasörünü açar', async () => {
    const cagrilar = sunucuKur();
    ciz('ayarlar');
    fireEvent.click(await screen.findByRole('button', { name: /"Müşteriler" klasörünü aç/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yontem === 'POST' && c.yol === '/ortak-dosyalar/ayarlar/kok-ac')).toBe(true));
  });

  it('Ayarlar: şablona "Alt klasör ekle" ile eklenen ad hemen kaydedilir; kaldırma da kaydedilir', async () => {
    const cagrilar = sunucuKur({ kok: { id: 1, ad: 'Müşteriler' } });
    ciz('ayarlar');
    expect(screen.queryByRole('textbox', { name: /Alt klasör adı/ })).toBeNull();
    fireEvent.click((await screen.findAllByRole('button', { name: /Alt klasör ekle/ }))[0] as HTMLElement);
    fireEvent.change(screen.getByRole('textbox', { name: /Alt klasör adı/ }), { target: { value: 'Sevkiyat' } });
    fireEvent.click(screen.getByRole('button', { name: /^Ekle$/ }));
    await waitFor(() => expect(cagrilar.some((c) => c.yol === '/ortak-dosyalar/ayarlar/sablon')).toBe(true));
    expect(cagrilar.find((c) => c.yol === '/ortak-dosyalar/ayarlar/sablon')?.govde).toEqual({ siparis: ['Teklif', 'Sevkiyat'], proje: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Teklif kaldır' }));
    await waitFor(() => expect(cagrilar.filter((c) => c.yol === '/ortak-dosyalar/ayarlar/sablon')).toHaveLength(2));
    expect(cagrilar.filter((c) => c.yol === '/ortak-dosyalar/ayarlar/sablon')[1]?.govde).toEqual({ siparis: [], proje: [] });
    expect(screen.queryByRole('button', { name: 'Kaydet' })).toBeNull();
  });

  it('Ayarlar: mevcut kayıtlar sayıyla onaylanır; ilk grup onaylanan sayıyı taşır, kalan bitene dek gruplar halinde açılır', async () => {
    const cagrilar = sunucuKur({ kok: { id: 1, ad: 'Müşteriler' } }, { bagli: true, kokVar: true, klasorsuz: { firma: 20, siparis: 90, proje: 10 } });
    ciz('ayarlar');
    fireEvent.click(await screen.findByRole('button', { name: /Klasörleri aç/ }));
    fireEvent.click(await screen.findByRole('button', { name: /120 klasörü aç/ }));
    await waitFor(() => expect(cagrilar.filter((c) => c.yol === '/ortak-dosyalar/ayarlar/mevcut/ac')).toHaveLength(2));
    const [ilk, ikinci] = cagrilar.filter((c) => c.yol === '/ortak-dosyalar/ayarlar/mevcut/ac');
    expect((ilk?.govde as { beklenen: unknown }).beklenen).toEqual({ firma: 20, siparis: 90, proje: 10 });
    expect((ikinci?.govde as { beklenen: unknown }).beklenen).toBeNull();
    expect((ilk?.govde as { topluIs: string }).topluIs).toBe((ikinci?.govde as { topluIs: string }).topluIs);
  });

  it('kayıt ekranındaki "Klasör" bağlantısı klasörü ?klasor= ile açar; klasörü olmayan kayıtta çizilmez (kart 3288-2)', async () => {
    sunucuKur();
    ciz('klasorler', '/siparisler/77', <><KlasorBaglantisi tur="siparis" id={77} /><KlasorBaglantisi tur="proje" id={5} /></>);
    const bag = await screen.findByRole('link', { name: /Klasör/ });
    expect(bag.getAttribute('href')).toBe('/ortak-dosyalar?klasor=3');
    await waitFor(() => expect(screen.getAllByRole('link', { name: /Klasör/ })).toHaveLength(1));
    cleanup();
    ciz('klasorler', '/ortak-dosyalar?klasor=3');
    expect(await screen.findByRole('link', { name: /Sipariş SS-2026-0412 aç/ })).toBeTruthy();
  });
});
