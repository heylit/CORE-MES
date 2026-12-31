import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesGonderCevabi, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import type { SmartesSayilarCevabi, SmartesSayilariAlCevabi } from '#paylasilan/sozlesme/smartes-elle-sayim.ts';
import type { SmartesAdaylariCevabi, SmartesBagCevabi } from '#paylasilan/sozlesme/smartes-elle-esleme.ts';
import type { SmartesKapatmaDurumu, SmartesKapatmaOnizlemesi } from '#paylasilan/sozlesme/smartes-kapatma.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { SmartesIslemMenusu, useSmartesPlanBildirimi } from './SmartesIslemleri.tsx';
import { OKUYUCU, ac, filtrePaneli, json, sunucuKur } from './test-ortak.tsx';

// 5099: SmartES rozeti menü açar; gönderme yetkisi olmayan rozeti düğmesiz görür. Veriler uydurmadır.
const GONDEREN = { ...OKUYUCU, islemler: [...OKUYUCU.islemler, 'uretim-emirleri.emir-ac' as const] };
const PLANLI = {
  parcaNo: 'ORN-001', parcaAd: 'ORN mil', adet: 10, istasyon: { id: 3, ad: 'ORN Tezgah 1' }, acan: { id: 7, ad: 'ORN Planlamaci' }, durum: 'planli',
  acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
};
type Emir = SmartesEmirDurumlariCevabi['emirler'][number];
const adim = (isEmriId: number, opNo: number, durum: Emir['adimlar'][number]['durum'], ek: Partial<Emir['adimlar'][number]> = {}): Emir['adimlar'][number] =>
  ({ isEmriId, opNo, ad: 'Torna', durum, gonderilmez: null, smartesNo: null, neden: null, yazilamayan: null, ...ek });
const emir = (emirId: number, durum: Emir['toplam']['durum'], adimlar: Emir['adimlar']): Emir =>
  ({ emirId, devreye: null, toplam: { durum, gonderilmez: null, gonderilen: 0, toplam: adimlar.length, opNo: null, neden: null }, adimlar });
const DURUMLAR: Emir[] = [
  emir(1, 'degisti', [adim(11, 10, 'gonderildi', { smartesNo: 'EM-1-10' }), adim(12, 20, 'degisti', { smartesNo: 'EM-1-20', neden: 'Adet 40 → 50' }), adim(13, 30, 'gonderilmedi')]),
  // Toplam rozet duran adımı gösterir; gönderilmeyi bekleyen adımı yine süzgece girer.
  emir(2, 'durdu', [adim(21, 10, 'durdu', { smartesNo: 'EM-2-10', neden: 'ORN ret' }), adim(22, 20, 'gonderilmedi')]),
  emir(3, 'gonderildi', [adim(31, 10, 'gonderildi', { smartesNo: 'EM-3-10' })]),
  emir(4, 'sirada', [adim(41, 10, 'sirada')]),
  emir(5, 'smartesten', [adim(51, 10, 'smartesten', { smartesNo: 'ORN-W5' })]),
];
const satir = (isEmriId: number, opNo: number, hal: SmartesGonderimOnizlemesi['adimlar'][number]['hal'], ek: object = {}) =>
  ({ isEmriId, opNo, ad: 'Torna', hal, smartesNo: null, farklar: [], neden: null, parca: null, makineler: null, ...ek });
const ONIZLEME: SmartesGonderimOnizlemesi = { emirId: 1, emirNo: 'EM-1', baglantiAcik: true, elle: true, urun: { kod: 'ORN-001', ad: 'ORN mil' }, adimlar: [
  satir(11, 10, 'kucuk-degisim', { smartesNo: 'EM-1-10', farklar: [{ alan: 'Termin', eski: '01.12.2026', yeni: '15.12.2026' }] }),
  satir(12, 20, 'degisti', { smartesNo: 'EM-1-20', farklar: [{ alan: 'Adet', eski: '40', yeni: '50' }] }),
  satir(13, 30, 'yeni', { farklar: [{ alan: 'Adet', eski: null, yeni: '50' }] }),
  satir(14, 40, 'gitmez', { neden: 'Fason adım' }),
] };
const ekran = [{ yol: '/uretim-emirleri', ekran: () => <UretimEmirleri /> }];
const kur = (kisi: typeof OKUYUCU = GONDEREN, onizleme: Partial<SmartesGonderimOnizlemesi> = {}, sonuc: SmartesGonderCevabi = { istenen: 2, atlanan: [] }) => {
  const istekler = sunucuKur(kisi, {
    'GET /uretim-emirleri': () => json(200, { emirler: [1, 2, 3, 4, 5].map((id) => ({ ...PLANLI, id, emirNo: `EM-${String(id)}` })) }),
    'GET /smartes/emir-durumlari': () => json(200, { emirler: DURUMLAR } satisfies SmartesEmirDurumlariCevabi),
    'GET /smartes/gonderim/1': () => json(200, { ...ONIZLEME, ...onizleme }),
    'POST /smartes/gonder': () => json(200, sonuc),
  });
  ac(ekran, '/uretim-emirleri');
  return istekler;
};
const hucre = (no: string) => screen.getAllByRole('row').find((r) => within(r).queryByText(no))!.querySelector<HTMLElement>('td[data-baslik="SmartES"]')!;
const menuAc = async (no: string) => {
  await waitFor(() => { expect(within(hucre(no)).getByRole('button', { name: 'SmartES işlemleri' })).toBeTruthy(); });
  fireEvent.click(within(hucre(no)).getByRole('button', { name: 'SmartES işlemleri' }));
};
const gonderilen = (istekler: ReturnType<typeof sunucuKur>) => istekler.filter((i) => i.yol === '/smartes/gonder').map((i) => i.govde);

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

