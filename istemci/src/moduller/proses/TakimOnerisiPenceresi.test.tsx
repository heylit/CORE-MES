import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { TakimOnerileriCevabi, TakimOnerisi } from '#paylasilan/sozlesme/proses-takim-onerisi.ts';
import { bosOp, type OpSatiri } from './on-rota-taslak.ts';
import { TakimOnerisiPenceresi } from './TakimOnerisiPenceresi.tsx';

// Biçim sunucunun cevabından (takim-onerisi.test.ts); örnek veri uydurmadır.
const TIPLER = [
  { id: 1, kod: 'DLM', ad: 'Delme', grup: 'TAL' as const },
  { id: 2, kod: 'FRZ', ad: 'CNC freze', grup: 'TAL' as const },
  { id: 3, kod: 'OLC', ad: 'Son kontrol', grup: 'KAL' as const },
];
const opr = (k: string, opNo: number, tip: number, ek: Partial<OpSatiri> = {}): OpSatiri => ({ ...bosOp(opNo), k, operasyonTipiId: String(tip), sinif: tip === 3 ? 'olcum' : 'freze', ...ek });
const takim = (kod: string, ek: Partial<TakimOnerisi> = {}): TakimOnerisi => ({
  kod, ad: `${kod} adı`, capMm: 8, farkMm: 0, raf: 2, grupYazili: true, bilenmisOlabilir: false, kesme: [], ...ek,
});
const DEGER = { takimMalzemesi: 'karbur' as const, isleme: 'ayrimsiz' as const, vc: 100, ilerleme: 0.2, kaynak: 'ORN atölye denemesi', devir: 3979, ilerlemeHizi: 796 };
const cevap = (takimlar: TakimOnerisi[], ek: Partial<TakimOnerileriCevabi> = {}): TakimOnerileriCevabi => ({
  sekil: 'tamam', olcusuzKart: 0, gereksinimler: [{ tur: 'matkap', capMm: 8, derinlikMm: 20, gecis: false, ldOrani: 2.5, disAdayi: null, adet: 4, takimlar, gosterilmeyen: 0 }], ...ek,
});

