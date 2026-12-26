import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { ESKI_SURUM_NEDENI } from '#paylasilan/hata.ts';
import type { SorunAyrintisi, SorunSatiri, SorunlarCevabi } from '#paylasilan/sozlesme/sorun.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { csvSatirlari, sayfaVer } from '../../ortak/veri/csv-test-ortak.ts';
import type { IzlemeAdresi } from './kapanma-yorumu.ts';
import { SorunlarSekmesi } from './SorunlarSekmesi.tsx';

const SIMDI = Date.parse('2026-03-04T10:00:00+03:00');
const AN = new Date(SIMDI - 3_600_000).toISOString();
const json = (durum: number, govde: unknown) => new Response(JSON.stringify(govde), { status: durum });

const SATIR: SorunSatiri = {
  id: 7, tur: 'ekran', neden: 'beklenmeyen', baslik: 'Siparişler ekranında hata: beklenmeyen hata', sayfa: '/siparisler/:id', uc: null, durum: 'yeni', surumSorusu: false,
  kez: 1200, kisiSayisi: 51, ilkAn: AN, ilkSurum: null, sonAn: AN, sonSurum: '2026.03.04-1', gunler: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 9],
};
const AYRINTI: SorunAyrintisi = {
  ...SATIR, not: null, duzeltmeAn: null, duzeltmeCommit: null, izlenenGun: 0, yokEsik: null, eylemler: ['bak', 'duzeltildi', 'yok-say'], surum: 4,
  ornekler: [{ an: AN, kisiId: 12, surum: '2026.03.04-1', hataKodu: '1a2b3c4d', ileti: 'Error: ORN bilinmeyen', yigin: 'at Satir (a.js:1:1)' }],
};
let ayrinti: SorunAyrintisi;
let cevap: SorunlarCevabi;
let sayfaliCevap: ((yol: string) => SorunlarCevabi) | null;
let islemler: string[];
let yazma: (govde: unknown) => Response;
let istekler: { yol: string; govde: unknown }[];

beforeEach(() => {
  ayrinti = AYRINTI;
  cevap = { satirlar: [SATIR], toplam: 1, sayfa: 1, sayfaBoyu: 50, sayilar: { acik: 1, geri: 0, bekleyen: 2 }, son24Saat: 1, kaydedilemeyen: 0, dolu: false };
  sayfaliCevap = null;
  islemler = ['saglik.ayrinti-oku', 'guvenlik.yonet'];
  yazma = () => json(200, ayrinti);
  istekler = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string, secenek?: RequestInit) => {
    const yol = adres.replace('/api', '');
    const govde = typeof secenek?.body === 'string' ? JSON.parse(secenek.body) as unknown : null;
    istekler.push({ yol, govde });
    if (yol === '/oturum') return json(200, { kullanici: { id: 1, ad: 'Deneme Yönetici', islemler } });
    if (yol.startsWith('/saglik/sorunlar?')) return json(200, sayfaliCevap?.(yol) ?? cevap);
    if (yol === '/saglik/sorunlar/7') return json(200, ayrinti);
    if (yol.startsWith('/saglik/sorunlar/7/')) return yazma(govde);
    return json(404, { kod: 'BULUNAMADI', mesaj: 'Adres bulunamadı.' });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function Sekme({ ilk, git }: { ilk: IzlemeAdresi; git?: (a: IzlemeAdresi) => void }) {
  const [adres, adresYaz] = useState(ilk);
  return <SorunlarSekmesi adres={adres} degistir={(a) => { git?.(a); adresYaz(a); }} simdi={SIMDI} />;
}
function ac(kayit: number | null = null, git?: (a: IzlemeAdresi) => void) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={istemci}><BildirimSaglayici><Sekme ilk={{ sekme: 'sorunlar', kayit, suzgec: {} }} git={git} /></BildirimSaglayici></QueryClientProvider>);
}
const yazilan = () => istekler.filter((i) => i.yol.startsWith('/saglik/sorunlar/7/'));
const dugme = (kap: HTMLElement, ad: string) => within(kap).getByRole('button', { name: ad });

