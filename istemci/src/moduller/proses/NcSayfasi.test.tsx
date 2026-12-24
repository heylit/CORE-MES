import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { NcKutuphaneCevabi, ProsesParcaCevabi } from '#paylasilan/sozlesme/proses.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { emirsizSoruyuDene } from '../../ortak/yururluk/test-ortak.ts';
import { ORNEK_PARCA } from './fikstur.ts';
import { NcSayfasi } from './NcSayfasi.tsx';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

const program = ORNEK_PARCA.ncProgramlari[0]!;
const dogrulanmis: ProsesParcaCevabi = { ...ORNEK_PARCA, ncProgramlari: [{ ...program, durum: 'dogrulandi' }] };

// Biçim sunucunun cevabından (nc-programi.test.ts kütüphane); örnek veri uydurmadır.
const satir = (id: number, durum: NcKutuphaneCevabi['programlar'][number]['durum'], ad: string): NcKutuphaneCevabi['programlar'][number] => ({
  id, programKimligi: `O${String(id)}`, onRota: null, malzeme: { no: 7, kod: 'ORN-PRC-1042', ad: 'Gövde flanşı' }, opNo: 20, operasyonDurumu: 'rotada', revizyonKodu: id === 42 ? 'C' : null, ad, kontrol: 'heidenhain',
  makine: { id: 3, kod: 'ORN-F2' }, durum, guncelleme: '2026-11-27T08:00:00.000Z',
  onay: durum === 'onayli' ? '2026-11-28T09:30:00.000Z' : null, onaylayan: durum === 'onayli' ? 'Örnek Müdür' : null,
});
const KUTUPHANE: NcKutuphaneCevabi = {
  programlar: [satir(41, 'dogrulandi', 'ORN-1042-OP20'), satir(42, 'taslak', 'ORN-1042-OP30'), satir(43, 'onayli', 'ORN-1042-OP40')],
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

function sunucuKur(parca: ProsesParcaCevabi = ORNEK_PARCA) {
  const yollar: string[] = [];
  const govdeler: unknown[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    yollar.push(yol);
    if (yol === '/proses/nc-programlari') return json(200, KUTUPHANE);
    if (yol.startsWith('/proses/nc-programlari/')) { govdeler.push(JSON.parse(String(istek?.body))); return json(200, { id: 41, surum: 5 }); }
    if (yol.startsWith('/proses/parca?')) return json(200, parca);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return Object.assign(yollar, { govdeler });
}

function Adres() { const l = useLocation(); return <output aria-label="adres">{`${l.pathname}${l.search}`}</output>; }

function cizdir(adres = '/proses/nc') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <Routes><Route path="/proses/nc" element={<><NcSayfasi /><Adres /></>} /></Routes>
      </BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => { islemler.liste = ['proses.oku']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('NC/CAM sayfası (3923-5)', () => {
  it('parçasız açılışta kütüphane onay bekleyenle açılır; süzgeç sayıları; satır parçayı revizyonuyla açar', async () => {
    sunucuKur();
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'NC program kütüphanesi' });
    expect(within(tablo).getByText('ORN-1042-OP20')).toBeTruthy();
    expect(within(tablo).queryByText('ORN-1042-OP30')).toBeNull();
    expect(screen.getByRole('button', { name: 'Onay bekleyen (1)' }).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Hepsi (3)' }));
    expect(within(tablo).getByText(/^Örnek Müdür · 28\.11\.2026/)).toBeTruthy();
    fireEvent.click(within(tablo).getByText('ORN-1042-OP30'));
    expect(await screen.findByRole('heading', { name: 'OP 10 · Torna' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/nc?malzemeNo=7&rev=C');
  });

  it('parçada operasyona göre program listesi, kartta takım ve aparat; genel kayıt notu; yazma yetkisi yoksa düzenleme yok', async () => {
    sunucuKur();
    cizdir('/proses/nc?malzemeNo=7');
    expect(await screen.findByRole('heading', { name: 'OP 10 · Torna' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'NC/CAM · ORN-PRC-1042' })).toBeTruthy();
    expect(screen.getByText('Program yok.')).toBeTruthy();
    const kart = screen.getByRole('region', { name: 'ORN-1042-OP20 programı' });
    expect(within(kart).getByText(/Rev C'ye özel OP 20 kaydı yok/)).toBeTruthy();
    expect(within(kart).getByText('+0,7 dk')).toBeTruthy();
    const takimlar = within(kart).getByRole('list', { name: 'Takım listesi' });
    expect(within(takimlar).getAllByRole('listitem').map((l) => l.querySelector('b')?.textContent)).toEqual(['T1', 'T7']);
    expect(within(takimlar).getByText('35 mm')).toBeTruthy();
    expect(within(within(kart).getByRole('list', { name: 'Aparatlar' })).getByText('ORN-APR-3')).toBeTruthy();
    expect(within(kart).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Program ekle/ })).toBeNull();
  });

  it('teknik resim revizyonu seçilince adrese ve sunucu isteğine yazılır', async () => {
    const yollar = sunucuKur();
    cizdir('/proses/nc?malzemeNo=7');
    const grup = await screen.findByRole('group', { name: 'Teknik resim revizyonu' });
    fireEvent.click(within(grup).getByRole('button', { name: /Rev B/ }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/parca?malzemeNo=7&rev=B'); });
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/nc?malzemeNo=7&rev=B');
  });

  it('yazma yetkisiyle: programsız operasyona ekleme açılır; eski olarak işaretleme bütün kaydı durum eski ile gönderir', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const yollar = sunucuKur();
    cizdir('/proses/nc?malzemeNo=7');
    fireEvent.click(await screen.findByRole('button', { name: /Program ekle.*OP 10 için program yok/ }));
    const pencere = await screen.findByRole('dialog', { name: /Yeni NC programı/ });
    expect(within(pencere).getByText(/ORN-PRC-1042 · OP 10/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Vazgeç' }));
    fireEvent.click(screen.getByRole('button', { name: 'ORN-1042-OP20 için diğer işlemler' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: /Eski olarak işaretle/ }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/nc-programlari/41/kaydet'); });
    expect(yollar.govdeler[0]).toMatchObject({
      surum: 4, durum: 'eski', programKimligi: 'O4120', revizyonKodu: null, ad: 'ORN-1042-OP20', makineId: 3, cevrimSuresiDk: 11.7,
      takimlar: [{ tNo: 'T1', malzemeId: 81, cikintiMm: 35 }, { tNo: 'T7', malzemeId: 82, cikintiMm: null }], aparatlar: [{ malzemeId: 91 }],
    });
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  it('onay yetkisiyle doğrulanmış program onay penceresinden sürümüyle onaylanır; taslakta onay düğmesi yok', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-onayla'];
    const yollar = sunucuKur(dogrulanmis);
    cizdir('/proses/nc?malzemeNo=7');
    const kart = await screen.findByRole('region', { name: 'ORN-1042-OP20 programı' });
    expect(within(kart).getByText('Üretim müdürü onayı bekliyor')).toBeTruthy();
    expect(within(kart).queryByRole('button', { name: 'Düzenle' })).toBeNull();
    fireEvent.click(within(kart).getByRole('button', { name: 'Onayla' }));
    const pencere = await screen.findByRole('dialog', { name: /ORN-1042-OP20 onayla/ });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Onayla' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/nc-programlari/41/onayla'); });
    expect(yollar.govdeler[0]).toEqual({ surum: 4 });
    cleanup();
    sunucuKur();
    cizdir('/proses/nc?malzemeNo=7');
    expect(await screen.findByRole('region', { name: 'ORN-1042-OP20 programı' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Onayla' })).toBeNull();
  });

  it('4952: onay emirsiz yürürlük uyarısını sorar', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-onayla'];
    sunucuKur(dogrulanmis);
    cizdir('/proses/nc?malzemeNo=7');
    await emirsizSoruyuDene({
      yolSonu: '/proses/nc-programlari/41/onayla', tur: 'nc-programi', basari: () => screen.queryByText(/ORN-1042-OP20 onaylandı/),
      gonder: async () => {
        fireEvent.click(within(await screen.findByRole('region', { name: 'ORN-1042-OP20 programı' })).getByRole('button', { name: 'Onayla' }));
        fireEvent.click(within(await screen.findByRole('dialog', { name: /ORN-1042-OP20 onayla/ })).getByRole('button', { name: 'Onayla' }));
      },
    });
  });

  // 4996: rota yeniden dizilince eski numara bugün başka operasyondadır; program numarayla değil kimlikle yerleşir.
  const belirsiz: ProsesParcaCevabi = {
    ...ORNEK_PARCA, ncProgramlari: [
      { ...program, id: 51, operasyonId: 9, opNo: 10, operasyonDurumu: 'kalkan', kalkanAdi: 'Taşlama', ad: 'ORN-KALKAN', programKimligi: null, durum: 'onayli', genelYerine: false },
      { ...program, id: 52, operasyonId: null, opNo: 10, operasyonDurumu: 'belirsiz', ad: 'ORN-ESKI', programKimligi: null, durum: 'onayli', genelYerine: false },
    ],
  };

  it('rotadan kalkan ve operasyonu belirsiz program aynı numaralı bugünkü operasyonda görünmez; belirsiz onaylı sayılmaz ve onaylanamaz', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-onayla'];
    sunucuKur({ ...belirsiz, ncProgramlari: [...belirsiz.ncProgramlari, { ...belirsiz.ncProgramlari[1]!, id: 53, ad: 'ORN-DOGRU', durum: 'dogrulandi' }] });
    cizdir('/proses/nc?malzemeNo=7');
    expect((await screen.findAllByRole('heading', { level: 3 })).map((h) => h.textContent).filter((x) => /OP|Rotadan/.test(x))).toEqual(
      ['OP 10 · Torna', 'OP 20 · Freze', 'Rotadan kalktı · Taşlama', 'Eski OP 10 · operasyonu belirsiz']);
    expect(within(screen.getByRole('region', { name: 'OP 10' })).getByText('Program yok.')).toBeTruthy();
    const grup = screen.getByRole('region', { name: 'Eski OP 10 · operasyonu belirsiz' });
    expect(within(grup).getByText('Yeniden onay gerekir')).toBeTruthy();
    expect(within(grup).queryByText('Onaylı')).toBeNull();
    fireEvent.click(within(grup).getByRole('button', { name: /ORN-DOGRU/ }));
    const kart = screen.getByRole('region', { name: 'ORN-DOGRU programı' });
    expect(within(kart).getByText('Önce operasyonuna bağlanmalı')).toBeTruthy();
    expect(within(kart).queryByRole('button', { name: 'Onayla' })).toBeNull();
    expect(within(kart).queryByRole('button', { name: 'Operasyona bağla' })).toBeNull();
  });

  it('belirsiz program operasyonuna bağlanır: seçilmeden gitmez, fason sunulmaz, sürüm ve kimlik gider', async () => {
    islemler.liste = ['proses.oku', 'proses.nc-yaz'];
    const yollar = sunucuKur({ ...belirsiz, operasyonlar: [...belirsiz.operasyonlar, { ...belirsiz.operasyonlar[0]!, operasyonId: 3, opNo: 30, ad: 'Kaplama', fason: true }] });
    cizdir('/proses/nc?malzemeNo=7');
    fireEvent.click(await screen.findByRole('button', { name: /ORN-ESKI/ }));
    expect(within(screen.getByRole('region', { name: 'ORN-ESKI programı' })).getByText(/Onayı sayılmaz/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Operasyona bağla' }));
    const pencere = await screen.findByRole('dialog', { name: 'Operasyona bağla · ORN-ESKI' });
    const secim = within(pencere).getByRole('combobox', { name: /Operasyon/ });
    expect(within(secim).getAllByRole('option').map((x) => x.textContent)).toEqual(['Seçilmedi', 'OP 10 · Torna · ORN-T1', 'OP 20 · Freze']);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect(await within(pencere).findByText('Operasyon seçilmeli.')).toBeTruthy();
    expect(yollar.govdeler).toEqual([]);
    fireEvent.change(secim, { target: { value: '2' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(yollar).toContain('/proses/nc-programlari/52/operasyon'); });
    expect(yollar.govdeler).toEqual([{ surum: 4, operasyonId: 2 }]);
    expect(await screen.findByText('ORN-ESKI OP 20 · Freze operasyonuna bağlandı. Yeniden onay bekliyor.')).toBeTruthy();
  });

  it('kütüphanede belirsiz program onay bekleyenlerle listelenir; kalkanın eski numarası yazılmaz', async () => {
    const [a, b, c] = KUTUPHANE.programlar as [NcKutuphaneCevabi['programlar'][number], NcKutuphaneCevabi['programlar'][number], NcKutuphaneCevabi['programlar'][number]];
    vi.stubGlobal('fetch', vi.fn(async () => json(200, { programlar: [a, { ...b, operasyonDurumu: 'kalkan' }, { ...c, operasyonDurumu: 'belirsiz' }] } satisfies NcKutuphaneCevabi)));
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'NC program kütüphanesi' });
    expect(screen.getByRole('button', { name: 'Onay bekleyen (2)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Onaylı (0)' })).toBeTruthy();
    expect([within(tablo).getByText('Eski OP 20 · belirsiz'), within(tablo).getByText('Yeniden onay gerekir')]).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Hepsi (3)' }));
    expect(within(tablo).getByText('Rotadan kalktı')).toBeTruthy();
  });
});
