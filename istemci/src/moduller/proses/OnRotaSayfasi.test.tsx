import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { OnRotaCevabi, OnRotaListeCevabi, OnRotaOzeti } from '#paylasilan/sozlesme/proses-on-rota.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OnRotaSayfasi } from './OnRotaSayfasi.tsx';
import { baskasiYazarkenKaydet, CAKISMA_YOLLARI, cakismaSunucusu } from '../../ortak/veri/cakisma-test-ortak.ts';

const islemler = vi.hoisted(() => ({ liste: ['proses.oku'] as string[] }));
vi.mock('../../ortak/veri/yetki.ts', async (asil) => ({
  ...await asil<object>(),
  useYetki: () => ({ hazir: true, var: (i: string) => islemler.liste.includes(i), herhangi: (...l: string[]) => l.some((i) => islemler.liste.includes(i)) }),
}));

// Biçim sunucunun cevabından (on-rota.test.ts matris); örnek veri uydurmadır.
const OZET: OnRotaOzeti = {
  operasyon: 3, torna: 1, freze: 1, besEksen: 0, dis: { sayi: 1, islemler: ['Sertleştirme'] }, isilIslem: ['Sertleştirme'], yuzeyKaplama: [],
  yeniAparat: 1, yeniTakim: 0, yeniNc: null, olcumAleti: 0, bilinmiyor: 1, ayarDk: '45', birimDk: '12.5', sureEksik: 1,
  makineler: [{ id: 3, kod: 'ORN-T1' }, { id: 4, kod: 'ORN-F2' }], standartlar: ['ORN-STD-1'],
};
const BOS: OnRotaOzeti = { ...OZET, operasyon: 0, torna: 0, freze: 0, dis: { sayi: 0, islemler: [] }, isilIslem: [], yeniAparat: 0, bilinmiyor: 0, ayarDk: null, birimDk: null, sureEksik: 0, makineler: [], standartlar: [] };
const baslik = (id: number, tanim: string, ek: Partial<OnRotaListeCevabi['onRotalar'][number]> = {}): OnRotaListeCevabi['onRotalar'][number] => ({
  id, tanim, malzeme: null, hamMalzeme: 'ORN-C45', hamOlcu: 'Ø60x120', sartnameNotu: null, ustId: null, seviye: 0, balonNo: null, miktar: null,
  teminTipi: 'uretim', sertifikalar: [], notlar: null, durum: 'taslak', surum: 2, guncelleme: '2026-11-30T05:00:00.000Z', guncelleyen: 'Örnek Mühendis',
  onay: null, onaylayan: null, ozet: OZET, ...ek,
});
const LISTE: OnRotaListeCevabi = {
  onRotalar: [
    baslik(10, 'ORN gövde'),
    baslik(11, 'ORN pim', { ustId: 10, seviye: 1, balonNo: 2, miktar: '4.000', teminTipi: 'alim', ozet: BOS, durum: 'onayli', onay: '2026-11-30T05:10:00.000Z', onaylayan: 'Örnek Müdür' }),
  ],
};
const AYRINTI: OnRotaCevabi = {
  onRota: {
    ...baslik(10, 'ORN gövde'),
    operasyonlar: [
      { opNo: 10, sinif: 'torna', operasyonTipi: null, tanim: 'Kaba torna', disIslem: null, disTur: null, standart: null, istasyon: { id: 1, kod: 'ORN-TRN', ad: 'Torna' },
        makineler: [{ id: 3, kod: 'ORN-T1' }], aparat: 'mevcut', takim: 'mevcut', takimNotu: null, olcumAleti: null, ayarDk: '30', birimDk: '8', ncGerekir: true, onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null },
      { opNo: 30, sinif: 'dis', operasyonTipi: null, tanim: null, disIslem: 'Sertleştirme', disTur: 'isil-islem', standart: 'ORN-STD-1', istasyon: null,
        makineler: [], aparat: null, takim: null, takimNotu: null, olcumAleti: null, ayarDk: null, birimDk: null, ncGerekir: false, onayliNc: null, onerilenAyarDk: null, onerilenBirimDk: null },
    ],
  },
};

