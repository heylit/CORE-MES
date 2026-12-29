import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { UretimAkisiSatiri, UretimAkisiStokDuzeltmesi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../ortak/veri/api.ts';
import * as oturum from '../../ortak/veri/oturum.ts';
import { StokDuzeltMenusu, YETKI_YOK } from './UretimAkisiStokDuzelt.tsx';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// 4500 D4 (T26-T29): Malzeme/Stok satırındaki Düzelt menüsü ve penceresi.
const YER = (konumId: number, ad: string) => ({ tur: 'istasyon' as const, ad, konumId, istasyonId: null, firmaId: null, rota: false, islem: null });
const satir = (d: UretimAkisiStokDuzeltmesi, ek: Partial<UretimAkisiSatiri> = {}): UretimAkisiSatiri => ({
  id: 'sh7', zaman: '2026-12-15T08:00:00.000Z', asama: 'stok', islem: 'Taşıma', emir: { id: 5, no: 'ORN-UE-5' }, parca: null, adim: null, makine: null, istasyon: null,
  ureten: null, baslangic: null, bitis: null, sureDk: null, saglam: null, hurda: null, kaynak: null, sonuc: 'yazildi', sahip: null, neden: null,
  giren: { malzemeId: 3, ad: 'ORN-SARF', miktar: '4.000', birim: 'kg' }, nereden: YER(11, 'ORN depo'), cikan: null, nereye: YER(12, 'ORN ara alan'),
  stokDuzelt: d, ...ek,
} as UretimAkisiSatiri);
const TASIMA: UretimAkisiStokDuzeltmesi = { tur: 'hareket', id: 7, eylemler: ['nereye', 'nereden', 'miktar', 'geri_al'], engel: null, kapanisKilitli: false };
const SARF: UretimAkisiStokDuzeltmesi = { tur: 'hareket', id: 8, eylemler: ['nereden', 'miktar', 'geri_al'], engel: null, kapanisKilitli: false };
const YOLDA: UretimAkisiStokDuzeltmesi = { tur: 'teslim', id: 9, eylemler: ['nereye', 'geri_cek'], engel: null, kapanisKilitli: false };
const HEPSI = ['stok.geri-al', 'stok.transfer', 'stok.istek', 'stok.cikis', 'stok.eksi-onayla'];

function ac(s: UretimAkisiSatiri, islemler: string[] = HEPSI) {
  vi.spyOn(oturum, 'useOturum').mockReturnValue({ data: { islemler }, isPending: false } as never);
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
      <StokDuzeltMenusu satir={s} d={s.stokDuzelt!} />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const menuyuAc = async () => { fireEvent.click(await screen.findByRole('button', { name: /^Düzelt: / })); };
const ogeler = () => screen.getAllByRole('menuitem').map((m) => m.textContent?.trim());

describe('4500 D4: akışta stok satırı düzeltme', () => {
  it('T26: menü türe göre: taşıma dört, sarf üç (Nereye yok), yoldaki teslim Hedefi düzelt + Geri çek', async () => {
    ac(satir(TASIMA));
    await menuyuAc();
    expect(ogeler()).toEqual(["Nereye'yi düzelt", "Nereden'i düzelt", 'Miktarı düzelt', 'Geri al']);
    cleanup();
    ac(satir(SARF, { islem: 'Sarf', nereye: null }));
    await menuyuAc();
    expect(ogeler()).toEqual(["Nereden'i düzelt", 'Miktarı düzelt', 'Geri al']);
    cleanup();
    ac(satir(YOLDA, { islem: 'Teslim gönderildi' }));
    await menuyuAc();
    expect(ogeler()).toEqual(['Hedefi düzelt', 'Geri çek (yoldaki teslim)']);
  });

  it('T26: düzeltilemeyen satırda Düzelt pasif, neden yazılı', () => {
    ac(satir({ ...TASIMA, eylemler: [], engel: 'Geri alma hareketi düzeltilmez.' }));
    expect((screen.getByRole('button', { name: /düzeltilemez/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Geri alma hareketi düzeltilmez.')).toBeTruthy();
    expect(screen.queryByText('Kapanışı geri aç')).toBeNull();
  });

  it('T27: pencere yer listesini serbest miktarla verir (bugünkü ve pasif yer yok); neden boşken Onayla pasif; gövde doğru alanla', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ yerler: [
      { konumId: 12, ad: 'ORN ara alan', tur: 'ara_alan', serbest: '4.000', pasif: 'Zaten bu yerde.' },
      { konumId: 13, ad: 'ORN istasyon', tur: 'istasyon', serbest: '2.000', pasif: null },
      { konumId: 11, ad: 'ORN depo', tur: 'depo_zemini', serbest: null, pasif: 'Bu yer taşımanın öteki ucu; Geri al yeter.' },
    ] } as never);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ hareketIdler: [20, 21], onayliEksi: false } as never);
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: "Nereye'yi düzelt" }));
    await waitFor(() => expect(get).toHaveBeenCalledWith('/stok/akis-duzelt/yerler?tur=hareket&id=7&eylem=nereye'));
    const secim = await screen.findByLabelText(/Doğru Nereye/);
    await waitFor(() => expect([...(secim as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(['Yer seçin', 'ORN istasyon · 2.000 serbest']));
    const tasi = screen.getByRole('button', { name: 'Taşı' }) as HTMLButtonElement;
    expect(tasi.disabled).toBe(true);
    fireEvent.change(secim, { target: { value: '13' } });
    fireEvent.change(screen.getByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış yere bırakıldı' } });
    expect(tasi.disabled).toBe(false);
    fireEvent.click(tasi);
    await waitFor(() => expect(post).toHaveBeenCalledWith('/stok/hareketler/7/akis-duzelt', { eylem: 'nereye', neden: 'Yanlış yere bırakıldı', konumId: 13 }, expect.objectContaining({ istekKimligi: expect.any(String) })));
  });

  it('T27: miktar düzeltmesi miktar alanını, yoldaki teslim teslim yolunu gönderir', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ hareketIdler: [], onayliEksi: false } as never);
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Miktarı düzelt' }));
    fireEvent.change(await screen.findByLabelText(/Doğru miktar/), { target: { value: '3,5' } });
    fireEvent.change(screen.getByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış tartıldı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Miktarı düzelt' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/stok/hareketler/7/akis-duzelt', { eylem: 'miktar', neden: 'Yanlış tartıldı', miktar: '3.5' }, expect.anything()));
    cleanup();
    ac(satir(YOLDA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Geri çek (yoldaki teslim)' }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış gönderildi' } });
    fireEvent.click(screen.getByRole('button', { name: 'Geri çek' }));
    await waitFor(() => expect(post).toHaveBeenCalledWith('/stok/teslimler/9/akis-duzelt', { eylem: 'geri_cek', neden: 'Yanlış gönderildi' }, expect.anything()));
  });

  it('geri dönen parça uygunsuzluğa katıldıysa sunucunun uyarısı da söylenir; uyarı yoksa çıkmaz', async () => {
    const UYARI = 'Lot uygunsuzlukta (ORN-NCR-1); geri gelen 4 kg kırmızı girdi.';
    for (const cevap of [{ hareketIdler: [22], onayliEksi: false, uyari: UYARI }, { hareketIdler: [23], onayliEksi: false }]) {
      vi.spyOn(api, 'post').mockResolvedValue(cevap as never);
      ac(satir(SARF, { islem: 'Sarf', nereye: null }));
      await menuyuAc();
      fireEvent.click(screen.getByRole('menuitem', { name: 'Geri al' }));
      fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış iş' } });
      fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
      expect(await screen.findByText(/^Geri al: yazıldı/)).toBeTruthy();
      expect(screen.queryAllByText(UYARI)).toHaveLength(cevap.uyari === undefined ? 0 : 1);
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('T28: kapanışı tamamlanan emirde pasif + "Kapanışı geri aç"; yetkisizde pasif + neden', () => {
    ac(satir({ ...TASIMA, eylemler: [], engel: 'Emrin kapanışı tamamlandı; kayıtları değişmez.', kapanisKilitli: true }));
    expect(screen.getByRole('link', { name: 'Kapanışı geri aç' }).getAttribute('href')).toBe('/uretim-emirleri/kapanis?emir=5');
    cleanup();
    ac(satir(TASIMA), ['stok.istek']);
    expect((screen.getByRole('button', { name: /düzeltilemez/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(YETKI_YOK)).toBeTruthy();
    cleanup();
    ac(satir(YOLDA), ['stok.transfer']);
    expect(screen.getByText(YETKI_YOK)).toBeTruthy();
  });

  it('T29: 409 ONAY_GEREKLI onay ister, eksiOnay ile yeniden gönderir; yetkisizde onay seçeneği yok', async () => {
    const onayGerekli = new ApiHatasi(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok. Mevcut: 1.000.' });
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(onayGerekli).mockResolvedValueOnce({ hareketIdler: [30, 31], onayliEksi: true } as never);
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Geri al' }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış taşındı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Eksiye düşerek yaz' }));
    await waitFor(() => expect(post).toHaveBeenLastCalledWith('/stok/hareketler/7/akis-duzelt', { eylem: 'geri_al', neden: 'Yanlış taşındı', eksiOnay: true }, expect.anything()));
    const [ilk, ikinci] = post.mock.calls.map((c) => (c[2] as { istekKimligi: string }).istekKimligi);
    expect(ilk).not.toBe(ikinci);
    cleanup();
    vi.spyOn(api, 'post').mockRejectedValue(onayGerekli);
    ac(satir(TASIMA), ['stok.geri-al', 'stok.transfer']);
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Geri al' }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış taşındı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    expect(await screen.findByText(/Eksi onayı yetkiniz yok/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Eksiye düşerek yaz' })).toBeNull();
  });
  it('T28: yetki dalları: hareket geri-al ile transfer, istek ya da çıkıştan biri; teslim yalnız stok.istek; yetki yüklenirken uyarı yok', () => {
    const aktif = () => screen.queryByRole('button', { name: /^Düzelt: (?!.*düzeltilemez)/ });
    for (const [d, islemler, yetkili] of [
      [TASIMA, ['stok.geri-al'], false], [TASIMA, ['stok.geri-al', 'stok.cikis'], true], [TASIMA, ['stok.geri-al', 'stok.istek'], true],
      [TASIMA, ['stok.geri-al', 'stok.transfer'], true], [YOLDA, ['stok.istek'], true], [YOLDA, ['stok.geri-al', 'stok.transfer', 'stok.cikis'], false],
    ] as const) {
      ac(satir(d), [...islemler]);
      expect([aktif() !== null, screen.queryByText(YETKI_YOK) !== null], `${d.tur} ${islemler.join(',')}`).toEqual([yetkili, !yetkili]);
      cleanup();
    }
    vi.spyOn(oturum, 'useOturum').mockReturnValue({ data: undefined, isPending: true } as never);
    const istemci = new QueryClient();
    render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter><StokDuzeltMenusu satir={satir(TASIMA)} d={TASIMA} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
    expect(screen.queryByText(YETKI_YOK)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Düzelt: / })).toBeNull();
  });

  it('T27: geçersiz pencere gönderilmez: yer seçilmeden, harfli ve aynı miktarla Onayla istek atmaz, hata alanda', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ yerler: [{ konumId: 13, ad: 'ORN istasyon', tur: 'istasyon', serbest: '2.000', pasif: null }] } as never);
    const post = vi.spyOn(api, 'post').mockResolvedValue({ hareketIdler: [], onayliEksi: false } as never);
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: "Nereye'yi düzelt" }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'ORN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Taşı' }));
    expect(await screen.findByText('Doğru yeri seçin')).toBeTruthy();
    cleanup();
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Miktarı düzelt' }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'ORN' } });
    const m = screen.getByLabelText(/Doğru miktar/);
    fireEvent.change(m, { target: { value: 'dört' } });
    fireEvent.click(screen.getByRole('button', { name: 'Miktarı düzelt' }));
    expect(await screen.findByText('Miktarı sayı olarak yazın')).toBeTruthy();
    fireEvent.change(m, { target: { value: '4.000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Miktarı düzelt' }));
    expect(await screen.findByText('Miktar aynı; doğru miktarı yazın')).toBeTruthy();
    expect(post).not.toHaveBeenCalled();
  });

  it('T27: başarıda pencere kapanır ve akış yenilenir; genel hatadan sonra yeniden gönderim aynı istek kimliğiyle', async () => {
    const yenile = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    // Sunucu hatası kendi içinde iki kez yeniden denenir (üç gönderim); sonra hata pencerede kalır, kişi yeniden gönderir.
    const mesgul = new ApiHatasi(503, { kod: 'SUNUCU', mesaj: 'Sunucu meşgul.' });
    const post = vi.spyOn(api, 'post').mockRejectedValueOnce(mesgul).mockRejectedValueOnce(mesgul).mockRejectedValueOnce(mesgul)
      .mockResolvedValueOnce({ hareketIdler: [40], onayliEksi: false } as never);
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Geri al' }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış taşındı' } });
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    expect(await screen.findByText(/Sunucu meşgul/, undefined, { timeout: 6000 })).toBeTruthy();
    expect(screen.getByLabelText(/Düzeltme nedeni/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => expect(screen.queryByLabelText(/Düzeltme nedeni/)).toBeNull());
    const kimlikler = new Set(post.mock.calls.map((c) => (c[2] as { istekKimligi: string }).istekKimligi));
    expect([post.mock.calls.length, kimlikler.size]).toEqual([4, 1]);
    expect(yenile).toHaveBeenCalled();
  }, 15000);

  it('T29: onay bandı açıkken asıl Onayla pasif', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiHatasi(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok.' }));
    ac(satir(TASIMA));
    await menuyuAc();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Geri al' }));
    fireEvent.change(await screen.findByLabelText(/Düzeltme nedeni/), { target: { value: 'Yanlış taşındı' } });
    const asil = screen.getByRole('button', { name: 'Geri al' }) as HTMLButtonElement;
    expect(asil.disabled).toBe(false);
    fireEvent.click(asil);
    await screen.findByRole('button', { name: 'Eksiye düşerek yaz' });
    expect((screen.getByRole('button', { name: 'Geri al' }) as HTMLButtonElement).disabled).toBe(true);
  });
});