const gitmeyeneSuz = async () => { await screen.findByText('EM-1'); fireEvent.click(await within(filtrePaneli()).findByRole('button', { name: "SmartES'e gitmeyen 2" })); };

describe('5099 SmartES rozetinden gönderme', () => {
  it('rozet menü açar; pencere neyin değiştiğini eski ve yeni değerle gösterir, yalnız seçilen adımlar gider', async () => {
    const istekler = kur();
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Değişikliği gönder/ }));
    const pencere = await screen.findByRole('dialog', { name: /EM-1: SmartES'e gönder/ });
    await within(pencere).findByText('Adet 40 → 50');
    expect(within(pencere).getByText('Termin 01.12.2026 → 15.12.2026')).toBeTruthy();
    expect(within(pencere).getByText('Adet 50')).toBeTruthy();
    expect(within(pencere).getByText('Fason adım')).toBeTruthy();
    const kutu = (ad: string) => within(pencere).getByRole<HTMLInputElement>('checkbox', { name: ad });
    expect([kutu('OP 10 Torna').checked, kutu('OP 20 Torna').checked, kutu('OP 30 Torna').checked]).toEqual([false, true, true]);
    expect(within(pencere).queryByRole('checkbox', { name: 'OP 40 Torna' })).toBeNull();
    fireEvent.click(kutu('OP 10 Torna'));
    fireEvent.click(kutu('OP 30 Torna'));
    fireEvent.click(within(pencere).getByRole('button', { name: '2 adımı gönder' }));
    await waitFor(() => { expect(gonderilen(istekler)).toEqual([{ isEmirleri: [11, 12] }]); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(screen.getByText('2 adım SmartES\'e gönderiliyor.')).toBeTruthy();
  });

  it('5766: yarı mamulün adımları kendi başlığında ve rotasındaki OP ile; gidecek makine yazar, eksik makinenin sonucu söylenir', async () => {
    const parca = (dal: string, kod: string, rotaOpNo: number | null) => ({ dal, kod, ad: `ORN ${dal}`, rotaOpNo });
    const mk = (ad: string, smartesKod: string | null, secilen = true) => ({ ad, secilen, smartesKod });
    const istekler = kur(GONDEREN, { adimlar: [
      satir(21, 1010, 'yeni', { parca: parca('K1', 'ORN-YM1', 10), makineler: [mk('ORN Torna', 'T-01'), mk('ORN Torna 2', 'T-02', false), mk('ORN Torna 3', null, false)] }),
      satir(22, 1030, 'yeni', { parca: parca('K2', 'ORN-YM2', 10), makineler: [mk('ORN Freze', null)] }),
      satir(23, 1035, 'yeni', { parca: parca('K2', 'ORN-YM2', null), makineler: [mk('ORN Freze', null), mk('ORN Freze 2', 'F-02', false)] }),
      satir(24, 10, 'yeni', { makineler: [] }),
      satir(25, 20, 'gitmez', { neden: 'Fason adım' }),
    ] });
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Değişikliği gönder/ }));
    const pencere = await screen.findByRole('dialog', { name: /EM-1: SmartES'e gönder/ });
    await within(pencere).findByRole('checkbox', { name: 'OP 10 Torna (iş 1010)' });
    const satirlar = within(pencere).getAllByRole('row').slice(1).map((r) => r.querySelector('.tc-smartes-parca')?.textContent ?? r.querySelector('td')?.textContent);
    expect(satirlar).toEqual(['K1ORN-YM1ORN K1', 'OP 10 Torna (iş 1010)', 'K2ORN-YM2ORN K2', 'OP 10 Torna (iş 1030)', 'Torna (ek adım, iş 1035)', 'MamulORN-001ORN mil', 'OP 10 Torna', 'OP 20 Torna']);
    const makine = [...pencere.querySelectorAll('td[data-baslik="Makine"]')].map((h) => h.textContent);
    expect(makine).toEqual(['ORN Torna (T-01)Aday: ORN Torna 2 (T-02)', "ORN FrezeSmartES kodu yok, makinesiz giderMakineyi SmartES'te operatör seçer",
      'ORN FrezeSmartES kodu yok, yalnız aday giderAday: ORN Freze 2 (F-02)', "Makine seçilmediMakineyi SmartES'te operatör seçer", '—']);
    fireEvent.click(within(pencere).getByRole('button', { name: '4 adımı gönder' }));
    await waitFor(() => { expect(gonderilen(istekler)).toEqual([{ isEmirleri: [21, 22, 23, 24] }]); });
  });

  it('sırada olan emirde madde nedeniyle kapalıdır; bağlantı kapalıyken pencere söyler ve göndermez', async () => {
    kur(GONDEREN, { baglantiAcik: false });
    await menuAc('EM-4');
    const madde = await screen.findByRole('menuitem', { name: /SmartES'e gönder/ });
    expect([madde.getAttribute('aria-disabled'), madde.textContent?.includes('Zaten sırada')]).toEqual(['true', true]);
    fireEvent.keyDown(madde, { key: 'Escape' });
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Değişikliği gönder/ }));
    expect(await screen.findByText(/SmartES bağlantısı kapalı/)).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: '2 adımı gönder' }).disabled).toBe(true);
  });

  it('hiç kabul edilmemiş duran emirde madde "SmartES\'e gönder"dir; denenmiş numara değişiklik sayılmaz', async () => {
    kur();
    await menuAc('EM-2');
    expect(await screen.findByRole('menuitem', { name: /SmartES'e gönder/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Değişikliği gönder/ })).toBeNull();
  });

  it('emir açma yetkisi olmayan göndermeyi görmez, yalnız üretim sayılarına bakar; SmartES\'te işi olmayan emrin rozeti düğmesizdir', async () => {
    kur(OKUYUCU);
    await menuAc('EM-1');
    expect(screen.getAllByRole('menuitem').map((m) => m.textContent)).toEqual([expect.stringMatching(/Üretim sayılarını göster/)]);
    expect(within(hucre('EM-4')).queryByRole('button')).toBeNull();
    await gitmeyeneSuz();
    expect(screen.queryByRole('button', { name: 'SmartES\'e gönder' })).toBeNull();
  });

  it('"SmartES\'e gitmeyen" süzgeci bekleyen adımı olan emirleri sayar; toplu gönderim yalnız o adımları yollar', async () => {
    const istekler = kur();
    await gitmeyeneSuz();
    expect(screen.queryByText('EM-3')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'SmartES\'e gönder' }));
    const pencere = await screen.findByRole('dialog', { name: 'SmartES\'e gitmeyen emirler' });
    expect(within(pencere).getByText('1 adım değişti, 1 adım gönderilmedi')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '2 emri gönder' }));
    await waitFor(() => { expect(gonderilen(istekler)).toEqual([{ isEmirleri: [12, 13, 22] }]); });
  });

  it('toplu gönderimde işareti kaldırılan emir gitmez; gitmeyen adım varsa ileti uyarıdır', async () => {
    const istekler = kur(GONDEREN, {}, { istenen: 1, atlanan: [{ isEmriId: 22, opNo: 20, emirNo: 'EM-2', neden: 'Emir kapalı' }] });
    await gitmeyeneSuz();
    fireEvent.click(screen.getByRole('button', { name: 'SmartES\'e gönder' }));
    const pencere = await screen.findByRole('dialog', { name: 'SmartES\'e gitmeyen emirler' });
    fireEvent.click(within(pencere).getByRole('checkbox', { name: 'EM-1' }));
    fireEvent.click(within(pencere).getByRole('button', { name: '1 emri gönder' }));
    await waitFor(() => { expect(gonderilen(istekler)).toEqual([{ isEmirleri: [22] }]); });
    expect((await screen.findByText(/1 adım gitmedi: EM-2 OP 20, Emir kapalı/)).closest('[class*="bildirim-uyari"]')).not.toBeNull();
  });

  it('SmartES\'ten gelen emrin rozeti menü açmaz', async () => {
    kur();
    await waitFor(() => { expect(hucre('EM-5').textContent).toMatch(/SmartES yönetiyor/); });
    expect(within(hucre('EM-5')).queryByRole('button')).toBeNull();
    expect(within(hucre('EM-1')).getByRole('button', { name: 'SmartES işlemleri' })).toBeTruthy();
  });

  it('plana alınınca henüz gönderilmediği söylenir, tek tıkla yeni adımlar gider; gönderim otomatikse söylenmez', async () => {
    function Deneme() {
      const bildir = useSmartesPlanBildirimi();
      return useOturum().data ? <button type="button" onClick={() => { void bildir(1); }}>dene</button> : null;
    }
    const dene = async (elle: boolean) => {
      const istekler = sunucuKur(GONDEREN, { 'GET /smartes/gonderim/1': () => json(200, { ...ONIZLEME, elle }), 'POST /smartes/gonder': () => json(200, { istenen: 1, atlanan: [] }) });
      ac([{ yol: '/', ekran: Deneme }], '/');
      fireEvent.click(await screen.findByRole('button', { name: 'dene' }));
      await waitFor(() => { expect(istekler.some((i) => i.yol === '/smartes/gonderim/1')).toBe(true); });
      return istekler;
    };
    const istekler = await dene(true);
    fireEvent.click(await screen.findByRole('button', { name: 'SmartES\'e gönder' }));
    await waitFor(() => { expect(gonderilen(istekler)).toEqual([{ isEmirleri: [13] }]); });
    cleanup();
    await dene(false);
    expect(screen.queryByText(/henüz gönderilmedi/)).toBeNull();
  });
});

