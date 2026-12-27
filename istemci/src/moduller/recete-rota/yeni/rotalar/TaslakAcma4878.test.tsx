import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { json, OKUYAN, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';
import { hucreyeBas, tabloAc, tabloHucresi, tabloSatiri } from './test-tablo.ts';

// 4878 a: Düzenle düğmesi yok; ilk değişiklik taslak açar, geri alma ekranın kendi açtığı taslağı siler. Sahte sunucu revizyonu, sürümü ve
// kimlikleri kendisi tutar (yeni adımın OP numarasını kayıtta verir); böylece "ilk hâle döndü" kimliğe değil içeriğe bakılarak sınanır.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

const BEKLE = { timeout: 4000 };
type Rev = ReturnType<typeof revizyonOrnegi>;
type AdimGovdesi = { opNo: number | null; islemSuresiDk: number | null };
const A = () => revizyonOrnegi('71', 'A', 'yururlukte', 3);
const eskiSurum = () => json(409, { kod: 'CAKISMA', mesaj: 'Kayıt başka yerde değişti.', ayrinti: { neden: 'eski-surum' } });

function sunucu(ilk: Rev[] = [A()], kisi = YONETICI, ekUrun: Rev[] = []) {
  const s = { revler: ilk, ek: ekUrun, no: 72, kes: null as string | null };
  const oku = () => {
    const d = rotaDurumu(s.revler);
    if (s.ek.length === 0) return d;
    return { ...d, items: [...d.items!, { ...d.items![0]!, id: '13', kayitNo: 13, code: 'ORN-YM-13', name: 'Örnek burç', type: 'yari' as const }],
      routes: { ...d.routes, 13: s.ek[0]!.data }, routeRevs: [...d.routeRevs!, ...s.ek] };
  };
  const bul = (id: number) => [...s.revler, ...s.ek].find((r) => r.id === String(id));
  const ac = (urun: string) => (g: unknown) => {
    if (s.kes === 'ac') return json(500, { kod: 'HATA', mesaj: 'Bağlantı koptu.' });
    const liste = urun === '11' ? s.revler : s.ek;
    if (liste.some((r) => r.status === 'taslak' || r.status === 'onay')) return json(409, { kod: 'CAKISMA', mesaj: 'Bu rotada açık bir taslak var.' });
    const kaynak = (g as { kaynak: { revizyonId?: number } }).kaynak.revizyonId;
    const adimlar = structuredClone(kaynak === undefined ? [] : bul(kaynak)!.data.steps);
    const id = s.no++;
    liste.push({ ...revizyonOrnegi(String(id), String.fromCharCode(65 + liste.length), 'taslak', 1, adimlar), itemId: urun });
    return json(200, { id, durum: 'taslak', surum: 1 });
  };
  const yazmalar: Record<string, (g: unknown) => Response> = { 'POST /rota/urunler/11/taslak-ac': ac('11'), 'POST /rota/urunler/13/taslak-ac': ac('13') };
  for (let id = 71; id < 90; id++) {
    yazmalar[`POST /rota/revizyonlar/${String(id)}/kaydet`] = (g) => {
      if (s.kes === 'kaydet') return json(500, { kod: 'HATA', mesaj: 'Bağlantı koptu.' });
      const r = bul(id)!; const v = g as { surum: number; adimlar: AdimGovdesi[] };
      if (r.status !== 'taslak') return json(409, { kod: 'CAKISMA', mesaj: 'Revizyon onay bekliyor; değişmez.' });
      if (v.surum !== r.surum) return eskiSurum();
      const eski = new Map(r.data.steps.map((x) => [x.opNo, x]));
      let son = Math.max(0, ...r.data.steps.map((x) => x.opNo ?? 0));
      r.data.steps = v.adimlar.map((x, i) => {
        const opNo = x.opNo ?? (son += 10);
        return { ...(eski.get(opNo) ?? adimOrnegi({ ins: [] })), id: `o${String(opNo)}`, opNo, seq: (i + 1) * 10, proc: x.islemSuresiDk };
      });
      r.surum++;
      return json(200, { id, durum: 'taslak', surum: r.surum });
    };
    yazmalar[`POST /rota/revizyonlar/${String(id)}/iptal`] = (g) => {
      if (s.kes === 'iptal') return json(500, { kod: 'HATA', mesaj: 'Bağlantı koptu.' });
      const r = bul(id)!;
      if ((g as { surum: number }).surum !== r.surum) return eskiSurum();
      s.revler = s.revler.filter((x) => x !== r); s.ek = s.ek.filter((x) => x !== r);
      return json(200, { id, durum: 'iptal', surum: r.surum + 1 });
    };
  }
  const istekler = sunucuKur(kisi, { durum: () => json(200, structuredClone(oku())), yazmalar });
  const yazilan = () => istekler.filter((i) => i.yontem === 'POST' && i.yol.startsWith('/rota/')).map((i) => i.yol.replace(/^\/rota\/(urunler|revizyonlar)\//, ''));
  return { s, istekler, yazilan };
}
const ac = async (op = 'OP 10 Tornalama') => {
  rrAc('/recete-rota/schema?urun=11');
  const bolge = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
  fireEvent.click((await within(bolge).findAllByRole('button', { name: op }))[0]!);
  return bolge;
};
const islem = (b: HTMLElement) => within(b).getByLabelText<HTMLInputElement>('İşlem / adet');
const sureYaz = (b: HTMLElement, v: string) => { const i = islem(b); fireEvent.focus(i); fireEvent.change(i, { target: { value: v } }); fireEvent.blur(i); };
const bant = (b: HTMLElement, kod = 'MM-0001') => within(b).queryByRole('group', { name: `${kod} taslağı` });
const geriAl = (b: HTMLElement) => { fireEvent.click(within(b).getByRole('button', { name: 'Geri al' })); };
const sessiz = (ms = 1100) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
const kaydedildi = async (b: HTMLElement) => {
  await waitFor(() => { expect(bant(b)).not.toBeNull(); }, BEKLE);
  await within(b).findByText(/taslağa kaydedildi/, undefined, BEKLE);
};

describe('4878 taslağı ilk değişiklik açar', () => {
  it('T1: bakmak, adım seçmek, sekme gezmek, alana girip çıkmak ve aynı değeri yazmak hiçbir istek göndermez', async () => {
    const { yazilan } = sunucu();
    const b = await ac();
    expect(islem(b).disabled).toBe(false);
    for (const t of within(b).getAllByRole('tab')) fireEvent.click(t);
    fireEvent.click(within(b).getAllByRole('tab')[0]!);
    sureYaz(b, '6'); fireEvent.change(islem(b), { target: { value: '5' } }); sureYaz(b, '5');
    await sessiz();
    expect(yazilan()).toEqual([]);
    expect(bant(b)).toBeNull();
    expect(within(b).queryByRole('button', { name: /^(Düzenle|Bitir)$/ })).toBeNull();
  }, 30000);

  it('T2, T4: ilk değişiklik tek taslak açar, tek kez kaydeder; bant sunucunun verdiği revizyonu yazar', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await kaydedildi(b);
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet']);
    expect(bant(b)!.textContent).toContain('Rev B taslağı açıldı, yürürlükteki Rev A değişmedi.');
    expect(within(bant(b)!).getByRole('button', { name: 'Geri al' })).toBeTruthy();
    expect(within(bant(b)!).getByRole('button', { name: 'Taslağı sil' })).toBeTruthy();
    expect(within(b).getAllByRole('button', { name: 'Geri al' })).toHaveLength(1);
    expect(s.revler[0]!.data.steps[0]!.proc).toBe(5);
    expect(s.revler[1]!.data.steps[0]!.proc).toBe(7);
  }, 30000);

  it('T3: art arda ve kayıt sürerken yapılan değişiklikler ikinci taslak açmaz, sonuncusu da kaydedilir', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7'); sureYaz(b, '8');
    await waitFor(() => { expect(yazilan()).toContain('11/taslak-ac'); }, BEKLE);
    sureYaz(b, '9');
    await waitFor(() => { expect(s.revler[1]?.data.steps[0]?.proc).toBe(9); }, BEKLE);
    expect(yazilan().filter((x) => x === '11/taslak-ac')).toHaveLength(1);
  }, 30000);

  it('T5: açık taslak varken değişiklik ona yazılır, bant çıkmaz', async () => {
    const { yazilan } = sunucu([A(), revizyonOrnegi('72', 'B', 'taslak', 4)]);
    const b = await ac();
    sureYaz(b, '7');
    await waitFor(() => { expect(yazilan()).toEqual(['72/kaydet']); }, BEKLE);
    expect(bant(b)).toBeNull();
  }, 30000);

  it('T6, E6: eski onaylı revizyon seçiliyken ilk değişiklik ondan taslak açar; bant kaynağı yazar, geri alınca o revizyona dönülür', async () => {
    const { istekler } = sunucu([revizyonOrnegi('70', 'A', 'onayli', 2, [adimOrnegi({ proc: 4 })]), { ...A(), no: 'B' }]);
    const b = await ac();
    fireEvent.change(within(b).getByRole('combobox', { name: /gösterilen revizyon/ }), { target: { value: '70' } });
    expect(islem(b).value).toBe('4');
    sureYaz(b, '7');
    await kaydedildi(b);
    expect(istekler.find((i) => i.yol === '/rota/urunler/11/taslak-ac')!.govde).toMatchObject({ kaynak: { tur: 'revizyon', revizyonId: 70 } });
    expect(bant(b)!.textContent).toContain('Rev C taslağı açıldı (Rev A içeriğinden), yürürlükteki Rev B değişmedi.');
    geriAl(b);
    await waitFor(() => { expect(bant(b)).toBeNull(); }, BEKLE);
    expect(within(b).getByRole<HTMLSelectElement>('combobox', { name: /gösterilen revizyon/ }).value).toBe('70');
  }, 30000);

  it('T7: yürürlükteyken silme ve taşıma yazmaz, nedenini söyler ve taslak açmayı önerir; ekleme taslağı açar', async () => {
    const iki = revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi(), adimOrnegi({ id: 'o20', seq: 20, opNo: 20, ins: [] })]);
    const { yazilan } = sunucu([iki]);
    const b = await ac();
    const kart = within(b).getAllByRole('button', { name: 'OP 10 Tornalama' })[0]!;
    fireEvent.keyDown(kart, { key: 'Delete' });
    expect(await screen.findByText('Adım silmek ve taşımak için önce taslak aç; yürürlükteki rota değişmedi.')).toBeTruthy();
    fireEvent.keyDown(kart, { key: 'ArrowRight', altKey: true, shiftKey: true });
    fireEvent.click(within(b).getByRole('button', { name: 'Adım işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Adımı sil/ }));
    await sessiz();
    expect(yazilan()).toEqual([]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Taslak aç' })[0]!);
    await waitFor(() => { expect(yazilan()).toEqual(['11/taslak-ac']); }, BEKLE);
    // Bilerek açılan taslakta silme çalışır, geri alma taslağı silmez (G2 kapsamı).
    await waitFor(() => { expect(within(b).getByRole<HTMLSelectElement>('combobox', { name: /gösterilen revizyon/ }).value).toBe('72'); }, BEKLE);
    expect(bant(b)).toBeNull();
    fireEvent.keyDown(within(b).getAllByRole('button', { name: 'OP 10 Tornalama' })[0]!, { key: 'Delete' });
    await waitFor(() => { expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet']); }, BEKLE);
    geriAl(b);
    await waitFor(() => { expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/kaydet']); }, BEKLE);
  }, 30000);

  it('T8: onay bekleyen revizyon kilitlidir; tuşlar onu taslağa çevirmez', async () => {
    const { yazilan } = sunucu([A(), revizyonOrnegi('72', 'B', 'onay', 4)]);
    const b = await ac();
    expect(islem(b).disabled).toBe(true);
    const kart = within(b).getAllByRole('button', { name: 'OP 10 Tornalama' })[0]!;
    fireEvent.keyDown(kart, { key: 'Delete' });
    fireEvent.keyDown(kart, { key: 'z', ctrlKey: true });
    await sessiz();
    expect(yazilan()).toEqual([]);
    expect(within(b).getAllByText(/^Rev B onay bekliyor; onaylanana/).length).toBeGreaterThan(0);
  }, 30000);

  it('T8: bekleyen değişiklik varken başkası onaya gönderirse kayıt onu geri çekmez; değer ekranda kalır, bırakılabilir', async () => {
    const { s, yazilan } = sunucu([A(), revizyonOrnegi('72', 'B', 'taslak', 4)]);
    const b = await ac();
    sureYaz(b, '7');
    s.revler[1]!.status = 'onay'; s.revler[1]!.surum = 5;
    await waitFor(() => { expect(within(b).getAllByText(/Revizyon onay bekliyor; değişmez/).length).toBeGreaterThan(0); }, BEKLE);
    await waitFor(() => { expect(islem(b).disabled).toBe(true); }, BEKLE);
    expect(islem(b).value).toBe('7');
    expect(yazilan()).toEqual(['72/kaydet']);
    fireEvent.click(within(b).getByRole('button', { name: 'Yeniden dene' }));
    await within(b).findByText(/Rev B onaya gönderilmiş; son değişikliğin kaydedilmedi/, undefined, BEKLE);
    expect(yazilan()).toEqual(['72/kaydet']);
    fireEvent.click(within(b).getByRole('button', { name: 'Değişikliği bırak' }));
    expect(islem(b).value).toBe('5');
  }, 30000);

  it('T9 reddedilen: yazma yetkisi olmayanda alanlar kapalı, ekleme ve silme yok', async () => {
    const { yazilan } = sunucu([A()], OKUYAN);
    const b = await ac();
    expect(islem(b).disabled).toBe(true);
    expect(within(b).queryByRole('button', { name: /Adım ekle|Operasyon ekle| sil$/ })).toBeNull();
    fireEvent.keyDown(within(b).getAllByRole('button', { name: 'OP 10 Tornalama' })[0]!, { key: 'Delete' });
    await sessiz();
    expect(yazilan()).toEqual([]);
  }, 30000);
});

describe('4878 geri alma', () => {
  it('G1: kayıttan önce geri alınınca istek gitmez, bant çıkmaz', async () => {
    const { yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    geriAl(b);
    await waitFor(() => { expect(islem(b).value).toBe('5'); });
    await sessiz();
    expect(yazilan()).toEqual([]);
    expect(bant(b)).toBeNull();
  }, 30000);

  it('G2, G4, E2: ekranın açtığı taslak ilk hâle dönünce silinir; Yinele yeni taslak açar, bant yeni numarayı yazar', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await kaydedildi(b);
    geriAl(b);
    expect(await screen.findByText('Değişiklikler geri alındı, Rev B taslağı silindi.', undefined, BEKLE)).toBeTruthy();
    expect(bant(b)).toBeNull();
    expect(s.revler).toHaveLength(1);
    await waitFor(() => { expect(islem(b).value).toBe('5'); });
    fireEvent.click(within(b).getByRole('button', { name: 'Yinele' }));
    await kaydedildi(b);
    expect(islem(b).value).toBe('7');
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/iptal', '11/taslak-ac', '73/kaydet']);
  }, 30000);

  it('G2: eklenen adım kaydedilip sunucudan yeni kimlik aldıktan sonra da geri alma ilk hâli tanır', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    fireEvent.focus(within(b).getByRole('combobox', { name: 'Operasyon ekle' }));
    fireEvent.click(within(screen.getByRole('listbox', { name: 'Operasyonlar' })).getByRole('option', { name: /Tornalama/ }));
    await kaydedildi(b);
    expect(s.revler[1]!.data.steps.map((x) => x.opNo)).toEqual([10, 20]);
    geriAl(b);
    await waitFor(() => { expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/iptal']); }, BEKLE);
  }, 30000);

  it('G3: taslak önceden vardıysa geri alma onu silmez, eski değeri yazar', async () => {
    const { s, yazilan } = sunucu([A(), revizyonOrnegi('72', 'B', 'taslak', 4)]);
    const b = await ac();
    sureYaz(b, '7');
    await waitFor(() => { expect(s.revler[1]!.data.steps[0]!.proc).toBe(7); }, BEKLE);
    await within(b).findByText(/taslağa kaydedildi/, undefined, BEKLE);
    geriAl(b);
    await waitFor(() => { expect(s.revler[1]!.data.steps[0]!.proc).toBe(5); }, BEKLE);
    expect(yazilan()).toEqual(['72/kaydet', '72/kaydet']);
  }, 30000);

  it('G5: taslağı başkası değiştirdiyse silme reddedilir, taslak durur, ileti söylenir', async () => {
    const { s } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await kaydedildi(b);
    s.revler[1]!.surum++; s.revler[1]!.data.steps[0]!.proc = 9;
    geriAl(b);
    await screen.findByText(/Taslak silinemedi: .*ekran güncellendi/, undefined, BEKLE);
    expect(s.revler).toHaveLength(2);
    await waitFor(() => { expect(islem(b).value).toBe('9'); }, BEKLE);
  }, 30000);

  it('G6: taslağa bu ekranın adımları dışında iş yazıldıysa (ekipman, şartname) geri alma taslağı silmez, eski değeri yazar', async () => {
    const { s, yazilan } = sunucu();
    const istemci = rrAc('/recete-rota/schema?urun=11');
    const b = await screen.findByRole('region', { name: 'Ürün ve rotalar' });
    fireEvent.click((await within(b).findAllByRole('button', { name: 'OP 10 Tornalama' }))[0]!);
    sureYaz(b, '7');
    await kaydedildi(b);
    s.revler[1]!.surum++;
    await act(async () => { await istemci.invalidateQueries(); });
    // Sorgu sonucu ekrana bir sonraki turda geçer.
    await sessiz(50);
    geriAl(b);
    await waitFor(() => { expect(s.revler[1]?.data.steps[0]?.proc).toBe(5); }, BEKLE);
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/kaydet']);
  }, 30000);

  it('G2 kapsamı: başka ürüne kopyayla bilerek açılan taslağı geri alma silmez', async () => {
    const ym = { ...revizyonOrnegi('81', 'A', 'yururlukte', 1, [adimOrnegi({ id: 'y10', ins: [], proc: 2 })]), itemId: '13' };
    const { s, yazilan } = sunucu([A()], YONETICI, [ym]);
    const b = await ac();
    fireEvent.click(within(b).getByRole('button', { name: 'Rota işlemleri' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rotayı başka ürüne kopyala' }));
    expect(within(b).getByRole<HTMLButtonElement>('button', { name: 'Kopyala ve aç' }).disabled).toBe(true);
    fireEvent.click(within(b).getByRole('button', { name: 'Hedef ürün' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Hedef ürün ara' }), { target: { value: 'ym-13' } });
    fireEvent.click(screen.getByRole('option', { name: /ORN-YM-13/ }));
    fireEvent.click(within(b).getByRole('button', { name: 'Kopyala ve aç' }));
    await waitFor(() => { expect(s.ek[1]?.data.steps[0]?.proc).toBe(5); }, BEKLE);
    await waitFor(() => { expect(within(b).getByRole('button', { name: 'Geri al' })).toBeTruthy(); }, BEKLE);
    expect(bant(b, 'ORN-YM-13')).toBeNull();
    geriAl(b);
    await waitFor(() => { expect(s.ek[1]?.data.steps[0]?.proc).toBe(2); }, BEKLE);
    expect(yazilan()).not.toContain('72/iptal');
  }, 30000);

  it('G7: kayıt sürerken geri alınca son durum ilk hâldir, taslak kalmaz', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await waitFor(() => { expect(yazilan()).toContain('11/taslak-ac'); }, { ...BEKLE, interval: 5 });
    geriAl(b);
    await waitFor(() => { expect(yazilan().at(-1)).toBe('72/iptal'); }, BEKLE);
    await sessiz();
    expect(s.revler).toHaveLength(1);
    expect(islem(b).value).toBe('5');
  }, 30000);

  it('G9, E10: Taslağı sil onay ister; bekleyen değişiklik yazılmaz, araya giren Geri al yeni taslak açmaz', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await kaydedildi(b);
    sureYaz(b, '8');
    fireEvent.click(within(bant(b)!).getByRole('button', { name: 'Taslağı sil' }));
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet']);
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Taslağı sil' }));
    const g = within(b).queryByRole('button', { name: 'Geri al' });
    if (g) fireEvent.click(g);
    await waitFor(() => { expect(s.revler).toHaveLength(1); }, BEKLE);
    await sessiz();
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/iptal']);
  }, 30000);

  it('E4: iki üründe ayrı taslak ve ayrı bant; geri alma yalnız kendi ürününü siler', async () => {
    const mm = revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi({ ins: [{ itemId: '13', qty: 1, scrap: 0 }] })]);
    const ym = { ...revizyonOrnegi('81', 'A', 'yururlukte', 1, [adimOrnegi({ id: 'y10', ins: [] })]), itemId: '13' };
    const { yazilan } = sunucu([mm], YONETICI, [ym]);
    const b = await ac();
    sureYaz(b, '7');
    await waitFor(() => { expect(b.querySelectorAll('[data-parca="taslak-bandi"]')).toHaveLength(1); }, BEKLE);
    // Tabloda iki ürünün de adımları alt alta durur; alt parçanın adımı satırından seçilir, ayrıntı alanından yazılır.
    const tablo = await tabloAc(b);
    hucreyeBas(tabloHucresi(tablo, tabloSatiri(tablo, 'OP 10', 'ORN-YM-13'), 'Operasyon'));
    if (!within(b).queryByLabelText('İşlem / adet')) fireEvent.click(within(b).getByRole('button', { name: 'Seçili adımın ayrıntısı' }));
    sureYaz(b, '8');
    await waitFor(() => { expect(b.querySelectorAll('[data-parca="taslak-bandi"]')).toHaveLength(2); }, BEKLE);
    await within(b).findByText(/taslağa kaydedildi/, undefined, BEKLE);
    fireEvent.click(within(bant(b, 'ORN-YM-13')!).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(bant(b, 'ORN-YM-13')).toBeNull(); }, BEKLE);
    expect(bant(b)).not.toBeNull();
    expect(yazilan().filter((x) => x.endsWith('/iptal'))).toHaveLength(1);
  }, 30000);
});

describe('4878 yazılamayan değişiklik', () => {
  it('H1: taslak açılıp kayıt düşerse değer kalır; yeniden deneme ikinci taslak açmaz', async () => {
    const { s, yazilan } = sunucu();
    s.kes = 'kaydet';
    const b = await ac();
    sureYaz(b, '7');
    await within(b).findByText(/Son değişiklik kaydedilemedi/, undefined, BEKLE);
    expect(islem(b).value).toBe('7');
    s.kes = null;
    fireEvent.click(within(b).getByRole('button', { name: 'Yeniden dene' }));
    await waitFor(() => { expect(s.revler[1]!.data.steps[0]!.proc).toBe(7); }, BEKLE);
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/kaydet']);
  }, 30000);

  it('E1: kayıt düştükten sonra geri alınca boş kalan taslak silinir; silme de düşerse bant durur ve söyler', async () => {
    const { s } = sunucu();
    s.kes = 'kaydet';
    const b = await ac();
    sureYaz(b, '7');
    await within(b).findByText(/Son değişiklik kaydedilemedi/, undefined, BEKLE);
    s.kes = 'iptal';
    geriAl(b);
    await within(b).findByText(/Taslak silinemedi/, undefined, BEKLE);
    expect(bant(b)).not.toBeNull();
    s.kes = null;
    fireEvent.click(within(b).getByRole('button', { name: 'Yeniden dene' }));
    await waitFor(() => { expect(s.revler).toHaveLength(1); }, BEKLE);
    await waitFor(() => { expect(bant(b)).toBeNull(); }, BEKLE);
  }, 30000);

  it('H2: aynı anda başkası taslak açtıysa onun taslağının üstüne yazılmaz', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    s.revler.push(revizyonOrnegi('80', 'B', 'taslak', 1, [adimOrnegi({ proc: 3 })]));
    await within(b).findByText(/açık bir taslak var/, undefined, BEKLE);
    await waitFor(() => { expect(within(b).getByRole<HTMLSelectElement>('combobox', { name: /gösterilen revizyon/ }).options).toHaveLength(2); }, BEKLE);
    sureYaz(b, '8');
    await within(b).findByText(/başka biri Rev B taslağını açmış/, undefined, BEKLE);
    expect(yazilan()).toEqual(['11/taslak-ac']);
    fireEvent.click(within(b).getByRole('button', { name: 'Değişikliği bırak' }));
    expect(islem(b).value).toBe('3');
  }, 30000);

  it('H3: başka bölüme geçince bekleyen değişiklik gönderilir; sekme kapanırken yalnız bekleyen varsa sorulur', async () => {
    const { s } = sunucu();
    const b = await ac();
    const kapat = () => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    expect(kapat()).toBe(false);
    sureYaz(b, '7');
    expect(kapat()).toBe(true);
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Deneme şeridi' })).getAllByRole('link').at(-1)!);
    await waitFor(() => { expect(s.revler[1]?.data.steps[0]?.proc).toBe(7); }, { timeout: 700 });
  }, 30000);

  it('H3: kayıt düştükten sonra başka bölüme geçilince değişiklik yeniden gönderilir', async () => {
    const { s } = sunucu();
    s.kes = 'kaydet';
    const b = await ac();
    sureYaz(b, '7');
    await within(b).findByText(/Son değişiklik kaydedilemedi/, undefined, BEKLE);
    s.kes = null;
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Deneme şeridi' })).getAllByRole('link').at(-1)!);
    await waitFor(() => { expect(s.revler[1]?.data.steps[0]?.proc).toBe(7); }, { timeout: 1500 });
  }, 30000);

  it('G2: açılan taslakta eski değer elle yazılınca taslak silinmez', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await kaydedildi(b);
    sureYaz(b, '5');
    await waitFor(() => { expect(s.revler[1]?.data.steps[0]?.proc).toBe(5); }, BEKLE);
    expect(yazilan()).toEqual(['11/taslak-ac', '72/kaydet', '72/kaydet']);
  }, 30000);

  it('E2: silme sürerken yinelenen değişiklik kaybolmaz', async () => {
    const { s, yazilan } = sunucu();
    const b = await ac();
    sureYaz(b, '7');
    await kaydedildi(b);
    geriAl(b);
    const yinele = within(b).getByRole('button', { name: 'Yinele' });
    for (let i = 0; i < 50 && !yazilan().includes('72/iptal'); i++) await Promise.resolve();
    fireEvent.click(yinele);
    await waitFor(() => { expect(s.revler.at(-1)?.data.steps[0]?.proc).toBe(7); }, BEKLE);
    expect(yazilan().slice(-3)).toEqual(['72/iptal', '11/taslak-ac', '73/kaydet']);
    await waitFor(() => { expect(islem(b).value).toBe('7'); }, BEKLE);
  }, 30000);
});
