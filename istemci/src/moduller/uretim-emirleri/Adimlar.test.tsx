import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import type { Canli, Emir, EmirAyrintiCevabi, EmirAdimi, IzlemeEmri, IzlemeListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { EmirAyrintisi } from './EmirAyrintisi.tsx';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, TERMINALCI, ac, json, sunucuKur } from './test-ortak.tsx';
import { bekleyenHataliMetni } from '#paylasilan/sozlesme/emir-durumu.ts';
import { asamaSirasi } from './EmirUstu.tsx';
import { adimAdedi } from './gorunum.ts';

const IST = { id: 3, ad: 'Deneme Tezgah 1' };
const TEMEL = {
  parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: IST, acan: { id: 7, ad: 'Deneme Planlamaci' },
  acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null, canli: null,
} satisfies Omit<Emir, 'id' | 'emirNo' | 'durum'>;
const CANLI = { calisma: 'calisiyor', saglam: 4, hurda: 0, durusNedeni: null, durusBaslangic: null } satisfies Canli;
const basladi = (id: number, canli: Canli): Emir => ({
  ...TEMEL, id, emirNo: `UE-00000${id}`, durum: 'basladi', baslama: '2026-10-06T09:00:00+00:00', canli,
});

const ekran = [{ yol: '/uretim-emirleri', ekran: UretimEmirleri }, { yol: '/uretim-emirleri/:id', ekran: EmirAyrintisi }];
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Ayrıntı: canlı durum, adımlar, yeni defter olayları', () => {
  const ayrinti = (emir: IzlemeEmri, ek: Partial<EmirAyrintiCevabi> = {}) =>
    json(200, { emir, kayitlar: [], adimlar: [], ...ek } satisfies EmirAyrintiCevabi);
  // 5660: emrin canlı hâli başlıktaki durum rozetinde ve tek satır künyededir.
  const kutu = (baslik: string) => {
    const k = within(screen.getByRole('group', { name: 'Emrin özeti' })).getByText(baslik, { selector: 'dt' }).closest('div')!;
    return { deger: k.querySelector('dd > b')?.textContent, alt: k.querySelector('dd > small')?.textContent ?? null };
  };
  const saat = (z: string) => new Date(z).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
  const ilerleme = (durum: 'calisiyor' | 'bekliyor'): EmirAyrintiCevabi['ilerleme'] => ({
    esas: 'adim', rota: 0, adimlar: [{ opNo: 10, ad: 'Tornalama', dal: null, durum, hedef: 10, yapilan: 4, yuzde: 40 }],
  });

  async function ayrintiAc(emir: IzlemeEmri, ek: Partial<EmirAyrintiCevabi> = {}, kisi = OKUYUCU) {
    sunucuKur(kisi, { [`GET /uretim-emirleri/${emir.id}`]: () => ayrinti(emir, ek) });
    ac(ekran, `/uretim-emirleri/${emir.id}`);
    await screen.findByRole('heading', { name: emir.emirNo });
  }

  // 3175 (Risk D1): emrin fişleri sunucunun stok okuma listesiyle görünür; herkeste olan stok.istek bölümü açmaz.
  it('fişler Malzeme sekmesinde stok okuyana görünür; yalnız stok.istek olan görmez (reddedilen); ayrı sekme yok', async () => {
    const emir: Emir = { ...TEMEL, id: 8, emirNo: 'UE-000008', durum: 'planli' };
    const acKisiyle = async (islemler: string[]) => {
      sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, ...islemler] as typeof OKUYUCU.islemler }, { [`GET /uretim-emirleri/${emir.id}`]: () => ayrinti(emir) });
      ac(ekran, `/uretim-emirleri/${emir.id}?sekme=malzeme`);
      await screen.findByRole('heading', { name: emir.emirNo });
      await screen.findByText('Bu emrin malzeme kartı yok.');
      expect(screen.queryByRole('tab', { name: 'Fişler' })).toBeNull();
    };
    await acKisiyle(['stok.istek']);
    expect(screen.queryByRole('region', { name: 'Fişler' })).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    await acKisiyle(['stok.giris']);
    expect(await screen.findByRole('region', { name: 'Fişler' })).toBeTruthy();
  });

  it('5765: "Şu an" alt parçada dalı ve iş numarasını yazar', async () => {
    await ayrintiAc(basladi(1, CANLI), { ilerleme: { esas: 'adim', rota: 0, adimlar: [{ opNo: 1010, ad: 'Tornalama', dal: 'K1', rotaOpNo: 20, durum: 'calisiyor', hedef: 10, yapilan: 4, yuzde: 40 }] } });
    expect(kutu('Şu an').deger).toBe('K1 OP 20 Tornalama (iş 1010)');
  });

  it('çalışıyor: rozet, sayaçlar; duruş satırı yok', async () => {
    await ayrintiAc({ ...basladi(1, { ...CANLI, hurda: 2 }), bitenUrun: { adet: 4, opNo: 10 } }, { ilerleme: ilerleme('calisiyor') });
    expect(screen.getByText('Başladı · Çalışıyor')).toBeTruthy();
    expect(kutu('Biten ürün')).toEqual({ deger: '4 / 10', alt: '2 hurda' });
    expect(kutu('Şu an')).toEqual({ deger: 'OP 10 Tornalama', alt: 'Çalışıyor · 4 / 10' });
    expect(screen.queryByText(/Durdu:/)).toBeNull();
  });

  it('duraklı: rozet duraklı; neden yok', async () => {
    await ayrintiAc(basladi(2, { ...CANLI, calisma: 'durakli', durusBaslangic: '2026-10-06T10:30:00+00:00' }), { ilerleme: ilerleme('calisiyor') });
    expect(screen.getByText('Başladı · Duraklı')).toBeTruthy();
    expect(screen.queryByText(/Durdu:/)).toBeNull();
  });

  it('durdu: neden ve başlangıç görünür', async () => {
    const z = '2026-10-06T10:30:00+00:00';
    await ayrintiAc(basladi(3, { ...CANLI, calisma: 'durdu', durusNedeni: { id: 1, ad: 'Takım kırıldı' }, durusBaslangic: z }), { ilerleme: ilerleme('calisiyor') });
    expect(screen.getByText('Başladı · Durdu')).toBeTruthy();
    expect(kutu('Şu an').alt).toBe(`Durdu: Takım kırıldı · ${saat(z)}`);
  });

  it('bitmiş: sağlam adet, hurda ve fark; çalışma durumu yok', async () => {
    await ayrintiAc({
      ...basladi(4, { ...CANLI, calisma: null, saglam: 12, hurda: 3 }), durum: 'bitti', bitis: '2026-10-06T11:00:00+00:00', saglamAdet: 12, bitenUrun: { adet: 12, opNo: null },
    });
    expect(screen.getByText('Üretimi bitti', { selector: '.tc-rozet' })).toBeTruthy();
    expect(kutu('Biten ürün')).toEqual({ deger: '12 / 10', alt: '3 hurda' });
    expect(kutu('Şu an')).toEqual({ deger: 'Bütün adımlar bitti', alt: 'Emir adedinden 2 fazla' });
  });

  it('5439: hatalı parçası sonuçlanmamış emir bitmiş görünmez; bekleyen adetler yazar, kapanış onayına geçmez', async () => {
    const bitti = { ...basladi(4, { ...CANLI, calisma: null, saglam: 6, hurda: 0 }), durum: 'bitti' as const, bitis: '2026-10-06T11:00:00+00:00', saglamAdet: 6, bitenUrun: { adet: 6, opNo: null } };
    await ayrintiAc({ ...bitti, bekleyenHatali: { bitti: 6, karar: 4, islenen: 1 } });
    expect(kutu('Şu an')).toEqual({ deger: bekleyenHataliMetni({ bitti: 6, karar: 4, islenen: 1 }), alt: 'Emir hepsi sonuçlanınca kapanır' });
    expect(screen.queryByText('Bütün adımlar bitti')).toBeNull();
    expect([asamaSirasi({ durum: 'bitti', bekleyenHatali: { bitti: 6, karar: 1, islenen: 0 } }), asamaSirasi({ durum: 'bitti' })]).toEqual([3, 4]);
    expect([adimAdedi({ yapilan: 6, hedef: 6 }), adimAdedi({ yapilan: 6, hedef: 6, sonradan: 1 })]).toEqual(['6 / 6', '6 + 1 = 7']);
  });

  it('planlı: sayaç ve duruş yok, sağlam adet "—"', async () => {
    await ayrintiAc({ ...TEMEL, id: 5, emirNo: 'UE-000005', durum: 'planli' });
    expect(screen.getByText('Planlı', { selector: '.tc-rozet' })).toBeTruthy();
    expect(kutu('Biten ürün')).toEqual({ deger: '— / 10', alt: null });
  });

  it('adımlar salt okunur gösterilir; tamamlayan ve saat notta; adımsız emirde bölüm yok', async () => {
    const adimlar: EmirAdimi[] = [
      { id: 1, sira: 1, ad: 'Ölçü kontrol', aciklama: 'Kumpasla', asama: 'uretim', tamam: true, tamamlayan: { id: 5, ad: 'Deneme Operator' }, tamamlanma: '2026-10-06T09:30:00+00:00', kanit: null, gecenNot: null, buNot: null, talimat: null },
      { id: 2, sira: 2, ad: 'Yüzey kontrol', aciklama: null, asama: 'uretim', tamam: false, tamamlayan: null, tamamlanma: null, kanit: null, gecenNot: null, buNot: null, talimat: null },
    ];
    await ayrintiAc(basladi(6, CANLI), { adimlar });
    const grup = screen.getByRole('group', { name: 'Talimat adımları' });
    const kutular = within(grup).getAllByRole('checkbox');
    expect(kutular.map((k) => k.getAttribute('aria-checked'))).toEqual(['true', 'false']);
    expect(kutular.every((k) => k.getAttribute('aria-disabled') === 'true')).toBe(true);
    expect(within(grup).getByText(/Deneme Operator · /)).toBeTruthy();
    expect(within(grup).getByText('1 / 2 tamamlandı')).toBeTruthy();
    cleanup();
    await ayrintiAc(basladi(7, CANLI), { adimlar: [] });
    expect(screen.queryByRole('group', { name: 'Talimat adımları' })).toBeNull();
    expect(screen.queryByText('Bu emirde adım yok')).toBeNull();
  });

  it('defter: hurda +N ve nedeni, düzeltme işaretli, bitişte sağlam adet, duruş nedeni', async () => {
    const kisi = { id: 5, ad: 'Deneme Operator' };
    const k = (id: number, olay: EmirAyrintiCevabi['kayitlar'][number]['olay'], ek: object = {}) => ({
      id, emirId: 8, kisi, istasyon: IST, olay, saglamAdet: null, adet: null, durusNedeni: null, hurdaNedeni: null,
      zaman: `2026-10-06T09:0${id}:00+00:00`, ...ek,
    });
    await ayrintiAc(basladi(8, CANLI), {
      kayitlar: [
        k(1, 'baslat'),
        k(2, 'hurda', { adet: 2, hurdaNedeni: { id: 1, ad: 'Ölçü dışı' } }),
        k(3, 'duzeltme', { adet: -3 }),
        k(4, 'duzeltme', { adet: 5 }),
        k(5, 'durdur', { durusNedeni: { id: 2, ad: 'Takım kırıldı' } }),
        k(6, 'bitir', { saglamAdet: 9 }),
      ],
    }, TERMINALCI);
    // 3039: kayıt defteri "Kayıtlar" sekmesindedir.
    fireEvent.click(screen.getByRole('tab', { name: 'Kayıtlar' }));
    const defter = within(screen.getByRole('table', { name: 'Kayıt defteri' }));
    const hucre = (olay: string, baslik: string, sira = 0) =>
      defter.getAllByText(olay)[sira]!.closest('tr')!.querySelector(`td[data-baslik="${baslik}"]`)?.textContent;
    expect(hucre('Hurda', 'Adet')).toBe('+2');
    expect(hucre('Hurda', 'Neden')).toBe('Ölçü dışı');
    expect(hucre('Düzeltme', 'Adet', 0)).toBe('-3');
    expect(hucre('Düzeltme', 'Adet', 1)).toBe('+5');
    expect(hucre('Düzeltme', 'Neden')).toBe('—Girilmemiş');
    expect(hucre('Durduruldu', 'Neden')).toBe('Takım kırıldı');
    expect(hucre('Durduruldu', 'Adet')).toBe('—Girilmemiş');
    expect(hucre('Bitirildi', 'Adet')).toBe('9');
    expect(hucre('Başlatıldı', 'Adet')).toBe('—Girilmemiş');
  });
});

