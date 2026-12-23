import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI, type Istek } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// Ekran kapanınca bekleyen kayıt gönderilir; sonraki testin sunucusuna düşmesin diye bitmesi beklenir.
afterEach(async () => { cleanup(); await sessiz(50); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

// 4878: akış tablosunda satır bir adımdır; değerler yerinde yazılır, işaretli adımlar birlikte değişir. Veriler uydurmadır.
const BEKLE = { timeout: 4000 };
type Adim = ReturnType<typeof adimOrnegi>;
interface Govde { surum: number; adimlar: Record<string, unknown>[] }
const rotaYazmalari = (istekler: readonly Istek[]) => istekler.filter((i) => i.yontem === 'POST' && /^\/rota\/(urunler|revizyonlar)\//.test(i.yol));
const uc = [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] }), adimOrnegi({ id: 'o30', seq: 30, opNo: 30, ins: [] })];
const fason = adimOrnegi({ id: 'o40', seq: 40, opNo: 40, ins: [], stationId: null, fasonId: '5', fason: true, setup: null, proc: null, cycle: null, terminGun: null });

// Sunucu yeni adıma OP numarası verir ve kimliğini `o<OP no>` yapar. taslakta: açılışta taslak revizyon vardır.
// numarala: gerçek sunucu gibi her kayıtta OP numarası (ve kimlik) sıradan yeniden dizilir.
const kur = (adimlar: Adim[], { taslakta = false, kisi = YONETICI, numarala = false } = {}) => {
  const kayitlar: Govde[] = [];
  let taslak: Adim[] | null = taslakta ? adimlar : null;
  let surum = 1;
  const durum = () => {
    const d = rotaDurumu([revizyonOrnegi('71', 'A', 'yururlukte', 3, adimlar), ...(taslak ? [revizyonOrnegi('72', 'B', 'taslak', surum, taslak)] : [])]);
    return { ...d, fasonFirms: [{ id: '5', code: 'F-1', name: 'Örnek kaplama' }, { id: '6', code: 'F-2', name: 'Örnek ısıl işlem' }],
      stations: [...(d.stations ?? []), { ...d.stations![0]!, id: '32', code: 'FZ1', name: 'Freze 1' }] } as ReturnType<typeof rotaDurumu>;
  };
  const istekler = sunucuKur(kisi, {
    durum: () => json(200, durum()),
    yazmalar: {
      'POST /rota/urunler/11/taslak-ac': () => { taslak = adimlar; return json(200, { id: 72, durum: 'taslak', surum }); },
      'POST /rota/revizyonlar/72/kaydet': (g) => {
        const govde = g as Govde;
        kayitlar.push(govde);
        surum += 1;
        taslak = govde.adimlar.map((x, i) => {
          const opNo = numarala ? (i + 1) * 10 : (x.opNo as number | undefined) ?? 100 + i;
          return adimOrnegi({ id: `o${String(opNo)}`, seq: (i + 1) * 10, opNo, setup: x.ayarSuresiDk as number, proc: x.islemSuresiDk as number, ins: i === 0 ? uc[0]!.ins : [] });
        });
        return json(200, { id: 72, durum: 'taslak', surum });
      },
    },
  });
  return { istekler, kayitlar };
};
const tabloAc = async () => {
  rrAc('/recete-rota/schema');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  fireEvent.click(await within(bolge).findByRole('button', { name: /Akış tablosu/ }));
  return { bolge, tablo: await within(bolge).findByRole('region', { name: 'MM-0001 rotası' }) };
};
const kutu = (tablo: HTMLElement, ad: string) => within(tablo).getByLabelText(ad) as HTMLInputElement;
const yazVe = (alan: HTMLInputElement, deger: string, tus: string) => { alan.focus(); fireEvent.change(alan, { target: { value: deger } }); fireEvent.keyDown(alan, { key: tus }); };
const isaretle = (tablo: HTMLElement, op: number, shiftKey = false) => { fireEvent.click(kutu(tablo, `OP ${String(op)} işaretle`), { shiftKey }); };
const cubuk = (tablo: HTMLElement) => within(tablo).getByRole('group', { name: 'İşaretli adımlar' });
const sureler = (tablo: HTMLElement) => within(tablo).getAllByLabelText(/^OP \d+ İşlem dk$/).map((x) => (x as HTMLInputElement).value);
const sessiz = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });

