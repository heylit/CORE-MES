import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import type { SmartesGonderCevabi, SmartesGonderimOnizlemesi } from '#paylasilan/sozlesme/smartes-elle-gonderim.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { useSmartesPlanBildirimi } from './SmartesIslemleri.tsx';
import { OKUYUCU, ac, json, sunucuKur } from './test-ortak.tsx';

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
  ({ isEmriId, opNo, ad: 'Torna', hal, smartesNo: null, farklar: [], neden: null, ...ek });
const ONIZLEME: SmartesGonderimOnizlemesi = { emirId: 1, emirNo: 'EM-1', baglantiAcik: true, elle: true, adimlar: [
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

  it('emir açma yetkisi olmayan rozeti görür, menüsü ve toplu gönderme düğmesi yoktur', async () => {
    kur(OKUYUCU);
    await waitFor(() => { expect(hucre('EM-1').textContent).toMatch(/Değişti, gönderilmedi/); });
    expect(within(hucre('EM-1')).queryByRole('button')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'SmartES\'e gitmeyen 2' }));
    expect(screen.queryByRole('button', { name: 'SmartES\'e gönder' })).toBeNull();
  });

  it('"SmartES\'e gitmeyen" süzgeci bekleyen adımı olan emirleri sayar; toplu gönderim yalnız o adımları yollar', async () => {
    const istekler = kur();
    fireEvent.click(await screen.findByRole('button', { name: 'SmartES\'e gitmeyen 2' }));
    expect(screen.queryByText('EM-3')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'SmartES\'e gönder' }));
    const pencere = await screen.findByRole('dialog', { name: 'SmartES\'e gitmeyen emirler' });
    expect(within(pencere).getByText('1 adım değişti, 1 adım gönderilmedi')).toBeTruthy();
    fireEvent.click(within(pencere).getByRole('button', { name: '2 emri gönder' }));
    await waitFor(() => { expect(gonderilen(istekler)).toEqual([{ isEmirleri: [12, 13, 22] }]); });
  });

  it('toplu gönderimde işareti kaldırılan emir gitmez; gitmeyen adım varsa ileti uyarıdır', async () => {
    const istekler = kur(GONDEREN, {}, { istenen: 1, atlanan: [{ isEmriId: 22, opNo: 20, emirNo: 'EM-2', neden: 'Emir kapalı' }] });
    fireEvent.click(await screen.findByRole('button', { name: 'SmartES\'e gitmeyen 2' }));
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