function kur(operasyonlar: OpSatiri[], c: (adres: string) => TakimOnerileriCevabi, salt = false) {
  const istekler: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => { istekler.push(adres.replace('/api', '')); return new Response(JSON.stringify(c(adres)), { status: 200 }); }));
  const uygula = vi.fn(); const kapat = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <TakimOnerisiPenceresi baslik="ORN-PRC-1001" malzemeNo={7} operasyonlar={operasyonlar} tipler={TIPLER} salt={salt} uygula={uygula} kapat={kapat} />
    </QueryClientProvider>,
  );
  return { istekler, uygula, kapat };
}
const malzemeSec = (alan: HTMLSelectElement, yazi: RegExp) => { fireEvent.change(alan, { target: { value: [...alan.options].find((o) => yazi.test(o.text))!.value } }); };
const yazDugmesi = () => screen.getByRole('button', { name: 'Takım notuna yaz' }) as HTMLButtonElement;
const kutular = () => screen.queryAllByRole('checkbox') as HTMLInputElement[];
const sec = (etiket: string, deger: string) => { fireEvent.change(screen.getByLabelText(etiket), { target: { value: deger } }); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Takım önerisi penceresi (4409)', () => {
  it('malzeme grubu tahmin edilmez: seçilmeden değer yok; seçince değerle yeniden sorulur, hiçbir satır seçili gelmez', async () => {
    const { istekler } = kur([opr('a', 10, 1)], (x) => cevap([takim('ORN-1', { kesme: x.includes('malzemeGrubu') ? [DEGER] : [] })]));
    expect(await screen.findByText('Malzeme grubunu seçin')).toBeTruthy();
    sec('İşlenen malzeme', 'P');
    expect(await screen.findByLabelText('ORN-1 takımın malzemesi')).toBeTruthy();
    expect(istekler).toEqual(['/proses/takim-onerileri?malzemeNo=7', '/proses/takim-onerileri?malzemeNo=7&malzemeGrubu=P']);
    expect(kutular().map((k) => k.checked)).toEqual([false]);
    expect(yazDugmesi().disabled).toBe(true);
  });

  it('değer, hesap ve not takımın malzemesi seçilmeden çıkmaz; seçilmediği söylenir, malzeme grubu değişince seçim sıfırlanır', async () => {
    const hss = { ...DEGER, takimMalzemesi: 'hss' as const, vc: 20, devir: 796, ilerlemeHizi: 159, kaynak: 'ORN katalog' };
    const { uygula } = kur([opr('a', 10, 1)], (x) => cevap([takim('ORN-1', { kesme: x.includes('malzemeGrubu') ? [DEGER, hss] : [] })]));
    sec('İşlenen malzeme', 'P');
    const malzeme = await screen.findByLabelText<HTMLSelectElement>('ORN-1 takımın malzemesi');
    expect(malzeme.value).toBe('');
    expect([...malzeme.options].map((o) => o.text)).toEqual(['Seçin', 'Karbür · 100 m/dk · ORN atölye denemesi', 'HSS · 20 m/dk · ORN katalog',
      'Kaplamalı karbür · değer girilmemiş', 'Seramik · değer girilmemiş', 'CBN · değer girilmemiş', 'PCD · değer girilmemiş']);
    expect(screen.queryByText(/dev\/dk/)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(screen.getByText('Yeni not: ORN-1 Ø8')).toBeTruthy();
    expect(screen.getByText('Kesme değeri yazılmaz, takımın malzemesi seçilmedi: ORN-1')).toBeTruthy();
    malzemeSec(malzeme, /^Seramik/);
    expect(screen.getByText('Seramik takım için kesme değeri girilmemiş')).toBeTruthy();
    expect(screen.queryByText(/malzemesi seçilmedi/)).toBeNull();
    expect(screen.getByText('Yeni not: ORN-1 Ø8')).toBeTruthy();
    malzemeSec(malzeme, /^HSS/);
    expect(screen.getByText('20 m/dk · 0,2 mm/dev')).toBeTruthy();
    expect(screen.getByText('Hesap: 796 dev/dk, 159 mm/dk')).toBeTruthy();
    expect(screen.getByText('Kaynak: ORN katalog')).toBeTruthy();
    expect(screen.queryByText(/malzemesi seçilmedi/)).toBeNull();
    fireEvent.click(yazDugmesi());
    expect(uygula).toHaveBeenCalledWith(expect.objectContaining({ takimNotu: 'ORN-1 Ø8 P HSS: Vc 20 m/dk, f 0,2 mm/dev, hesap n 796 (ORN katalog)' }));
    sec('İşlenen malzeme', 'M');
    expect((await screen.findByLabelText<HTMLSelectElement>('ORN-1 takımın malzemesi')).value).toBe('');
  });

  it('kartın adı seçilenden başka malzeme yazıyorsa söyler, durdurmaz; başka operasyona geçince seçim silinir', async () => {
    kur([opr('a', 10, 1), opr('b', 20, 2)], () => cevap([takim('ORN-1', { ad: 'HSS matkap', kesme: [DEGER] })]));
    const malzeme = await screen.findByLabelText<HTMLSelectElement>('ORN-1 takımın malzemesi');
    malzemeSec(malzeme, /^Karbür/);
    expect(screen.getByText('Kartın adında HSS yazıyor; takımı kontrol edin.')).toBeTruthy();
    sec('Yazılacak operasyon', 'a');
    expect(malzeme.value).not.toBe('');
    fireEvent.click(screen.getByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(yazDugmesi().disabled).toBe(false);
    sec('Yazılacak operasyon', 'b');
    expect(malzeme.value).toBe('');
    expect(screen.getByText('Yeni not: ORN-1 Ø8')).toBeTruthy();
  });

  it('düğme kapalıyken nedeni yanında yazar; rafta olmayan takımda "Mevcut" yazılmadığı söylenir', async () => {
    kur([opr('a', 10, 1), opr('b', 20, 2, { takim: 'yeni', takimNotu: 'eski not' })], () => cevap([takim('ORN-1', { raf: 0 })]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(screen.getByText('Yazılacak operasyonu seçin.')).toBeTruthy();
    sec('Yazılacak operasyon', 'b');
    expect(screen.getByText('Bu operasyonda not var: “Şimdiki not ne olsun” alanını seçin.')).toBeTruthy();
    sec('Şimdiki not ne olsun', 'degistir');
    expect(screen.getByText('Seçilen takım rafta olmadığı için “Mevcut” yazılmaz.')).toBeTruthy();
    sec('Şimdiki not ne olsun', 'ekle');
    expect(yazDugmesi().disabled).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(screen.getByText('Yazılacak takımı işaretleyin.')).toBeTruthy();
    expect(yazDugmesi().disabled).toBe(true);
  });

  it('tek talaşlı operasyon seçili gelir; not ve takım durumu yazılmadan önce gösterilir', async () => {
    const { uygula, kapat } = kur([opr('a', 10, 1, { takim: 'yeni' }), opr('c', 20, 3)], () => cevap([takim('ORN-1')]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(screen.getByText('Takım: Yeni gerekli → Mevcut')).toBeTruthy();
    expect(screen.getByText('Yeni not: ORN-1 Ø8')).toBeTruthy();
    fireEvent.click(yazDugmesi());
    expect(uygula).toHaveBeenCalledWith({ k: 'a', opNo: '10', takim: 'mevcut', takimNotu: 'ORN-1 Ø8' });
    expect(kapat).toHaveBeenCalled();
  });

  it('birden çok talaşlı operasyonda operasyon seçtirir; talaşlı olmayan listede yok', async () => {
    const { uygula } = kur([opr('a', 10, 1), opr('b', 20, 2), opr('c', 30, 3), opr('d', 40, 1, { sinif: 'dis' })], () => cevap([takim('ORN-1')]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(yazDugmesi().disabled).toBe(true);
    const liste = screen.getByLabelText('Yazılacak operasyon') as HTMLSelectElement;
    expect([...liste.options].map((o) => o.text)).toEqual(['Seçin', 'OP 10 · Delme', 'OP 20 · CNC freze']);
    sec('Yazılacak operasyon', 'b');
    fireEvent.click(yazDugmesi());
    expect(uygula).toHaveBeenCalledWith(expect.objectContaining({ k: 'b' }));
  });

  it('T24 dolu nota karar vermeden yazılmaz; sonuna ekle eskiyi korur, değiştir yenisini yazar; Kapat hiçbir şey yazmaz', async () => {
    const { uygula } = kur([opr('a', 10, 1, { takim: 'mevcut', takimNotu: 'eski not' })], () => cevap([takim('ORN-1')]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    expect(screen.getByText('Şimdiki not: eski not')).toBeTruthy();
    expect(yazDugmesi().disabled).toBe(true);
    sec('Şimdiki not ne olsun', 'degistir');
    expect(screen.getByText('Yeni not: ORN-1 Ø8')).toBeTruthy();
    sec('Şimdiki not ne olsun', 'ekle');
    expect(screen.getByText('Yeni not: eski not; ORN-1 Ø8')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Kapat' }).at(-1)!);
    expect(uygula).not.toHaveBeenCalled();
  });

  it('Risk R2: eski not kalıyorsa "Yeni gerekli" kalır, nedeni yazar; not değişiyorsa "Mevcut" olur', async () => {
    const { uygula } = kur([opr('a', 10, 1, { takim: 'yeni', takimNotu: 'ORN özel freze alınacak' })], () => cevap([takim('ORN-1')]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    sec('Şimdiki not ne olsun', 'degistir');
    expect(screen.getByText('Takım: Yeni gerekli → Mevcut')).toBeTruthy();
    sec('Şimdiki not ne olsun', 'ekle');
    expect(screen.getByText('Takım: Yeni gerekli')).toBeTruthy();
    expect(screen.getByText('Şimdiki nottaki takımlar bilinmediği için “Mevcut” yazılmaz.')).toBeTruthy();
    fireEvent.click(yazDugmesi());
    expect(uygula).toHaveBeenCalledWith({ k: 'a', opNo: '10', takim: 'yeni', takimNotu: 'ORN özel freze alınacak; ORN-1 Ø8' });
  });

  it('"Yenisiyle değiştir" kararı başka operasyona taşınmaz: onun notu ayrıca sorulur', async () => {
    kur([opr('a', 10, 1, { takim: 'mevcut', takimNotu: 'a notu' }), opr('b', 20, 2, { takim: 'mevcut', takimNotu: 'b notu' })], () => cevap([takim('ORN-1')]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    sec('Yazılacak operasyon', 'a');
    sec('Şimdiki not ne olsun', 'degistir');
    expect(yazDugmesi().disabled).toBe(false);
    sec('Yazılacak operasyon', 'b');
    expect((screen.getByLabelText('Şimdiki not ne olsun') as HTMLSelectElement).value).toBe('');
    expect(yazDugmesi().disabled).toBe(true);
  });

  it('kesici sayısı yazılmamış frezede ilerleme hızı yerine nedeni yazar', async () => {
    const deger = { ...DEGER, ilerlemeHizi: null };
    kur([opr('a', 10, 1)], () => cevap([], { gereksinimler: [{ tur: 'freze', radyusMm: 5, gosterilmeyen: 0, takimlar: [takim('ORN-F', { farkMm: null, kesme: [deger] })] }] }));
    malzemeSec(await screen.findByLabelText<HTMLSelectElement>('ORN-F takımın malzemesi'), /^Karbür/);
    expect(screen.getByText('100 m/dk · 0,2 mm/diş')).toBeTruthy();
    expect(screen.getByText('Hesap: 3979 dev/dk, kesici sayısı yazılı değil, ilerleme hızı hesaplanamadı')).toBeTruthy();
  });

  it('sığmayan not yazılmaz ve söylenir', async () => {
    kur([opr('a', 10, 1, { takim: 'mevcut', takimNotu: 'x'.repeat(195) })], () => cevap([takim('ORN-1')]));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'ORN-1 · Ø8 seç' }));
    sec('Şimdiki not ne olsun', 'ekle');
    expect(screen.getByText('Not 200 harfe sığmıyor; daha az takım seçin.')).toBeTruthy();
    expect(yazDugmesi().disabled).toBe(true);
  });

  it('uyarılar: rafta yok, çap farkı, yazılmamış malzeme grubu, bilenmiş takım, diş adayı, ölçüsüz kart; uygun takım yoksa çapıyla söylenir', async () => {
    kur([opr('a', 10, 1)], () => cevap([], {
      olcusuzKart: 3,
      gereksinimler: [
        { tur: 'matkap', capMm: 8, derinlikMm: null, gecis: true, ldOrani: null, disAdayi: null, adet: 1, takimlar: [], gosterilmeyen: 0 },
        { tur: 'matkap', capMm: 6.8, derinlikMm: 20, gecis: false, ldOrani: 2.9, disAdayi: 'M8', adet: 2, gosterilmeyen: 0, takimlar: [takim('ORN-2', { capMm: 6.85, farkMm: 0.05, raf: 0, grupYazili: false, bilenmisOlabilir: true })] },
        { tur: 'freze', radyusMm: 5, takimlar: [], gosterilmeyen: 2 },
      ],
    }));
    for (const metin of ['Ø8 için matkap yok', 'Rafta yok', 'Delikten 0,05 mm büyük', 'Kartında malzeme grubu yazılı değil', 'Bilenmiş olabilir, çapını ölçün', 'Ø10 ya da daha küçük freze yok',
      '3 takım kartının sınıfı ya da çapı yazılmamış; önerilemez.', '2 daha küçük ya da rafta olmayan freze gösterilmedi.']) expect(await screen.findByText(metin), metin).toBeTruthy();
    expect(screen.getByText(/M8 diş olabilir, matkap çapını kontrol edin/)).toBeTruthy();
  });

  it('T29 şekil okunamadıysa neden yazılır, "takım yok" gibi görünmez', async () => {
    kur([opr('a', 10, 1)], () => cevap([], { sekil: 'analiz-bekliyor', gereksinimler: [] }));
    expect(await screen.findByText('Takım önerilemedi: Model henüz incelenmedi.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('aktarılmış ön rotada yalnız gösterir: seçim kutusu, operasyon seçimi ve yazma düğmesi yok', async () => {
    kur([opr('a', 10, 1)], () => cevap([takim('ORN-1')]), true);
    expect(await screen.findByText('ORN-1 · Ø8')).toBeTruthy();
    expect(kutular()).toHaveLength(0);
    expect(screen.queryByLabelText('Yazılacak operasyon')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Takım notuna yaz' })).toBeNull();
  });
});
