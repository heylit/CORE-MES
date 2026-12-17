import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Emir, EmirlerCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { UretimEmirleri } from './UretimEmirleri.tsx';
import { OKUYUCU, YAZAR, ac, json, sunucuKur } from './test-ortak.tsx';

const EMIR = {
  id: 1, emirNo: 'EM-1', durum: 'planli', parcaNo: 'DNM-001', parcaAd: 'Deneme mil', adet: 10, istasyon: { id: 3, ad: 'Deneme Tezgah 1' },
  acan: { id: 7, ad: 'Deneme Planlamaci' }, acilma: '2026-10-06T08:00:00+00:00', baslama: null, bitis: null, iptal: null, saglamAdet: null,
} satisfies Emir;
const isEmri = (id: number, opNo: number, ad: string, kaynak: string | null, durum: string, adaylar: { id: number; ad: string }[] = []) => ({
  id, opNo, sira: opNo / 10, ad, tip: { id: 1, ad, kod: 'TRN' }, kaynak: kaynak === null ? null : { tur: 'makine', id: id, kod: null, ad: kaynak },
  istasyon: { id: 3, kod: 'IST', ad: 'Deneme Istasyon' }, durum, ayarSuresiDk: null, birimSureDk: null, terminGun: null, fason: null,
  adaylar: adaylar.map((a) => ({ kaynak: { tur: 'makine', id: a.id, kod: null, ad: a.ad }, ayarSuresiDk: null, birimSureDk: null })),
});
const ayrinti = { emir: { id: 1, no: 'EM-1', surum: 4, isEmirleri: [isEmri(70, 10, 'Tornalama', 'Deneme Tezgah 1', 'calisiyor', [{ id: 82, ad: 'Deneme Tezgah 3' }]), isEmri(71, 20, 'Frezeleme', null, 'bekliyor')] } };
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('4549 liste satırında iş emirleri', () => {
  it('satır açılınca iş emirleri SmartES numarasıyla (emir no + op) gelir; veri yalnız açılınca okunur', async () => {
    const istekler = sunucuKur(OKUYUCU, {
      'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
      'GET /adimli-emirler/1': () => json(200, ayrinti),
    });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    expect(istekler.some((i) => i.yol === '/adimli-emirler/1')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const tablo = await screen.findByRole('table', { name: 'EM-1 iş emirleri' });
    const satirlar = within(tablo).getAllByRole('row').slice(1);
    const hucre = (r: HTMLElement, b: string) => r.querySelector(`td[data-baslik="${b}"]`)?.textContent;
    expect(satirlar.map((r) => hucre(r, 'İş emri no'))).toEqual(['EM-1-10', 'EM-1-20']);
    expect([hucre(satirlar[0]!, 'Makine / kişi'), hucre(satirlar[0]!, 'Durum')]).toEqual(['Deneme Tezgah 1+1', 'Çalışıyor']);
    expect(hucre(satirlar[1]!, 'Makine / kişi')).toMatch(/^—/);
  });
});

const makine = (id: number, kod: string, ad: string) => ({ id, kod, ad, aktif: true });
const MAKINELER = { makineler: [makine(70, 'DNM-T1', 'Deneme Tezgah 1'), makine(81, 'DNM-T2', 'Deneme Tezgah 2'), makine(82, 'DNM-T3', 'Deneme Tezgah 3'), { ...makine(83, 'DNM-T4', 'Deneme Tezgah 4'), aktif: false }] };
const bekleyen = { emir: { ...ayrinti.emir, isEmirleri: [ayrinti.emir.isEmirleri[0]!, { ...isEmri(72, 20, 'Frezeleme', 'Deneme Tezgah 1', 'bekliyor'), kaynak: { tur: 'makine', id: 70, kod: null, ad: 'Deneme Tezgah 1' } }] } };

async function pencereAc(kullanici: typeof YAZAR, veri: unknown, yollar: Record<string, (g: unknown) => Response> = {}, no = 'EM-1-20') {
  const istekler = sunucuKur(kullanici, {
    'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi),
    'GET /adimli-emirler/1': () => json(200, veri),
    'GET /makineler': () => json(200, MAKINELER),
    ...yollar,
  });
  ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
  await screen.findByText('EM-1');
  fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
  await screen.findByRole('table', { name: 'EM-1 iş emirleri' });
  fireEvent.click(screen.getByRole('button', { name: `${no} makineleri` }));
  const pencere = await screen.findByRole('dialog');
  await within(pencere).findByLabelText('DNM-T2 · Deneme Tezgah 2');
  return { istekler, pencere };
}

describe('4549 D3 iş emri makineleri', () => {
  it('okuyucu kalemi görmez; aday sayısı makinenin yanında +N', async () => {
    sunucuKur(OKUYUCU, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, ayrinti) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const tablo = await screen.findByRole('table', { name: 'EM-1 iş emirleri' });
    expect(within(tablo).getByText('+1')).toBeTruthy();
    expect(within(tablo).queryByRole('button', { name: /makineleri$/ })).toBeNull();
  });

  it('bekleyen iş emrinde aday seçilip kaydedilir: yalnız adim-adaylari, istek kimliğiyle; ana makine değişmeyince adim-kaynagi gitmez', async () => {
    const { istekler, pencere } = await pencereAc(YAZAR, bekleyen, { 'POST /adimli-emirler/1/adim-adaylari': () => json(200, bekleyen) });
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-adaylari']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, adaylar: [{ tur: 'makine', id: 81 }], surum: 4 });
    expect(yazilar[0]!.kimlik).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('ana makine değişince önce adim-kaynagi, adaylar onun döndürdüğü sürümle gider; yeni ana makine aday listesinden düşer', async () => {
    const yeni = { emir: { ...bekleyen.emir, surum: 5 } };
    const { istekler, pencere } = await pencereAc(YAZAR, bekleyen, {
      'POST /adimli-emirler/1/adim-kaynagi': () => json(200, yeni),
      'POST /adimli-emirler/1/adim-adaylari': () => json(200, yeni),
    });
    fireEvent.click(within(pencere).getByLabelText('DNM-T3 · Deneme Tezgah 3'));
    fireEvent.change(within(pencere).getByLabelText('Ana makine'), { target: { value: '82' } });
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const yazilar = istekler.filter((i) => i.yontem === 'POST');
    expect(yazilar.map((i) => i.yol)).toEqual(['/adimli-emirler/1/adim-kaynagi', '/adimli-emirler/1/adim-adaylari']);
    expect(yazilar[0]!.govde).toEqual({ opNo: 20, kaynak: { tur: 'makine', id: 82 }, surum: 4 });
    expect(yazilar[1]!.govde).toEqual({ opNo: 20, adaylar: [], surum: 5 });
    expect(yazilar.every((i) => typeof i.kimlik === 'string')).toBe(true);
  });

  it('çalışan iş emrinde ana makine seçilemez, adaylar değişir; ret pencerede yazılır', async () => {
    const { pencere } = await pencereAc(YAZAR, ayrinti, {
      'POST /adimli-emirler/1/adim-adaylari': () => json(409, { kod: 'CAKISMA', mesaj: 'Emir değişti.' }),
    }, 'EM-1-10');
    expect((within(pencere).getByLabelText('Ana makine') as HTMLSelectElement).disabled).toBe(true);
    expect((within(pencere).getByLabelText('DNM-T3 · Deneme Tezgah 3') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    expect((await within(pencere).findByRole('alert')).textContent).toContain('Emir değişti.');
  });

  it('kişi adayı pencerede görünmez ama kayıtta korunur; pasif makine aday olarak sunulmaz', async () => {
    const kisiAdayi = { kaynak: { tur: 'kisi', id: 9, kod: null, ad: 'Deneme Operator' }, ayarSuresiDk: null, birimSureDk: null };
    const veri = { emir: { ...bekleyen.emir, isEmirleri: [bekleyen.emir.isEmirleri[0]!, { ...bekleyen.emir.isEmirleri[1]!, adaylar: [kisiAdayi] }] } };
    const { istekler, pencere } = await pencereAc(YAZAR, veri, { 'POST /adimli-emirler/1/adim-adaylari': () => json(200, veri) });
    expect(within(pencere).queryByLabelText('DNM-T4 · Deneme Tezgah 4')).toBeNull();
    fireEvent.click(within(pencere).getByLabelText('DNM-T2 · Deneme Tezgah 2'));
    fireEvent.click(within(pencere).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(istekler.find((i) => i.yontem === 'POST')!.govde).toEqual({ opNo: 20, adaylar: [{ tur: 'makine', id: 81 }, { tur: 'kisi', id: 9 }], surum: 4 });
  });

  it('kalem yalnız bekleyen ya da çalışan, fason olmayan iş emrinde', async () => {
    const veri = { emir: { ...ayrinti.emir, isEmirleri: [
      isEmri(70, 10, 'Tornalama', 'Deneme Tezgah 1', 'tamam'),
      { ...isEmri(71, 20, 'Kaplama', 'Deneme Tezgah 2', 'bekliyor'), fason: { firma: { id: 5, ad: 'Deneme Fason' } } },
      { ...isEmri(72, 30, 'Frezeleme', 'Deneme Tezgah 3', 'bekliyor'), kaynak: { tur: 'makine', id: 82, kod: null, ad: 'Deneme Tezgah 3' } },
    ] } };
    sunucuKur(YAZAR, { 'GET /uretim-emirleri': () => json(200, { emirler: [EMIR] } satisfies EmirlerCevabi), 'GET /adimli-emirler/1': () => json(200, veri) });
    ac([{ yol: '/uretim-emirleri', ekran: UretimEmirleri }], '/uretim-emirleri');
    await screen.findByText('EM-1');
    fireEvent.click(screen.getByRole('button', { name: /^Aç: / }));
    const tablo = await screen.findByRole('table', { name: 'EM-1 iş emirleri' });
    expect(within(tablo).getAllByRole('button', { name: /makineleri$/ }).map((d) => d.getAttribute('aria-label'))).toEqual(['EM-1-30 makineleri']);
  });
});