describe('4878 adım tablosu: yerinde yazma', () => {
  it('satır bir adımdır; Enter ve oklar değeri yazıp aynı sütunda komşu satıra geçer, fason satırı atlanır; tek kayıtta hepsi gider', async () => {
    const { kayitlar, istekler } = kur([uc[0]!, { ...fason, id: 'o20', seq: 20, opNo: 20 }, uc[2]!]);
    const { tablo } = await tabloAc();
    expect(within(tablo).getAllByRole('row')).toHaveLength(4);
    expect(rotaYazmalari(istekler)).toEqual([]);
    yazVe(kutu(tablo, 'OP 10 İşlem dk'), '7', 'Enter');
    expect(document.activeElement).toBe(kutu(tablo, 'OP 30 İşlem dk'));
    yazVe(kutu(tablo, 'OP 30 İşlem dk'), '8,5', 'ArrowUp');
    expect(document.activeElement).toBe(kutu(tablo, 'OP 10 İşlem dk'));
    fireEvent.keyDown(kutu(tablo, 'OP 10 İşlem dk'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(kutu(tablo, 'OP 30 İşlem dk'));
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(kayitlar[0]?.adimlar.map((x) => x.islemSuresiDk)).toEqual([7, null, 8.5]);
  });

  it('geçersiz değerde imleç kutuda kalır, nedeni altında yazar, yazılmaz; Esc eski değere döner', async () => {
    const { istekler } = kur(uc);
    const { tablo } = await tabloAc();
    const alan = kutu(tablo, 'OP 10 İşlem dk');
    for (const [girdi, ileti] of [['-3', 'Eksi olamaz.'], ['abc', 'Sayı girin.'], ['99999999', 'En çok 99.999 olabilir.']] as const) {
      yazVe(alan, girdi, 'Enter');
      expect(document.activeElement).toBe(alan);
      expect((await within(tablo).findByRole('alert')).textContent).toBe(ileti);
    }
    fireEvent.keyDown(alan, { key: 'Escape' });
    expect(alan.value).toBe('5');
    expect(within(tablo).queryByRole('alert')).toBeNull();
    await sessiz(1000);
    expect(rotaYazmalari(istekler)).toEqual([]);
  });

  it('fason adımda firma ve termin satırdadır, süre kutusu yoktur', async () => {
    const { kayitlar } = kur([uc[0]!, fason]);
    const { tablo } = await tabloAc();
    expect(within(tablo).queryByLabelText('OP 40 İşlem dk')).toBeNull();
    fireEvent.change(kutu(tablo, 'OP 40 Fason firma'), { target: { value: '6' } });
    yazVe(kutu(tablo, 'OP 40 Termin gün'), '4', 'Enter');
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    expect(kayitlar[0]?.adimlar[1]).toMatchObject({ kaynak: { tur: 'fason', id: 6 }, terminGun: 4 });
  });

  it('yeni eklenen adım kaydedilip sunucudan numara alırken satırı yeniden kurulmaz: imleç ve yarım değer kalır', async () => {
    const { kayitlar } = kur([uc[0]!], { taslakta: true });
    const { bolge, tablo } = await tabloAc();
    fireEvent.click(within(tablo).getByRole('button', { name: /Adım ekle/ }));
    fireEvent.click(within(within(bolge).getByRole('complementary', { name: 'Operasyon paleti' })).getByRole('button', { name: /Tornalama/ }));
    const alan = kutu(tablo, 'OP 20 İşlem dk');
    alan.focus();
    fireEvent.change(alan, { target: { value: '12' } });
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    await waitFor(() => { expect(tablo.querySelector('[data-adim="o101"]')).not.toBeNull(); }, BEKLE);
    expect(document.activeElement).toBe(alan);
    expect(alan.isConnected).toBe(true);
    expect(alan.value).toBe('12');
  });

  it('dar ekranda da ayrıntı satırdan açılır: seçili satırda düğmesi vardır', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('max-width: 1023px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined }));
    kur(uc);
    const { bolge, tablo } = await tabloAc();
    expect(within(tablo).queryByRole('button', { name: /ayrıntısı$/ })).toBeNull();
    fireEvent.click(within(tablo).getByRole('button', { name: 'OP 20 Tornalama' }));
    fireEvent.click(within(tablo).getByRole('button', { name: 'OP 20 ayrıntısı' }));
    expect(within(bolge).getByRole('button', { name: 'Düzenleme paneli' }).getAttribute('aria-expanded')).toBe('true');
    expect((await within(bolge).findAllByText(/OP 20/)).length).toBeGreaterThan(0);
  });

  it('adımın adında Enter ayrıntı panelini açar', async () => {
    kur(uc);
    const { bolge, tablo } = await tabloAc();
    const panel = within(bolge).getByRole('button', { name: 'Düzenleme paneli' });
    fireEvent.click(within(tablo).getByRole('button', { name: 'OP 20 Tornalama' }));
    expect(panel.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(within(tablo).getByRole('button', { name: 'OP 20 Tornalama' }), { key: 'Enter' });
    expect(panel.getAttribute('aria-expanded')).toBe('true');
  });
});

describe('4878 adım tablosu: toplu değişiklik', () => {
  it('Shift ile aralık işaretlenir; istasyon ve süre birlikte yazılır, boş alan değişmez, fason atlanıp söylenir; Geri al hepsini tek adımda döndürür', async () => {
    const { kayitlar } = kur([...uc, fason], { taslakta: true });
    const { tablo } = await tabloAc();
    expect(within(tablo).queryByRole('group', { name: 'İşaretli adımlar' })).toBeNull();
    isaretle(tablo, 20); isaretle(tablo, 40, true);
    const c = cubuk(tablo);
    expect(c.textContent).toContain('3 adım işaretli');
    fireEvent.change(within(c).getByLabelText('Toplu istasyon'), { target: { value: '32' } });
    fireEvent.change(within(c).getByLabelText('Toplu İşlem dk'), { target: { value: '9' } });
    fireEvent.click(within(c).getByRole('button', { name: 'Uygula' }));
    expect(sureler(tablo)).toEqual(['5', '9', '9']);
    expect(kutu(tablo, 'OP 20 Hazırlık dk').value).toBe('30');
    expect(within(tablo).getAllByLabelText(/İstasyon$/).map((x) => (x as HTMLSelectElement).value)).toEqual(['31', '32', '32']);
    const bildirim = await screen.findByText('2 adım değişti; atölye dışında yapılan 1 adım atlandı.');
    fireEvent.click(within(bildirim.closest('[role]') as HTMLElement).getByRole('button', { name: 'Geri al' }));
    expect(sureler(tablo)).toEqual(['5', '5', '5']);
    await sessiz(1000);
    expect(kayitlar.at(-1)?.adimlar.map((x) => x.islemSuresiDk) ?? [5, 5, 5, null]).toEqual([5, 5, 5, null]);
  });

  it('yazıp doğrudan Uygula ya da Enter çalışır; hatalı sürede Uygula kapalıdır ve nedeni yazar', async () => {
    kur(uc);
    const { tablo } = await tabloAc();
    fireEvent.click(kutu(tablo, 'Bütün adımları işaretle'));
    const alan = within(cubuk(tablo)).getByLabelText('Toplu Hazırlık dk');
    fireEvent.change(alan, { target: { value: '-1' } });
    expect((within(cubuk(tablo)).getByRole('button', { name: 'Uygula' }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(cubuk(tablo)).getByRole('alert').textContent).toBe('Hazırlık: Eksi olamaz.');
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(kutu(tablo, 'OP 10 Hazırlık dk').value).toBe('30');
    fireEvent.change(alan, { target: { value: '15' } });
    fireEvent.keyDown(alan, { key: 'Enter' });
    expect(within(tablo).getAllByLabelText(/^OP \d+ Hazırlık dk$/).map((x) => (x as HTMLInputElement).value)).toEqual(['15', '15', '15']);
  });

  it('hepsi atölye dışındaysa yazmaz ve söyler', async () => {
    const { istekler } = kur([uc[0]!, fason]);
    const { tablo } = await tabloAc();
    isaretle(tablo, 40);
    fireEvent.change(within(cubuk(tablo)).getByLabelText('Toplu İşlem dk'), { target: { value: '9' } });
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'Uygula' }));
    expect(await screen.findByText('Seçilen adımlar atölye dışında yapılıyor; istasyon ve süre yazılmadı.')).toBeTruthy();
    await sessiz(1000);
    expect(rotaYazmalari(istekler)).toEqual([]);
  });

  it('taşıma ve silme taslakta birlikte olur; işaret taşınan adımda kalır, silme tek geri almayla döner', async () => {
    kur([uc[0]!, { ...uc[1]!, proc: 6 }, { ...uc[2]!, proc: 7 }], { taslakta: true });
    const { tablo } = await tabloAc();
    isaretle(tablo, 20); isaretle(tablo, 30);
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'İşaretli adımları yukarı taşı' }));
    expect(sureler(tablo)).toEqual(['6', '7', '5']);
    expect(kutu(tablo, 'OP 10 işaretle').checked && kutu(tablo, 'OP 20 işaretle').checked).toBe(true);
    expect((within(cubuk(tablo)).getByRole('button', { name: 'İşaretli adımları yukarı taşı' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'Sil' }));
    expect(sureler(tablo)).toEqual(['5']);
    expect(within(tablo).queryByRole('group', { name: 'İşaretli adımlar' })).toBeNull();
    const bildirim = await screen.findByText('2 adım silindi.');
    fireEvent.click(within(bildirim.closest('[role]') as HTMLElement).getByRole('button', { name: 'Geri al' }));
    expect(sureler(tablo)).toEqual(['6', '7', '5']);
  });

  it('taşıma kaydedilip OP numaraları yeniden dizilince işaret aynı adımda kalır', async () => {
    const { kayitlar } = kur([uc[0]!, { ...uc[1]!, proc: 6 }, { ...uc[2]!, proc: 7 }], { taslakta: true, numarala: true });
    const { tablo } = await tabloAc();
    const isaretliSure = () => [...tablo.querySelectorAll('tbody tr')].filter((x) => x.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked)
      .map((x) => x.querySelector<HTMLInputElement>('[data-alan="proc"]')?.value);
    isaretle(tablo, 20);
    for (const [n, yon, sira] of [[1, 'yukarı', ['6', '5', '7']], [2, 'aşağı', ['5', '6', '7']], [3, 'aşağı', ['5', '7', '6']], [4, 'yukarı', ['5', '6', '7']]] as const) {
      fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: `İşaretli adımları ${yon} taşı` }));
      await waitFor(() => { expect(kayitlar).toHaveLength(n); }, BEKLE);
      await sessiz(150);
      expect(sureler(tablo)).toEqual(sira);
      expect(isaretliSure(), `${String(n)}. kayıt`).toEqual(['6']);
    }
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'İşaretli adımları yukarı taşı' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(5); }, BEKLE);
    await sessiz(150);
    fireEvent.keyDown(tablo, { key: 'z', ctrlKey: true });
    await waitFor(() => { expect(sureler(tablo)).toEqual(['5', '6', '7']); }, BEKLE);
    expect(isaretliSure(), 'geri alma').toEqual(['6']);
    await waitFor(() => { expect(kayitlar).toHaveLength(6); }, BEKLE);
    // Sunucuda OP 10 artık 6 dakikalık adımdır: geri alma numaraları adımlarıyla gönderir.
    expect(kayitlar[5]?.adimlar.map((x) => [x.opNo, x.islemSuresiDk])).toEqual([[20, 5], [10, 6], [30, 7]]);
  }, 20000);

  // Tarayıcı bırakılana dek sürüklenen satırın adını taşır; arada biten kayıt o adımın numarasını başka adıma verir.
  it.each([['başka satıra', false, ['6', '7', '5']], ['çöp alanına', true, ['6', '7']]] as const)('kayıt bitmeden tutulup sonra bırakılan satır kendisidir: %s', async (_ad, cop, sonuc) => {
    const { kayitlar } = kur([uc[0]!, { ...uc[1]!, proc: 6 }, { ...uc[2]!, proc: 7 }], { taslakta: true, numarala: true });
    const { tablo } = await tabloAc();
    isaretle(tablo, 20);
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'İşaretli adımları yukarı taşı' }));
    expect(sureler(tablo)).toEqual(['6', '5', '7']);
    const veri = new Map<string, string>();
    const dataTransfer = { setData: (t: string, v: string) => { veri.set(t, v); }, getData: (t: string) => veri.get(t) ?? '', effectAllowed: '', dropEffect: '' };
    fireEvent.dragStart(tablo.querySelectorAll('tbody [draggable="true"]')[1]!, { dataTransfer });
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    await sessiz(150);
    const hedef = cop ? await screen.findByRole('region', { name: 'Adımı silmek için buraya sürükle' })
      : [...tablo.querySelectorAll('tbody tr')].find((x) => x.querySelector<HTMLInputElement>('[data-alan="proc"]')?.value === '7')!;
    fireEvent.dragOver(hedef, { dataTransfer }); fireEvent.drop(hedef, { dataTransfer });
    await waitFor(() => { expect(sureler(tablo)).toEqual(sonuc); }, BEKLE);
  }, 20000);

  it('reddedilen: yürürlükteyken toplu silme yazmaz, taslak ister', async () => {
    const { istekler } = kur(uc);
    const { tablo } = await tabloAc();
    isaretle(tablo, 20); isaretle(tablo, 30);
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'Sil' }));
    expect(await screen.findByText(/önce taslak aç/)).toBeTruthy();
    expect(sureler(tablo)).toHaveLength(3);
    await sessiz(1000);
    expect(rotaYazmalari(istekler)).toEqual([]);
  });

  it('reddedilen: yürürlükteyken toplu taşıma yazmaz, taslak ister', async () => {
    const { istekler } = kur([uc[0]!, { ...uc[1]!, proc: 6 }, uc[2]!]);
    const { tablo } = await tabloAc();
    const once = sureler(tablo);
    isaretle(tablo, 20);
    fireEvent.click(within(cubuk(tablo)).getByRole('button', { name: 'İşaretli adımları yukarı taşı' }));
    expect(await screen.findByText(/önce taslak aç/)).toBeTruthy();
    expect(sureler(tablo)).toEqual(once);
    await sessiz(1000);
    expect(rotaYazmalari(istekler)).toEqual([]);
  });

  it('reddedilen: yalnız okuyanda kutular kapalı; işaret, ekleme ve toplu çubuk yok', async () => {
    const { istekler } = kur(uc, { kisi: OKUYAN });
    const { tablo } = await tabloAc();
    expect(kutu(tablo, 'OP 10 Hazırlık dk').disabled && kutu(tablo, 'OP 10 İstasyon').disabled).toBe(true);
    expect(within(tablo).queryAllByRole('checkbox')).toEqual([]);
    expect(within(tablo).queryByRole('button', { name: /Adım ekle/ })).toBeNull();
    expect(rotaYazmalari(istekler)).toEqual([]);
  });
});