describe('5099 SmartES üretim sayıları', () => {
  const ALAN = { ...GONDEREN, islemler: [...GONDEREN.islemler, 'smartes.adet-onayla' as const] };
  const sayi = (isEmriId: number, opNo: number, ek: Partial<SmartesSayilarCevabi['adimlar'][number]> = {}): SmartesSayilarCevabi['adimlar'][number] => ({
    isEmriId, opNo, ad: 'Torna', smartesNo: `EM-1-${String(opNo)}`, smartes: { saglam: 24, hatali: 2 }, core: { saglam: 20, hatali: 0 }, bekleyen: 0, bekleyenNedenleri: [], neden: null, alinir: true, ...ek });
  const SAYILAR: SmartesSayilarCevabi = { emirId: 1, emirNo: 'EM-1', okunamadi: null, alinmaz: null, adimlar: [
    sayi(11, 10), sayi(12, 20, { smartes: { saglam: 0, hatali: 0 }, core: { saglam: 0, hatali: 0 } }), sayi(13, 30, { smartes: { saglam: null, hatali: null } }), sayi(14, 40, { smartesNo: null, smartes: null, neden: 'SmartES\'e gönderilmemiş' }),
  ] };
  const alCevabi = (ek: Partial<SmartesSayilariAlCevabi>): SmartesSayilariAlCevabi =>
    ({ okunan: '2026-12-25T09:00:00.000Z', devam: null, hata: null, hataliOkundu: true, yazilan: 0, onayda: 0, bekleyen: 0, yazilamayan: 0, ...ek });
  const sayilarKur = async (kisi: typeof OKUYUCU, sayilar: Partial<SmartesSayilarCevabi> = {}, cevaplar: (SmartesSayilariAlCevabi | null)[] = [], adimdan = false) => {
    const istekler = sunucuKur(kisi, {
      'GET /uretim-emirleri': () => json(200, { emirler: [{ ...PLANLI, id: 1, emirNo: 'EM-1' }] }),
      'GET /smartes/emir-durumlari': () => json(200, { emirler: DURUMLAR } satisfies SmartesEmirDurumlariCevabi),
      'GET /smartes/sayilar/1': () => json(200, { ...SAYILAR, ...sayilar }),
      'POST /smartes/sayilari-al': () => { const c = cevaplar.shift(); return c == null ? json(500, { kod: 'SUNUCU', mesaj: 'ORN kopma' }) : json(200, c); },
    });
    if (adimdan) {
      ac([{ yol: '/uretim-emirleri', ekran: () => <SmartesIslemMenusu bilgi={{ emirId: 1, adimlar: [DURUMLAR[0]!.adimlar[1]!] }} opNo={20} rozet={() => 'Rozet'} /> }], '/uretim-emirleri');
      fireEvent.click(await screen.findByRole('button', { name: 'OP 20 SmartES işlemleri' }));
    } else {
      ac(ekran, '/uretim-emirleri');
      await menuAc('EM-1');
    }
    fireEvent.click(await screen.findByRole('menuitem', { name: /Üretim sayılarını göster/ }));
    const pencere = await screen.findByRole('dialog', { name: /EM-1: SmartES üretim sayıları/ });
    return { istekler, pencere };
  };
  const satir = (pencere: HTMLElement, op: string) => within(pencere).getAllByRole('row').find((r) => r.textContent?.includes(op))!.textContent ?? '';

  it('fark sağlam ve hatalı ayrı yazılır; bilinmeyen adet sıfır görünmez, SmartES\'te olmayan adım listelenmez', async () => {
    const { pencere } = await sayilarKur(ALAN);
    expect(satir(pencere, 'OP 10')).toMatch(/\+4, \+2 hatalı/);
    expect(satir(pencere, 'OP 20')).toMatch(/Üretim kaydı yok/);
    expect(satir(pencere, 'OP 30')).toMatch(/——?.*—$/);
    expect(within(pencere).queryByText(/OP 40/)).toBeNull();
  });

  it('almak bitene kadar kaldığı yerden sürer; yazılan, onay bekleyen, bekleyen ve yazılamayan ayrı söylenir', async () => {
    const { istekler, pencere } = await sayilarKur(ALAN, {}, [
      alCevabi({ yazilan: 3, devam: '2026-12-20T09:00:00.000Z' }), alCevabi({ yazilan: 4, onayda: 5, bekleyen: 6, yazilamayan: 7 })]);
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sayıları CORE\'a al' }));
    await within(pencere).findByText('7 adet CORE\'a yazıldı.');
    for (const m of [/^5 adet onay bekliyor/, /^6 adet bekliyor/, /^7 adet yazılamadı/]) expect(within(pencere).getByText(m)).toBeTruthy();
    expect(istekler.filter((i) => i.yol === '/smartes/sayilari-al').map((i) => i.govde)).toEqual([{ emirId: 1, devam: null }, { emirId: 1, devam: '2026-12-20T09:00:00.000Z' }]);
  });

  it('adım rozetinden açılsa da alınacak bütün adımlar listelenir', async () => {
    const { istekler, pencere } = await sayilarKur(ALAN, {}, [alCevabi({ yazilan: 4 })], true);
    for (const op of ['OP 10', 'OP 20', 'OP 30']) expect(satir(pencere, op)).toContain('Torna');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sayıları CORE\'a al' }));
    await within(pencere).findByText('4 adet CORE\'a yazıldı.');
    expect(istekler.filter((i) => i.yol === '/smartes/sayilari-al').map((i) => i.govde)).toEqual([{ emirId: 1, devam: null }]);
  });

  it('sonraki parça düşerse o ana kadar yazılan söylenir; ilk istek düşerse yalnız hata çıkar', async () => {
    const { pencere } = await sayilarKur(ALAN, {}, [alCevabi({ yazilan: 3, devam: '2026-12-20T09:00:00.000Z' }), null, null]);
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sayıları CORE\'a al' }));
    await within(pencere).findByText('3 adet CORE\'a yazıldı.');
    expect(within(pencere).getByText(/anına kadar okundu, sonrası okunamadı: ORN kopma/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'Sayıları CORE\'a al' }));
    await within(pencere).findByText('ORN kopma');
    expect(within(pencere).queryByText(/adet CORE'a yazıldı/)).toBeNull();
  });

  it('hatalı adet bilinmiyorsa eşit sağlam "Aynı" sayılmaz', async () => {
    const { pencere } = await sayilarKur(ALAN, { adimlar: [sayi(11, 10, { smartes: { saglam: 20, hatali: null } })] });
    expect(satir(pencere, 'OP 10')).toMatch(/Sağlam aynı/);
  });

  it('telefonda farkı ya da notu olan adım önce gelir', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(max-width: 767px)', media: q, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const ayni = { smartes: { saglam: 5, hatali: 0 }, core: { saglam: 5, hatali: 0 } };
    const { pencere } = await sayilarKur(ALAN, { adimlar: [sayi(11, 10, ayni), sayi(12, 20, { ...ayni, neden: 'ORN not' }), sayi(13, 30)] }, [], true);
    expect(within(pencere).getAllByRole('row').flatMap((r) => /OP \d+/.exec(r.textContent ?? '')?.[0] ?? [])).toEqual(['OP 20', 'OP 30', 'OP 10']);
  });

  it('azalan adet düşüldü diye, kapalı hatalı okuması ayrıca söylenir', async () => {
    const { pencere } = await sayilarKur(ALAN, {}, [alCevabi({ yazilan: -2, hataliOkundu: false })]);
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sayıları CORE\'a al' }));
    await within(pencere).findByText('SmartES adedi azalmış: CORE\'dan 2 adet düşüldü.');
    expect(within(pencere).getByText('Hatalı adet okuması kapalı; hatalılar alınmadı.')).toBeTruthy();
  });

  it('okuma yarıda kalırsa nereye kadar okunduğu yazılır', async () => {
    const { pencere } = await sayilarKur(ALAN, {}, [alCevabi({ yazilan: 2, hata: 'SmartES yanıt vermedi' })]);
    fireEvent.click(await within(pencere).findByRole('button', { name: 'Sayıları CORE\'a al' }));
    expect(await within(pencere).findByText(/anına kadar okundu, sonrası okunamadı: SmartES yanıt vermedi/)).toBeTruthy();
  });

  it('alınamıyorsa düğme nedeniyle kapalıdır; alma yetkisi olmayan düğmeyi görmez', async () => {
    const { pencere } = await sayilarKur(ALAN, { alinmaz: 'SmartES sayım aktarımı kapalı' });
    expect((await within(pencere).findByRole<HTMLButtonElement>('button', { name: 'Sayıları CORE\'a al' })).disabled).toBe(true);
    expect(await within(pencere).findByText(/Sayılar alınamaz: SmartES sayım aktarımı kapalı/)).toBeTruthy();
    expect(within(pencere).queryByText(/yazılmamış adedi alınır/)).toBeNull();
    cleanup();
    const okuyan = await sayilarKur(OKUYUCU);
    await within(okuyan.pencere).findByText(/OP 10/);
    expect(within(okuyan.pencere).queryByRole('button', { name: 'Sayıları CORE\'a al' })).toBeNull();
  });
});

