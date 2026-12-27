import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SartnameKopyasi } from '#paylasilan/sozlesme/rota.ts';
import { json, rrAc, sunucuKur, YONETICI } from '../test-ortak.tsx';
import type { SartnameKaynagi } from './kurallar.ts';
import { adimOrnegi, revizyonOrnegi, rotaDurumu } from './test-veri.ts';

// 5312 B: rota karşılaştırmasında ve kopyada şartname. Sahte sunucu şartnameyi gerçeği gibi kayıtla birlikte getirir; veriler uydurmadır.
const BEKLE = { timeout: 4000 };
const sessiz = (ms: number) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
afterEach(async () => { cleanup(); await sessiz(50); vi.unstubAllGlobals(); try { localStorage.clear(); } catch { /* test ortamında depo yoksa */ } });

type Rev = ReturnType<typeof revizyonOrnegi>;
interface Govde { surum: number; aciklama: string | null; adimlar: { opNo: number | null; islemSuresiDk: number | null; sartnameKaynagi?: SartnameKaynagi }[] }
const sartnameli = (opNo: number, degerler: Record<string, unknown>) => ({
  adimlar: [{ opNo, sartnameler: [{ sira: 1, degerler, eksikler: [], kapsamUyumsuz: false, sartname: { id: 7, kod: 'ISL-ORN', ad: 'Su verme ve temperleme' },
    yururlukte: { surumNo: 1, parametreler: [{ anahtar: 'sertlik', ad: 'Sertlik', tur: 'aralik', birim: 'HRC', varsayilan: null, adimdaDegisir: true }] } }] }],
});

function kur(revler: Rev[], o: { sartnameler?: Record<string, () => Response>; gelmeyen?: string[] } = {}) {
  const s = { revler, no: 72, kes: false };
  const kayitlar: Govde[] = [];
  const oku = () => {
    const d = rotaDurumu(s.revler);
    return { ...d, items: [...d.items!, { ...d.items!.find((x) => x.id === '11')!, id: '14', kayitNo: 14, code: 'MM-0014', name: 'Örnek kapak' }] };
  };
  const yazmalar: Record<string, (g: unknown) => Response> = {};
  for (const urun of ['11', '14']) {
    yazmalar[`POST /rota/urunler/${urun}/taslak-ac`] = (g) => {
      const kaynak = s.revler.find((r) => r.id === String((g as { kaynak: { revizyonId?: number } }).kaynak.revizyonId));
      const id = s.no++;
      s.revler = [...s.revler, { ...revizyonOrnegi(String(id), 'B', 'taslak', 1, structuredClone(kaynak?.data.steps ?? [])), itemId: urun }];
      return json(200, { id, durum: 'taslak', surum: 1 });
    };
  }
  for (let id = 71; id < 90; id++) {
    yazmalar[`GET /rota/revizyonlar/${String(id)}/sartnameler`] = () => o.sartnameler?.[id]?.() ?? json(200, { adimlar: [] });
    yazmalar[`POST /rota/revizyonlar/${String(id)}/kaydet`] = (g) => {
      const v = g as Govde; const r = s.revler.find((x) => x.id === String(id))!;
      kayitlar.push(v);
      if (s.kes) return json(500, { kod: 'HATA', mesaj: 'Bağlantı koptu.' });
      const eski = new Map(r.data.steps.map((x) => [x.opNo, x]));
      const gelen = v.adimlar.flatMap((x, i) => (x.opNo === null && x.sartnameKaynagi ? [(i + 1) * 10] : []));
      const gelmeyen = gelen.length === 0 ? [] : (o.gelmeyen ?? []).map((ad) => ({ opNo: gelen[0]!, adim: 'Tornalama', sartname: ad, neden: 'yayında değil' }));
      r.data = { ...r.data, steps: v.adimlar.map((x, i) => ({ ...(eski.get(x.opNo ?? -1) ?? adimOrnegi({ ins: [] })), id: `${r.itemId}-o${String((i + 1) * 10)}`, opNo: (i + 1) * 10, seq: (i + 1) * 10, proc: x.islemSuresiDk })) };
      r.note = `${v.aciklama ?? ''}${gelmeyen.length > 0 ? ' Gelmeyen şartname: deneme.' : ''}`.trim();
      r.surum++;
      const kopya: SartnameKopyasi = { gelen: gelen.length * 2, gelmeyen };
      return json(200, { id, durum: 'taslak', surum: r.surum, ...(gelen.length > 0 ? { sartnameKopyasi: kopya } : {}) });
    };
  }
  sunucuKur(YONETICI, { durum: () => json(200, structuredClone(oku())), yazmalar });
  return { s, kayitlar };
}
const ac = async (urun = '11') => { rrAc(`/recete-rota/schema?urun=${urun}`); return screen.findByRole('region', { name: 'Ürün ve rotalar' }); };
const menuAc = async (b: HTMLElement) => { fireEvent.click(await within(b).findByRole('button', { name: 'Rota işlemleri' }, BEKLE)); };
const A = () => revizyonOrnegi('71', 'A', 'yururlukte', 3, [adimOrnegi({ operasyonId: 501, ins: [] })]);
const B = () => revizyonOrnegi('72', 'B', 'taslak', 1, [adimOrnegi({ operasyonId: 501, ins: [] })]);

