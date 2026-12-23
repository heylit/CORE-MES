import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek } from '../test-ortak.tsx';

// 4718: son işlemi kalite istasyonunda olan iş terminalde sağlam yazılarak biter. Paket, adlar ve sayılar uydurmadır.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear(); });

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'KAL-1' };
const PAKET = {
  id: 'tmi-ie-81', no: 'UE-DENEME-81', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 30 · Son kontrol', machine: 'KAL-1',
  target: 5, cycle: 30, due: '', priority: 'normal', material: '', note: '', files: [], primary: '', plan: [], steps: [],
  status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { emirId: 81, isEmriId: 810, aql: { n: 5, ac: 0, re: 1 } },
};
const TESIS = { wcs: [{ id: 'KON', name: 'Deneme kontrol' }], sts: [{ id: 'KAL-1', name: 'Deneme kontrol', wc: 'KON', t: 'kalite' }], mcs: [] };
const YETKI = { v: { operator: ['page.op', 'prod.run', 'prod.fix', 'q.decide', 'q.meas', 'logi.req'] } };
const SECENEKLER = [{ deger: 'durdur', etiket: 'Durdur' }, { deger: 'sor', etiket: 'Sorarak geç' }, { deger: 'gec', etiket: 'Direkt geç' }];

const KARAR_NO = 'LOT-DENEME-1';
type Sonuc = Record<string, unknown> & { lotKarari?: object };
interface Sayim { cid?: string; kind?: string; delta?: number; toplu?: boolean }
const satirlar = <T,>(l: Istek[], tur: string) => l.filter((i) => i.yol === `/arkon/kayitlar/${tur}/ekle`).flatMap((i) => (i.govde as { satirlar?: T[] }).satirlar ?? []);
const sayimlar = (l: Istek[]) => satirlar<Sayim>(l, 'counts');

let bagli = true;
let kararReddi = false;
const yazilanlar: Sonuc[] = [];
function kur(kip: 'gec' | 'sor' | 'durdur' = 'gec'): Istek[] {
  bagli = true;
  kararReddi = false;
  yazilanlar.length = 0;
  const istekler = sunucuKur(ISTASYONLU, { belgeler: { pkgs: [{ kimlik: PAKET.id, surum: 1, govde: PAKET }], kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'perms', surum: 1, govde: YETKI }] } });
  const asil = globalThis.fetch;
  let sonuc: { surum: number; govde: Sonuc | null } = { surum: 900_000_000, govde: null };
  vi.stubGlobal('fetch', async (adres: string, istek?: RequestInit) => {
    if (!bagli) throw new TypeError('Failed to fetch');
    const a = String(adres);
    if (a.endsWith('/uretim-emirleri/terminal-kurallari')) {
      const ayar = { anahtar: 'uretim-emirleri.terminal-eksik-bitirme', tur: 'secim', deger: kip, baslik: 'B', aciklama: 'A', secenekler: SECENEKLER };
      return new Response(JSON.stringify({ ayarlar: [{ ayar, guncelleyen: null, zaman: null }], maddeler: [], yazabilir: false, gevsek: 0, sonYediGunGecis: 0 }), { status: 200 });
    }
    if (a.endsWith('/oturum/cihaz')) return new Response(JSON.stringify({ ortak: false }), { status: 200 });
    // Sonuç belgesi sunucudaki gibi saklanır; lot kararına sunucu karar kaydını basar, kararsız yazım kayıtlı kararı silmez.
    if (a.includes(`/arkon/belgeler/results/${PAKET.id}/yaz`)) {
      const govde = (JSON.parse(String(istek?.body)) as { govde: Sonuc }).govde;
      if (kararReddi && govde.lotKarari) return new Response(JSON.stringify({ hata: { kod: 'DOGRULAMA', ileti: 'Deneme reddi' } }), { status: 400 });
      yazilanlar.push(govde);
      const eski = sonuc.govde?.lotKarari;
      sonuc = { surum: sonuc.surum + 1, govde: govde.lotKarari ? { ...govde, lotKarari: { ...govde.lotKarari, kayit: { no: KARAR_NO, karar: 'Kabul' } } } : { ...govde, ...(eski ? { lotKarari: eski } : {}) } };
      return new Response(JSON.stringify({ sonuc: 'yazildi', surum: sonuc.surum }), { status: 200 });
    }
    if (a.includes(`/arkon/belgeler/results/${PAKET.id}`) && sonuc.govde) return new Response(JSON.stringify({ belge: sonuc }), { status: 200 });
    if (/\/uretim-emirleri\/81$/.test(a)) return new Response(JSON.stringify({ adimlar: [] }), { status: 200 });
    return asil(adres, istek);
  });
  arkonAc('/uretim-terminali');
  return istekler;
}


