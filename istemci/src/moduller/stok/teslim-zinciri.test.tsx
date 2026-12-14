import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { OkutCozCevabi, RefakatPartisi, Teslim, TeslimKutusuCevabi, TeslimZinciriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { OkutmaSonucu } from './OkutmaSonucu.tsx';
import { durumMetni, farkMetni } from './TeslimZinciri.tsx';
import { json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

// 4404 D6: eski refakat kartı (RP) okutulunca Malzeme akışı bloğu kartın teslim zincirini gösterir: her teslim etiketi bir satır, gönderim
// sırasıyla; durum, fark ve iki kartta ortak satır. Yolda size gelen teslim varken üst eylem bugünkü gibi Teslim al kalır.
const OPERATOR: Kullanici = { id: 9, ad: 'Deneme Operatör', islemler: ['stok.istek', 'terminal.uret'] };
const KART: RefakatPartisi = {
  id: 12, qr: 'RP:12', etiket: 'UE-000001-P1', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme mil', birim: 'adet',
  partiId: 40, lotNo: 'LT-000040', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '10', adet: null, durum: 'acik', surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
  ust: null, birlestigi: null, birlesmeZamani: null,
};
const ucu = (konumId: number, kod: string, ad: string, istasyonId: number | null) => ({ konumId, kod, ad, istasyonId });
const DEPO = ucu(21, 'ZMN-1', 'Depo zemini', null);
const T1 = ucu(31, 'IST-T1', 'Torna 1', 3);
const F2 = ucu(41, 'IST-F2', 'Freze 2', 4);
const teslim = (x: Partial<Teslim>): Teslim => ({
  id: 501, no: 'TS-000501', malzemeId: 901, malzemeAd: 'Deneme mil', miktar: '10', partiId: 40, statuId: null, kaliteDurumu: 'serbest', kaynak: DEPO, hedef: T1,
  uretimEmriId: 1, istekId: null, aciklama: null, durum: 'teslim', alinan: '10', redNedeni: null, gonderenAd: 'Deneme Depocu', kapatanAd: 'Deneme Operatör', aliciAd: 'Deneme Operatör',
  gonderim: '2026-10-22T10:00:00+03:00', kapanis: '2026-10-22T10:05:00+03:00', surum: 2, ...x,
});
const ZINCIR: TeslimZinciriCevabi = {
  teslimler: [
    teslim({}),
    teslim({ id: 502, no: 'TS-000502', kaynak: T1, hedef: F2, miktar: '10', alinan: '12', gonderenAd: 'Deneme Operatör', aliciAd: 'Deneme Frezeci', partiId: 77 }),
    teslim({ id: 503, no: 'TS-000503', kaynak: T1, hedef: F2, miktar: '5', alinan: '4' }),
    teslim({ id: 504, no: 'TS-000504', kaynak: F2, hedef: DEPO, durum: 'red', alinan: null, redNedeni: 'Deneme red', kapanis: '2026-10-22T11:00:00+03:00' }),
    teslim({ id: 505, no: 'TS-000505', kaynak: F2, hedef: DEPO, durum: 'yolda', alinan: null, aliciAd: null, kapatanAd: null, kapanis: null }),
  ],
  ortakIdler: [502], sinirda: false,
};
const kutu = (buradakiIstasyonId: number): TeslimKutusuCevabi => ({
  gelenler: [], gonderdiklerim: [], isteklerim: [], istasyonlar: [{ id: buradakiIstasyonId, kod: 'X', ad: 'Freze 2' }], hedefIstasyonlar: [],
  depoKonumlari: [], araAlanlar: [], buradakiIstasyonId, harita: null, zemin: null,
});
const cevap = (x: Partial<Extract<OkutCozCevabi, { tur: 'malzeme' }>> = {}): OkutCozCevabi => ({
  tur: 'malzeme', malzeme: { id: 901, kod: 'HM-1', ad: 'Deneme mil', birim: 'adet' }, parti: { id: 40, etiket: 'LT-000040', uretimEmriId: null },
  yerler: [], refakat: KART, kartSatirlari: [], anaEylem: 'teslim-et', ...x,
});
function ciz(c: OkutCozCevabi) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
      <OkutmaSonucu okunan={{ kod: 'RP:12', cevap: c }} sec={() => undefined} kapat={() => undefined} salt={false} />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}
const satirlar = async () => within(await screen.findByRole('list', { name: 'Teslim zinciri' })).getAllByRole('listitem').map((l) => l.textContent ?? '');

describe('4404 D6 teslim zinciri', () => {
  it('fark ve durum metinleri: eşitse fark yok, fazla +N, eksik −N; red nedeniyle; yolda; iptal', () => {
    expect(farkMetni({ miktar: '10', alinan: '10' })).toBeNull();
    expect(farkMetni({ miktar: '10', alinan: '12' })).toBe('fark +2');
    expect(farkMetni({ miktar: '5', alinan: '4' })).toBe('fark −1');
    expect(farkMetni({ miktar: '0.3', alinan: '0.1' })).toBe('fark −0,2');
    expect(farkMetni({ miktar: '5', alinan: null })).toBeNull();
    expect(durumMetni({ durum: 'teslim', miktar: '10', alinan: '10', redNedeni: null })).toBe('Alındı');
    expect(durumMetni({ durum: 'red', miktar: '10', alinan: null, redNedeni: 'Deneme red' })).toBe('Reddedildi: Deneme red');
    expect(durumMetni({ durum: 'yolda', miktar: '10', alinan: null, redNedeni: null })).toBe('Yolda');
    expect(durumMetni({ durum: 'iptal', miktar: '10', alinan: null, redNedeni: null })).toBe('İptal edildi');
  });

  it('eski RP okutulunca blokta zincir sırayla; fark, red, yolda ve ortak satır görünür', async () => {
    sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu': () => json(200, kutu(4)),
      'GET /stok/refakat-partileri/12/akis': () => json(200, ZINCIR),
    });
    ciz(cevap());
    const l = await satirlar();
    expect(l.map((x) => x.split(' · ')[0])).toEqual(['TS-000501', 'TS-000502', 'TS-000503', 'TS-000504', 'TS-000505']);
    expect(l[0]).toMatch(/Depo zemini → Torna 1/);
    expect(l[0]).toMatch(/Alındı · Deneme Depocu → Deneme Operatör/);
    expect(l[1]).toMatch(/Alındı 12 · fark \+2/);
    expect(l[1]).toMatch(/iki kartta ortak/);
    expect(l[2]).toMatch(/Alındı 4 · fark −1/);
    expect(l[2]).not.toMatch(/ortak/);
    expect(l[3]).toMatch(/Reddedildi: Deneme red/);
    expect(l[4]).toMatch(/Yolda · Deneme Depocu ·/);
  });

  it('yolda size gelen teslim varken üst eylem Teslim al kalır; zincir boşsa Henüz teslim yok; sınırda notu', async () => {
    const gelen = teslim({ id: 505, no: 'TS-000505', kaynak: T1, hedef: F2, durum: 'yolda', alinan: null, aliciAd: null, kapatanAd: null, kapanis: null });
    sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu': () => json(200, kutu(4)),
      'GET /stok/refakat-partileri/12/akis': () => json(200, { teslimler: [], ortakIdler: [], sinirda: false }),
    });
    ciz(cevap({ gelenler: [gelen], anaEylem: 'teslim-al' }));
    const blok = await screen.findByRole('region', { name: 'Malzeme akışı' });
    expect(await within(blok).findByText('Henüz teslim yok.')).toBeTruthy();
    expect((await screen.findAllByRole('button', { name: /Al ve işi aç|Teslim al/ })).length).toBeGreaterThan(0);
    cleanup();
    sunucuKur(OPERATOR, {
      'GET /stok/teslim-kutusu': () => json(200, kutu(4)),
      'GET /stok/refakat-partileri/12/akis': () => json(200, { ...ZINCIR, sinirda: true }),
    });
    ciz(cevap());
    expect(await screen.findByText('İlk 5 teslim gösteriliyor.')).toBeTruthy();
  });

  // 4494 D2: kart emrin tek lotuyla açıldı; lotu ayrılmadan giden teslim kartın lotunu almaz, satırı "lotsuz" yazar. Lotsuz kartta yazılmaz.
  it('4494 D2: lotlu kartta lotsuz teslim satırı lotsuz yazar; lot bekleyen kartta yazmaz', async () => {
    const zincir: TeslimZinciriCevabi = { teslimler: [teslim({}), teslim({ id: 506, no: 'TS-000506', miktar: '1', alinan: '1', partiId: null })], ortakIdler: [], sinirda: false };
    sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu': () => json(200, kutu(4)), 'GET /stok/refakat-partileri/12/akis': () => json(200, zincir) });
    ciz(cevap());
    const l = await satirlar();
    expect(l[0]).not.toMatch(/lotsuz/);
    expect(l[1]).toMatch(/ · lotsuz/);
    cleanup();
    sunucuKur(OPERATOR, { 'GET /stok/teslim-kutusu': () => json(200, kutu(4)), 'GET /stok/refakat-partileri/12/akis': () => json(200, zincir) });
    ciz(cevap({ refakat: { ...KART, partiId: null, lotNo: null }, parti: null }));
    expect((await satirlar()).some((x) => /lotsuz/.test(x))).toBe(false);
  });
});
