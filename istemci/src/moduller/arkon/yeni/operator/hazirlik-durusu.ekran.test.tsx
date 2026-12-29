import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { arkonAc, OPERATOR, sunucuKur, type Deneme, type Istek, type SahteSunucu } from '../test-ortak.tsx';

// Hazırlık sürerken duruş: iş başlamamış kalır, kayıt duruş olarak gider. Paket ve kişi adları uydurmadır.

const ISTASYONLU: Deneme = { ...OPERATOR, istasyon: 'IST-1' };
const TESIS = { wcs: [{ id: 'TAL', name: 'Deneme merkez' }], sts: [{ id: 'IST-1', name: 'Deneme tezgah', wc: 'TAL', t: 'cnc' }], mcs: [] };
const ID = 'tmi-ie-72';
const ARA = { timeout: 10000 };
type Satir = Record<string, unknown>;

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { value: 360, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 780, configurable: true });
});
afterEach(() => {
  cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); window.sessionStorage.clear();
  Reflect.deleteProperty(window, 'innerWidth'); Reflect.deleteProperty(window, 'innerHeight');
});

async function kur(tmi: Satir = {}, kayitEkle?: SahteSunucu['kayitEkle']) {
  const govde = {
    id: ID, no: 'UE-DENEME-72', opType: 'cnc', st: {}, partNo: 'DN-1', part: 'Deneme parça', rev: 'A', op: 'Op 10 · Torna', machine: 'IST-1', target: 20, cycle: 30, due: '', priority: 'normal',
    material: '', note: '', files: [], primary: '', plan: [], steps: [], status: 'published', version: 1, dirty: false, createdAt: 1, updatedAt: 2, publishedAt: 2, by: 'Deneme', tmi: { hal: 'queued', ...tmi },
  };
  const istekler = sunucuKur(ISTASYONLU, {
    belgeler: {
      pkgs: [{ kimlik: ID, surum: 1, govde }],
      kv: [{ kimlik: 'plant', surum: 1, govde: { v: TESIS } }, { kimlik: 'reasons', surum: 1, govde: { v: [{ code: 'D-01', l: 'Malzeme bekleniyor', i: 'truck', cat: 'u' }] } }],
    },
    kayitEkle: kayitEkle ?? ((_tur, satirlar) => ({ eklenen: satirlar.length })),
  });
  arkonAc('/uretim-terminali');
  await screen.findByRole('group', { name: 'İş eylemleri' }, ARA);
  await new Promise((r) => { setTimeout(r, 700); });
  return istekler;
}
const olaylar = (l: Istek[]) => l.filter((i) => i.yol === '/arkon/kayitlar/events/ekle').flatMap((i) => (i.govde as { satirlar: Satir[] }).satirlar);
const sonuclar = (l: Istek[]) => l.filter((i) => i.yol === `/arkon/belgeler/results/${ID}/yaz`).map((i) => (i.govde as { govde: Satir }).govde);
const dugme = (ad: RegExp) => within(screen.getByRole('group', { name: 'İş eylemleri' })).findByRole('button', { name: ad }, ARA);
// Büyük tuş, yazısı değişince kısa süre kilitlidir.
const bas = async (ad: RegExp) => { const b = await dugme(ad); await waitFor(() => { expect(b.hasAttribute('data-kilitli')).toBe(false); }, ARA); fireEvent.click(b); };
async function durdur() {
  await bas(/^Hazırlık/);
  await bas(/Durdur/);
  const pencere = await screen.findByRole('dialog', { name: 'Neden durdu?' }, ARA);
  fireEvent.click(await waitFor(() => { const b = pencere.querySelector<HTMLButtonElement>('.tc-dn-karo:not([data-kilitli])'); expect(b?.disabled).toBe(false); return b!; }, ARA));
}

describe('hazırlıkta duruş', () => {
  it('Durdur neden sorar; kayıt hazırlık duruşu olarak gider, iş başlamamış kalır; Hazırlığa devam hazırlığa döndürür', async () => {
    const istekler = await kur();
    await durdur();
    await dugme(/Hazırlığa devam/);
    await waitFor(() => { expect(olaylar(istekler).at(-1)).toMatchObject({ pkgId: ID, state: 'stopped', reason: 'D-01', hazirlik: true }); }, ARA);
    expect(screen.getAllByText('Hazırlık durdu').length).toBeGreaterThan(0);
    expect(screen.queryByText('Hazırlık yapılıyor')).toBeNull();
    expect(document.querySelector('.tc-ay1-dar')?.getAttribute('data-durum')).toBe('durdu');
    // Sonuç belgesi başlamış iş göstermez: öteki ekranlar işi hazırlıkta sayar.
    await waitFor(() => { expect(sonuclar(istekler).at(-1)?.['state']).toBe('setup'); }, ARA);
    expect(sonuclar(istekler).some((s) => s['state'] === 'stopped')).toBe(false);
    const once = olaylar(istekler).length;
    await bas(/Hazırlığa devam/);
    await dugme(/Durdur/);
    await waitFor(() => { expect(olaylar(istekler).length).toBe(once + 1); }, ARA);
    expect(olaylar(istekler).at(-1)).toMatchObject({ state: 'setup' });
    expect(olaylar(istekler).at(-1)).not.toHaveProperty('hazirlik');
    expect(screen.queryByText('Hazırlık durdu')).toBeNull();
    expect(document.querySelector('.tc-ay1-dar')?.getAttribute('data-durum')).toBe('ayar');
  }, 40000);

  it('duruştan doğrudan İşi Başlat işi başlatır', async () => {
    const istekler = await kur();
    await durdur();
    await bas(/İşi Başlat/);
    await waitFor(() => { expect(olaylar(istekler).at(-1)).toMatchObject({ state: 'running' }); }, ARA);
    expect(screen.queryByText('Hazırlık durdu')).toBeNull();
  }, 40000);

  it('CORE’da duran hazırlık sayfa açılınca durmuş gelir, yeniden kayıt gönderilmez', async () => {
    const istekler = await kur({ ayarYapildi: true, hazirlikDurusu: { neden: 'D-01', at: 5 } });
    await dugme(/Hazırlığa devam/);
    expect(screen.getAllByText('Hazırlık durdu').length).toBeGreaterThan(0);
    expect(document.querySelector('.tc-ie-bant')?.textContent).toContain('Malzeme bekleniyor');
    expect(screen.queryByText(/neden girilmedi/)).toBeNull();
    expect(olaylar(istekler)).toEqual([]);
  }, 40000);

  it('öteki cihaz önce durdurduysa ret bu ekranı "sırada" yapmaz: hazırlık durmuş kalır', async () => {
    const istekler = await kur({}, (tur, satirlar) => {
      const red = tur === 'events' ? satirlar.filter((s) => s['state'] === 'stopped').map((s) => ({ cid: s['cid'], ileti: 'Hazırlık zaten durmuş.', tmiDurum: 'queued', tmiHazirlik: 'durdu' })) : [];
      return { eklenen: satirlar.length, reddedilen: red, uyarilar: [] };
    });
    await durdur();
    await waitFor(() => { expect(olaylar(istekler).some((s) => s['state'] === 'stopped')).toBe(true); }, ARA);
    await new Promise((r) => { setTimeout(r, 1000); });
    expect(await dugme(/Hazırlığa devam/)).toBeTruthy();
    expect(screen.getAllByText('Hazırlık durdu').length).toBeGreaterThan(0);
  }, 40000);
});