describe('Liste: canlı sayaç ve çalışma rozeti', () => {
  it('başlamışta son adımın çıkışı ve hurda, duraklı/durmuş ayrı rozet; bitmişte kapanış adedi', async () => {
    const emirler: IzlemeEmri[] = [
      { ...basladi(1, { ...CANLI, saglam: 4, hurda: 2 }), bitenUrun: { adet: 0, opNo: 20 } },
      { ...basladi(2, { ...CANLI, calisma: 'durakli', saglam: 7, durusBaslangic: '2026-10-06T10:00:00+00:00' }), bitenUrun: { adet: 7, opNo: 20 } },
      basladi(3, { ...CANLI, calisma: 'durdu', saglam: 1, durusNedeni: { id: 1, ad: 'Arıza' }, durusBaslangic: '2026-10-06T10:00:00+00:00' }),
      { ...basladi(4, { ...CANLI, calisma: null, saglam: 9 }), durum: 'bitti', saglamAdet: 9, bitenUrun: { adet: 9, opNo: null } },
    ];
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler } satisfies IzlemeListeCevabi) });
    ac(ekran, '/uretim-emirleri');
    await screen.findByText('UE-000001');
    const satir = (no: string) => screen.getByText(no).closest('tr')!;
    // 4922: biten adet son adımın çıkışıdır (4 sayan ilk adım değil), bitmişte kapanış adedi.
    const hucre = (no: string, b: string) => satir(no).querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect([hucre('UE-000001', 'Biten adet'), hucre('UE-000001', 'Hurda')]).toEqual(['0', '2']);
    expect([hucre('UE-000002', 'Biten adet'), hucre('UE-000002', 'Hurda')]).toEqual(['7', '0']);
    expect(hucre('UE-000004', 'Biten adet')).toBe('9');
    expect(within(satir('UE-000001')).getByText('Başladı · Çalışıyor')).toBeTruthy();
    expect(within(satir('UE-000002')).getByText('Başladı · Duraklı')).toBeTruthy();
    expect(within(satir('UE-000003')).getByText('Başladı · Durdu')).toBeTruthy();
    expect(within(satir('UE-000004')).getByText('Üretimi bitti')).toBeTruthy();
  });
});