describe('Sorunlar listesi', () => {
  it('satır sayıyı, 50 üstü kişiyi ve bilinmeyen sürümü yazar; süzgeç sayılarıyla durur', async () => {
    ac();
    expect((await screen.findAllByText('Siparişler ekranında hata: beklenmeyen hata')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('1.200 kez').length).toBeGreaterThan(0);
    expect(screen.getAllByText('50+ kişi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Sürüm bilinmiyor').length).toBeGreaterThan(0);
    expect(screen.getByText('Düzelen, izlenen 2')).toBeTruthy();
    expect(screen.queryByText(/listeye yazılamadı/)).toBeNull();
  });

  it('süzgeç ve arama sunucuya gider', async () => {
    ac();
    fireEvent.click(await screen.findByText('Hepsi'));
    await waitFor(() => { expect(istekler.some((i) => i.yol.includes('suzgec=hepsi'))).toBe(true); });
    fireEvent.change(await screen.findByPlaceholderText('Ekran, uç ya da hata ara'), { target: { value: 'siparis' } });
    await waitFor(() => { expect(istekler.some((i) => i.yol.includes('suzgec=hepsi') && i.yol.includes('ara=siparis'))).toBe(true); });
  });

  it('boş liste ile dolu liste ve yazılamayan kayıt ayrı ayrı söylenir', async () => {
    cevap = { ...cevap, satirlar: [], toplam: 0, sayilar: { acik: 0, geri: 0, bekleyen: 0 }, kaydedilemeyen: 3, dolu: true };
    ac();
    expect(await screen.findByText('Açık sorun yok')).toBeTruthy();
    expect(screen.getByText('Sorun listesi dolu')).toBeTruthy();
    expect(screen.getByText('3 kez görülen hata listeye yazılamadı')).toBeTruthy();
  });
});

describe('Sorun ayrıntısı', () => {
  it('tanınmayan hatada özgün hata metni "Ne oldu"da görünür, neden uydurulmaz', async () => {
    ac(7);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    const neOldu = within(pencere).getByText('Ne oldu').nextElementSibling as HTMLElement;
    expect(neOldu.textContent).toContain('Nedeni tanınmadı');
    expect(neOldu.textContent).toContain('Error: ORN bilinmeyen');
  });

  it('guvenlik.yonet yoksa hiçbir yazma düğmesi çizilmez', async () => {
    islemler = ['saglik.ayrinti-oku'];
    ayrinti = { ...AYRINTI, durum: 'izleniyor', surumSorusu: true, eylemler: ['yeniden-ac', 'surum-evet', 'surum-hayir'] };
    ac(7);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    expect(within(pencere).getByText(/Düzeltme bu sürümde mi\?/)).toBeTruthy();
    for (const ad of ['Yeniden aç', 'Evet', 'Hayır', 'Not ekle']) expect(within(pencere).queryByRole('button', { name: ad })).toBeNull();
  });

  it('"Düzeltildi" kutusu odak alır, "Yok say" açılınca yerini ona bırakır; biçimsiz kod gönderilmez, boş kod null gider', async () => {
    ac(7);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    fireEvent.click(dugme(pencere, 'Düzeltildi'));
    const kod = within(pencere).getByLabelText('Düzeltmenin kodu (varsa)');
    expect(document.activeElement).toBe(kod);
    fireEvent.change(kod, { target: { value: 'düzelttim' } });
    fireEvent.click(dugme(pencere, 'Kaydet'));
    expect(within(pencere).getByText(/7 ile 40 arası/)).toBeTruthy();
    expect(yazilan()).toHaveLength(0);
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Yok say' })[0] as HTMLElement);
    expect(within(pencere).queryByLabelText('Düzeltmenin kodu (varsa)')).toBeNull();
    expect(document.activeElement).toBe(within(pencere).getByLabelText(/Neden yok sayılıyor/));
    fireEvent.click(dugme(pencere, 'Düzeltildi'));
    fireEvent.click(dugme(pencere, 'Kaydet'));
    await waitFor(() => { expect(yazilan()).toEqual([{ yol: '/saglik/sorunlar/7/durum', govde: { eylem: 'duzeltildi', commit: null, surum: 4 } }]); });
    await waitFor(() => { expect(within(pencere).queryByLabelText('Düzeltmenin kodu (varsa)')).toBeNull(); });
  });

  it('nedensiz yok sayılmaz', async () => {
    ac(7);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    fireEvent.click(dugme(pencere, 'Yok say'));
    fireEvent.click(within(pencere).getAllByRole('button', { name: 'Yok say' })[0] as HTMLElement);
    expect(within(pencere).getByText('Neden yok saydığınızı yazın.')).toBeTruthy();
    expect(yazilan()).toHaveLength(0);
  });

  it('yeni sürüm sorusuna Hayır denince cevap gider', async () => {
    ayrinti = { ...AYRINTI, durum: 'izleniyor', surumSorusu: true, eylemler: ['yeniden-ac', 'surum-evet', 'surum-hayir'] };
    ac(7);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    fireEvent.click(dugme(pencere, 'Hayır'));
    await waitFor(() => { expect(yazilan()[0]?.govde).toEqual({ eylem: 'surum-hayir', surum: 4 }); });
  });

  it('başkası önce değiştirdiyse söylenir ve güncel hâl yeniden okunur', async () => {
    yazma = () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: ESKI_SURUM_NEDENI } });
    ac(7);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    ayrinti = { ...AYRINTI, durum: 'bakiliyor', eylemler: ['duzeltildi', 'yok-say'], surum: 5 };
    fireEvent.click(dugme(pencere, 'Bakılıyor yap'));
    expect(await screen.findByText(/Sorun bu arada değişti/)).toBeTruthy();
    expect(await within(pencere).findByText('Bakılıyor')).toBeTruthy();
  });

  it('örnekteki hata kodu günlüğü o gün ve o kodla açar', async () => {
    const git = vi.fn();
    ac(7, git);
    const pencere = await screen.findByRole('dialog', { name: SATIR.baslik });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Günlükte aç', hidden: true }));
    expect(git).toHaveBeenCalledWith({ sekme: 'gunluk', kayit: null, suzgec: { gun: '2026-03-04', hata: '1a2b3c4d' } });
  });

  it('5237: CSV süzgece uyan bütün sorunları indirir', async () => {
    sayfaliCevap = (yol) => ({ ...cevap, ...sayfaVer(yol, 230, (i) => ({ ...SATIR, id: 1000 + i, baslik: `ORN sorun ${String(i)}` })) });
    ac();
    fireEvent.click(await screen.findByText('Hepsi'));
    await waitFor(() => { expect(istekler.some((i) => i.yol.includes('suzgec=hepsi'))).toBe(true); });
    await screen.findAllByText('ORN sorun 1');
    const satirlar = await csvSatirlari('sorunlar');
    expect(satirlar).toHaveLength(230);
    expect(satirlar.at(-1)).toContain('ORN sorun 230');
    expect(istekler.filter((i) => i.yol.includes('sayfaBoyu=200')).every((i) => i.yol.includes('suzgec=hepsi'))).toBe(true);
  });
});