describe('5312 B: rota karşılaştırmasında şartname', () => {
  it('yalnız şartname değeri değişen taslakta fark sayılır ve eski, yeni değeriyle yazılır', async () => {
    kur([A(), B()], { sartnameler: { 71: () => json(200, sartnameli(10, { sertlik: [36, 40] })), 72: () => json(200, sartnameli(10, { sertlik: [38, 42] })) } });
    const b = await ac();
    await sessiz(100);
    await menuAc(b);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Yürürlükteki ile farkı (1)' }, BEKLE));
    expect(within(b).getByText('OP 10 Tornalama: Şartname: Su verme ve temperleme, 36 – 40 HRC → 38 – 42 HRC')).toBeTruthy();
    expect(within(b).queryByText('Fark yok.')).toBeNull();
  });

  it('şartnameler okunamazsa "Fark yok" ve sayı yazılmaz, okunamadığı söylenir', async () => {
    kur([A(), B()], { sartnameler: { 71: () => json(500, { kod: 'HATA', mesaj: 'Okunamadı.' }) } });
    const b = await ac();
    await sessiz(100);
    await menuAc(b);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Yürürlükteki ile farkı' }, BEKLE));
    expect(within(b).getByText('Şartnameler okunamadı; şartname farkı bu listede yok.')).toBeTruthy();
    expect(within(b).queryByText('Fark yok.')).toBeNull();
  });

  it('şartnamesi de aynı olan taslakta fark satırı menüde çıkmaz', async () => {
    kur([A(), B()], { sartnameler: { 71: () => json(200, sartnameli(10, { sertlik: [36, 40] })), 72: () => json(200, sartnameli(10, { sertlik: [36, 40] })) } });
    const b = await ac();
    await sessiz(100);
    await menuAc(b);
    expect(screen.queryByRole('menuitem', { name: /Yürürlükteki ile farkı/ })).toBeNull();
  });
});

