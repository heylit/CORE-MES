import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import type { RefakatIziCevabi, RefakatPartisi, RefakatPartisiKartiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import { cihazYazicisiKaydet } from '../etiket-merkezi/disari.ts';
import { kendiligindenBasilanlariSifirla } from './kart-bildirimi.tsx';
import { RefakatAcPenceresi, RefakatKartPenceresi } from './RefakatKarti.tsx';
import { DEPOCU, json, sunucuKur } from './test-ortak.tsx';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); kendiligindenBasilanlariSifirla(); });

const KART: RefakatPartisi = {
  id: 12, qr: 'RP:12', etiket: 'UE-000001-P1', uretimEmriId: 1, emirNo: 'UE-000001', sira: 1, malzemeId: 901, malzemeKod: 'HM-1', malzemeAd: 'Deneme sac', birim: 'kg',
  partiId: 40, lotNo: 'LT-000040', tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, verilen: '10', adet: null, durum: 'acik', surum: 1, kayitZamani: '2026-10-22T10:00:00+03:00', lotaBaglanmaZamani: null,
  ust: null, birlestigi: null, birlesmeZamani: null,
};
const KOL: RefakatPartisi = { ...KART, id: 13, qr: 'RP:13', etiket: 'UE-000001/1-P1', uretimEmriId: 2, emirNo: 'UE-000001/1', verilen: '0', ust: { id: 12, etiket: 'UE-000001-P1' } };
const BAS = { emirId: 1, qr: 'UE:1', emirNo: 'UE-000001', urun: { kod: 'P-1', ad: 'Deneme parça' }, revizyon: null, adet: 10, teslim: null, parti: { ustEmirNo: null, bolunmeSira: null }, adimlar: [] };
const kartCevabi = (r: RefakatPartisi): RefakatPartisiKartiCevabi => ({ refakat: r, kart: { ...BAS, emirId: r.uretimEmriId, emirNo: r.emirNo ?? '' } });
const IZ: RefakatIziCevabi = {
  refakat: KART, ustler: [], altlar: [KOL], birlesenler: [], ayniLot: [KOL],
  ciktilar: [{ partiId: 70, lotNo: 'UP-000070', refakatPartisiId: 12, malzemeId: 801, malzemeKod: 'YM-1', malzemeAd: 'Deneme parça', birim: 'adet', eldeki: '4' }],
  sevkler: [],
};
const EMIR = (id: number, emirNo: string) => ({ id, emirNo, parcaNo: 'P-1', parcaAd: 'Deneme parça', adet: 4, durum: 'planli' });

function goster(id: number) {
  const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
      <RefakatKartPenceresi id={id} kapat={() => undefined} />
    </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
  );
}

describe('Refakat kartı: alt parti ve iz (kart #126)', () => {
  it('iz alt kartları ve üretilen partiyi gösterir; alt parti kartı yalnız bu emrin kolundan açılır, açılınca pencere yeni kartı gösterir', async () => {
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/refakat-partileri/12/kart': () => json(200, kartCevabi(KART)),
      'GET /stok/refakat-partileri/12/iz': () => json(200, IZ),
      'GET /stok/refakat-partileri/13/kart': () => json(200, kartCevabi(KOL)),
      'GET /stok/refakat-partileri/13/iz': () => json(200, { ...IZ, refakat: KOL, ustler: [KART], altlar: [], ayniLot: [KART], ciktilar: [] }),
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR(2, 'UE-000001/1'), EMIR(3, 'UE-000003'), EMIR(4, 'UE-000001/1/1')] }),
      'POST /stok/refakat-partileri/12/kol-ac': () => json(200, { refakat: KOL }),
    });
    goster(12);
    const iz = await screen.findByRole('region', { name: 'Kartın izi' });
    expect(await within(iz).findByText(/UP-000070/)).toBeTruthy();
    expect(within(iz).getAllByRole('button', { name: 'UE-000001/1-P1' })).toHaveLength(2);
    const alt = screen.getByRole('region', { name: 'Alt parti kartı' });
    const secim = within(alt).getByRole('combobox', { name: /Üretim emri/ });
    await waitFor(() => expect(within(secim).queryAllByRole('option').map((o) => o.textContent)).toEqual(['Seçin', expect.stringContaining('UE-000001/1 ')]));
    fireEvent.change(secim, { target: { value: '2' } });
    fireEvent.click(within(alt).getByRole('button', { name: 'Alt parti kartı aç' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ uretimEmriId: 2 }));
    expect(await screen.findByText('Üst kart UE-000001-P1')).toBeTruthy();
  });

  it('birleşmiş kart birleştiği kartı söyler; alt parti kartı açılmaz', async () => {
    const birlesmis = { ...KOL, birlestigi: { id: 12, etiket: 'UE-000001-P1' }, birlesmeZamani: '2026-10-22T12:00:00+03:00' };
    sunucuKur(DEPOCU, {
      'GET /stok/refakat-partileri/13/kart': () => json(200, kartCevabi(birlesmis)),
      'GET /stok/refakat-partileri/13/iz': () => json(200, { ...IZ, refakat: birlesmis, ustler: [KART], altlar: [], ayniLot: [], ciktilar: [] }),
    });
    goster(13);
    expect(await screen.findByText(/UE-000001-P1 kartına birleşti/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Alt parti kartı' })).toBeNull();
  });
});

