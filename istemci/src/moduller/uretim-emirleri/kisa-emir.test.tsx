import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { AdimMatrisiCevabi, AdimStatusu, IzlemeEmri, IzlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { ekranOlsun, kisaKayitFarki } from '../../ortak/arayuz/kisa-kayit-test-ortak.ts';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';
import { UretimEmirleri } from './UretimEmirleri.tsx';

beforeEach(() => { vi.setSystemTime(new Date('2026-12-01T09:00:00+03:00')); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const TEMEL = {
  adet: 60, istasyon: { id: 3, ad: 'ORN Tezgah' }, acan: { id: 7, ad: 'ORN Planlamaci' }, acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
  bitenUrun: { adet: 0, opNo: 30 }, planBaslangic: null, planBitis: null, termin: null,
} as const;
const ROTA = { ad: 'ORN Standart', standart: true, harf: 'A', yururlugeAlma: null, yururlukteHarf: 'B' };
const emir = (id: number, alan: Partial<IzlemeEmri>): IzlemeEmri => ({ ...TEMEL, id, emirNo: `ORN-UE-${String(id)}`, parcaNo: `ORN-P-${String(id)}`, parcaAd: `ORN parça ${String(id)}`, durum: 'planli', ...alan });
const EMIRLER: IzlemeEmri[] = [
  // Planlı, sıradaki işinin programı hazır değil; plan sipariş termininden sonra.
  emir(1, { rota: ROTA, parcaRevizyonu: '01', termin: '2026-12-05', musteriTermini: '2026-12-01', planBitis: '2026-12-04T14:00:00+00:00',
    acikAdimlar: [{ isEmriId: 101, opNo: 10, ad: 'Tornalama', istasyon: { id: 3, ad: 'ORN Tezgah' }, durum: 'bekliyor', calisma: null }] } as Partial<IzlemeEmri>),
  // Çalışıyor: sorunu yok.
  emir(2, { durum: 'basladi', baslama: '2026-10-06T09:00:00+00:00', bitenUrun: { adet: 12, opNo: 30 }, termin: '2026-12-09', rota: null,
    canli: { calisma: 'calisiyor', saglam: 20, hurda: 0, durusNedeni: null, durusBaslangic: null, isEmri: { id: 102, opNo: 20, ad: 'Frezeleme', makineId: null } } } as Partial<IzlemeEmri>),
  // Beklemede ve rotasını bekliyor; SmartES'e gidemiyor.
  emir(3, { rotaBekliyor: true, bekletme: { neden: 'malzeme', not: null, kisi: { id: 7, ad: 'ORN Planlamaci' }, zaman: '2026-10-07T08:00:00+00:00', isGunu: 2 } }),
  // SmartES'ten gelen sayımı yazılamıyor.
  emir(4, { durum: 'basladi', baslama: '2026-10-06T09:00:00+00:00', termin: '2026-12-11' }),
  emir(5, { durum: 'taslak', termin: '2026-12-20' }),
  // Biten adedi sunucudan gelmemiş emir.
  emir(6, { durum: 'basladi', baslama: '2026-10-06T09:00:00+00:00', termin: '2026-12-22', bitenUrun: { adet: null, opNo: null } }),
];
const NEDEN = 'Önceki adımın parçası (ORN-1) bu istasyonda yetmiyor; 281 eksik. Parçayı bu istasyona teslim ettirin.';
const yazilamayan = (opNo: number, saglam: number, hatali: number, kisa: string, metin: string) =>
  ({ isEmriId: 400 + opNo, opNo, ad: 'Freze', durum: 'smartesten' as const, gonderilmez: null, smartesNo: null, neden: null, yazilamayan: { saglam, hatali, duzeltme: 0, satir: 1, nedenler: [{ kisa, metin }] } });
const SMARTES = { emirler: [
  { emirId: 1, devreye: null, toplam: { durum: 'sirada', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: null, neden: null }, adimlar: [] },
  { emirId: 2, devreye: null, toplam: { durum: 'gonderildi', gonderilmez: null, gonderilen: 2, toplam: 2, opNo: null, neden: null }, adimlar: [] },
  { emirId: 3, devreye: null, toplam: { durum: 'durdu', gonderilmez: null, gonderilen: 0, toplam: 1, opNo: 20, neden: 'ORN SmartES yanıtı' },
    adimlar: [{ isEmriId: 320, opNo: 20, ad: 'Freze', durum: 'durdu', gonderilmez: null, smartesNo: null, neden: 'ORN SmartES yanıtı', yazilamayan: null }] },
  { emirId: 4, devreye: null, toplam: { durum: 'smartesten', gonderilmez: null, gonderilen: 0, toplam: 2, opNo: null, neden: null },
    adimlar: [yazilamayan(50, 0, 2, 'SmartES kullanıcısı eşlenmemiş: ORN-OP9', 'SmartES kullanıcısı eşlenmemiş: ORN-OP9. Eşleyin.'), yazilamayan(40, 281, 0, 'Önceki adımın parçası bu istasyonda yetmiyor', NEDEN)] },
] } satisfies SmartesEmirDurumlariCevabi;
const matrisEmri = (emirId: number, statu: AdimStatusu, not: string | null = null): AdimMatrisiCevabi['emirler'][number] => ({
  emirId, emirNo: `ORN-UE-${String(emirId)}`, urun: { kod: `ORN-P-${String(emirId)}`, ad: `ORN parça ${String(emirId)}` }, durum: 'planli', teslim: null,
  sonDurum: not === null ? null : { metin: not, kisiAdi: 'ORN Usta', zaman: '2026-10-08T08:00:00.000Z' } as AdimMatrisiCevabi['emirler'][number]['sonDurum'],
  adimlar: [{ isEmriId: emirId * 100, opNo: 10, ad: 'Tornalama', durum: 'bekliyor', hedef: 60, yapilan: 0, yuzde: 0, sistemStatusu: statu, elle: null, sablondanFark: 0, maddeler: [] }],
});
const MATRIS: AdimMatrisiCevabi = { yazabilir: false, emirler: [matrisEmri(1, 'program', 'ORN takım bekleniyor'), matrisEmri(2, 'uretimde'), matrisEmri(3, 'onceki'), matrisEmri(4, 'malzeme')] };
const GOREN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'sayfa.smartes' as const, 'sayfa.adim-durumu' as const] };

const sayfa = async (smartes: SmartesEmirDurumlariCevabi = SMARTES) => {
  sunucuKur(GOREN, {
    'GET /uretim-emirleri': () => json(200, { emirler: EMIRLER } satisfies IzlemeListeCevabi),
    'GET /smartes/emir-durumlari': () => json(200, smartes),
    'GET /adimli-emirler/adim-matrisi': () => json(200, MATRIS),
  });
  ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
  await screen.findByRole('table', { name: 'Üretim emirleri' });
  await screen.findAllByText(/Program/);
  await waitFor(() => { expect(screen.queryAllByText(/Durdu$|^OP 40/).length).toBeGreaterThan(0); });
};
const satir = (id: number) => document.querySelector<HTMLElement>(`tr[data-satir="${String(id)}"]`)!;
const oku = (id: number) => {
  const y = (s: string) => [...satir(id).querySelectorAll(s)].map((x) => x.textContent?.replace(/\u00a0/g, ' '));
  return { baslik: y('.tc-kisa-baslik')[0], alt: y('.tc-kisa-alt')[0], satirlar: y('.tc-kisa-satir'), sag: y('.tc-tablo-kisa-sag')[0] };
};
const acilan = (id: number) => {
  fireEvent.click(within(satir(id)).getByRole('button', { name: /^Ayrıntı: / }));
  return [...satir(id).querySelectorAll('td[data-sutun]')].map((h) => h.getAttribute('data-sutun'));
};

describe('Üretim emirleri, telefonda kısa kayıt (5238)', () => {
  it('telefonda önceden de yazan her şey "Ayrıntı" açılınca yazar; uyarılar kapalıyken görünür, bağlantılar durur', async () => {
    const f = await kisaKayitFarki(() => sayfa());
    // Bu sütunlar telefon kartında bu değişiklikten önce de yoktu (`kartta` işareti yok); kısa kayıt onlara dokunmaz.
    const KARTTA_OLMAYAN = ['planBaslangic', 'hurda', 'hatali', 'istasyon', 'acan', 'acilma', 'baslama', 'bitis', 'bekleyen', 'sure'];
    // Yazılamayan sayımın "+1 adım" sözü telefonda açılınca o adımların kendisidir (aşağıda denenir); başka hiçbir şey kaybolmaz.
    expect(f.yazmayan.filter((s) => !KARTTA_OLMAYAN.includes(s))).toEqual(['yazilamayan']);
    expect([f.gizliUyari, f.eksikEylem, f.kaybolan]).toEqual([[], [], ['+1', 'adım']]);
  });

  it('kapalı kayıt: parça, durum, numara, kaç bitti, termin ve şu anki iş; sorunsuz adım ve SmartES yazmaz', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(2)).toEqual({ baslik: 'ORN parça 2', alt: 'ORN-UE-2Başladı · Çalışıyor', satirlar: ['12 / 60 adet bitti · Termin 09.12.2026', 'OP 20 Frezeleme20 sağlam · ORN Tezgah'], sag: undefined });
    expect(oku(5)).toMatchObject({ satirlar: ['60 adet · Termin 20.12.2026'], sag: undefined });
    // Kısa kayıtta yazanlar (numara, durum, termin, adet, şu anki iş) "Ayrıntı"da yinelenmez.
    expect(acilan(2)).toEqual(['parca', 'sonDurum', 'adimDurumu', 'planlanan', 'secilen', 'hazirlik', 'rota', 'parcaRev', 'planBitis', 'smartes', 'yazilamayan']);
  });

  it('biten adedi bilinmeyen emirde yalnız adet yazar; sıfır uydurulmaz, boş "Biten adet" etiketi "Ayrıntı"da durmaz', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(6).satirlar).toEqual(['60 adet · Termin 22.12.2026']);
    expect(acilan(6)).not.toContain('saglam');
  });

  it('işi durduran adım durumu "Ayrıntı"nın sağında; sipariş termini notu olan emirde Termin "Ayrıntı"da da durur', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(1)).toMatchObject({ satirlar: ['0 / 60 adet bitti · Termin 05.12.2026', 'Sırada: OP 10 TornalamaORN Tezgah'], sag: 'OP 10 Program' });
    const sutunlar = acilan(1);
    expect(sutunlar).toEqual(expect.arrayContaining(['termin', 'planBitis', 'parcaRev', 'sonDurum', 'adimDurumu']));
    expect(satir(1).querySelector('td[data-sutun="termin"]')?.textContent).toBe('05.12.2026Sipariş termini 01.12.2026');
    // Açılınca adım durumu kendi sütunundadır, sağda yinelenmez.
    expect(oku(1).sag).toBeUndefined();
  });

  it('SmartES yalnız sorun varken yazar: durdu ya da yeniden denenecek; hangi adımda olduğu yanında, nedeni "Ayrıntı"da', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(3)).toMatchObject({ alt: 'ORN-UE-3Planlı Beklemede Rota bekliyor', sag: undefined });
    expect(oku(3).satirlar.at(-1)).toBe('SmartES: Durdu · OP 20 Freze');
    expect(oku(1).satirlar.join(' ')).not.toContain('SmartES');
    expect(acilan(3)[0], 'uyarının sütunu "Ayrıntı"nın başındadır').toBe('smartes');
    expect(satir(3).querySelector('td[data-sutun="smartes"]')?.textContent).toContain('ORN SmartES yanıtı');
    expect(oku(3).satirlar.join(' '), 'açılınca uyarı yalnız kendi sütunundadır').not.toContain('SmartES');
  });

  it('yazılamayan sayım kapalıyken ilk adımı ve kısa nedeniyle yazar; bütün adımlar ve bağlantısı "Ayrıntı"da', async () => {
    ekranOlsun(true);
    await sayfa();
    expect(oku(4).satirlar.at(-1)).toBe('Yazılamayan sayım · OP 40 · 281 adet · Önceki adımın parçası bu istasyonda yetmiyor · +1 adım');
    expect(within(satir(4)).queryByRole('link', { name: /OP 40/ })).toBeNull();
    acilan(4);
    expect(oku(4).satirlar.join(' ')).not.toContain('Yazılamayan');
    const bag = within(satir(4)).getByRole('link', { name: /OP 40/ });
    expect([bag.getAttribute('href'), [...bag.children].length]).toEqual(['/smartes/onay-bekleyenler?emir=4', 2]);
    expect(bag.textContent).toContain(NEDEN);
  });

  it('SmartES okunamazsa kapalı kayıt sorun uydurmaz, "Okunamadı" "Ayrıntı"dadır', async () => {
    ekranOlsun(true);
    sunucuKur(GOREN, {
      'GET /uretim-emirleri': () => json(200, { emirler: EMIRLER.slice(1, 2) }),
      'GET /adimli-emirler/adim-matrisi': () => json(200, MATRIS),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByRole('table', { name: 'Üretim emirleri' });
    expect(oku(2).satirlar.join(' ')).not.toContain('SmartES');
    fireEvent.click(within(satir(2)).getByRole('button', { name: /^Ayrıntı: / }));
    await waitFor(() => { expect(satir(2).querySelector('td[data-sutun="smartes"]')?.textContent).toBe('Okunamadı'); });
  });
});
