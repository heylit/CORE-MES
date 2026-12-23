import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { UretimGirisiCevabi, UretimGirisiEmri, UretimGirisiKayitlariCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { OKUYUCU, acEkran, json, sunucuKur } from '../test-ortak.tsx';
import { UretimGirisi } from './UretimGirisi.tsx';

// 4770 D1: Üretim girişi tablosu. Veriler uydurmadır (ORN-).
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const op = (x: Partial<UretimGirisiOperasyonu> & { opNo: number }): UretimGirisiOperasyonu => ({
  isEmriId: x.opNo, ad: `ORN adım ${String(x.opNo)}`, yer: 'ORN Freze', makine: 'ORN Tezgâh', fason: false, smartes: false, kilit: null, durum: 'calisiyor',
  gelen: 100, giden: null, saglam: null, hurda: null, ayrilan: null, kalan: 100, sorun: null, denetlenmedi: null, ...x,
});
const emir = (x: Partial<UretimGirisiEmri> & { emirId: number }): UretimGirisiEmri => ({
  emirNo: `ORN-UE-${String(x.emirId)}`, parca: 'ORN Flanş', adet: 100, smartes: false, kapanista: false, biten: null, sorunSayisi: 0, operasyonlar: [], ...x,
});
const SORUNLU = emir({
  emirId: 1, sorunSayisi: 1, biten: 50, operasyonlar: [
    op({ opNo: 10, saglam: 10, hurda: 1, ayrilan: 2, kalan: 87, sorun: { tur: 'eksik-girilmis', metin: 'OP 20 için buradan 50 sağlam çıkmış olmalı, burada 10 sağlam; 40 adet eksik', ayrinti: null, bilgi: false } }),
    op({ opNo: 20, fason: true, yer: 'ORN Fasoncu', makine: null, gelen: 10, giden: 50, saglam: 30, hurda: 0, kalan: -40 }),
    op({ opNo: 30, gelen: null, kalan: null, denetlenmedi: 'öncekini beklemeyen operasyon', smartes: true }),
  ],
});
const cevap = (satirlar: UretimGirisiEmri[], ek: Partial<UretimGirisiCevabi> = {}): UretimGirisiCevabi => ({
  satirlar, toplam: satirlar.length, sayfa: 1, sayfaBoyu: 50, sayilar: { sorunlu: 1, kalan: 4, fason: 2, smartes: 3, hepsi: 9 }, sorun: 1, denetlenmeyen: 0, ...ek,
} as UretimGirisiCevabi);
const UC = 'GET /stok/uretim-girisi-tablosu';
const satir = async (metin: string) => (await screen.findByText(metin)).closest('tr')!;
const hucre = (tr: Element, ad: string) => tr.querySelector(`td[data-sutun="${ad}"]`)?.textContent ?? '';

describe('4770 Üretim girişi ekranı', () => {
  it('Sorunlu ile açılır; ilk emrin operasyonları, sayıları ve sorunu yazar; değeri olmayan hücre çizgidir', async () => {
    const istekler = sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([SORUNLU])) });
    acEkran(<UretimGirisi ara="" />);
    const ana = await satir('ORN-UE-1');
    expect(istekler.find((i) => i.yol.startsWith('/stok/uretim-girisi-tablosu'))!.yol).toContain('suzgec=sorunlu');
    expect([hucre(ana, 'durum'), hucre(ana, 'saglam')]).toEqual(['1 sorun', '50 / 100biten']);
    const op10 = await satir('OP 10 ORN adım 10');
    expect(['gelen', 'giden', 'saglam', 'hurda', 'kalan'].map((k) => hucre(op10, k))).toEqual(['100', '—', '10', '12 ayrılan', '87']);
    expect(hucre(op10, 'sorun')).toMatch(/^Eksik girilmiş\. OP 20 için .* 40 adet eksik$/);
    const op20 = await satir('OP 20 ORN adım 20');
    expect(within(op20).getByText('Fasonda')).toBeTruthy();
    expect(within(op20).getByText('ORN Fasoncu')).toBeTruthy();
    expect(hucre(op20, 'kalan')).toContain('20 firmada');
    const op30 = await satir('OP 30 ORN adım 30');
    expect(['gelen', 'saglam', 'hurda', 'kalan'].map((k) => hucre(op30, k))).toEqual(['—', '—', '—', '—']);
    expect(hucre(op30, 'sorun')).toBe('Denetlenmedi: öncekini beklemeyen operasyon');
    expect(within(op30).getByText('ORN Freze · ORN Tezgâh · SmartES')).toBeTruthy();
  });

  it('süzgeç ve arama sunucuya gider, sayfayı başa alır; sayılar çiplerde', async () => {
    const istekler = sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([SORUNLU], { toplam: 120 })) });
    acEkran(<UretimGirisi ara="" />);
    await satir('ORN-UE-1');
    const cipler = within(screen.getByRole('group', { name: 'Göster' }));
    expect(cipler.getAllByRole('button').map((b) => b.textContent)).toEqual(['Sorunlu (1)', 'Kalanı var (4)', 'Fason (2)', 'SmartES (3)', 'Hepsi (9)']);
    const son = () => new URLSearchParams(istekler.filter((i) => i.yol.startsWith('/stok/uretim-girisi-tablosu')).at(-1)!.yol.split('?')[1]);
    fireEvent.click(screen.getByRole('button', { name: /[Ss]onraki/ }));
    await waitFor(() => { expect(son().get('sayfa')).toBe('2'); });
    fireEvent.click(cipler.getByRole('button', { name: /Fason/ }));
    await waitFor(() => { expect([son().get('suzgec'), son().get('sayfa')]).toEqual(['fason', '1']); });
    fireEvent.click(screen.getByRole('button', { name: /[Ss]onraki/ }));
    await waitFor(() => { expect(son().get('sayfa')).toBe('2'); });
    fireEvent.change(screen.getByRole('searchbox', { name: 'Üretim girişinde ara' }), { target: { value: ' freze ' } });
    await waitFor(() => { expect([son().get('ara'), son().get('sayfa')]).toEqual(['freze', '1']); });
  });

  it('üst aramayla gelen metin tabloya yazılır', async () => {
    const istekler = sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([])) });
    acEkran(<UretimGirisi ara="ORN-UE-7" />);
    expect(await screen.findByText('Aramaya uyan emir yok.')).toBeTruthy();
    expect(istekler.some((i) => i.yol.includes('ara=ORN-UE-7'))).toBe(true);
  });

  it('sorun yoksa söyler, denetlenemeyenin sayısını yanında yazar; bilgi satırı sorun sayılmaz', async () => {
    const yollar = { [UC]: () => json(200, cevap([], { sorun: 0, denetlenmeyen: 3 })) };
    sunucuKur(OKUYUCU, yollar);
    acEkran(<UretimGirisi ara="" />);
    expect(await screen.findByText('Eksik ya da çelişkili üretim yok; 3 operasyon denetlenemedi.')).toBeTruthy();
    cleanup();
    const bilgi = emir({ emirId: 2, operasyonlar: [op({ opNo: 10, durum: 'tamam', saglam: 80, kalan: 20, sorun: { tur: 'eksik-bitmis', metin: 'Hedefinden 20 adet eksik bitirilmiş', ayrinti: null, bilgi: true } })] });
    sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap([bilgi, emir({ emirId: 3 })])) });
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('ORN-UE-2'), 'durum')).toBe('Sorun yok');
    const bos = await satir('ORN-UE-3');
    expect([hucre(bos, 'durum'), hucre(bos, 'sorun')]).toEqual(['Denetlenmedi', 'Denetlenmedi: operasyon yok']);
  });

  it('hata: ileti ve Yeniden dene; tekrar denince tablo gelir', async () => {
    let bozuk = true;
    sunucuKur(OKUYUCU, { [UC]: () => (bozuk ? json(500, { kod: 'IC_HATA', mesaj: 'x' }) : json(200, cevap([SORUNLU]))) });
    acEkran(<UretimGirisi ara="" />);
    const dene = await screen.findByRole('button', { name: 'Yeniden dene' });
    bozuk = false;
    fireEvent.click(dene);
    expect(await satir('ORN-UE-1')).toBeTruthy();
  });

  it('T50, T58: SmartES sorunu yetkiliye bağlantıdır ve kayıt penceresini açmaz; yetkisizde düz yazı; nedenin tamamı ipucunda', async () => {
    const sorun = (tur: 'smartes-yazilamadi' | 'smartes-bekliyor' | 'smartes-gecmis') => ({ tur, metin: '30 adet · ORN neden', ayrinti: '30 adet · ORN neden. ORN yapılacak.', bilgi: false });
    const satirlar = [emir({ emirId: 5, sorunSayisi: 3, operasyonlar: [op({ opNo: 10, sorun: sorun('smartes-yazilamadi') }), op({ opNo: 20, sorun: sorun('smartes-bekliyor') }), op({ opNo: 30, sorun: sorun('smartes-gecmis') })] })];
    sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.smartes'] }, { [UC]: () => json(200, cevap(satirlar)) });
    acEkran(<UretimGirisi ara="" />);
    const b = await screen.findByRole('link', { name: 'SmartES’ten yazılamadı.' });
    expect(b.getAttribute('href')).toBe('/smartes/onay-bekleyenler?emir=5');
    expect(b.parentElement!.getAttribute('title')).toBe('30 adet · ORN neden. ORN yapılacak.');
    expect(screen.getAllByRole('link').map((x) => x.getAttribute('href'))).toEqual(['/smartes/onay-bekleyenler?emir=5', '/smartes/onay-bekleyenler']);
    fireEvent.keyDown(b, { key: 'Enter' });
    fireEvent.click(b);
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();
    sunucuKur(OKUYUCU, { [UC]: () => json(200, cevap(satirlar)) });
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('OP 10 ORN adım 10'), 'sorun')).toBe('SmartES’ten yazılamadı. 30 adet · ORN neden');
    expect(screen.queryAllByRole('link')).toEqual([]);
    cleanup();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)' || q === '(max-width: 1023px)', addEventListener: () => undefined, removeEventListener: () => undefined }));
    acEkran(<UretimGirisi ara="" />);
    expect(hucre(await satir('OP 10 ORN adım 10'), 'sorun'), 'telefonda nedenin tamamı').toBe('SmartES’ten yazılamadı. 30 adet · ORN neden. ORN yapılacak.');
  });

  it('operasyona basınca yalnız onun kayıtları açılır; kayıt yoksa söyler', async () => {
    const kayitlar: UretimGirisiKayitlariCevabi = { emirNo: 'ORN-UE-1', opNo: 10, ad: 'ORN adım 10', kayitlar: [
      { anahtar: 's2', tur: 'saglam', adet: -2, duzeltme: true, kaynak: 'elle', kisi: 'ORN Kişi', zaman: '2026-12-02T08:00:00.000Z' },
      { anahtar: 'h1', tur: 'hatali', adet: 1, duzeltme: false, kaynak: null, kisi: 'ORN Kişi', zaman: '2026-12-01T08:00:00.000Z' },
    ] };
    const istekler = sunucuKur(OKUYUCU, {
      [UC]: () => json(200, cevap([SORUNLU])), 'GET /stok/uretim-girisi-tablosu/10/kayitlar': () => json(200, kayitlar),
      'GET /stok/uretim-girisi-tablosu/20/kayitlar': () => json(200, { ...kayitlar, opNo: 20, kayitlar: [] }),
    });
    acEkran(<UretimGirisi ara="" />);
    fireEvent.click(await screen.findByText('OP 10 ORN adım 10'));
    const p = await screen.findByRole('dialog', { name: /ORN-UE-1 OP 10/ });
    expect(within(p).getAllByRole('listitem').map((x) => x.textContent)).toEqual(['-2Sağlam (düzeltme)02.12 11:00 · Elle · ORN Kişi', '1Hatalı ayrıldı01.12 11:00 · ORN Kişi']);
    fireEvent.click(within(p).getByText('Kapat'));
    fireEvent.click(screen.getByText('OP 20 ORN adım 20'));
    expect(await screen.findByText('Bu operasyonda henüz kayıt yok.')).toBeTruthy();
    expect(istekler.every((i) => i.yontem === 'GET')).toBe(true);
  });
});