describe('5312 B: kopyada şartname', () => {
  const kopyala = async (b: HTMLElement) => {
    await menuAc(b);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rotayı başka ürüne kopyala' }));
    fireEvent.click(within(b).getByRole('button', { name: 'Hedef ürün' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Hedef ürün ara' }), { target: { value: 'mm-0014' } });
    fireEvent.click(screen.getByRole('option', { name: /MM-0014/ }));
    fireEvent.click(within(b).getByRole('button', { name: 'Kopyala ve aç' }));
  };

  it('B6: kopya gösterilen revizyonu ve adımın oradaki numarasını kaynak yazar; bildirim kaçının geldiğini söyler', async () => {
    const { kayitlar } = kur([A(), B()]);
    const b = await ac();
    await kopyala(b);
    await screen.findByText(/MM-0014 taslağı MM-0001 rotasından kopyalandı\. 2 şartname adımlarıyla geldi\. Değiştir ve onayla\./, {}, BEKLE);
    expect(kayitlar).toHaveLength(1);
    expect(kayitlar[0]!.adimlar.map((x) => [x.opNo, x.sartnameKaynagi])).toEqual([[null, { revizyonId: 72, opNo: 10, operasyonId: 501 }]]);
    expect(within(b).queryByText('Kopyada gelmeyen şartname')).toBeNull();
  });

  it('B7: kayıt yarıda kalırsa kopyalandı denmez; yeniden denenince şartname kaynağı yine gider ve sonuç o zaman söylenir', async () => {
    const { s, kayitlar } = kur([A()], { gelmeyen: ['Belge istekleri'] });
    s.kes = true;
    const b = await ac();
    await kopyala(b);
    await waitFor(() => { expect(kayitlar).toHaveLength(1); }, BEKLE);
    const dene = await within(b).findByRole('button', { name: 'Yeniden dene' }, BEKLE);
    expect(document.body.textContent).not.toContain('kopyalandı');
    s.kes = false;
    fireEvent.click(dene);
    await screen.findByText('MM-0014 taslağı kopyalandı, 1 şartname gelmedi.', {}, BEKLE);
    expect(kayitlar.at(-1)!.adimlar[0]!.sartnameKaynagi).toEqual({ revizyonId: 71, opNo: 10, operasyonId: 501 });
    expect(within(b).getByText('OP 10 Tornalama: Şartname: Belge istekleri (yayında değil)')).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: 'Gelmeyen şartname listesini kapat' }));
    expect(within(b).queryByText('Kopyada gelmeyen şartname')).toBeNull();
  });

  it('B9: üründen alınan adım geri alınınca kutu ve nottaki cümle gider; yinelenince şartnamesi yeniden istenir', async () => {
    const kaynak = { ...revizyonOrnegi('81', 'A', 'yururlukte', 1, [adimOrnegi({ id: '14-o40', opNo: 40, proc: 9, ins: [] })]), itemId: '14' };
    const { kayitlar } = kur([A(), { ...B(), note: 'Deneme notu' }, kaynak], { gelmeyen: ['Belge istekleri'] });
    const b = await ac();
    await menuAc(b);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Şablon ya da üründen ekle' }));
    const p = await screen.findByRole('dialog', { name: 'Şablon ya da üründen ekle' }, BEKLE);
    fireEvent.click(await within(p).findByRole('radio', { name: /MM-0014/ }, BEKLE));
    fireEvent.click(within(p).getByRole('button', { name: /ekle$/i }));
    await screen.findByText('1 şartname adımıyla gelmedi; nedeni rotanın üstünde yazıyor.', {}, BEKLE);
    expect(kayitlar[0]!.adimlar.map((x) => [x.opNo, x.sartnameKaynagi])).toEqual([[10, undefined], [null, { revizyonId: 81, opNo: 40 }]]);
    expect(within(b).getByText('Kopyada gelmeyen şartname')).toBeTruthy();
    fireEvent.click(within(b).getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(2); }, BEKLE);
    expect(kayitlar[1]).toMatchObject({ aciklama: 'Deneme notu', adimlar: [{ opNo: 10 }] });
    expect(within(b).queryByText('Kopyada gelmeyen şartname')).toBeNull();
    await sessiz(50);
    fireEvent.click(within(b).getByRole('button', { name: 'Yinele' }));
    await waitFor(() => { expect(kayitlar).toHaveLength(3); }, BEKLE);
    expect(kayitlar[2]!.adimlar.map((x) => [x.opNo, x.sartnameKaynagi])).toEqual([[10, undefined], [null, { revizyonId: 81, opNo: 40 }]]);
  }, 20000);
});