const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const AKTARIM = {
  red: null, hedef: { rotaId: 5, acikTaslakVar: false, sonrakiHarf: 'B' }, hatalar: [] as { alan: string; ileti: string }[],
  uyarilar: ['ORN pim: parça kartı yok, girdi olarak aktarılmaz.'],
  adimlar: [
    { opNo: 10, ad: 'Kaba torna', kaynak: 'ORN-TRN', ayarDk: 30, islemDk: 8, makineler: ['ORN-T1'], bilesenler: [{ kod: 'ORN-P-009', miktar: 2 }] },
    { opNo: 20, ad: 'Sertleştirme', kaynak: 'Fason', ayarDk: null, islemDk: null, makineler: [], bilesenler: [] },
  ],
};
const ONAYLI: OnRotaCevabi = { onRota: { ...AYRINTI.onRota, durum: 'onayli', surum: 3, malzeme: { id: 5, kod: 'ORN-P-005', ad: null } } };

function sunucuKur(ayrinti: OnRotaCevabi = AYRINTI, aktarim: typeof AKTARIM = AKTARIM, liste: OnRotaListeCevabi = LISTE, reddedilen: readonly number[] = []) {
  const govdeler: { yol: string; govde: unknown }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (istek?.method === 'POST') {
      govdeler.push({ yol, govde: JSON.parse(String(istek.body)) });
      if (reddedilen.some((id) => yol === `/proses/on-rotalar/${String(id)}/kaydet`)) return json(409, { kod: 'SURUM_CAKISMASI', mesaj: 'Kayıt arada değişti; sayfayı yenileyin.' });
      return json(200, yol.endsWith('/aktar') ? { id: 10, surum: 4, revizyonId: 50, rotaId: 5 } : { id: 10, surum: 3 });
    }
    if (yol === '/proses/on-rotalar/10/aktarim') return json(200, aktarim);
    if (yol.startsWith('/proses/sure-onerileri')) {
      return json(200, { benzer: 'tamam', adaySayisi: 1, tahmin: null, satirlar: [{ sira: 0, operasyonTipiId: 1, neden: null, ayar: null,
        birim: { dk: 7.5, olcumAdedi: 4, azOlcum: false, kaynaklar: [{ malzeme: { id: 9, kod: 'ORN-P-009', ad: null }, benzerlik: 0.88, opNo: 10, olcumDk: 7.5, olcumAdedi: 4 }] } }] });
    }
    if (yol === '/proses/on-rotalar/10/maddeler') return json(200, { id: 10, surum: ayrinti.onRota.surum, durum: ayrinti.onRota.durum, maddeler: [] });
    if (yol === '/proses/on-rotalar') return json(200, liste);
    if (yol === '/proses/on-rota-secenekleri') return json(200, { istasyonlar: [{ id: 1, kod: 'ORN-TRN', ad: 'Torna' }], makineler: [{ id: 3, kod: 'ORN-T1', ad: 'ORN T1', istasyonId: 1 }], operasyonTipleri: [] });
    if (yol === '/proses/on-rotalar/10') return json(200, ayrinti);
    if (yol === '/proses/on-rotalar/11') return json(200, { onRota: { ...LISTE.onRotalar[1], operasyonlar: [] } });
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
  return govdeler;
}

function Adres() { const l = useLocation(); return <output aria-label="adres">{`${l.pathname}${l.search}`}</output>; }

