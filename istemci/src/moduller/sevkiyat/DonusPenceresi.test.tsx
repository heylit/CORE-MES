import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../ortak/arayuz/index.ts';
import type { GunPlaniCevabi, PlanRotasi, SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { bugun, gunKaydir } from './bicim.ts';
import { seferKagidi, sonucBekleyenler, sonucGovdesi } from './donus.ts';
import { SeferSatiri } from './SeferSatiri.tsx';
import { GUN_PLANI, isSatiri } from './test-verisi.ts';

const BUGUN = bugun(), ONAY = '2026-10-08T07:00:00.000+03:00';
// Kamyonet 1 yolda: 3 (al-bırak), 2 (alım), 1 (teslimat).
function yolda(rota: Partial<PlanRotasi> = {}, plan: Partial<GunPlaniCevabi> = {}): GunPlaniCevabi {
  return {
    ...GUN_PLANI, tarih: BUGUN, araclar: GUN_PLANI.araclar.map((a) => (a.id === 1 ? { ...a, plaka: '00 ORN 01' } : a)),
    isler: GUN_PLANI.isler.map((i) => ({ ...i, tarih: BUGUN, durum: i.id === 4 ? 'havuzda' as const : 'yolda' as const })),
    rotalar: GUN_PLANI.rotalar.map((r) => (r.aracId === 1 ? { ...r, onaylandi: ONAY, yolaCikis: ONAY, sofor: { id: 7, ad: 'ORN Şoför A', uyari: null }, ...rota } : r)), ...plan,
  };
}
const isi = (id: number) => ({ id, tarih: BUGUN, durum: 'yolda' as const, tetiklendi: null });
const kalem = (id: number, ek: Partial<SevkiyatIsi>): SevkiyatIsi => isSatiri({ anahtar: `kalem:${String(id)}`, kalemId: id * 10, kaynak: 'elle', yon: 'gelis', asama: 'yolda', durum: 'yolda', is: isi(id), tasima: 'biz', ...ek });
const URUN = kalem(1, { kaynak: 'urun', yon: 'gidis', asama: 'tamamlandi', malzemeAd: 'ORN mil', adet: '4.0000', birim: 'adet', olcu: 'Ø40x120', emirNo: 'ORN-UE-1' });
const LAMA = kalem(2, { elleTuru: 'malzeme', malzemeNo: null, malzemeAd: null, adet: null, aciklama: 'ORN lama · 40x10' });
const KALEMLER = [URUN, LAMA];
const kalemleri = (l: SevkiyatIsi[]) => (id: number) => l.filter((k) => k.is?.id === id);

interface Istek { yol: string; govde: Record<string, unknown> }
const TAM = ['sevkiyat.oku', 'sevkiyat.is-yaz', 'sevkiyat.onayla', 'stok.giris'];
// Sunucu gibi: sonucu yazılan iş plandan düşer; `red` işi reddedilir.
function ac(ilk: GunPlaniCevabi, { satirlar = KALEMLER, red = [], yetkiler = TAM, bitince }: { satirlar?: SevkiyatIsi[]; red?: number[]; yetkiler?: string[]; bitince?: Promise<void> } = {}): Istek[] {
  const yazilan: Istek[] = [], json = (g: unknown, status = 200) => new Response(JSON.stringify(g), { status });
  let veri = ilk;
  vi.stubGlobal('fetch', vi.fn(async (adres: string, ayar?: RequestInit) => {
    const yol = adres.replace('/api', '');
    if (ayar?.method === 'POST') {
      const id = Number(yol.split('/')[3]), govde = JSON.parse(String(ayar.body)) as Istek['govde'];
      yazilan.push({ yol, govde });
      await bitince;
      if (red.includes(id)) return json({ kod: 'GECERSIZ', mesaj: 'ORN reddedildi.' }, 400);
      const sonuc = govde.durum as 'tamamlandi' | 'yapilamadi';
      veri = { ...veri, isler: veri.isler.map((i) => (i.id === id ? { ...i, durum: sonuc === 'tamamlandi' ? 'tamamlandi' as const : 'havuzda' as const } : i)), sonuclar: [...veri.sonuclar, { aracId: 1, isId: id, sonuc, not: govde.not as string | null }] };
      return json({ is: veri.isler.find((i) => i.id === id), uyarilar: ['ORN stok uyarısı'] });
    }
    if (yol === '/oturum') return json({ kullanici: { id: 3, ad: 'ORN Kişi', islemler: yetkiler } });
    if (yol.startsWith('/sevkiyat/isler-tablosu')) return json({ satirlar });
    if (yol.startsWith('/sevkiyat/planlar/')) return json(veri);
    return json({ soforler: [], sonSoforler: [] });
  }));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><BildirimSaglayici><MemoryRouter><SeferSatiri veri={ilk} arac={ilk.araclar.find((a) => a.id === 1)!} kapali={false} /></MemoryRouter></BildirimSaglayici></QueryClientProvider>);
  return yazilan;
}
const pencereAc = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Döndü, sonucu gir' })); return within(await screen.findByRole('dialog', { name: 'Kamyonet 1: dönüş sonuçları' })); };
const sec = (p: ReturnType<typeof within>, ad: RegExp, value: string) => { fireEvent.change(p.getByRole('combobox', { name: ad }), { target: { value } }); };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Dönüş sonucu (5104 D5): hesaplar', () => {
  const idler = (v: GunPlaniCevabi, gun = BUGUN) => sonucBekleyenler(v, 1, gun).map((i) => i.id);
  it('K17: sonucu girilecekler yoldaki aracın sonuçsuz işleridir, iki uçlu iş bir kez; yola çıkmadan ve günü gelmeden girilmez', () => {
    expect(idler(yolda())).toEqual([3, 2, 1]);
    expect(idler(yolda({}, { sonuclar: [{ aracId: 1, isId: 2, sonuc: 'yapilamadi', not: null }] }))).toEqual([3, 1]);
    expect(idler(yolda({ yolaCikis: null }))).toEqual([]);
    expect(idler(yolda({ yolaCikis: null }, { onaylandi: ONAY }))).toEqual([3, 2, 1]);
    expect(idler(yolda(), gunKaydir(BUGUN, -1))).toEqual([]);
  });
  it('yeni sefer açıldıktan sonra sonucu geri alınan eski iş de girilebilir', () => {
    const v = yolda({ ogeler: [], yolaCikis: null, seferNo: 2 }, { oncekiSeferler: [{ aracId: 1, seferNo: 1, sofor: null, yolaCikis: ONAY, isler: [{ isId: 1, sonuc: null }, { isId: 2, sonuc: 'tamamlandi' }] }] });
    expect(idler(v)).toEqual([1]);
  });
  it('seçim iş durumu komutuna çevrilir; belli olmayan gönderilmez, elle neden kırpılır', () => {
    expect(['tamam', 'Vakit yetmedi', 'baska', 'bekle'].map((secim) => sonucGovdesi({ secim, neden: ' ORN yol kapalı ' }, BUGUN))).toEqual([
      { durum: 'tamamlandi', tarih: BUGUN, not: null }, { durum: 'yapilamadi', tarih: BUGUN, not: 'Vakit yetmedi' }, { durum: 'yapilamadi', tarih: BUGUN, not: 'ORN yol kapalı' }, null,
    ]);
  });
});

