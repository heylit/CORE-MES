import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import type { EmirTamamlamaCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { EmirAyrintiCevabi, IzlemeEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { StokTamamlama, tamamlamaKomutu } from './StokTamamlama.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

const BITMIS = {
  id: 3, emirNo: 'EM-3', parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: null, durum: 'bitti', acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-10-06T08:00:00+00:00', baslama: '2026-10-06T09:00:00+00:00', bitis: '2026-10-06T11:00:00+00:00', iptal: null, saglamAdet: 8, malzemeNo: 501,
} satisfies IzlemeEmri;
const SARF = { malzemeId: 601, malzemeAd: 'Deneme çubuk', hizmet: false, brut: '5', verilen: '2', kalan: '3', mevcut: '9', eksik: '0' };
const tamamlama = (kalan: string, bilesenler: EmirTamamlamaCevabi['bilesenler'] = [SARF]): EmirTamamlamaCevabi => ({
  emir: { id: 3, emirNo: 'EM-3', durum: 'bitti', adet: 10, malzemeId: 501, malzemeAd: null }, cikti: { girilen: '1', kalan }, bilesenler, engel: null,
});
const ekran = [{ yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }];
// Emrin evi (Reçete ve Rota) bileşeni `islenir` ile çizer (1391 a).
const ev = [{ yol: '/ev/:id', ekran: () => <StokTamamlama emir={{ id: 3, emirNo: 'EM-3', durum: 'bitti', malzemeNo: 501 }} islenir /> }];
const yollar = {
  'GET /uretim-emirleri/3': () => json(200, { emir: BITMIS, kayitlar: [] } satisfies EmirAyrintiCevabi),
  'GET /stok/uretim-emirleri/3/tamamlama': () => json(200, tamamlama('3')),
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
// Not kod parçalarına bölünür (kodlar ayrı öğede); metin bütün olarak aranır.
const notu = (metin: string) => (_: string, el: Element | null) => el?.classList.contains('tc-emir-ikame') === true && el.textContent === metin;

describe('Stoka tamamla', () => {
  it('stok giriş ve çıkış yetkisi olana bitmiş emrin evinde düğme çıkar', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, yollar);
    ac(ev, '/ev/3');
    expect(await screen.findByRole('button', { name: 'Stoka tamamla' })).toBeTruthy();
  });

  it('5660: bitmiş emirde stok tamamlama iş emirlerinin üstünde, kendi sekmesi olmadan görünür; yetkiliye düğme ikincildir (ana iş başlıktaki kapanış), sarf görünür; istasyonsuz emir açılır', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, yollar);
    ac(ekran, '/uretim-emirleri/3');
    expect((await screen.findByRole('tab', { name: 'İş emirleri' })).getAttribute('aria-selected')).toBe('true');
    expect(await screen.findByRole('table', { name: 'EM-3 sarfı' })).toBeTruthy();
    const dugme = await screen.findByRole('button', { name: 'Stoka tamamla' });
    expect(dugme.classList.contains('tc-dugme-ikincil')).toBe(true);
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['İş emirleri', 'Malzeme', 'Kayıtlar', 'Bilgi']);
  });

  it('5660: kapanmış emirde stok bölümü altta katlı durur, iş emirlerini aşağı itmez', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, {
      ...yollar, 'GET /uretim-emirleri/3': () => json(200, { emir: { ...BITMIS, kapanisSonucu: 'tamamlandi' }, kayitlar: [] } satisfies EmirAyrintiCevabi),
    });
    ac(ekran, '/uretim-emirleri/3');
    const kat = (await screen.findByText('Stok ve tamamlama')).closest('details');
    expect(kat?.open).toBe(false);
    expect((await screen.findAllByRole('table', { name: 'EM-3 sarfı', hidden: true })).every((x) => kat?.contains(x))).toBe(true);
  });

  it('4760: devreye alırken “girme” denen parça varsa neden önerilmediği yazar; yoksa cümle yok', async () => {
    const yetkili = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris' as const, 'stok.cikis' as const] };
    const uc = (girmeyen: number) => ({ ...yollar, 'GET /stok/uretim-emirleri/3/tamamlama': () => { const t = tamamlama('3'); return json(200, { ...t, cikti: { ...t.cikti, girmeyen } }); } });
    sunucuKur(yetkili, uc(4));
    ac(ev, '/ev/3');
    expect((await screen.findByText(/girecek 3 adet/)).textContent).toContain('Devreye alırken 4 parça için “girme” denmiş (zaten kayıtlı ya da sevk edilmiş); yeniden girilmez.');
    cleanup();
    sunucuKur(yetkili, uc(0));
    ac(ev, '/ev/3');
    expect((await screen.findByText(/girecek 3 adet/)).textContent).not.toContain('girme');
  });

  it('3437: alternatifle ikame edilen bileşende "Alternatif: <kod> (istenen <kod>)" notu çıkar; ikamesiz bileşende not yok', async () => {
    const ikameli = { ...SARF, malzemeId: 602, malzemeAd: 'Deneme alternatif çubuk', ikame: { kod: 'ORN-HM-002-A1', istenenKod: 'ORN-HM-002' } };
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, {
      ...yollar, 'GET /stok/uretim-emirleri/3/tamamlama': () => json(200, tamamlama('3', [{ ...SARF, ikame: null }, ikameli])),
    });
    ac(ev, '/ev/3');
    expect(await screen.findByText(notu('Alternatif: ORN-HM-002-A1 (istenen ORN-HM-002)'))).toBeTruthy();
    expect(document.querySelectorAll('.tc-emir-ikame')).toHaveLength(1);
  });

  it('4143: alternatif kartla kabul edilen ikamede kartın adı ve özeti ayrı satırda; kartsız ikamede kart satırı yok', async () => {
    const kartli = { ...SARF, malzemeId: 602, malzemeAd: 'Deneme alternatif çubuk',
      ikame: { kod: 'ORN-HM-002-A1', istenenKod: 'ORN-HM-002', kart: 'ORN Alüminyum mil · 6082 · Ø 50–55 (−0/+5)' } };
    const kartsiz = { ...SARF, malzemeId: 603, malzemeAd: 'Deneme ikinci çubuk', ikame: { kod: 'ORN-HM-003-A1', istenenKod: 'ORN-HM-003', kart: null } };
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, {
      ...yollar, 'GET /stok/uretim-emirleri/3/tamamlama': () => json(200, tamamlama('3', [kartli, kartsiz])),
    });
    ac(ev, '/ev/3');
    expect(await screen.findByText('Kart: ORN Alüminyum mil · 6082 · Ø 50–55 (−0/+5)')).toBeTruthy();
    expect(document.querySelectorAll('.tc-emir-ikame')).toHaveLength(2);
    expect(document.querySelectorAll('.tc-emir-ikame-kart')).toHaveLength(1);
  });

  it('yetkisiz kullanıcıda düğme yok ve stok ucu çağrılmaz; yalnız giriş yetkisi yetmez', async () => {
    for (const islemler of [OKUYUCU.islemler, [...OKUYUCU.islemler, 'stok.giris' as const]]) {
      const istekler = sunucuKur({ ...OKUYUCU, islemler: [...islemler] }, yollar);
      ac(ekran, '/uretim-emirleri/3');
      expect(await screen.findByText('EM-3')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Stoka tamamla' })).toBeNull();
      // Refakat kartları (Soru 586) ve reçete ilerlemesi (1944) stok okumasıdır; bu iki okuma dışında stok ucu çağrılmaz, komut hiç gitmez.
      const okumalar = ['/stok/uretim-emirleri/3/refakat-partileri', '/stok/uretim-emirleri/3/tamamlama'];
      expect(istekler.some((i) => i.yol.startsWith('/stok/') && !(i.yontem === 'GET' && okumalar.includes(i.yol)))).toBe(false);
      cleanup();
    }
  });

  it('bitmemiş emirde yetkili kullanıcıya da düğme çıkmaz', async () => {
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, {
      ...yollar, 'GET /uretim-emirleri/3': () => json(200, { emir: { ...BITMIS, durum: 'planli', bitis: null, saglamAdet: null }, kayitlar: [] } satisfies EmirAyrintiCevabi),
    });
    ac(ekran, '/uretim-emirleri/3');
    expect(await screen.findByText('EM-3')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Stoka tamamla' })).toBeNull();
  });

  it('ürün kartı olmayan (eski) bitmiş emirde bölüm çizilmez ve stok ucu sorulmaz', async () => {
    const istekler = sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'stok.giris', 'stok.cikis'] }, {
      ...yollar, 'GET /uretim-emirleri/3': () => json(200, { emir: { ...BITMIS, malzemeNo: null }, kayitlar: [] } satisfies EmirAyrintiCevabi),
    });
    ac(ekran, '/uretim-emirleri/3');
    expect(await screen.findByText('EM-3')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Stok ve tamamlama' })).toBeNull();
    expect(istekler.some((i) => i.yol.startsWith('/stok/'))).toBe(false);
  });

  it('#444: kalan çıktı ya da kalan sarf varsa komut gider; ikisi de yoksa ya da yalnız hizmet kalmışsa gitmez', () => {
    expect(tamamlamaKomutu(tamamlama('3'))).toEqual({ tur: 'gonder', girecek: '3' });
    expect(tamamlamaKomutu(tamamlama('0.1', []))).toEqual({ tur: 'gonder', girecek: '0.1' });
    expect(tamamlamaKomutu(tamamlama('0'))).toEqual({ tur: 'gonder', girecek: '0' });
    expect(tamamlamaKomutu(tamamlama('0', []))).toEqual({ tur: 'yapilacak-yok' });
    expect(tamamlamaKomutu(tamamlama('0', [{ ...SARF, hizmet: true }]))).toEqual({ tur: 'yapilacak-yok' });
  });
});