function cizdir(adres = '/proses/on-rota') {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={[adres]}>
      <QueryClientProvider client={istemci}><BildirimSaglayici>
        <Routes><Route path="/proses/on-rota" element={<><OnRotaSayfasi /><Adres /></>} /></Routes>
      </BildirimSaglayici></QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => { islemler.liste = ['proses.oku']; });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ön rota sayfası (3958)', () => {
  it('matris ağaç sırasında sayıları gösterir; boş sayı tire; süzgeç sayıları; okuyucuda yazma düğmesi yok', async () => {
    sunucuKur();
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    expect(satirlar).toHaveLength(2);
    expect(within(satirlar[0]!).getByText('ORN gövde')).toBeTruthy();
    expect(within(satirlar[0]!).getByText('1: Sertleştirme')).toBeTruthy();
    expect(within(satirlar[1]!).getByText('2 · ORN pim')).toBeTruthy();
    expect(within(satirlar[1]!).getByText(/seviye 1 · Alım · 4 ad/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Onaylı (1)' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yeni ön rota' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Onaylı (1)' }));
    expect(within(tablo).queryByText('ORN gövde')).toBeNull();
  });

  it('satır ayrıntıyı adresle açar: yazarda operasyonlar ve maddeler tek tabloda hücre içinde düzenlenir (4208, 4313 B); onay sürümle gider', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const govdeler = sunucuKur();
    cizdir();
    fireEvent.click(within(await screen.findByRole('table', { name: 'Ön rota matrisi' })).getByText('ORN gövde'));
    const ayrinti = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/on-rota?id=10');
    const ops = await within(ayrinti).findByRole('table', { name: 'Operasyonlar ve maddeler' });
    expect(within(ops).getByRole('button', { name: 'OP 10 Tanım / açıklama: Kaba torna' })).toBeTruthy();
    expect(within(ops).getByRole('button', { name: 'OP 30 Dış işlem türü: Isıl işlem' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Yeni ön rota' })).toBeTruthy();
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Onayla' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Onayla' }));
    await vi.waitFor(() => { expect(govdeler).toEqual([{ yol: '/proses/on-rotalar/10/onayla', govde: { surum: 2 } }]); });
  });

  it('onaylı ön rota rotaya aktarılır: solda ağaç, sağda açılacak adımlar ve uyarı; aktarım sürümle gider', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const govdeler = sunucuKur(ONAYLI);
    cizdir('/proses/on-rota?id=10');
    const ayrinti = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    fireEvent.click(within(ayrinti).getByRole('button', { name: 'Rotaya aktar' }));
    const pencere = await screen.findByRole('dialog', { name: 'ORN gövde · rotaya aktar' });
    const agac = within(pencere).getByRole('region', { name: 'Ön rota ağacı' });
    expect(within(agac).getByText('2 · ORN pim')).toBeTruthy();
    const adimlar = await within(pencere).findByRole('table', { name: 'Açılacak rota adımları' });
    expect(within(adimlar).getByText('Kaba torna')).toBeTruthy();
    expect(within(adimlar).getByText('Fason')).toBeTruthy();
    expect(within(pencere).getByText('ORN pim: parça kartı yok, girdi olarak aktarılmaz.')).toBeTruthy();
    expect(within(adimlar).getByText('ORN-P-009 × 2')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Rotaya aktar' }));
    await vi.waitFor(() => { expect(govdeler).toEqual([{ yol: '/proses/on-rotalar/10/aktar', govde: { surum: 3 } }]); });
  });

  it('4407 Risk 3: süresi benzer ölçümden uygulanmış operasyon aktarım önizlemesinde işaretli; elle değişen işaretlenmez', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const [o10, o30] = ONAYLI.onRota.operasyonlar;
    sunucuKur({ onRota: { ...ONAYLI.onRota, operasyonlar: [{ ...o10!, onerilenBirimDk: '8.00', onerilenAyarDk: '25.00' }, o30!] } });
    cizdir('/proses/on-rota?id=10');
    fireEvent.click(within(await screen.findByRole('region', { name: 'ORN gövde ön rotası' })).getByRole('button', { name: 'Rotaya aktar' }));
    const pencere = await screen.findByRole('dialog', { name: 'ORN gövde · rotaya aktar' });
    await within(pencere).findByRole('table', { name: 'Açılacak rota adımları' });
    expect(within(pencere).getByText('Benzer ölçüm')).toBeTruthy();
    expect(within(pencere).getByText('Ön rotada OP 10 süresi benzer parçaların ölçümünden uygulandı; rota onayında gözden geçirin.')).toBeTruthy();
    cleanup();
    sunucuKur(ONAYLI);
    cizdir('/proses/on-rota?id=10');
    fireEvent.click(within(await screen.findByRole('region', { name: 'ORN gövde ön rotası' })).getByRole('button', { name: 'Rotaya aktar' }));
    const p2 = await screen.findByRole('dialog', { name: 'ORN gövde · rotaya aktar' });
    await within(p2).findByRole('table', { name: 'Açılacak rota adımları' });
    expect(within(p2).queryByText('Benzer ölçüm')).toBeNull();
  });

  it('4407 T3: aktarılmış kartlı ön rotada süre önerisi yalnız görüntülenir; Uygula yok', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const aktarilmis = { onRotalar: [{ ...LISTE.onRotalar[0]!, durum: 'aktarildi' as const }, LISTE.onRotalar[1]!] };
    const [o10, o30] = AYRINTI.onRota.operasyonlar;
    sunucuKur({ onRota: { ...AYRINTI.onRota, durum: 'aktarildi', malzeme: { id: 5, kod: 'ORN-P-005', ad: null },
      operasyonlar: [{ ...o10!, operasyonTipi: { id: 1, kod: 'TRN', ad: 'CNC torna' } }, o30!] } }, AKTARIM, aktarilmis);
    cizdir('/proses/on-rota?id=10');
    fireEvent.click(within(await screen.findByRole('region', { name: 'ORN gövde ön rotası' })).getByRole('button', { name: 'Süre önerisi' }));
    const p = await screen.findByRole('dialog', { name: 'Süre önerisi · ORN-P-005' });
    await within(p).findByText('Parça toplamı');
    expect(within(p).getByText('Ön rota rotaya aktarıldı; süreler yalnız görüntülenir.')).toBeTruthy();
    expect((within(p).getByRole('checkbox', { name: 'OP 10 birim 7,5 dk uygula' }) as HTMLInputElement).disabled).toBe(true);
    expect(within(p).queryByRole('button', { name: /uygula/ })).toBeNull();
  });

  it('taslak ön rotada aktarım düğmesi yok', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    sunucuKur();
    cizdir('/proses/on-rota?id=10');
    const ayrinti = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    expect(within(ayrinti).queryByRole('button', { name: 'Rotaya aktar' })).toBeNull();
  });

  it('onaylı ön rotada yazma yetkisi yoksa ya da alım parçasıysa aktarım düğmesi yok', async () => {
    sunucuKur(ONAYLI);
    cizdir('/proses/on-rota?id=10');
    const okuyucu = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    expect(within(okuyucu).getByText('Onaylı')).toBeTruthy();
    expect(within(okuyucu).queryByRole('button', { name: 'Rotaya aktar' })).toBeNull();
    // Okuyucuda operasyon sırası salt okunur tablo: hücre düğmesi ve Kaydet yok.
    const ops = within(okuyucu).getByRole('table', { name: 'Operasyon sırası' });
    expect(within(ops).getByText('Sertleştirme · Isıl işlem')).toBeTruthy();
    expect(within(ops).queryByRole('button')).toBeNull();
    expect(within(okuyucu).queryByRole('button', { name: /^Kaydet/ })).toBeNull();
    cleanup();
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    sunucuKur({ onRota: { ...ONAYLI.onRota, teminTipi: 'alim', operasyonlar: [] } });
    cizdir('/proses/on-rota?id=10');
    const alim = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    expect(within(alim).getByText('Onaylı')).toBeTruthy();
    expect(within(alim).queryByRole('button', { name: 'Rotaya aktar' })).toBeNull();
  });

  it('önizlemede aktarımı durduran hata varsa pencerede aktarım düğmesi kapalı ve neden görünür', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const govdeler = sunucuKur(ONAYLI, { ...AKTARIM, hatalar: [{ alan: 'adimlar.0.operasyonTipiId', ileti: 'OP 10: operasyon tipi seçilmemiş.' }] });
    cizdir('/proses/on-rota?id=10');
    fireEvent.click(within(await screen.findByRole('region', { name: 'ORN gövde ön rotası' })).getByRole('button', { name: 'Rotaya aktar' }));
    const pencere = await screen.findByRole('dialog', { name: 'ORN gövde · rotaya aktar' });
    expect(await within(pencere).findByText('OP 10: operasyon tipi seçilmemiş.')).toBeTruthy();
    const dugme = within(pencere).getByRole('button', { name: 'Rotaya aktar' });
    expect((dugme as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dugme);
    expect(govdeler).toEqual([]);
  });

  it('yazan üst tabloda hücre yazar (4208): satır açılmaz, değişen parçalar listedeki sürümle ayrı ayrı kaydedilir', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const govdeler = sunucuKur();
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORN gövde Ham malzeme: ORN-C45' }));
    const g = screen.getByRole('textbox', { name: 'ORN gövde Ham malzeme' });
    fireEvent.change(g, { target: { value: 'ORN-42CrMo4' } });
    fireEvent.keyDown(g, { key: 'Enter' });
    expect(screen.getByRole('status', { name: 'adres' }).textContent).toBe('/proses/on-rota');
    expect(within(tablo).queryByRole('button', { name: /^ORN gövde Üst başına/ })).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORN pim Üst başına: 4' }));
    const m = screen.getByRole('textbox', { name: 'ORN pim Üst başına' });
    fireEvent.change(m, { target: { value: '6' } });
    fireEvent.keyDown(m, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (2 parça)' }));
    await vi.waitFor(() => { expect(govdeler).toHaveLength(2); });
    expect(govdeler[0]).toMatchObject({ yol: '/proses/on-rotalar/10/kaydet', govde: { surum: 2, hamMalzeme: 'ORN-42CrMo4', teminTipi: 'uretim', operasyonlar: [{ opNo: 10 }, { opNo: 30 }] } });
    expect(govdeler[1]).toMatchObject({ yol: '/proses/on-rotalar/11/kaydet', govde: { surum: 2, miktar: 6, ustId: 10, balonNo: 2, teminTipi: 'alim', operasyonlar: [] } });
  });

  it('yazanda parça adı solda sabit; telefonda tablo kart olunca hücre yazılmaz, Kaydet yok ve Düzenle yönlendirilir (Arayüz bakışı)', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    sunucuKur();
    const { unmount } = cizdir();
    const tablo = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    expect(within(tablo).getByRole('columnheader', { name: /^Parça/ }).className).toContain('tc-tablo-sabit-sol');
    expect(screen.getByRole('button', { name: 'Kaydet' })).toBeTruthy();
    unmount();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 767px'), media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    cizdir();
    await screen.findByRole('table', { name: 'Ön rota matrisi' });
    expect(screen.getByText('Telefonda parça alanları ayrıntıdaki Düzenle ile değiştirilir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Kaydet/ })).toBeNull();
    expect(screen.getByRole('button', { name: "Excel'e ver" })).toBeTruthy();
  });

  it('operasyonu olan parça alıma çevrilemez; hata varken kayıt gitmez; okuyucuda hücre düğmesi yok', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const govdeler = sunucuKur();
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'ORN gövde Temin: Üretim' }));
    const t = screen.getByRole('combobox', { name: 'ORN gövde Temin' });
    fireEvent.change(t, { target: { value: 'Alım' } });
    fireEvent.keyDown(t, { key: 'Enter' });
    expect(screen.getByRole('alert').textContent).toContain('Alım parçasının operasyonu olmaz');
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (1 parça)' }));
    expect(govdeler).toEqual([]);
    cleanup();
    islemler.liste = ['proses.oku'];
    sunucuKur();
    cizdir();
    const okunan = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    expect(within(okunan).queryByRole('button', { name: /Ham malzeme:/ })).toBeNull();
    expect(screen.queryByRole('button', { name: "Excel'e ver" })).toBeNull();
  });

  it('aktarılmış parçanın üst tablo hücreleri ve operasyon sırası yazana da kapalı (4208, Test2 bakışı)', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const aktarilmis = { onRotalar: [{ ...LISTE.onRotalar[0]!, durum: 'aktarildi' as const }, LISTE.onRotalar[1]!] };
    sunucuKur({ onRota: { ...AYRINTI.onRota, durum: 'aktarildi' } }, AKTARIM, aktarilmis);
    cizdir('/proses/on-rota?id=10');
    const tablo = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    expect(within(tablo).queryByRole('button', { name: /^ORN gövde (Ham malzeme|Temin):/ })).toBeNull();
    expect(within(tablo).getByRole('button', { name: 'ORN pim Üst başına: 4' })).toBeTruthy();
    const ayrinti = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    const ops = within(ayrinti).getByRole('table', { name: 'Operasyon sırası' });
    expect(within(ops).getByText('Kaba torna')).toBeTruthy();
    expect(within(ops).queryByRole('button')).toBeNull();
    expect(within(ayrinti).queryByRole('button', { name: /^Kaydet|Excel'den yapıştır|Yeni operasyon:/ })).toBeNull();
    expect(within(ayrinti).queryByRole('table', { name: 'Operasyonlar ve maddeler' }), 'aktarılmışta tek tablo yok (4313 B)').toBeNull();
  });

  it('okuyucu ayrıntıda salt okunur iki tabloyu görür; tek tablo, hücre düğmesi ve Kaydet yok (4313 B)', async () => {
    sunucuKur();
    cizdir('/proses/on-rota?id=10');
    const ayrinti = await screen.findByRole('region', { name: 'ORN gövde ön rotası' });
    const ops = await within(ayrinti).findByRole('table', { name: 'Operasyon sırası' });
    expect(within(ops).queryByRole('button')).toBeNull();
    expect(await within(ayrinti).findByText('Madde yok. Excel tablonuzu yapıştırın ya da tek tek ekleyin.')).toBeTruthy();
    expect(within(ayrinti).queryByRole('table', { name: 'Operasyonlar ve maddeler' })).toBeNull();
    expect(within(ayrinti).queryByRole('button', { name: /^Kaydet/ })).toBeNull();
  });

  it('kısmi kayıt: biri sürüm çakışmasıyla reddedilirse öbürü yazılır, reddedilen taslakta kalır; onaylı parça uyarısı', async () => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    const govdeler = sunucuKur(AYRINTI, AKTARIM, LISTE, [11]);
    cizdir();
    const tablo = await screen.findByRole('table', { name: 'Ön rota matrisi' });
    const yaz = (ad: string, alan: string, deger: string) => {
      fireEvent.click(within(tablo).getByRole('button', { name: new RegExp(`^${ad} ${alan}:`) }));
      const g = screen.getByRole('textbox', { name: `${ad} ${alan}` });
      fireEvent.change(g, { target: { value: deger } });
      fireEvent.keyDown(g, { key: 'Enter' });
    };
    yaz('ORN gövde', 'Ham ölçü', 'Ø70x130');
    expect(screen.queryByText(/onaylı parça kaydedilince/)).toBeNull();
    yaz('ORN pim', 'Üst başına', '6');
    expect(screen.getByText('1 onaylı parça kaydedilince taslağa döner ve yeniden onay ister.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Kaydet (2 parça)' }));
    expect(await screen.findByText('1 parça kaydedildi; kaydedilemeyen: ORN pim: Kayıt arada değişti; sayfayı yenileyin.')).toBeTruthy();
    expect(govdeler.map((g) => g.yol)).toEqual(['/proses/on-rotalar/10/kaydet', '/proses/on-rotalar/11/kaydet']);
    expect(within(tablo).getByRole('button', { name: 'ORN pim Üst başına: 6, değişti' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Kaydet (1 parça)' })).toBeTruthy();
  });
});

describe('Üst tabloda parça yazılırken aynı parçayı başkası değiştirir', () => {
  const ac = async (ek: Partial<OnRotaListeCevabi['onRotalar'][number]>) => {
    islemler.liste = ['proses.oku', 'proses.on-rota-yaz'];
    sunucuKur();
    const onRotalar = LISTE.onRotalar.map((r) => (r.id === 10 ? { ...r, surum: 3, ...ek } : r));
    const d = cakismaSunucusu({ oku: (y) => y === '/proses/on-rotalar', yeni: { onRotalar }, yaz: /on-rotalar\/10\/kaydet$/, yeniSurum: 3, cevap: () => ({ id: 10, surum: 4 }) });
    cizdir();
    await screen.findByRole('table', { name: 'Ön rota matrisi' });
    return d;
  };
  const yaz = () => {
    fireEvent.click(screen.getByRole('button', { name: /^ORN gövde Ham ölçü:/ }));
    const g = screen.getByRole('textbox', { name: 'ORN gövde Ham ölçü' });
    fireEvent.change(g, { target: { value: 'Ø70x130' } });
    fireEvent.keyDown(g, { key: 'Enter' });
  };
  const kaydet = () => { fireEvent.click(screen.getByRole('button', { name: /^Kaydet \(/ })); };

  it.each(CAKISMA_YOLLARI)('%s: onun yazdığı silinmez; geri alınca görünür ve kaydedilir', async (yol) => {
    const d = await ac({ hamMalzeme: 'ORN-BASKASI' });
    yaz();
    expect(new Set(await baskasiYazarkenKaydet(yol, d, kaydet))).toEqual(new Set([409]));
    fireEvent.click(await screen.findByRole('button', { name: 'Değişiklikleri geri al' }));
    expect(screen.getByRole('button', { name: 'ORN gövde Ham malzeme: ORN-BASKASI' })).toBeTruthy();
    yaz();
    kaydet();
    await vi.waitFor(() => { expect(d.istekler.at(-1)?.durum).toBe(200); });
  });

  it('başkası parçanın operasyonunu değiştirdiyse yazılan parça bilgisi kaydedilir', async () => {
    const d = await ac({ guncelleyen: 'Başka Mühendis' });
    yaz();
    expect(await baskasiYazarkenKaydet('arkada yenilendi', d, kaydet)).toEqual([200]);
  });
});