describe('Refakat kartı: istisna kartı (kart #154)', () => {
  it('lotsuz kart lot bekliyor der; depocu lotu okutup bağlar, yetmeyen kalanı söyler; alt parti kartı ve Etiket Merkezi yok', async () => {
    const lotsuz: RefakatPartisi = { ...KART, partiId: null, lotNo: null, verilen: '0', surum: 3 };
    const istekler = sunucuKur(DEPOCU, {
      'GET /stok/refakat-partileri/12/kart': () => json(200, kartCevabi(lotsuz)),
      'GET /stok/refakat-partileri/12/iz': () => json(200, { ...IZ, refakat: lotsuz, altlar: [], ayniLot: [], ciktilar: [] }),
      'POST /stok/refakat-partileri/12/lota-bagla': () => json(200, { refakat: lotsuz, baglanan: '2', bekleyen: '4' }),
    });
    goster(12);
    expect(await screen.findByText(/Lot bekliyor \(istisna kartı\)/)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Alt parti kartı' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Etiket Merkezi/ })).toBeNull();
    const bolum = screen.getByRole('region', { name: 'Lota bağla' });
    fireEvent.change(within(bolum).getByLabelText('Lot etiketi ya da refakat kartı'), { target: { value: ' LOT:LT-000041 ' } });
    fireEvent.click(within(bolum).getByRole('button', { name: 'Lota bağla' }));
    await waitFor(() => expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ kod: 'LOT:LT-000041', surum: 3 }));
    expect(await within(bolum).findByRole('status')).toHaveProperty('textContent', expect.stringMatching(/bağlandı; lotta yetmeyen .*4.* bekliyor/));
  });

  it('lotlu kartta lota bağlama yok; bağlanmış istisna kartı bağlanma zamanını söyler', async () => {
    const bagli: RefakatPartisi = { ...KART, lotaBaglanmaZamani: '2026-10-23T09:00:00+03:00' };
    sunucuKur(DEPOCU, {
      'GET /stok/refakat-partileri/12/kart': () => json(200, kartCevabi(bagli)),
      'GET /stok/refakat-partileri/12/iz': () => json(200, { ...IZ, refakat: bagli }),
    });
    goster(12);
    expect(await screen.findByText(/İstisna kartıydı; .* lota bağlandı\./)).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Lota bağla' })).toBeNull();
  });
});