const grup = () => within(screen.getByRole('group', { name: 'İş durumu' }));
async function baslat(istekler: Istek[]): Promise<void> {
  expect(await screen.findByRole('heading', { name: /UE-DENEME-81/ }, { timeout: 10000 })).toBeTruthy();
  await new Promise((r) => setTimeout(r, 300));
  fireEvent.click(grup().getByRole('button', { name: /Başlat/ }));
  const k = await screen.findByRole('dialog', { name: 'Malzeme kartını okut' }, { timeout: 10000 });
  fireEvent.change(within(k).getByLabelText(/^Malzeme kartı$/), { target: { value: 'RP:5' } });
  fireEvent.click(within(k).getByRole('button', { name: /Kartla başlat/ }));
  await waitFor(() => { expect(satirlar<{ state?: string }>(istekler, 'events').some((e) => e.state === 'running')).toBe(true); }, { timeout: 10000 });
}
async function bitir(): Promise<void> {
  const b = await waitFor(() => grup().getByRole('button', { name: /Bitir/ }), { timeout: 10000 });
  fireEvent.click(b);
  fireEvent.click(b);
}
const bolum = (ad: string) => within(screen.getByRole('region', { name: ad }));
const lotKabul = async (adet?: string) => {
  await screen.findByRole('region', { name: 'Lot kararı' }, { timeout: 10000 });
  fireEvent.change(bolum('Lot kararı').getByLabelText('Bulunan Majör kusurlu'), { target: { value: '0' } });
  await waitFor(() => { expect(bolum('Lot kararı').getByLabelText('Kabul edilen adet')).toBeTruthy(); }, { timeout: 10000 });
  if (adet !== undefined) fireEvent.change(bolum('Lot kararı').getByLabelText('Kabul edilen adet'), { target: { value: adet } });
  fireEvent.click(bolum('Lot kararı').getByRole('button', { name: 'Kabul' }));
};

describe('4718 kalite istasyonunda sayım ve bitirme', () => {
  it('lot Kabul\'ü bütün parçayı tek toplu kayıtla yazar, kimliği karar kaydınındır; iş sorulmadan biter', async () => {
    const istekler = kur();
    await baslat(istekler);
    await lotKabul();
    await waitFor(() => { expect(sayimlar(istekler)).toEqual([expect.objectContaining({ kind: 'good', delta: 5, toplu: true, cid: `lot:${KARAR_NO}` })]); }, { timeout: 10000 });
    expect(bolum('Lot kararı').getByText(new RegExp(KARAR_NO))).toBeTruthy();
    expect(bolum('Sayım').getByText('Bütün parçalar yazıldı')).toBeTruthy();
    await bitir();
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    expect(sayimlar(istekler)).toHaveLength(1);
  }, 40000);

  it('kısmi kabulden sonra elle yazılan sağlam kendi kimliğini alır, karar kimliği sonraki kayda geçmez', async () => {
    const istekler = kur();
    await baslat(istekler);
    await lotKabul('2');
    await waitFor(() => { expect(sayimlar(istekler).at(-1)?.delta).toBe(2); }, { timeout: 10000 });
    for (const n of ['1', '2']) {
      fireEvent.change(await waitFor(() => bolum('Sayım').getByLabelText('Sağlam adet')), { target: { value: n } });
      fireEvent.click(bolum('Sayım').getByRole('button', { name: 'Sağlam yaz' }));
      await waitFor(() => { expect(sayimlar(istekler).at(-1)?.delta).toBe(Number(n)); }, { timeout: 10000 });
    }
    const kimlikler = sayimlar(istekler).map((s) => s.cid);
    expect(new Set(kimlikler).size).toBe(3);
    expect(kimlikler.map((k) => k?.startsWith('lot:'))).toEqual([true, false, false]);
  }, 40000);

  it('Uyarır kipinde de hiç parça yazılmadan Bitir sorar; onaylanmadan iş bitmez (reddedilen)', async () => {
    const istekler = kur('gec');
    await baslat(istekler);
    await bitir();
    const p = await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }, { timeout: 10000 });
    expect(p.textContent).toContain('5');
    expect(screen.queryByText('İş emri tamamlandı')).toBeNull();
    expect(satirlar<{ state?: string }>(istekler, 'events').some((e) => e.state === 'done')).toBe(false);
  }, 40000);

  // 4724: terminalin kendi ilerleme yazımı (burada bitirme) kuyrukta bekleyen kararı silmez.
  it('bağlantı yokken verilen lot kararı, ardından iş bitirilse de bağlantı gelince sunucuya gider', async () => {
    const istekler = kur();
    await baslat(istekler);
    await screen.findByRole('region', { name: 'Lot kararı' }, { timeout: 10000 });
    bagli = false;
    await lotKabul();
    await bitir();
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Hedefe ulaşılmadı' }, { timeout: 10000 })).getByRole('button', { name: 'Yine de bitir' }));
    expect(await screen.findByText('İş emri tamamlandı', undefined, { timeout: 10000 })).toBeTruthy();
    // İlerleme yazımı 1,5 sn gecikmelidir; karar kuyruktayken yazılsın.
    await new Promise((c) => setTimeout(c, 2000));
    expect(bolum('Lot kararı').getByText(/Karar gönderildi/)).toBeTruthy();
    bagli = true;
    expect(await bolum('Lot kararı').findByText(new RegExp(KARAR_NO), undefined, { timeout: 25000 })).toBeTruthy();
  }, 60000);

  it('bağlantı gelince sunucu kararı reddederse işin kuyruktaki ilerlemesi yine yazılır, karar yeniden sorulur', async () => {
    const istekler = kur();
    await baslat(istekler);
    await screen.findByRole('region', { name: 'Lot kararı' }, { timeout: 10000 });
    bagli = false;
    yazilanlar.length = 0;
    // Başlatmanın 1,5 sn gecikmeli ilerleme yazımı karardan önce kuyruğa girer.
    await new Promise((c) => setTimeout(c, 2000));
    await lotKabul();
    expect(await bolum('Lot kararı').findByText(/Karar gönderildi/, undefined, { timeout: 10000 })).toBeTruthy();
    kararReddi = true;
    bagli = true;
    expect(await bolum('Lot kararı').findByRole('button', { name: 'Kabul' }, { timeout: 25000 })).toBeTruthy();
    expect(yazilanlar.map((y) => [y['state'], y.lotKarari])).toContainEqual(['running', undefined]);
    expect(sayimlar(istekler)).toEqual([]);
  }, 60000);
});
