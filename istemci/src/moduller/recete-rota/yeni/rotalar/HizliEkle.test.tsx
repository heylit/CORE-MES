import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 4878: adım süresiyle tek satırda yazılır, kutu açık kalır. Veriler uydurmadır.
const sessiz = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
afterEach(async () => { cleanup(); await sessiz(50); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });
const BEKLE = { timeout: 4000 };
type Adim = ReturnType<typeof adimOrnegi>;
interface Govde { adimlar: { opNo: number | null; operasyonTipiId: number; ayarSuresiDk: number | null; islemSuresiDk: number | null; terminGun: number | null; kaynak: unknown }[] }

const kur = (kisi = YONETICI, bas: Adim[] = [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] })]) => {
  const kayitlar: Govde[] = [];
  let taslak: Adim[] | null = null;
  let surum = 1;
  const durum = () => {
    const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, bas), ...(taslak ? [revizyonOrnegi('72', 'B', 'taslak', surum, taslak)] : [])]);
    const tor = d.opdefs![0]!;
    return { ...d, opdefs: [tor, { ...tor, id: '22', code: 'FREZE', abbr: 'FRZ', name: 'Frezeleme', setup: 15, cycle: 4 }, { ...tor, id: '23', code: 'FREZE5', abbr: 'F5E', name: '5 eksen freze' }] };
  };
  sunucuKur(kisi, {
    durum: () => json(200, durum()),
    yazmalar: {
      'POST /rota/urunler/11/taslak-ac': () => { taslak = bas; return json(200, { id: 72, durum: 'taslak', surum }); },
      'POST /rota/revizyonlar/72/kaydet': (g) => {
        const govde = g as Govde;
        kayitlar.push(govde);
        surum += 1;
        let yeniNo = Math.max(0, ...govde.adimlar.map((x) => x.opNo ?? 0));
        taslak = govde.adimlar.map((x, i) => {
          const opNo = x.opNo ?? (yeniNo += 10);
          return adimOrnegi({ id: `o${String(opNo)}`, seq: (i + 1) * 10, opNo, opId: String(x.operasyonTipiId), setup: x.ayarSuresiDk, proc: x.islemSuresiDk, ins: [] });
        });
        return json(200, { id: 72, durum: 'taslak', surum });
      },
    },
  });
  return { kayitlar };
};
const ac = async (gorunum: RegExp | null = /Akış tablosu/) => {
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  if (gorunum) fireEvent.click(await within(bolge).findByRole('button', { name: gorunum }));
  return bolge;
};
const kutu = (b: HTMLElement, name = 'Hızlı adım ekle') => within(b).findByRole<HTMLInputElement>('combobox', { name });
const yaz = (k: HTMLInputElement, v: string) => { k.focus(); fireEvent.change(k, { target: { value: v } }); };
const yazEnter = (k: HTMLInputElement, v: string) => { yaz(k, v); fireEvent.keyDown(k, { key: 'Enter' }); };
const ozet = (g: Govde | undefined) => g?.adimlar.map((x) => [x.opNo, x.operasyonTipiId, x.ayarSuresiDk, x.islemSuresiDk]);
const ipucu = (k: HTMLInputElement) => document.getElementById(k.getAttribute('aria-describedby') ?? '')?.textContent ?? '';

