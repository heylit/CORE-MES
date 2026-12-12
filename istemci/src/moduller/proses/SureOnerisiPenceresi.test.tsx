import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SureDegeri, SureOnerileriCevabi, SureOnerisiSatiri } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { bosOp, type OpSatiri } from './on-rota-taslak.ts';
import { SureOnerisiPenceresi, talasliBirimToplami } from './SureOnerisiPenceresi.tsx';

// Biçim sunucunun cevabından (sure-onerisi.test.ts); örnek veri uydurmadır.
const TIPLER = [
  { id: 1, kod: 'TRN', ad: 'CNC torna', grup: 'TAL' as const },
  { id: 2, kod: 'FRZ', ad: 'CNC freze', grup: 'TAL' as const },
  { id: 3, kod: 'OLC', ad: 'Son kontrol', grup: 'KAL' as const },
  { id: 4, kod: 'BM', ad: 'Eloksal', grup: 'KAP' as const },
];
const opr = (k: string, opNo: number, tip: number, ek: Partial<OpSatiri> = {}): OpSatiri => ({
  ...bosOp(opNo), k, operasyonTipiId: String(tip), sinif: tip === 1 ? 'torna' : tip === 2 ? 'freze' : tip === 3 ? 'olcum' : 'dis', ...ek,
});
const deger = (dk: number, olcumAdedi = 5, ek: Partial<SureDegeri> = {}): SureDegeri => ({
  dk, olcumAdedi, azOlcum: olcumAdedi < 3,
  kaynaklar: [{ malzeme: { id: 11, kod: 'ORN-PRC-11', ad: null }, benzerlik: 0.91, opNo: 10, olcumDk: dk, olcumAdedi }], ...ek,
});
const satir = (sira: number, operasyonTipiId: number, ek: Partial<SureOnerisiSatiri> = {}): SureOnerisiSatiri => ({
  sira, operasyonTipiId, ayar: null, birim: null, neden: null, ...ek,
});
const cevap = (ek: Partial<SureOnerileriCevabi> = {}): SureOnerileriCevabi => ({ benzer: 'tamam', adaySayisi: 2, satirlar: [], tahmin: null, ...ek });

