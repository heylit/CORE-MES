import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimliEmirAyrintisi, AdimliEmirCevabi, IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiYerleriCevabi } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { FasonGidisDuzeltPenceresi, ONCEKI_ADIM, duzeltmeHesabi, fasonGidisDuzeltYetkisi, gidisSecenekleri, yerSecenekleri } from './FasonGidisDuzeltPenceresi.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

type Hareket = NonNullable<IsEmri['fason']>['hareketler'][number];
const KISI = { id: 7, ad: 'ORN Depocu' };
const gidis = (id: number, adet: number, dk: number, ek: Partial<Hareket> = {}): Hareket => ({
  id, kaynak: 'hareket', yon: 'gidis', adet, hurdaAdet: null, kisi: KISI, zaman: `2026-12-12T08:${String(dk).padStart(2, '0')}:00+00:00`, tersHareketId: null, gerekce: null, ...ek,
});
const isEmri = (opNo: number, ek: Partial<IsEmri> = {}): IsEmri => ({
  id: 50 + opNo / 10, opNo, sira: opNo / 10, tip: { id: 1, ad: 'Tornalama', kod: 'TOR' }, ad: `Adım ${String(opNo)}`, tur: 'rota', ekAciklama: null,
  kaynak: { tur: 'makine', id: 4, kod: 'M-1', ad: 'ORN Tezgah' }, istasyon: { id: 2, kod: 'IS-1', ad: 'ORN Torna hücresi' }, ayarSuresiDk: '10', birimSureDk: '2',
  terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, durum: 'tamam', baslama: null, bitis: null, saglamAdet: 100,
  bilesenler: [], adaylar: [], fason: null, uretimYeriDegisimi: null, ...ek,
});
const FASON = isEmri(20, {
  kaynak: { tur: 'fason', id: 41, kod: 'F-01', ad: 'ORN Kaplama' }, istasyon: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, durum: 'calisiyor', saglamAdet: null,
  fason: { gonderilen: 100, donenSaglam: 0, donenHurda: 0, hareketler: [gidis(11, 60, 0), gidis(12, 40, 30)] },
});
const emir = (fason: IsEmri = FASON): AdimliEmirAyrintisi => ({
  id: 5, emirNo: 'ORN-E5', urun: { id: 501, kod: 'ORN-001', ad: 'ORN mil' }, adet: 100, oncelik: 3, baslangic: null, teslim: null, durum: 'basladi', arsiv: false,
  kaynakRotaRevizyonId: 1, adimSayisi: 2, tamamAdim: 1, siradaki: null, aciklama: null, acilma: '2026-12-01T08:00:00+00:00', surum: 4, eski: null,
  isEmirleri: [isEmri(10), fason],
});
const YERLER: UretimAkisiYerleriCevabi = {
  yerler: [
    { tur: 'fason', ad: 'ORN Sonraki fason', konumId: null, istasyonId: null, firmaId: 42, rota: true, serbest: null, pasif: null },
    { tur: 'istasyon', ad: 'ORN Torna hücresi', konumId: 301, istasyonId: 2, firmaId: null, rota: false, serbest: null, pasif: null },
    { tur: 'ara_alan', ad: 'ORN Ara depo', konumId: 302, istasyonId: null, firmaId: null, rota: false, serbest: null, pasif: null },
    { tur: 'depo', ad: 'ORN Kapalı raf', konumId: 303, istasyonId: null, firmaId: null, rota: false, serbest: null, pasif: 'Pasif konum' },
  ],
  onay: null,
};
const DUZELT = 'POST /adimli-emirler/5/is-emirleri/52/fason-gidis/12/duzelt';
const okuma = (e: AdimliEmirAyrintisi = emir()) => ({
  'GET /adimli-emirler/5': () => json(200, { emir: e } satisfies AdimliEmirCevabi),
  'GET /akis/uretim-akisi/yerler': () => json(200, YERLER),
});
const DEPO = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.fason' as const, 'stok.geri-al' as const] };
const MUDUR = { ...DEPO, islemler: [...DEPO.islemler, 'stok.eksi-onayla' as const] };
const pencere = (hareketId: number | null) => [{ yol: '/', ekran: () => <FasonGidisDuzeltPenceresi emirId={5} isEmriId={52} hareketId={hareketId} kapat={() => undefined} /> }];
const doldur = async (dogru: string, neden = 'ORN fazla yazıldı') => {
  fireEvent.change(await screen.findByLabelText(/Doğru adet/), { target: { value: dogru } });
  fireEvent.change(screen.getByLabelText(/Düzeltme nedeni/), { target: { value: neden } });
};
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Gidişi düzelt: hesaplar', () => {
  it('net, terslerin toplamıyla düşer; ters satır, aktarım ve tamamı düzeltilmiş gidiş seçilmez', () => {
    const l = gidisSecenekleri([
      gidis(1, 10, 0), gidis(2, -3, 5, { tersHareketId: 1, gerekce: 'ORN' }), gidis(3, 5, 10), gidis(4, -5, 15, { tersHareketId: 3, gerekce: 'ORN' }),
      gidis(5, 8, 20, { kaynak: 'aktarim' }), { ...gidis(6, 4, 25), yon: 'donus' },
    ]);
    expect(l.map((g) => [g.hareketId, g.adet, g.net])).toEqual([[1, 10, 7]]);
  });

  it('önceki adımın istasyonu ilk ve varsayılan; aynı istasyon, firma ve pasif yer listede yok', () => {
    expect(yerSecenekleri(isEmri(10), YERLER.yerler)).toEqual([
      { deger: ONCEKI_ADIM, ad: 'ORN Torna hücresi (önceki adım)' }, { deger: '302', ad: 'ORN Ara depo' },
    ]);
    expect(yerSecenekleri(isEmri(10, { istasyon: null }), YERLER.yerler).map((y) => y.deger), 'önceki adımın istasyonu yoksa seçim kullanıcıda').toEqual(['301', '302']);
    const konumluFirma = { tur: 'fason' as const, ad: 'ORN Firma konumu', konumId: 304, istasyonId: null, firmaId: 42, rota: false, serbest: null, pasif: null };
    expect(yerSecenekleri(isEmri(10), [...YERLER.yerler, konumluFirma]).map((y) => y.deger), 'konumu olan firma yeri de listede yok').toEqual([ONCEKI_ADIM, '302']);
  });

  it('doğru adet kayıtlıdan küçük olmalı; firmadaki açığı aşan düşüş sınır hatasıdır ve kaydetmez; özet yeri ve sayaçları söyler', () => {
    const g = { net: 40, acik: 30, gonderilen: 100 };
    expect(duzeltmeHesabi(g, '40', 'onceki', 'ORN Torna hücresi', 'ORN').adetHatasi).toBe('Doğru adet kayıtlıdan (40) küçük olmalı; eksik gönderilen için Gönder kullanılır.');
    expect(duzeltmeHesabi(g, '4,5', 'onceki', 'ORN Torna hücresi', 'ORN').adetHatasi).toBe('Doğru adedi tam sayı olarak yazın.');
    const sinir = duzeltmeHesabi(g, '5', 'onceki', 'ORN Torna hücresi', 'ORN neden');
    expect([sinir.adetHatasi, sinir.hazir, sinir.ozet]).toEqual(['Firmada açık 30 adet var; en çok 30 düşülür (doğru adet en az 10).', false, null]);
    const tamam = duzeltmeHesabi(g, '20', 'onceki', 'ORN Torna hücresi', 'ORN neden');
    expect([tamam.ters, tamam.hazir, tamam.ozet]).toEqual([20, true, '20 adet ORN Torna hücresi konumuna döner; gönderilen 100 → 80, firmada açık 30 → 10.']);
    expect(duzeltmeHesabi(g, '20', 'onceki', 'ORN Torna hücresi', 'ab')).toMatchObject({ nedenHatasi: 'Neden en az 3 harf olmalı.', hazir: false });
    expect(duzeltmeHesabi(g, '20', '', undefined, 'ORN neden')).toMatchObject({ hazir: false, ozet: null });
  });

  it('yetki nedeni: fason yoksa fason, geri alma yoksa stok yetkisi söylenir', () => {
    expect(fasonGidisDuzeltYetkisi(false, true)).toMatch(/Fason gidiş ve dönüş/);
    expect(fasonGidisDuzeltYetkisi(true, false)).toMatch(/Stok hareketini geri al/);
    expect(fasonGidisDuzeltYetkisi(true, true)).toBeNull();
  });
});