describe('Dönüş sonucu (5104 D5): pencere', () => {
  it('K17: bütün işler tek pencerede; yapılamayan nedeniyle, ötekiler tamam yazılır; siparişsiz malzemede mal kabul bağlantısı çıkar', async () => {
    const yazilan = ac(yolda()), p = await pencereAc();
    const tamamlar = (await p.findAllByRole('combobox')).map((s) => within(s).getAllByRole('option')[0]!.textContent);
    expect(tamamlar).toEqual(['Yapıldı', 'Alındı', 'Teslim edildi']);
    sec(p, /Örnek Müşteri A, ORN mil.*, ORN-UE-1 sonucu$/, 'Kapalıydı');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    expect(await screen.findByText(/stoğa girecekse mal kabulden siparişsiz giriş yapın/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mal kabulü aç' }).getAttribute('href')).toBe('/stok/mal-kabul');
    expect(yazilan).toEqual([3, 2, 1].map((id) => ({ yol: `/sevkiyat/isler/${String(id)}/durum`, govde: id === 1 ? { durum: 'yapilamadi', tarih: BUGUN, not: 'Kapalıydı' } : { durum: 'tamamlandi', tarih: BUGUN, not: null } })));
    expect(screen.getAllByText('ORN stok uyarısı')).toHaveLength(1);
  });

  it('açıklaması numara söylemeyen iş de emir numarasıyla ayrılır', async () => {
    const v = yolda();
    ac({ ...v, isler: v.isler.map((i) => (i.id === 1 ? { ...i, aciklama: 'ORN parça' } : i)) });
    const p = await pencereAc();
    expect(await p.findByRole('combobox', { name: 'Örnek Müşteri A, ORN parça, ORN-UE-1 sonucu' })).toBeTruthy();
  });

  it('yapılamadı seçilen alım özete girmez; mal kabul yetkisi olmayana bağlantı çıkmaz', async () => {
    ac(yolda());
    let p = await pencereAc();
    await p.findAllByRole('combobox');
    sec(p, /Tedarikçi C/, 'Kapalıydı');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    cleanup();
    ac(yolda(), { yetkiler: TAM.filter((y) => y !== 'stok.giris') }); p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    expect(await screen.findByText(/siparişsiz giriş yapın/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Mal kabulü aç' })).toBeNull();
  });

  it('K17, K20: evrak ve araç bakımında sonuç "Yapıldı"dır; kâğıtta araç işi "Yap" yazar, ikisinde de ağırlık yazmaz', async () => {
    const evrak = kalem(1, { yon: 'gidis', elleTuru: 'evrak', malzemeNo: null, malzemeAd: null, adet: null, aciklama: 'ORN sözleşme' }), bakim = kalem(2, { yon: 'gidis', elleTuru: 'arac', malzemeNo: null, malzemeAd: null, adet: null, aciklama: 'ORN lastik' });
    ac(yolda(), { satirlar: [evrak, bakim] });
    const p = await pencereAc();
    await p.findAllByRole('combobox');
    for (const ad of [/ORN sözleşme/, /ORN lastik/]) expect(within(p.getByRole('combobox', { name: ad })).getAllByRole('option')[0]!.textContent).toBe('Yapıldı');
    const isler = seferKagidi(yolda(), 1, kalemleri([evrak, bakim]))!.duraklar.flatMap((d) => d.isler).filter((i) => i.id !== 3);
    expect(isler.map((i) => [i.yap, i.mal, i.alt])).toEqual([['Yap', 'ORN lastik', null], ['Bırak', 'ORN sözleşme', 'İrsaliye DENEME-1']]);
  });

  it('bir iş reddedilirse nedeni satırında yazar, ötekiler yazılmıştır; yeniden gönderilince yalnız kalan gider', async () => {
    const red = [2], yazilan = ac(yolda(), { red }), p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    expect((await p.findByRole('alert')).textContent).toBe('ORN reddedildi.');
    await waitFor(() => { expect(p.getAllByRole('combobox')).toHaveLength(1); });
    red.length = 0; yazilan.length = 0;
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    await waitFor(() => { expect(yazilan.map((y) => y.yol)).toEqual(['/sevkiyat/isler/2/durum']); });
  });

  it('K16: önce yazılan siparişsiz malzemenin hatırlatması, reddedilen iş sonradan yazılınca ya da vazgeçilince de çıkar', async () => {
    const red = [1]; ac(yolda(), { red });
    let p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    await p.findByRole('alert');
    red.length = 0;
    await waitFor(() => { expect(p.getAllByRole('combobox')).toHaveLength(1); });
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    expect(await screen.findByText(/stoğa girecekse mal kabulden siparişsiz giriş yapın/)).toBeTruthy();
    cleanup();
    ac(yolda(), { red: [1] }); p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    await p.findByRole('alert');
    fireEvent.click(p.getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByText(/stoğa girecekse mal kabulden siparişsiz giriş yapın/)).toBeTruthy();
  });

  it('K16: kabul bekleyenler turlar arasında toplanır, vazgeçilince kalan iş söylenir; kayıt sürerken pencere kapanmaz', async () => {
    const gelen = (id: number) => kalem(id, { kaynak: 'fason-donus', asama: 'depoda', malzemeAd: 'ORN mil' }), red = [1];
    let birak: () => void = () => undefined;
    ac(yolda(), { satirlar: [gelen(1), gelen(2)], red, bitince: new Promise((r) => { birak = r; }) }); let p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    await waitFor(() => { expect(p.getByRole<HTMLButtonElement>('button', { name: 'Vazgeç' }).disabled).toBe(true); });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeNull();
    birak();
    await p.findByRole('alert');
    red.length = 0;
    await waitFor(() => { expect(p.getAllByRole('combobox')).toHaveLength(1); });
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    expect(await screen.findByText(/^Gelen 2 kalem Depo işleri/)).toBeTruthy();
    expect(screen.getByText('Sonuçlar yazıldı.')).toBeTruthy();
    cleanup();
    ac(yolda(), { satirlar: [gelen(1), gelen(2)], red: [1] }); p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    await p.findByRole('alert');
    await waitFor(() => { expect(p.getAllByRole('combobox')).toHaveLength(1); });
    fireEvent.click(p.getByRole('button', { name: 'Vazgeç' }));
    expect(await screen.findByText('Yazılanlar kaydedildi; 1 işin sonucu bekliyor.')).toBeTruthy();
  });

  it('henüz belli olmayan iş gönderilmez; elle neden yazılmadan kaydedilmez', async () => {
    const yazilan = ac(yolda(), { satirlar: [URUN] }), p = await pencereAc();
    await p.findAllByRole('combobox');
    sec(p, /Tedarikçi C/, 'bekle'); sec(p, /ORN mil/, 'baska');
    const kaydet = p.getByRole<HTMLButtonElement>('button', { name: '2 sonucu kaydet' });
    expect(kaydet.disabled).toBe(true);
    fireEvent.change(p.getByLabelText(/^Neden/), { target: { value: 'ORN yol kapalı' } });
    fireEvent.click(kaydet);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    expect(yazilan.map((y) => [y.yol.split('/')[3], y.govde.not])).toEqual([['3', null], ['1', 'ORN yol kapalı']]);
  });

  it('depo kabulü bekleyen gelen mal sonuçtan sonra söylenir', async () => {
    ac(yolda(), { satirlar: [URUN, kalem(2, { kaynak: 'fason-donus', asama: 'depoda' })] });
    const p = await pencereAc();
    await p.findAllByRole('combobox');
    fireEvent.click(p.getByRole('button', { name: 'Seferi kapat' }));
    expect(await screen.findByText(/Gelen 1 kalem Depo işleri’nde kabul bekliyor/)).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Mal kabulü aç' })).toBeNull();
  });

  it('yalnız okuyan sonucu giremez, sefer kâğıdını açar; yola çıkmamış araçta sonuç düğmesi yoktur', async () => {
    ac(yolda(), { yetkiler: ['sevkiyat.oku'] });
    expect(await screen.findByRole('button', { name: 'Kamyonet 1 sefer kâğıdı' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Döndü, sonucu gir' })).toBeNull();
    cleanup();
    ac(yolda({ yolaCikis: null }));
    expect(await screen.findByRole('button', { name: 'Yola çıktı' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Döndü, sonucu gir' })).toBeNull();
  });
});

describe('Sefer kâğıdı (5104 D5, K20)', () => {
  it('duraklar sırasıyla, her kalem ve ölçüyle yazar; aynı yerin işleri tek duraktır, onay saati hesabın önündedir', () => {
    const v = yolda({ onaySaatleri: [null, null, { varis: 700, ayrilis: 715 }, null], cikisSaati: '10:30' }), k = seferKagidi(v, 1, kalemleri(KALEMLER))!;
    expect(k).toMatchObject({ arac: 'Kamyonet 1 · 00 ORN 01', sofor: 'ORN Şoför A', cikis: '10:30', donus: '12:30', onayli: true });
    expect(k.duraklar.map((d) => [d.no, d.ad, d.varis, d.pencere, d.isler.map((i) => `${i.yap} ${i.mal} | ${i.alt ?? ''}`)])).toEqual([
      [1, 'Örnek Fason B', '10:24', null, ['Al Açıklaması yazılmamış iş | 200 kg']],
      [2, 'Örnek Tedarikçi C', '10:55', null, ['Al ORN lama · 40x10 | 200 kg']],
      [3, 'Örnek Müşteri A', '11:40', '09:00-12:00', ['Bırak ORN mil · 4 adet · Ø40x120 | ORN-UE-1 · İrsaliye DENEME-1 · 200 kg', 'Bırak Açıklaması yazılmamış iş | 200 kg']],
    ]);
  });
  it('ara dönüş kendi satırındadır; harita yokken saat yazmaz, uydurulmaz', () => {
    const k = seferKagidi(yolda({ hesap: null, onaySaatleri: null, ogeler: [{ isId: 1, alis: false }, { araDonus: true }, { isId: 2, alis: true }] }), 1, kalemleri(KALEMLER))!;
    expect(k.duraklar.map((d) => [d.no, d.ad, d.varis])).toEqual([[1, 'Örnek Müşteri A', null], [null, 'Fabrikaya dönüş, yeniden yükleme', null], [2, 'Örnek Tedarikçi C', null]]);
    expect([k.cikis, k.donus]).toEqual([null, null]);
  });
  it('K20: iki kalemli işin iki kalemi de kâğıtta yazar', async () => {
    ac(yolda(), { satirlar: [URUN, { ...URUN, anahtar: 'kalem:11', kalemId: 11, malzemeAd: 'ORN burç', olcu: 'Ø20x30' }, LAMA] });
    fireEvent.click(await screen.findByRole('button', { name: 'Kamyonet 1 sefer kâğıdı' }));
    const metin = (await within(await screen.findByRole('dialog', { name: 'Sefer kâğıdı' })).findByRole('table')).textContent;
    for (const mal of ['ORN mil · 4 adet · Ø40x120', 'ORN burç · 4 adet · Ø20x30', 'ORN lama · 40x10']) expect(metin).toContain(mal);
  });
  it('kâğıtta şoför var, maliyet ve kimlik no yok; onaysız araçta taslak yazar; Yazdır tarayıcının baskısını açar', async () => {
    const yazdir = vi.fn(); vi.stubGlobal('print', yazdir);
    ac(yolda({ onaylandi: null, yolaCikis: null }));
    fireEvent.click(await screen.findByRole('button', { name: 'Kamyonet 1 sefer kâğıdı' }));
    const p = within(await screen.findByRole('dialog', { name: 'Sefer kâğıdı' }));
    expect((await p.findByRole('table')).textContent).toContain('ORN mil · 4 adet · Ø40x120');
    expect(p.getByText('ORN Şoför A')).toBeTruthy();
    expect(p.getByText(/^Taslak: araç onaylanmadı/)).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).not.toMatch(/2\.257|₺|TL|[Kk]imlik/);
    fireEvent.click(p.getByRole('button', { name: 'Yazdır' }));
    expect(yazdir).toHaveBeenCalledTimes(1);
  });
});