function kur(operasyonlar: OpSatiri[], c: SureOnerileriCevabi, salt = false) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres.replace('/api', '')); return new Response(JSON.stringify(c), { status: 200 }); }));
  const uygula = vi.fn();
  const kapat = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SureOnerisiPenceresi baslik="ORN-PRC-1001" malzemeNo={7} operasyonlar={operasyonlar} tipler={TIPLER} salt={salt} uygula={uygula} kapat={kapat} />
    </QueryClientProvider>,
  );
  return { istekler, uygula, kapat };
}
const kutu = (ad: string) => screen.getByRole('checkbox', { name: ad }) as HTMLInputElement;

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Süre önerisi penceresi (4407)', () => {
  it('iç operasyon tipleri form sırasıyla sorulur; dış ve tipsiz satır sorulmaz', async () => {
    const { istekler } = kur([opr('a', 10, 2), opr('b', 20, 4), opr('c', 30, 1), { ...bosOp(40), k: 'd' }, opr('e', 50, 2)], cevap());
    await screen.findByText(/Parça toplamı/);
    expect(istekler).toEqual(['/proses/sure-onerileri?malzemeNo=7&tip=2&tip=1&tip=2']);
    expect(screen.getByText('Dış operasyon: süre önerilmez')).toBeTruthy();
  });

  it('ön seçim: boş alan seçili, elle girilmiş seçili değil ve korunur; az ölçüm sunucunun işaretinden; uygula seçilenleri verir', async () => {
    const { uygula, kapat } = kur([opr('a', 10, 1, { ayarDk: '40' }), opr('b', 20, 2)], cevap({
      satirlar: [satir(0, 1, { ayar: deger(25), birim: deger(4.5) }), satir(1, 2, { birim: deger(3, 2) })],
    }));
    await screen.findByText('Parça toplamı');
    expect(kutu('OP 10 ayar 25 dk uygula').checked).toBe(false);
    expect(screen.getByText('elle girilmiş, korunur')).toBeTruthy();
    expect(kutu('OP 10 birim 4,5 dk uygula').checked).toBe(true);
    expect(kutu('OP 20 birim 3 dk uygula').checked).toBe(true);
    expect(screen.getAllByText('Az ölçüm')).toHaveLength(1);
    expect(screen.getAllByText('1 benzer parça · benzerlik %91 · 5 ölçüm')).toHaveLength(1);
    fireEvent.click(kutu('OP 10 ayar 25 dk uygula'));
    fireEvent.click(screen.getByRole('button', { name: '3 süreyi uygula' }));
    expect(uygula).toHaveBeenCalledWith([{ k: 'a', alan: 'ayar', dk: 25 }, { k: 'a', alan: 'birim', dk: 4.5 }, { k: 'b', alan: 'birim', dk: 3 }]);
    expect(kapat).toHaveBeenCalled();
  });

  it('nedenler ayrı yazılır; seçilecek öneri yoksa Uygula pasif; benzer yoksa nedeni', async () => {
    kur([opr('a', 10, 1), opr('b', 20, 2), opr('c', 30, 3)], cevap({
      benzer: 'model-yok', satirlar: [satir(0, 1, { neden: 'operasyon-yok' }), satir(1, 2, { neden: 'olcum-yok' }), satir(2, 3, { neden: 'yetki-yok' })],
    }));
    expect(await screen.findByText('Benzer parça bulunamadı: Kartta 3B model yok.')).toBeTruthy();
    expect(screen.getByText('Benzer parçalarda bu operasyon yok')).toBeTruthy();
    expect(screen.getByText('Ölçüm yok')).toBeTruthy();
    expect(screen.getByText('Rota görme yetkiniz yok')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Seçilenleri uygula' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('kontrol satırı (PRS-K3-4): uygulanacak seçimle talaşlı toplam; aralık dışında uyarı, tahmin yazılmaz; seçim kalkınca toplam eksik', async () => {
    kur([opr('a', 10, 1, { birimDk: '2' }), opr('b', 20, 2), opr('c', 30, 3, { birimDk: '9' })], cevap({
      satirlar: [satir(0, 1), satir(1, 2, { birim: deger(12) }), satir(2, 3)],
      tahmin: { altDk: 4, ortaDk: 6, ustDk: 9, kalibre: false, n: 0, hataYuzde: null },
    }));
    expect(await screen.findByText('Talaşlı birim toplamı (uygulandıktan sonra): 14 dk')).toBeTruthy();
    expect(screen.getByText('Talaştan tahmin 4-9 dk · kalibresiz, geniş aralık')).toBeTruthy();
    expect(screen.getByText(/Toplam tahmin aralığının dışında/)).toBeTruthy();
    fireEvent.click(kutu('OP 20 birim 12 dk uygula'));
    expect(screen.getByText('Talaşlı birim toplamı (uygulandıktan sonra): eksik, bir talaşlı operasyonun birim süresi boş')).toBeTruthy();
    expect(screen.queryByText(/Toplam tahmin aralığının dışında/)).toBeNull();
  });

  it('kalibre tahmin ölçülmüş parça ve hata ile; toplam aralık içindeyse uyarı yok; tahmin yoksa söylenir', async () => {
    kur([opr('a', 10, 1, { birimDk: '5' })], cevap({ satirlar: [satir(0, 1)], tahmin: { altDk: 4, ortaDk: 5, ustDk: 6.5, kalibre: true, n: 8, hataYuzde: 12.4 } }));
    expect(await screen.findByText('Talaştan tahmin 4-6,5 dk · kalibre, 8 ölçülmüş parça, hata %12')).toBeTruthy();
    expect(screen.getByText('Talaşlı birim toplamı (uygulandıktan sonra): 5 dk')).toBeTruthy();
    expect(screen.queryByText(/Toplam tahmin aralığının dışında/), 'aralık içinde uyarı yok').toBeNull();
    cleanup();
    kur([opr('a', 10, 1, { birimDk: '5' })], cevap({ satirlar: [satir(0, 1)] }));
    expect(await screen.findByText('Talaştan süre tahmini yok.')).toBeTruthy();
  });

  it('aktarılmış ön rota (T3): pencere açılır, öneri görünür; Uygula yok, seçim kutuları pasif', async () => {
    kur([opr('a', 10, 1)], cevap({ satirlar: [satir(0, 1, { birim: deger(4.5) })] }), true);
    expect(await screen.findByText('Ön rota rotaya aktarıldı; süreler yalnız görüntülenir.')).toBeTruthy();
    await screen.findByText('Parça toplamı');
    expect(kutu('OP 10 birim 4,5 dk uygula').disabled).toBe(true);
    expect(screen.queryByRole('button', { name: /uygula/ })).toBeNull();
  });
});

describe('talaşlı birim toplamı (PRS-K3-4)', () => {
  const ops = [opr('a', 10, 1, { birimDk: '2,5' }), opr('b', 20, 3, { birimDk: '' }), opr('c', 30, 4, { birimDk: '' }), opr('d', 40, 2, { birimDk: '' })];
  it('talaşlı olmayan ve dış operasyon toplama girmez; seçilen öneri boş birimi doldurur; talaşlı biri boşsa null', () => {
    expect(talasliBirimToplami(ops, TIPLER, [{ k: 'd', alan: 'birim', dk: 1.25 }])).toBe(3.75);
    expect(talasliBirimToplami(ops, TIPLER, [{ k: 'd', alan: 'ayar', dk: 9 }])).toBeNull();
    expect(talasliBirimToplami([opr('b', 20, 3)], TIPLER, [])).toBeNull();
  });
});