// 4348 A3: Okut'ta lotla "Refakat kartına geç" yeni kartı bu cihazın varsayılan yazıcısına basar; uç var olan kartı döndürürse basılmaz.
describe('Okut\'tan açılan kart basılır (4348 A3)', () => {
  const BASAN: Kullanici = { ...DEPOCU, islemler: [...DEPOCU.islemler, 'etiket-merkezi.bas'] };
  const BAS_YOLU = '/etiket-merkezi/sablonlar/refakat-100x150/bas';
  function karttanAc(yollar: Parameters<typeof sunucuKur>[1]) {
    cihazYazicisiKaydet('refakat', { yaziciId: 3, yaziciAd: 'Depo yazıcısı', sablonAnahtar: 'refakat-100x150', sablonAd: 'Refakat kartı 100x150' });
    const istekler = sunucuKur(BASAN, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR(1, 'UE-000001')] }),
      'GET /stok/refakat-partileri/12/kart': () => json(200, kartCevabi(KART)),
      'GET /stok/refakat-partileri/12/iz': () => json(200, { ...IZ, altlar: [], ayniLot: [], ciktilar: [] }),
      'POST /stok/refakat-partileri/ac': () => json(200, { refakat: KART }),
      [`POST ${BAS_YOLU}`]: () => json(200, { baskiId: 1, sonuc: 'gonderildi', ileti: null }),
      ...yollar,
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
        <RefakatAcPenceresi kaynak={{ lotKodu: 'LOT:LT-000040' }} ad="Deneme sac · LT-000040" kapat={() => undefined} />
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    return istekler;
  }
  const ac = async () => {
    const pencere = await screen.findByRole('dialog', { name: 'Refakat kartına geç' });
    await within(pencere).findByRole('option', { name: /UE-000001/ });
    fireEvent.change(within(pencere).getByRole('combobox', { name: /Üretim emri/ }), { target: { value: '1' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kartı aç' }));
  };

  it('emirde lotun kartı yoksa açılan kart iki kopya basılır', async () => {
    const istekler = karttanAc({ 'GET /stok/uretim-emirleri/1/refakat-partileri': () => json(200, { partiler: [] }) });
    await ac();
    await waitFor(() => expect(istekler.filter((i) => i.yol === BAS_YOLU).map((i) => i.govde)).toEqual([{ yaziciId: 3, adet: 2, kayit: { tur: 'refakat-partisi', idler: [12] } }]));
  });

  it('emirde lotun kartı zaten açıksa (uç onu döndürür) basılmaz', async () => {
    const istekler = karttanAc({ 'GET /stok/uretim-emirleri/1/refakat-partileri': () => json(200, { partiler: [KART] }) });
    await ac();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/refakat-partileri/ac')).toBe(true));
    await new Promise((r) => setTimeout(r, 100));
    expect(istekler.filter((i) => i.yol === BAS_YOLU)).toHaveLength(0);
  });

  it('açık kart listesi okunamazsa kart açılır ama basılmaz (yeni mi bilinmez; Basılacaklar\'da bekler)', async () => {
    const istekler = karttanAc({});
    await ac();
    await waitFor(() => expect(istekler.some((i) => i.yol === '/stok/refakat-partileri/ac')).toBe(true));
    await new Promise((r) => setTimeout(r, 100));
    expect(istekler.filter((i) => i.yol === BAS_YOLU)).toHaveLength(0);
  });
});

// 4348 A1: lot emrin reçetesinde yoksa uç 409 receteDisi döner; uyarı yalnız pencerede çıkar (üst bildirim yok), ana düğme "Yine de aç"
// olur ve onayla yinelenir; emir değişince uyarı silinir.
describe('Reçete dışı lot uyarısı (4348 A1)', () => {
  const RECETE_DISI = { kod: 'CAKISMA', mesaj: 'Deneme sac emir UE-000001 reçetesinde yok. Yanlış lot olabilir.', ayrinti: { receteDisi: true } };
  function pencere(ac: () => Response) {
    const istekler = sunucuKur(DEPOCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR(1, 'UE-000001'), EMIR(2, 'UE-000002')] }),
      'GET /stok/uretim-emirleri/1/refakat-partileri': () => json(200, { partiler: [] }),
      'GET /stok/refakat-partileri/12/kart': () => json(200, kartCevabi(KART)),
      'GET /stok/refakat-partileri/12/iz': () => json(200, { ...IZ, altlar: [], ayniLot: [], ciktilar: [] }),
      'POST /stok/refakat-partileri/ac': ac,
    });
    const istemci = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={istemci}><BildirimSaglayici><MemoryRouter>
        <RefakatAcPenceresi kaynak={{ lotKodu: 'LOT:LT-000040' }} ad="Deneme sac · LT-000040" kapat={() => undefined} />
      </MemoryRouter></BildirimSaglayici></QueryClientProvider>,
    );
    return istekler;
  }
  const emirSec = async (deger: string) => {
    const p = await screen.findByRole('dialog', { name: 'Refakat kartına geç' });
    await within(p).findByRole('option', { name: /UE-000001/ });
    fireEvent.change(within(p).getByRole('combobox', { name: /Üretim emri/ }), { target: { value: deger } });
    return p;
  };
  const acPostlari = (istekler: { yol: string; govde: unknown }[]) => istekler.filter((i) => i.yol === '/stok/refakat-partileri/ac').map((i) => i.govde);

  it('uyarı pencerede çıkar, üst bildirim çıkmaz; "Yine de aç" onayla yineler ve kart açılır', async () => {
    let deneme = 0;
    const istekler = pencere(() => { deneme += 1; return deneme === 1 ? json(409, RECETE_DISI) : json(200, { refakat: KART }); });
    const p = await emirSec('1');
    fireEvent.click(within(p).getByRole('button', { name: 'Kartı aç' }));
    expect((await within(p).findByRole('alert')).textContent).toBe(RECETE_DISI.mesaj);
    expect(screen.getAllByText(RECETE_DISI.mesaj)).toHaveLength(1);
    fireEvent.click(within(p).getByRole('button', { name: 'Yine de aç' }));
    await waitFor(() => expect(acPostlari(istekler)).toEqual([
      { uretimEmriId: 1, lotKodu: 'LOT:LT-000040' }, { uretimEmriId: 1, lotKodu: 'LOT:LT-000040', receteDisiOnay: true }]));
  });

  it('emir değişince uyarı silinir, düğme "Kartı aç" olur ve onay gönderilmez', async () => {
    const istekler = pencere(() => json(409, RECETE_DISI));
    const p = await emirSec('1');
    fireEvent.click(within(p).getByRole('button', { name: 'Kartı aç' }));
    await within(p).findByRole('button', { name: 'Yine de aç' });
    await emirSec('2');
    expect(within(p).queryByRole('alert')).toBeNull();
    fireEvent.click(within(p).getByRole('button', { name: 'Kartı aç' }));
    await waitFor(() => expect(acPostlari(istekler)).toHaveLength(2));
    expect(acPostlari(istekler)[1]).toEqual({ uretimEmriId: 2, lotKodu: 'LOT:LT-000040' });
  });

  it('lota bağlamada uyarı döner: bağlama yapılmıştır, uyarı ve iz söylenir', async () => {
    const lotsuz: RefakatPartisi = { ...KART, partiId: null, lotNo: null, verilen: '0', surum: 3 };
    sunucuKur(DEPOCU, {
      'GET /stok/refakat-partileri/12/kart': () => json(200, kartCevabi(lotsuz)),
      'GET /stok/refakat-partileri/12/iz': () => json(200, { ...IZ, refakat: lotsuz, altlar: [], ayniLot: [], ciktilar: [] }),
      'POST /stok/refakat-partileri/12/lota-bagla': () => json(200, { refakat: lotsuz, baglanan: '0', bekleyen: '0', uyari: RECETE_DISI.mesaj }),
    });
    goster(12);
    const bolum = await screen.findByRole('region', { name: 'Lota bağla' });
    fireEvent.change(within(bolum).getByLabelText('Lot etiketi ya da refakat kartı'), { target: { value: 'LOT:LT-000041' } });
    fireEvent.click(within(bolum).getByRole('button', { name: 'Lota bağla' }));
    // Kart sayfası bağlanınca bölümü kapatır; uyarı bildirimde kalır.
    const ileti = await screen.findByText(`${RECETE_DISI.mesaj} Lota bağlandı; iz kaydedildi.`);
    expect(ileti.closest('.tc-bildirim')?.className).toContain('tc-bildirim-uyari');
    expect(screen.queryByText('Lota bağlandı.')).toBeNull();
  });
});
