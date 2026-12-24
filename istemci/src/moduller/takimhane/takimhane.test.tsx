import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { IKINCI_MENULER } from '#paylasilan/sayfalar.ts';
import type { AcikTeslim, AparatCevabi, EmirAparatCevabi, TakimSatiri } from '#paylasilan/sozlesme/takimhane.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { AparatSayfasi, EmirAparatlari } from './Aparat.tsx';
import { CikisFormu, IadePenceresi } from './CikisIade.tsx';
import { pencereMetni, stokDurumu } from './gosterim.ts';
import { rotalar } from './rotalar.tsx';

const takim = (t: Partial<TakimSatiri> = {}): TakimSatiri => ({
  kartKimlik: 1, kod: 'ORN-TKM-1', ad: 'ORN Freze 12', kategori: 'Freze', sinif: 'freze', capMm: '12', kesiciSayisi: 4, isoKodu: null, malzemeGruplari: ['P'],
  yenidenBilenir: true, izleme: 'adet', rafKodu: 'ORN-R1', konumlar: { raf: 5, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, toplam: 5, kritikSeviye: null, kullanilabilir: 5, saglam: 5, tasinabilir: [],
  kutuphaneKimligi: 'orn-pf-12', kartDurumu: 'aktif', gozler: [], omurYuzde: null, ...t,
});
const teslim: AcikTeslim = { konumKimligi: 9, kartKimlik: 1, kod: 'ORN-TKM-1', ad: 'ORN Freze 12', adet: 3, alan: 'ORN Operatör A', alanTuru: 'kisi', verildi: null, emirler: [] };

function ac(icerik: ReactNode) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>{icerik}</MemoryRouter></BildirimSaglayici></QueryClientProvider>);
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Takımhane', () => {
  it('rotalar beş sayfayı açar; eski çıkış-iade ve açılış adresleri Envanter\'e döner, menüde yoklar', () => {
    expect(rotalar.map((r) => r.yol)).toEqual(['/takimhane', '/takimhane/yerlesim', '/takimhane/kutuphane', '/takimhane/aparat', '/takimhane/emirler', '/takimhane/cikis-iade', '/takimhane/baslangic']);
    const menu = IKINCI_MENULER.find((m) => m.kok === '/takimhane')!.gruplar.flatMap((g) => g.maddeler.map((m) => m.yol as string));
    expect(menu).toEqual(['/takimhane', '/takimhane/yerlesim', '/takimhane/kutuphane', '/takimhane/aparat', '/takimhane/emirler']);
    for (const yol of ['/takimhane/cikis-iade', '/takimhane/baslangic']) {
      const Ekran = rotalar.find((r) => r.yol === yol)!.ekran;
      render(<MemoryRouter initialEntries={[yol]}><Routes><Route path={yol} element={<Ekran />} /><Route path="/takimhane" element={<p>ORN Envanter</p>} /></Routes></MemoryRouter>);
      expect(screen.getByText('ORN Envanter')).toBeTruthy();
      cleanup();
    }
  });

  it('4968: durum eşiği raftan alınabilecek adetle karşılaştırır; sağlam adet yoksa stok yok, eşik yoksa durum uydurulmaz', () => {
    expect(stokDurumu(takim({ saglam: 0, kullanilabilir: 0 }))).toBe('sifir');
    expect(stokDurumu(takim({ kritikSeviye: null }))).toBe('esiksiz');
    expect(stokDurumu(takim({ saglam: 5, kullanilabilir: 0, kritikSeviye: 4 }))).toBe('kritik');
    expect(stokDurumu(takim({ saglam: 5, kullanilabilir: 5, kritikSeviye: 4 }))).toBe('yeterli');
  });

  it('çıkış düğmesi kapalıyken sebebi yazar: önce takım, sonra alan', () => {
    ac(<CikisFormu takimlar={[takim()]} son={[takim()]} alicilar={[{ deger: 'k:1', baslik: 'ORN Operatör A' }]} emirler={[]} gonder={vi.fn()} />);
    expect(screen.getByText('Takım seçin.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Teslim et' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /ORN-TKM-1/ }));
    expect(screen.getByText('Alan seçin.')).toBeTruthy();
  });

  describe('4968 iade: neden ve sonuç', () => {
    const kur = (ek: Partial<Parameters<typeof IadePenceresi>[0]> = {}) => {
      const onayla = vi.fn();
      ac(<IadePenceresi teslim={teslim} kapat={vi.fn()} onayla={onayla} {...ek} />);
      return { onayla, dugme: screen.getByRole('button', { name: 'İade al' }) as HTMLButtonElement };
    };
    const secili = (ad: RegExp) => screen.getByRole('button', { name: ad }).getAttribute('aria-pressed');

    it('sağlamda neden ve sonuç sorulmaz', () => {
      const { onayla, dugme } = kur();
      expect(screen.queryByLabelText(/Neden/)).toBeNull();
      expect(screen.queryByRole('button', { name: /Bilenecek/ })).toBeNull();
      fireEvent.click(dugme);
      expect(onayla).toHaveBeenCalledWith({ adet: 3, durum: 'saglam', neden: null, sonuc: null });
    });

    it('kırıkta hurda ilk seçilidir, nedensiz onaylanmaz; neden tek dokunuşla seçilir', () => {
      const { onayla, dugme } = kur({ ilkDurum: 'kirik' });
      expect(dugme.disabled).toBe(true);
      expect(screen.getByText('Nedeni seçin ya da yazın.')).toBeTruthy();
      expect(secili(/Hurda/)).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Çarpma' }));
      fireEvent.click(dugme);
      expect(onayla).toHaveBeenCalledWith({ adet: 3, durum: 'kirik', neden: 'Çarpma', sonuc: 'hurda' });
    });

    it('aşınmışta bilenecek ilk seçilidir; kişi hurdayı seçip nedeni kendi yazabilir; sağlama dönünce ikisi de gitmez', () => {
      const { onayla, dugme } = kur();
      fireEvent.click(screen.getByRole('button', { name: /Aşınmış/ }));
      expect(secili(/Bilenecek/)).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: /Hurda/ }));
      fireEvent.change(screen.getByLabelText(/Neden/), { target: { value: ' ORN neden ' } });
      fireEvent.click(dugme);
      expect(onayla).toHaveBeenLastCalledWith({ adet: 3, durum: 'asinmis', neden: 'ORN neden', sonuc: 'hurda' });
      fireEvent.click(screen.getByRole('button', { name: /Sağlam/ }));
      fireEvent.click(dugme);
      expect(onayla).toHaveBeenLastCalledWith({ adet: 3, durum: 'saglam', neden: null, sonuc: null });
    });

    it('yeniden bilenmez takımda bilenecek uyarır ama engellemez; hurdada ve aparatta uyarı yoktur', () => {
      const { dugme } = kur({ ilkDurum: 'asinmis', yenidenBilenir: false });
      fireEvent.click(screen.getByRole('button', { name: 'Normal aşınma' }));
      // Bu takımda sonuç seçili gelmez: dikkat edilmeden bilemeye gitmesin.
      expect([secili(/Bilenecek/), secili(/Hurda/), dugme.disabled]).toEqual(['false', 'false', true]);
      fireEvent.click(screen.getByRole('button', { name: /Bilenecek/ }));
      expect(screen.getByRole('status').textContent).toMatch(/yeniden bilenir diye işaretli değil/);
      expect(dugme.disabled).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: /Hurda/ }));
      expect(screen.queryByRole('status')).toBeNull();
      cleanup();
      kur({ ilkDurum: 'asinmis', yenidenBilenir: false, aparat: true });
      expect(screen.queryByRole('status')).toBeNull();
      expect(secili(/Bakıma ayrılacak/)).toBe('true');
    });

    it('kesirli ve olandan fazla adet onaylanmaz', () => {
      const { dugme } = kur();
      for (const adet of ['1.5', '4', '0']) {
        fireEvent.change(screen.getByLabelText('İade edilen adet'), { target: { value: adet } });
        expect(dugme.disabled, adet).toBe(true);
      }
    });
  });

  describe('aparat (3651)', () => {
    const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });
    const konum = (raf: number | null) => ({ raf, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null });

    it('plan yerleştirmemiş işte pencere yerine çizgi yazılır; saat aralığı gün ve saatle gelir', () => {
      expect(pencereMetni(null, null)).toBe('—');
      expect(pencereMetni('2026-11-26T08:00:00', '2026-11-26T14:00:00')).toBe('26.11 08:00 - 14:00');
    });

    it('emir aparatında eksik çipi adedi söyler, uyarı planı etkilemediğini yazar', async () => {
      const cevap: EmirAparatCevabi = {
        emirNo: 'ORN-EMIR-1', parca: 'ORN parça', hazir: false,
        satirlar: [
          { kartKimlik: 1, kod: 'ORN-APR-014', ad: 'ORN Mengene çene seti', adet: 2, asama: 'isleme', durum: 'ayrildi', eksik: 0, disarida: 0, konum: 'ORN-R2-04', baslangic: '2026-11-26T08:00:00', bitis: '2026-11-26T14:00:00', planKaydi: true },
          { kartKimlik: 2, kod: 'ORN-APR-044', ad: 'ORN Dişli mastar tutacağı', adet: 2, asama: 'isleme', durum: 'eksik', eksik: 1, disarida: 0, konum: null, baslangic: null, bitis: null, planKaydi: false },
        ],
        olcuAletleri: [{ turKimlik: 1, ad: 'ORN Mikrometre', gecerli: true }],
      };
      vi.stubGlobal('fetch', vi.fn(async () => json(cevap)));
      ac(<EmirAparatlari emirId="1" cikar={vi.fn()} iade={vi.fn()} />);
      expect(await screen.findByText('1 aparat eksik')).toBeTruthy();
      expect(screen.getAllByText('Eksik: 1/2').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Ayrıldı').length).toBeGreaterThan(0);
      expect(screen.getByText(/yalnız uyarıdır, plan kapasitesini etkilemez/)).toBeTruthy();
      expect(screen.getAllByText('Plan ertelendi · 26.11').length).toBeGreaterThan(0);
      expect(screen.getByText('Kalibrasyonu geçerli alet var')).toBeTruthy();
    });

    it('emir aparatında Çıkar ve İade başka sayfaya gitmez, bulunulan ekranda kartla pencere açar', async () => {
      const cevap: EmirAparatCevabi = {
        emirNo: 'ORN-EMIR-1', parca: 'ORN parça', hazir: true, olcuAletleri: [],
        satirlar: [
          { kartKimlik: 1, kod: 'ORN-APR-014', ad: 'ORN Mengene çene seti', adet: 2, asama: 'isleme', durum: 'ayrildi', eksik: 0, disarida: 0, konum: 'ORN-R2-04', baslangic: null, bitis: null, planKaydi: false },
          { kartKimlik: 3, kod: 'ORN-APR-021', ad: 'ORN Fikstür plakası', adet: 1, asama: 'isleme', durum: 'ayrildi', eksik: 0, disarida: 1, konum: 'ORN-CNC-02', baslangic: null, bitis: null, planKaydi: false },
        ],
      };
      vi.stubGlobal('fetch', vi.fn(async () => json(cevap)));
      const cikar = vi.fn();
      const iade = vi.fn();
      ac(<EmirAparatlari emirId="1" cikar={cikar} iade={iade} />);
      const tablo = await screen.findByRole('table', { name: 'Emrin aparatları' });
      fireEvent.click(within(tablo).getByRole('button', { name: /Çıkar/ }));
      fireEvent.click(within(tablo).getByRole('button', { name: /İade/ }));
      expect(cikar).toHaveBeenCalledWith(1);
      expect(iade).toHaveBeenCalledWith(3);
    });

    it('emir için toplu çıkış: tezgâh seçilir, çıkabilen her aparat kalan adetle ve emre bağlı çıkar', async () => {
      const emir: EmirAparatCevabi = {
        emirNo: 'ORN-EMIR-1', parca: 'ORN parça', hazir: true, olcuAletleri: [],
        satirlar: [
          { kartKimlik: 1, kod: 'ORN-APR-014', ad: 'ORN Mengene çene seti', adet: 2, asama: 'isleme', durum: 'ayrildi', eksik: 0, disarida: 0, konum: 'ORN-R2-04', baslangic: null, bitis: null, planKaydi: false },
          { kartKimlik: 2, kod: 'ORN-APR-044', ad: 'ORN Mastar tutacağı', adet: 1, asama: 'isleme', durum: 'eksik', eksik: 1, disarida: 0, konum: null, baslangic: null, bitis: null, planKaydi: false },
        ],
      };
      const secenekler = { kisiler: [{ id: 5, ad: 'ORN Operatör A' }], istasyonlar: [{ id: 7, ad: 'ORN Tezgâh 1' }], emirler: [] };
      const gonderilen: unknown[] = [];
      vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === 'POST') { gonderilen.push(JSON.parse(String(init.body))); return json({}); }
        return json(String(url).includes('/secenekler') ? secenekler : emir);
      }));
      ac(<EmirAparatlari emirId="1" cikar={vi.fn()} iade={vi.fn()} />);
      const dugme = (await screen.findByRole('button', { name: /Hepsini çıkar/ })) as HTMLButtonElement;
      expect(dugme.disabled).toBe(true);
      fireEvent.change(screen.getByLabelText('İstasyon'), { target: { value: '7' } });
      fireEvent.click(dugme);
      await waitFor(() => { expect(gonderilen).toHaveLength(1); });
      expect(gonderilen[0]).toMatchObject({ kartKimlik: 1, adet: 2, istasyonId: 7, kisiId: null, uretimEmriId: 1 });
    });

    it('"Kapasiteyi aç" aynı sayfada Kapasite ve kesinti bölümünü açar', async () => {
      const cevap: AparatCevabi = {
        konumlar: { raf: 1, tezgah: null, kisi: null, bekler: null, bileme: null, ara: null }, bekleyenIade: 0, satirlar: [],
        karsilastirma: [{ kartKimlik: 1, kod: 'ORN-APR-021', ad: 'ORN Fikstür plakası', istasyonKimligi: 3, istasyon: 'ORN-IST-3', planKapasitesi: 2, kartPlanToplami: 2, stokta: 1, bakimda: 0, durum: 'plan-fazla' }],
      };
      vi.stubGlobal('fetch', vi.fn(async () => json(cevap)));
      ac(<AparatSayfasi />);
      fireEvent.click(await screen.findByRole('tab', { name: /Plan ile karşılaştır/ }));
      fireEvent.click(screen.getAllByRole('button', { name: /Kapasiteyi aç/ })[0]!);
      expect(screen.getByRole('tab', { name: /Kapasite ve kesinti/ }).getAttribute('aria-selected')).toBe('true');
      expect((await screen.findAllByText(/ORN-APR-021 · ORN-IST-3: kapasite aşağıdaki listede/)).length).toBeGreaterThan(0);
      // Oturumda İstasyonlar okuması yok: kapasite listesi istenmez, yetki notu görünür.
      expect(screen.getByText(/İstasyonlar okuma yetkisi gerekir/)).toBeTruthy();
    });

    it('aparat sayfası konum özetini ve karşılaştırma sekmesini gösterir; plan stoktan fazlaysa işaretler', async () => {
      const cevap: AparatCevabi = {
        konumlar: { raf: 4, tezgah: 2, kisi: 1, bekler: null, bileme: 1, ara: null }, bekleyenIade: 1,
        satirlar: [{ kartKimlik: 1, kod: 'ORN-APR-021', ad: 'ORN Fikstür plakası', konumlar: { ...konum(4), tezgah: 2, kisi: 1, bekler: null, bileme: 1 }, toplam: 8, ayrilan: 2, serbest: 2, bekleyenIade: 1, rafKodu: 'ORN-R2-04', tasinabilir: [{ konumKimligi: 71, yer: 'bileme', adet: 1 }] }],
        karsilastirma: [{ kartKimlik: 1, kod: 'ORN-APR-021', ad: 'ORN Fikstür plakası', istasyonKimligi: null, istasyon: null, planKapasitesi: 9, kartPlanToplami: 9, stokta: 7, bakimda: 1, durum: 'plan-fazla' }],
      };
      vi.stubGlobal('fetch', vi.fn(async () => json(cevap)));
      ac(<AparatSayfasi />);
      expect((await screen.findAllByText('Bakımda')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('ORN Fikstür plakası').length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole('tab', { name: /Plan ile karşılaştır/ }));
      expect(screen.getAllByText('Plan stoktan fazla (plan 9, stok 7)').length).toBeGreaterThan(0);
      expect(screen.getAllByText('Ortak').length).toBeGreaterThan(0);
    });
  });
});