describe('5099 SmartES\'ten eşleme ve bağı koparma', () => {
  const YONETEN = { ...GONDEREN, islemler: [...GONDEREN.islemler, 'ayarlar.yaz' as const] };
  const aday = (smartesId: number, no: string, ek: Partial<SmartesAdaylariCevabi['adaylar'][number]> = {}): SmartesAdaylariCevabi['adaylar'][number] =>
    ({ smartesId, no, stok: 'ORN-001', operasyon: 'ORN-FRZ', istasyon: 'ORN Tezgah 1', adet: 50, uretilen: 0, tarih: '2026-12-20T08:00:00.000Z', engel: null, uyarilar: [], ...ek });
  const ADAYLAR = [aday(71, 'ORN-W1', { uretilen: 5 }), aday(72, 'ORN-W2', { uyarilar: ['Adet farklı: SmartES 40, CORE 50'] }), aday(73, 'ORN-W3', { engel: 'EM-9 OP 10 adımına bağlı' })];
  const bagKur = (kisi: typeof OKUYUCU, durumlar: Emir[], yazma: { esle?: () => ReturnType<typeof json>; kopar?: () => ReturnType<typeof json> } = {}) => {
    const cevap = (isEmriId: number) => () => json(200, { isEmriId, emirNo: 'EM-1', opNo: (isEmriId - 10) * 10, ad: 'Torna', stokNo: 'ORN-001', adet: 50, ara: 'ORN-001', fazlasiVar: false, adaylar: ADAYLAR } satisfies SmartesAdaylariCevabi);
    const bag = (isEmriId: number, smartesNo: string) => () => json(200, { isEmriId, emirNo: 'EM-1', opNo: (isEmriId - 10) * 10, ad: 'Torna', smartesNo, elle: true, bekleyen: 6, hareket: 2 } satisfies SmartesBagCevabi);
    const istekler = sunucuKur(kisi, {
      'GET /uretim-emirleri': () => json(200, { emirler: durumlar.map((d) => ({ ...PLANLI, id: d.emirId, emirNo: `EM-${String(d.emirId)}` })) }),
      'GET /smartes/emir-durumlari': () => json(200, { emirler: durumlar } satisfies SmartesEmirDurumlariCevabi),
      'GET /smartes/esleme-adaylari/11': cevap(11), 'GET /smartes/esleme-adaylari/13': cevap(13),
      'GET /smartes/bag/11': bag(11, 'EM-1-10'), 'GET /smartes/bag/12': bag(12, 'EM-1-20'),
      'POST /smartes/esle': yazma.esle ?? (() => json(200, { emirNo: 'EM-1', opNo: 30, smartesNo: 'ORN-W1', bekleyen: 5 })),
      'POST /smartes/bag-kopar': yazma.kopar ?? (() => json(200, { emirNo: 'EM-1', opNo: 20, smartesNo: 'EM-1-20', kapananSayim: 6, kapananHareket: 2 })),
    });
    ac(ekran, '/uretim-emirleri');
    return istekler;
  };
  const yazilan = (istekler: ReturnType<typeof sunucuKur>, yol: string) => istekler.filter((i) => i.yol === yol).map((i) => i.govde);
  const EM1 = DURUMLAR[0]!;
  const kopuk = emir(1, 'kopuk', [adim(11, 10, 'kopuk', { smartesNo: 'ORN-W1' })]);

  it('gitmemiş adım seçilen kayda eşlenir; engelli kayıt seçilemez, önceden üretilen ve uyarı söylenir', async () => {
    const istekler = bagKur(GONDEREN, [EM1]);
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: /SmartES'teki işle eşle/ }));
    const pencere = await screen.findByRole('dialog', { name: /EM-1: SmartES'teki işle eşle/ });
    const kayit = async (no: string) => within(pencere).findByRole<HTMLInputElement>('radio', { name: no });
    expect((await kayit('ORN-W3')).disabled).toBe(true);
    expect(within(pencere).getByText('Eşlenemez: EM-9 OP 10 adımına bağlı')).toBeTruthy();
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: 'İş seçin' }).disabled).toBe(true);
    expect(within(pencere).getAllByText(/^20\.12\.2026 /)).toHaveLength(3);
    fireEvent.click(await kayit('ORN-W2'));
    expect(within(pencere).getByText(/Adet farklı: SmartES 40, CORE 50\. Doğru kayıt/)).toBeTruthy();
    fireEvent.click(await kayit('ORN-W1'));
    expect(within(pencere).getByText(/önceden üretilmiş 5 adet var/)).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: 'ORN-W1 ile eşle' }));
    await waitFor(() => { expect(yazilan(istekler, '/smartes/esle')).toEqual([{ isEmriId: 13, smartesId: 71, no: 'ORN-W1' }]); });
    expect(await screen.findByText(/OP 30 SmartES'teki ORN-W1 kaydına eşlendi\. Önceden üretilmiş 5 adet bekliyor/)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('arama yalnız Ara denince okur ve eski seçimi bırakır; reddedilen eşlemede pencere açık kalır', async () => {
    const istekler = bagKur(GONDEREN, [EM1], { esle: () => json(409, { kod: 'cakisma', mesaj: 'ORN-W1 eşlenemez: ORN neden.' }) });
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: /SmartES'teki işle eşle/ }));
    const pencere = await screen.findByRole('dialog', { name: /SmartES'teki işle eşle/ });
    fireEvent.click(await within(pencere).findByRole('radio', { name: 'ORN-W1' }));
    const okunan = () => istekler.filter((i) => i.yol.startsWith('/smartes/esleme-adaylari/')).length;
    const once = okunan();
    fireEvent.change(within(pencere).getByRole('searchbox'), { target: { value: 'ORN-W' } });
    expect(okunan()).toBe(once);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Ara' }));
    await waitFor(() => { expect(okunan()).toBe(once + 1); });
    expect((await within(pencere).findByRole<HTMLInputElement>('radio', { name: 'ORN-W1' })).checked).toBe(false);
    fireEvent.click(within(pencere).getByRole('radio', { name: 'ORN-W1' }));
    fireEvent.click(within(pencere).getByRole('button', { name: 'ORN-W1 ile eşle' }));
    expect(await screen.findByText(/ORN-W1 eşlenemez: ORN neden/)).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  const koparAc = async () => {
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: /Bağı kopar/ }));
    const pencere = await screen.findByRole('dialog', { name: /SmartES bağını kopar/ });
    await within(pencere).findByText('EM-1-20');
    return pencere;
  };
  const isaretle = (pencere: HTMLElement, ad: string) => { fireEvent.click(within(pencere).getByRole('checkbox', { name: ad })); };

  it('bağ gerekçesiz koparılmaz; yalnız seçilen adımların gösterilen numarası gider, kapanacak sayım yazılır', async () => {
    const istekler = bagKur(YONETEN, [EM1]);
    const pencere = await koparAc();
    expect(within(pencere).getAllByText('2 kayıt, 6 adet')).toHaveLength(2);
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Adım seçin' }).disabled).toBe(true);
    isaretle(pencere, 'OP 20 Torna');
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağı kopar (1 adım)' }));
    expect(await within(pencere).findByText('Gerekçe yazın.')).toBeTruthy();
    expect(document.activeElement).toBe(within(pencere).getByRole('textbox', { name: /Gerekçe/ }));
    expect(yazilan(istekler, '/smartes/bag-kopar')).toEqual([]);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'ORN yanlış iş' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağı kopar (1 adım)' }));
    await waitFor(() => { expect(yazilan(istekler, '/smartes/bag-kopar')).toEqual([{ isEmriId: 12, no: 'EM-1-20', gerekce: 'ORN yanlış iş' }]); });
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
  });

  it('ikinci adımın bağı koparılamazsa birincinin koptuğu ve ikincinin nedeni yazılır, pencere açık kalır', async () => {
    let n = 0;
    const istekler = bagKur(YONETEN, [EM1], { kopar: () => (n++ === 0 ? json(200, { emirNo: 'EM-1', opNo: 10, smartesNo: 'EM-1-10', kapananSayim: 0, kapananHareket: 0 }) : json(409, { kod: 'cakisma', mesaj: 'ORN bağ değişti.' })) });
    const pencere = await koparAc();
    isaretle(pencere, 'OP 10 Torna');
    isaretle(pencere, 'OP 20 Torna');
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'ORN yanlış iş' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Bağı kopar (2 adım)' }));
    expect(await screen.findByText(/1 adımın bağı koparıldı\. OP 20: ORN bağ değişti/)).toBeTruthy();
    expect(yazilan(istekler, '/smartes/bag-kopar')).toHaveLength(2);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('koparma yalnız yöneticide; bağlı adımda eşle, bağsız adımda kopar nedeniyle kapalıdır', async () => {
    bagKur(GONDEREN, [emir(3, 'gonderildi', [adim(31, 10, 'gonderildi', { smartesNo: 'EM-3-10' })])]);
    await menuAc('EM-3');
    const esle = await screen.findByRole('menuitem', { name: /SmartES'teki işle eşle/ });
    expect([esle.getAttribute('aria-disabled'), esle.textContent?.includes('Eşlenecek adım yok')]).toEqual(['true', true]);
    expect(screen.queryByRole('menuitem', { name: /Bağı kopar/ })).toBeNull();
    cleanup();
    bagKur(YONETEN, [emir(3, 'gonderilmedi', [adim(31, 10, 'gonderilmedi')])]);
    await menuAc('EM-3');
    const kopar = await screen.findByRole('menuitem', { name: /Bağı kopar/ });
    expect([kopar.getAttribute('aria-disabled'), kopar.textContent?.includes('Bağlı adım yok')]).toEqual(['true', true]);
  });

  it('bağı koparılan adımın menüsü durur ve yeniden eşletir; "SmartES\'e gitmeyen" süzgecine girmez', async () => {
    bagKur(YONETEN, [kopuk]);
    await waitFor(() => { expect(within(hucre('EM-1')).getByText('Bağı koparıldı')).toBeTruthy(); });
    expect(screen.queryByRole('button', { name: /SmartES'e gitmeyen/ })).toBeNull();
    await menuAc('EM-1');
    const adlar = (await screen.findAllByRole('menuitem')).map((m) => [m.textContent, m.getAttribute('aria-disabled') === 'true']);
    expect(adlar.map(([, pasif]) => pasif)).toEqual([false, true, false, false, true, false]);
    expect(adlar[1]![0]).toMatch(/Üretim sayılarını göster.*Bağı koparıldı/);
    expect(adlar[2]![0]).toMatch(/SmartES'teki işle yeniden eşle/);
  });

  it('CORE\'da biten, SmartES\'te açık kalan adım öne çıkar; gönderilmez, bağı koparılabilir', async () => {
    bagKur(YONETEN, [emir(1, 'acik-kaldi', [adim(11, 10, 'acik-kaldi', { smartesNo: 'ORN-W1' })])]);
    await waitFor(() => { expect(within(hucre('EM-1')).getByText('SmartES\'te açık kaldı')).toBeTruthy(); });
    await menuAc('EM-1');
    const gonder = await screen.findByRole('menuitem', { name: /Değişikliği gönder/ });
    expect([gonder.getAttribute('aria-disabled'), gonder.textContent?.includes('Adım CORE\'da bitti')]).toEqual(['true', true]);
    expect(screen.getByRole('menuitem', { name: /Bağı kopar/ }).getAttribute('aria-disabled')).not.toBe('true');
  });
});

describe('5099 SmartES\'te pasife alma ve silme', () => {
  const YONETEN = { ...GONDEREN, islemler: [...GONDEREN.islemler, 'ayarlar.yaz' as const] };
  const kapatilan = (isEmriId: number, ek: Partial<SmartesKapatmaOnizlemesi['adimlar'][number]> = {}): SmartesKapatmaOnizlemesi['adimlar'][number] =>
    ({ isEmriId, opNo: (isEmriId - 10) * 10, ad: 'Torna', smartesNo: `EM-1-${String((isEmriId - 10) * 10)}`, kopuk: false, uretilen: 0, calisiyor: false, pasifEngeli: null, silmeEngeli: null, ...ek });
  const BAGLI = emir(1, 'gonderildi', [adim(11, 10, 'gonderildi', { smartesNo: 'EM-1-10' }), adim(12, 20, 'gonderildi', { smartesNo: 'EM-1-20' })]);
  type Durum = SmartesKapatmaDurumu['adimlar'][number];
  // Sonuç yoklaması sırayla verilen cevapları döner, sonuncusu kalır.
  const kapatKur = (adimlar: SmartesKapatmaOnizlemesi['adimlar'], sonuclar: Durum[][] = [], ek: { kisi?: typeof OKUYUCU; durum?: Emir; okunamadi?: string } = {}) => {
    let n = 0;
    const istekler = sunucuKur(ek.kisi ?? YONETEN, {
      'GET /uretim-emirleri': () => json(200, { emirler: [{ ...PLANLI, id: 1, emirNo: 'EM-1' }] }),
      'GET /smartes/emir-durumlari': () => json(200, { emirler: [ek.durum ?? BAGLI] } satisfies SmartesEmirDurumlariCevabi),
      'GET /smartes/kapatma/1': () => json(200, { emirId: 1, emirNo: 'EM-1', okunamadi: ek.okunamadi ?? null, adimlar } satisfies SmartesKapatmaOnizlemesi),
      'GET /smartes/kapatma-durumu/1': () => json(200, { adimlar: sonuclar[Math.min(n++, sonuclar.length - 1)] ?? [] } satisfies SmartesKapatmaDurumu),
      'POST /smartes/pasife-al': () => json(200, { istenen: 1 }), 'POST /smartes/sil': () => json(200, { istenen: 1 }),
    });
    ac(ekran, '/uretim-emirleri');
    return istekler;
  };
  const pencereAc = async (ad: RegExp) => {
    await menuAc('EM-1');
    fireEvent.click(await screen.findByRole('menuitem', { name: ad }));
    return screen.findByRole('dialog', { name: ad });
  };
  const yazilan = (istekler: ReturnType<typeof sunucuKur>) => istekler.filter((i) => i.yontem === 'POST').map((i) => [i.yol, i.govde]);
  const sonuc = (isEmriId: number, islem: Durum['islem'], durum: Durum['durum'], ileti: string | null = null): Durum => ({ isEmriId, opNo: (isEmriId - 10) * 10, islem, durum, ileti });

  it('pasife alma yalnız seçilen adımı gösterilen numarayla ister, sonucu bekler ve bitince kapanır', async () => {
    const istekler = kapatKur([kapatilan(11, { uretilen: 1250, calisiyor: true }), kapatilan(12)], [[sonuc(11, 'pasif', 'bekliyor')], [sonuc(11, 'pasif', 'tamam')]]);
    const pencere = await pencereAc(/SmartES'te pasife al/);
    fireEvent.click(await within(pencere).findByRole('checkbox', { name: 'OP 10 Torna' }));
    expect([within(pencere).getByText('1.250'), within(pencere).getByText('Kayıt yok'), within(pencere).getByText(/OP 10 Torna: SmartES'te şu an tezgâhta çalışılıyor/)]).toHaveLength(3);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Pasife al (1 adım)' }));
    expect(await within(pencere).findByText(/Pencereyi kapatabilirsiniz/)).toBeTruthy();
    expect(yazilan(istekler)).toEqual([['/smartes/pasife-al', { adimlar: [{ isEmriId: 11, no: 'EM-1-10' }] }]]);
    expect(await screen.findByText('1 adım SmartES\'te pasife alındı.', undefined, { timeout: 5_000 })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('üretimi olan adım silinemez, nedeni yazar; silme gerekçe ister, olmazsa neden pencerede kalır', async () => {
    const istekler = kapatKur([kapatilan(11, { uretilen: 50, silmeEngeli: 'üretim kaydı var' }), kapatilan(12)], [[sonuc(12, 'sil', 'hata', 'çalışma ya da duruş kaydı var; SmartES\'te pasif kaldı')]]);
    const pencere = await pencereAc(/SmartES'ten sil/);
    expect(await within(pencere).findByText('Silinemez: üretim kaydı var')).toBeTruthy();
    expect(within(pencere).queryByRole('checkbox', { name: 'OP 10 Torna' })).toBeNull();
    // Silinebilen tek adım seçili gelir.
    fireEvent.click(within(pencere).getByRole('button', { name: 'SmartES\'ten sil (1 adım)' }));
    expect(await within(pencere).findByText('Gerekçe yazın.')).toBeTruthy();
    expect(document.activeElement).toBe(within(pencere).getByRole('textbox', { name: /Gerekçe/ }));
    expect(yazilan(istekler)).toEqual([]);
    fireEvent.change(within(pencere).getByRole('textbox', { name: /Gerekçe/ }), { target: { value: 'ORN yanlış iş' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'SmartES\'ten sil (1 adım)' }));
    expect(await within(pencere).findByText(/Silinemedi\. OP 20: çalışma ya da duruş kaydı var; SmartES'te pasif kaldı/)).toBeTruthy();
    expect(yazilan(istekler)).toEqual([['/smartes/sil', { adimlar: [{ isEmriId: 12, no: 'EM-1-20' }], gerekce: 'ORN yanlış iş' }]]);
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Vazgeç' }).disabled).toBe(false);
  });

  it('SmartES okunamazsa nedeni yazar, seçim ve düğme açılmaz', async () => {
    kapatKur([kapatilan(11, { uretilen: null, pasifEngeli: 'SmartES okunamadı', silmeEngeli: 'SmartES okunamadı' })], [], { okunamadi: 'SmartES bağlantısı kapalı' });
    const pencere = await pencereAc(/SmartES'ten sil/);
    expect(await within(pencere).findByText('SmartES bağlantısı kapalı')).toBeTruthy();
    expect(within(pencere).getByRole<HTMLButtonElement>('button', { name: 'Adım seçin' }).disabled).toBe(true);
  });

  it('silme yalnız yöneticide; gönderen pasife alır; SmartES\'te işi olmayan ya da zaten pasif adımda maddeler nedeniyle kapalıdır', async () => {
    kapatKur([], [], { kisi: GONDEREN, durum: emir(1, 'pasif', [adim(11, 10, 'pasif', { smartesNo: 'EM-1-10' })]) });
    await menuAc('EM-1');
    const pasif = await screen.findByRole('menuitem', { name: /SmartES'te pasife al/ });
    expect([pasif.getAttribute('aria-disabled'), pasif.textContent?.includes('Zaten pasif')]).toEqual(['true', true]);
    expect(screen.queryByRole('menuitem', { name: /SmartES'ten sil/ })).toBeNull();
    cleanup();
    kapatKur([], [], { durum: emir(1, 'gonderilmedi', [adim(11, 10, 'gonderilmedi')]) });
    await menuAc('EM-1');
    for (const ad of [/SmartES'te pasife al/, /SmartES'ten sil/]) {
      const m = await screen.findByRole('menuitem', { name: ad });
      expect([m.getAttribute('aria-disabled'), m.textContent?.includes('SmartES\'te iş emri yok')]).toEqual(['true', true]);
    }
  });
});