describe('Gidişi düzelt penceresi', () => {
  it('Dış operasyonlar\'dan açılınca son gidiş ve önceki adımın istasyonu seçili; ipucu ve özet doğru adetin altında; gövde hedefsiz gider', async () => {
    const istekler = sunucuKur(DEPO, { ...okuma(), [DUZELT]: () => json(200, { emir: emir(), tersHareketId: 13, net: 25, uyarilar: [] }) });
    ac(pencere(null), '/');
    const gidisSecimi = await screen.findByLabelText<HTMLSelectElement>(/^Gidiş/, { selector: 'select' });
    expect(gidisSecimi.value).toBe('12');
    expect(screen.getByLabelText<HTMLInputElement>(/Kayıtlı adet/).value).toBe('40');
    expect(screen.getByLabelText<HTMLSelectElement>(/Parça nereye döner/).value).toBe(ONCEKI_ADIM);
    expect(screen.getByText('0 = gidişin tamamı geri alınır')).toBeTruthy();
    const duzelt = screen.getByRole('button', { name: 'Düzelt' });
    expect((duzelt as HTMLButtonElement).disabled).toBe(true);
    await doldur('25');
    expect(screen.getByText('15 adet ORN Torna hücresi konumuna döner; gönderilen 100 → 85, firmada açık 100 → 85.')).toBeTruthy();
    fireEvent.click(duzelt);
    expect(await screen.findByText(/^Gidiş düzeltildi: 15 adet ORN Torna hücresi konumuna döndü/)).toBeTruthy();
    const post = istekler.find((i) => i.yontem === 'POST');
    expect(post?.govde).toEqual({ dogruAdet: 25, gerekce: 'ORN fazla yazıldı' });
    expect(post?.kimlik).toBeTruthy();
    expect(istekler.find((i) => i.yol.startsWith('/akis/uretim-akisi/yerler'))?.yol).toBe('/akis/uretim-akisi/yerler?isEmriId=52&yon=nereye');
  });

  it('akıştan açılınca satırın gidişi seçili; başka yer seçilirse hedef gövdeye yazılır; kalem uyarısı gösterilir', async () => {
    const istekler = sunucuKur(DEPO, {
      ...okuma(), 'POST /adimli-emirler/5/is-emirleri/52/fason-gidis/11/duzelt': () => json(200, { emir: emir(), tersHareketId: 13, net: 50, uyarilar: ['Sevkiyat kalemi çıkmış; belgede eski adet kaldı.'] }),
    });
    ac(pencere(11), '/');
    expect((await screen.findByLabelText<HTMLSelectElement>(/^Gidiş/, { selector: 'select' })).value).toBe('11');
    fireEvent.change(screen.getByLabelText(/Parça nereye döner/), { target: { value: '302' } });
    await doldur('50');
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    expect(await screen.findByText('Sevkiyat kalemi çıkmış; belgede eski adet kaldı.')).toBeTruthy();
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ dogruAdet: 50, hedefKonumId: 302, gerekce: 'ORN fazla yazıldı' });
  });

  it('sınır hatasında Düzelt pasif; sunucunun alan hatası alanın altında', async () => {
    const dondu = emir(isEmri(20, { ...FASON, fason: { ...FASON.fason!, donenSaglam: 90 } }));
    sunucuKur(DEPO, { ...okuma(dondu), [DUZELT]: () => json(400, { kod: 'DOGRULAMA', mesaj: 'Parçanın döneceği yeri seçin.', alan: 'hedefKonumId' }) });
    ac(pencere(null), '/');
    await doldur('20');
    expect(screen.getByText('Firmada açık 10 adet var; en çok 10 düşülür (doğru adet en az 30).')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Düzelt' }).disabled).toBe(true);
    await doldur('35');
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    const alan = (await screen.findByText('Parçanın döneceği yeri seçin.')).closest('.tc-alan') ?? document.body;
    expect(within(alan as HTMLElement).getByLabelText(/Parça nereye döner/)).toBeTruthy();
  });

  it('firmada parça görünmezse müdür "Yine de düzelt" ile eksi onayı gönderir; depocuya düğme çıkmaz', async () => {
    let ilk = true;
    const istekler = sunucuKur(MUDUR, {
      ...okuma(),
      [DUZELT]: () => { if (ilk) { ilk = false; return json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '0' } }); } return json(200, { emir: emir(), tersHareketId: 13, net: 30, uyarilar: [] }); },
    });
    ac(pencere(null), '/');
    await doldur('30');
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yine de düzelt' }));
    await waitFor(() => expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(2));
    const [a, b] = istekler.filter((i) => i.yontem === 'POST');
    expect(b?.govde).toEqual({ dogruAdet: 30, gerekce: 'ORN fazla yazıldı', eksiOnay: true });
    expect(a?.kimlik).not.toBe(b?.kimlik);
    cleanup();
    sunucuKur(DEPO, { ...okuma(), [DUZELT]: () => json(409, { kod: 'ONAY_GEREKLI', mesaj: 'Yetersiz stok', ayrinti: { mevcut: '0' } }) });
    ac(pencere(null), '/');
    await doldur('30');
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    expect(await screen.findByText(/onayını müdür verir/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Yine de düzelt' })).toBeNull();
  });

  it('kapanışı tamamlanmış emirde "Kapanışı geri aç" bağlantısı çıkar', async () => {
    sunucuKur(DEPO, { ...okuma(), [DUZELT]: () => json(409, { kod: 'CAKISMA', mesaj: 'Emrin kapanışı tamamlandı; kayıtları değişmez. Müdür gerekçeyle geri açabilir.' }) });
    ac(pencere(null), '/');
    await doldur('30');
    fireEvent.click(screen.getByRole('button', { name: 'Düzelt' }));
    expect((await screen.findByRole('link', { name: 'Kapanışı geri aç' })).getAttribute('href')).toBe('/uretim-emirleri/kapanis?emir=5');
  });

  it('firmada açık adet yoksa ya da gidiş tamamen düzeltildiyse form açılmaz, neden söylenir', async () => {
    sunucuKur(DEPO, okuma(emir(isEmri(20, { ...FASON, fason: { ...FASON.fason!, donenSaglam: 95, donenHurda: 5 } }))));
    ac(pencere(null), '/');
    expect(await screen.findByText('Firmada açık adet yok; dönen parça düzeltilmez.')).toBeTruthy();
    expect(screen.queryByLabelText(/Doğru adet/)).toBeNull();
    cleanup();
    sunucuKur(DEPO, okuma(emir(isEmri(20, { ...FASON, fason: { ...FASON.fason!, hareketler: [...FASON.fason!.hareketler, gidis(13, -40, 40, { tersHareketId: 12, gerekce: 'ORN' })] } }))));
    ac(pencere(12), '/');
    expect(await screen.findByText('Bu gidiş tamamen düzeltildi.')).toBeTruthy();
  });
});