// 4293: emir sayfasında son durum notu künyededir; listedeki pencereyle aynı yazım.
describe('Ayrıntı: son durum notu (4293)', () => {
  const emir: Emir = { ...TEMEL, id: 9, emirNo: 'UE-000009', durum: 'planli' };
  const NOT = { id: 4, metin: 'Malzeme pazartesi', etiket: 'malzeme', kisiAdi: 'ORN-Kişi', zaman: '2026-12-08T08:00:00.000Z' } as const;
  const kutuBul = () => within(screen.getByRole('group', { name: 'Emrin özeti' })).getByText('Son durum', { selector: 'dt' }).closest('div') as HTMLElement;
  function kur(islemler: string[], kayitlar: unknown[] = [NOT]) {
    return sunucuKur({ ...OKUYUCU, islemler: [...OKUYUCU.islemler, ...islemler] as typeof OKUYUCU.islemler }, {
      [`GET /uretim-emirleri/${emir.id}`]: () => json(200, { emir, kayitlar: [], adimlar: [] } satisfies EmirAyrintiCevabi),
      [`GET /uretim-emirleri/${emir.id}/son-durum`]: () => json(200, { kayitlar }),
      [`POST /uretim-emirleri/${emir.id}/son-durum`]: () => json(200, { kayitlar }),
    });
  }

  it('güncel not, nedeni ve yazanı künyede; yazan basınca pencereyi açar ve gördüğü son kaydı gönderir', async () => {
    const istekler = kur(['uretim-emirleri.adim-durumu-yaz']);
    ac(ekran, `/uretim-emirleri/${emir.id}`);
    await screen.findByRole('heading', { name: emir.emirNo });
    expect(await within(screen.getByRole('group', { name: 'Emrin özeti' })).findByText('Malzeme pazartesi')).toBeTruthy();
    const kutu = kutuBul();
    expect(kutu.textContent).toContain('Malzeme bekliyor');
    expect(kutu.textContent).toContain('ORN-Kişi');
    fireEvent.click(within(kutu).getByRole('button', { name: 'UE-000009: son durum Malzeme pazartesi, yaz' }));
    const pencere = await screen.findByRole('dialog', { name: 'UE-000009 · Son durum' });
    // Pencere var olan not ve nedenle açılır.
    expect((within(pencere).getByLabelText('Not') as HTMLTextAreaElement).value).toBe('Malzeme pazartesi');
    expect((within(pencere).getByLabelText('Neden bekliyor (isteğe bağlı)') as HTMLSelectElement).value).toBe('malzeme');
    const gecmisOkumasi = () => istekler.filter((i) => i.yontem === 'GET' && i.yol === `/uretim-emirleri/${String(emir.id)}/son-durum`).length;
    const okumaOnce = gecmisOkumasi();
    fireEvent.change(within(pencere).getByLabelText('Not'), { target: { value: 'Geldi, başlanabilir' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await vi.waitFor(() => { expect(istekler.filter((i) => i.yontem === 'POST')).toHaveLength(1); });
    // Kaydet sonrası kutunun geçmiş okuması yenilenir.
    await vi.waitFor(() => { expect(gecmisOkumasi()).toBeGreaterThan(okumaOnce); });
    expect(istekler.find((i) => i.yontem === 'POST')?.govde).toEqual({ metin: 'Geldi, başlanabilir', etiket: 'malzeme', oncekiId: 4 });
  });

  it('kutu geçmişin en yeni kaydını gösterir; en yeni kayıt temizlenmişse yalnız "Yaz"', async () => {
    const ESKI = { ...NOT, id: 2, metin: 'Eski not', etiket: null, zaman: '2026-12-07T08:00:00.000Z' };
    kur(['uretim-emirleri.adim-durumu-yaz'], [NOT, ESKI]);
    ac(ekran, `/uretim-emirleri/${emir.id}`);
    await screen.findByRole('heading', { name: emir.emirNo });
    expect(await within(screen.getByRole('group', { name: 'Emrin özeti' })).findByText('Malzeme pazartesi')).toBeTruthy();
    expect(kutuBul().textContent).not.toContain('Eski not');
    cleanup(); vi.unstubAllGlobals();
    kur(['uretim-emirleri.adim-durumu-yaz'], [{ ...NOT, id: 5, metin: null, etiket: null }, NOT]);
    ac(ekran, `/uretim-emirleri/${emir.id}`);
    await screen.findByRole('heading', { name: emir.emirNo });
    expect(await within(kutuBul()).findByRole('button', { name: 'UE-000009: son durum yok, yaz' })).toBeTruthy();
    expect(kutuBul().textContent).not.toContain('Malzeme pazartesi');
  });

  it('notsuz emirde okuyucu çizgi görür, yazamaz; Adım Durumu okuması olmayan kutuyu görmez', async () => {
    kur([], []);
    ac(ekran, `/uretim-emirleri/${emir.id}`);
    await screen.findByRole('heading', { name: emir.emirNo });
    expect(await within(kutuBul()).findByText('—')).toBeTruthy();
    expect(within(kutuBul()).queryByRole('button')).toBeNull();
    cleanup(); vi.unstubAllGlobals();
    sunucuKur({ ...OKUYUCU, islemler: ['sayfa.malzeme'] as unknown as typeof OKUYUCU.islemler }, {
      [`GET /uretim-emirleri/${emir.id}`]: () => json(200, { emir, kayitlar: [], adimlar: [] } satisfies EmirAyrintiCevabi),
    });
    ac(ekran, `/uretim-emirleri/${emir.id}`);
    await screen.findByRole('heading', { name: emir.emirNo });
    expect(within(screen.getByRole('group', { name: 'Emrin özeti' })).queryByText('Son durum')).toBeNull();
  });
});