describe('4878 hızlı ekleme', () => {
  it('"FRZ 30 5" + Enter adımı süresiyle sona ekler; kutu boşalır, odakta kalır; art arda yazılanlar sırayla ve tek kayıtta gider', async () => {
    const { kayitlar } = kur();
    const k = await kutu(await ac());
    yaz(k, 'FRZ 30 5');
    expect(ipucu(k)).toBe('OP 20 ardına: Frezeleme, hazırlık 30 dk, işlem 5 dk. Enter ya da öneriye dokun.');
    fireEvent.keyDown(k, { key: 'Enter' });
    expect(k.value).toBe('');
    expect(document.activeElement).toBe(k);
    yazEnter(k, 'f5e 2,5');
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(ozet(kayitlar[0])).toEqual([[10, 21, 30, 5], [20, 21, 30, 5], [null, 22, 30, 5], [null, 23, 2.5, 5]]);
  });

  it('seçili adımın ardına girer; kayıt araya girip kimliği değiştirse de sıradaki onun ardına gelir', async () => {
    const { kayitlar } = kur();
    const b = await ac();
    const k = await kutu(b);
    fireEvent.click(within(b).getByRole('button', { name: 'OP 10 Tornalama' }));
    yazEnter(k, 'frz 1 1');
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    await sessiz(100);
    expect(ipucu(k)).toContain('OP 20 ardına');
    yazEnter(k, 'frz 2 2');
    await waitFor(() => { expect(kayitlar).toHaveLength(2); }, BEKLE);
    expect(kayitlar[1]?.adimlar.map((x) => x.ayarSuresiDk)).toEqual([30, 1, 2, 30]);
  });

  it('ok tuşları ve dokunma öneriden seçer; Esc yazıyı siler', async () => {
    const { kayitlar } = kur();
    const k = await kutu(await ac());
    yaz(k, 'freze');
    const oneriler = () => within(screen.getByRole('listbox', { name: 'Operasyon önerileri' })).getAllByRole('option');
    expect(oneriler().map((x) => x.getAttribute('aria-selected'))).toEqual(['true', 'false']);
    fireEvent.keyDown(k, { key: 'ArrowDown' });
    expect(k.getAttribute('aria-activedescendant')).toBe(oneriler()[1]?.id);
    fireEvent.keyDown(k, { key: 'Escape' });
    expect(k.value).toBe('');
    expect(screen.queryByRole('listbox', { name: 'Operasyon önerileri' })).toBeNull();
    yaz(k, 'freze 9');
    fireEvent.click(oneriler()[1]!);
    await waitFor(() => { expect(ozet(kayitlar[0])?.[2]).toEqual([null, 23, 9, 5]); }, BEKLE);
  });

  it('fason: istasyonsuz dış üretim adımı eklenir, sayı termin gündür', async () => {
    const { kayitlar } = kur();
    const k = await kutu(await ac());
    yaz(k, 'frz fason 7');
    expect(ipucu(k)).toContain('dış üretim, termin 7 gün');
    fireEvent.keyDown(k, { key: 'Enter' });
    await waitFor(() => { expect(kayitlar[0]?.adimlar[2]).toMatchObject({ kaynak: { tur: 'fason', id: null }, terminGun: 7 }); }, BEKLE);
  });

  it.each([
    ['xyz 5', 'Katalogda uyan operasyon yok.'], ['30 5', 'Önce operasyonu yaz: FRZ 30 5.'], ['frz 1 2 3', 'En çok iki sayı yazılır: hazırlık dk ve işlem dk.'],
    ['frz 100000', 'Hazırlık dk: En çok 99.999 olabilir.'], ['frz fason 1 2', 'Fasonda tek sayı yazılır: termin gün.'], ['frz fason 1,5', 'Termin gün: 1 ya da daha büyük tam sayı girin.'],
    ['frz fason 400', 'Termin gün: En çok 365 olabilir.'], ['frz 30 0', 'İşlem dk: Sıfırdan büyük olmalı.'],
    ['frz 5 100000', 'İşlem dk: En çok 99.999 olabilir.'],
  ])('reddedilen: "%s" eklenmez, nedeni yazar, yazı kalır', async (metin, neden) => {
    const { kayitlar } = kur();
    const k = await kutu(await ac());
    yazEnter(k, metin);
    expect(ipucu(k)).toBe(neden);
    expect(k.value).toBe(metin);
    await sessiz(900);
    expect(kayitlar).toHaveLength(0);
  });

  it('yatay hatta operasyon kutusu aynı yazıyı anlar; yalnız okuyanda yoktur', async () => {
    const { kayitlar } = kur();
    yazEnter(await kutu(await ac(null), 'Operasyon ekle'), 'frz 3 3');
    await waitFor(() => { expect(ozet(kayitlar[0])?.at(-1)).toEqual([null, 22, 3, 3]); }, BEKLE);
    cleanup();
    kur(OKUYAN);
    const b = await ac();
    await within(b).findByRole('region', { name: 'MM-0001 rotası' });
    expect(within(b).queryByRole('combobox', { name: 'Hızlı adım ekle' })).toBeNull();
  });
});
