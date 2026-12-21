import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { PLANLAMA_ISLEMI } from '../../planlama-menusu.ts';
import { ACILIS_OLCEGI, BOS_SECIM, type PlanlamaSecimi } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { planKurSifirla } from '../motor/coz.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { saatiSabitle } from '../test-saati.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { Kokpit } from './index.tsx';
import { GORUNUM_ANAHTARI } from './kokpit-gorunum.ts';
import { bakisSec, kipSec } from './kokpit-test-gorunum.ts';

// Kart 3792: Planda böl > Etkisini gör bölünmüş planı tahtada taslak olarak gösterir. Veri uydurmadır (ORN-); sunucu sahtedir:
// komut taslak satırı olur, değerlendirme bölünmüş planı döner.
saatiSabitle(ornekCalisma);
// 4662: bölme Gantt tahtasında sınanır; açılış görünümü Emirler · Gantt saklanır.
beforeEach(() => { localStorage.clear(); localStorage.setItem(GORUNUM_ANAHTARI, JSON.stringify({ bakis: 'emir', kip: 'gantt' })); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); planKurSifirla(); });

const DEPO = { durum: null, planSurumu: null, senaryolar: null, calismaSurumu: 4, receteRotaKaydi: null } as unknown as PlanlamaDeposu;
const komutKur = (): CalismaKomutu => ({ degistir: () => false, geriAl: vi.fn(() => true), geriAlinabilir: () => false, geriAdimlari: () => [], geriDon: () => true, yinele: vi.fn(() => true), yinelenebilir: () => false, kaydet: () => Promise.resolve(4) });
type Satir = { komut: Record<string, unknown>; ne: string; t: number; hata: null };

// 2.20 başlamış adımdır; iki payın aynı tezgâhı seçmesi reddedildiği için (3801) rotasına ikinci bir uygun tezgâh eklenir.
function ikiAdayli(): ReturnType<typeof ornekCalisma> {
  const c = structuredClone(ornekCalisma());
  const rota = c.D.urunler.flatMap((u) => u.rota).find((o) => o?.k === '20' && (o.tezgahlar ?? []).some((t) => String(t.id) === '3'));
  rota?.tezgahlar?.push({ id: '2', ayar: 35, cevrim: 5 } as never);
  return c;
}

// 2.20 iki paya bölünür (ikinci pay başka tezgâhta, aynı başlangıçta); sonraki 2.30 bir saat erkene çekilir.
function bolunmusPlan(): Record<string, unknown> {
  const c = structuredClone(ornekCalisma());
  const plan = c.plan as unknown as Record<string, unknown> & { ops: Record<string, Record<string, unknown>> };
  const a = plan.ops['2.20']!, b = plan.ops['2.30']!;
  const diger = c.D.tezgahlar.map((t) => t.id).find((t) => t !== a['m'])!;
  const S = Number(a['S']), C = Number(a['C']);
  plan.ops['2.20~2'] = { ...a, m: diger, pay: { no: 2, n: 2, asil: '2.20', adet: 15, elle: 1 } };
  plan.ops['2.20~2']!['C'] = S + (C - S) / 2;
  a['C'] = S + (C - S) / 2;
  a['pay'] = { no: 1, n: 2, asil: '2.20', adet: 15, elle: 1 };
  b['S'] = Number(b['S']) - 1; b['C'] = Number(b['C']) - 1;
  return plan;
}

function sunucuKur() {
  const gorunum = () => { const { down: _, ...c } = { ...ikiAdayli(), bekleyen: [] }; return c; };
  let satirlar: Satir[] = [];
  const cevap = () => ({ taslak: satirlar.length === 0 ? null : { surum: 10 + satirlar.length, tabanSurum: 4, satirlar }, calisma: gorunum(), surum: 4 });
  vi.spyOn(api, 'get').mockImplementation(((yol: string) => {
    if (yol === '/plan/taslagim') return Promise.resolve(cevap());
    if (yol.startsWith('/plan/planlama-degerlendirmesi/')) return Promise.resolve({ durum: 'bitti', cevap: { calismaSurumu: 4, dataVer: ornekCalisma().dataVer, baslangic: null, simdi: 0, maliyetGorunur: false, sonuc: { tur: 'plan-uygula', plan: bolunmusPlan() } } });
    return Promise.resolve(null);
  }) as never);
  const post = vi.spyOn(api, 'post').mockImplementation(((yol: string, govde: unknown) => {
    if (yol === '/plan/taslagim/komut') satirlar = [...satirlar, { komut: (govde as { komut: Record<string, unknown> }).komut, ne: 'Planda böl', t: 1, hata: null }];
    if (yol === '/plan/taslagim/geri-al') satirlar = satirlar.slice(0, -1);
    if (yol === '/plan/taslagim/diz') satirlar = [...satirlar, { komut: { tur: 'diz', isler: ['2'] }, ne: 'Plan yeniden dizildi', t: 2, hata: null }];
    if (yol === '/plan/taslagim/degerlendirme') return Promise.resolve({ is: 'ORN-is' });
    return Promise.resolve(cevap());
  }) as never);
  return post;
}

function ac(secim: PlanlamaSecimi = BOS_SECIM, yol = '/?duzen=klasik') {
  // Önizleme açılınca ilk pay görünüme getirilir (jsdom'da CSS.escape yok).
  vi.stubGlobal('CSS', { escape: (x: string) => x });
  const post = sunucuKur();
  render(
    <MemoryRouter initialEntries={[yol]}><BildirimSaglayici>
      <Kokpit
        depo={DEPO} calisma={ikiAdayli()} komut={komutKur()} git={vi.fn()} yenile={vi.fn()} yetki={yetkiKur([PLANLAMA_ISLEMI, 'plan.yaz'])}
        olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={secim} sec={vi.fn()}
      />
    </BildirimSaglayici></MemoryRouter>,
  );
  return post;
}
const yollar = (post: ReturnType<typeof ac>, son: string) => post.mock.calls.filter((c) => String(c[0]).endsWith(son));

// 2.20'yi menüden böl paneliyle açar, ilk parçanın adedini değiştirip (öneriyi bozar: değer korunacak mı görülsün) Etkisini gör der.
async function etkisiniGor(): Promise<string[]> {
  fireEvent.contextMenu(document.querySelector<HTMLElement>('[data-is="2.20"]')!);
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Planda böl/ }));
  const panel = screen.getByRole('complementary', { name: 'Planda böl' });
  const adetler = within(panel).getAllByLabelText('Adet') as HTMLInputElement[];
  const toplam = Number(adetler[0]!.value) + Number(adetler[1]!.value);
  fireEvent.change(adetler[0]!, { target: { value: String(toplam - 1) } });
  fireEvent.change(adetler[1]!, { target: { value: '1' } });
  fireEvent.click(within(panel).getByRole('button', { name: 'Etkisini gör' }));
  await screen.findByRole('group', { name: 'Bölmeyi onayla' });
  return [String(toplam - 1), '1'];
}
const taslakCubuklari = () => [...document.querySelectorAll<HTMLElement>('.tc-pyq-tahta [data-taslak]')];

describe('Kokpit: bölmenin etkisi tahtada taslak olarak görünür (3792)', () => {
  it('Etkisini gör sonrası paylar taslak çubuğu olur (makas, "taslak" rozeti), eski yer alt şeritte yazılıdır, üst şerit ve onay çubuğu çıkar; plan yazılmaz', async () => {
    const post = ac();
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    expect(taslakCubuklari()).toEqual([]);
    await etkisiniGor();
    expect(taslakCubuklari().map((b) => b.dataset['is']).sort()).toEqual(['2.20', '2.20~2']);
    for (const b of taslakCubuklari()) {
      expect(b.querySelector('[data-taslak-rozet]')?.textContent).toBe('taslak');
      expect(b.querySelector('[data-makas]')).not.toBeNull();
    }
    expect(document.querySelector('.tc-pyq-tahta [data-bol-eski="2.20"]')?.textContent).toMatch(/^eski yer · .+ \d\d:\d\d–\d\d:\d\d$/);
    // Eski yerden paylara ve kayan işin eski yerinden yeni yerine kesik ok.
    await waitFor(() => { expect(document.querySelectorAll('.tc-pyq-tahta [data-bol-ok]').length).toBeGreaterThan(0); });
    expect([...document.querySelectorAll('.tc-pyq-tahta [data-bol-ok-tur="pay"]')].map((g) => g.getAttribute('data-bol-ok')).sort()).toEqual(['2.20>2.20', '2.20>2.20~2']);
    expect([...document.querySelectorAll('.tc-pyq-tahta [data-bol-ok-tur="kayan"]')].map((g) => g.getAttribute('data-bol-ok'))).toEqual(['2.30>2.30']);
    for (const g of document.querySelectorAll('.tc-pyq-tahta [data-bol-ok]')) expect(g.querySelectorAll('path')).toHaveLength(2);
    const serit = screen.getByRole('region', { name: 'Değişiklikleriniz' });
    expect(serit.textContent).toContain('Önizleme: bölmenin taslağı · plan değişmedi');
    expect(serit.textContent).toContain('Canlıya al, bölme uygulanınca ya da vazgeçilince açılır');
    expect((within(serit).getByRole('button', { name: 'Onaya gönder' }) as HTMLButtonElement).disabled).toBe(true);
    // Taslak varken üst çubukta ikinci Canlıya al durmaz; durursa kapalıdır (salt).
    const gonderler = [...document.querySelectorAll<HTMLButtonElement>('.tc-pyq-gonder')];
    for (const g of gonderler) expect(g.disabled).toBe(true);
    const onay = screen.getByRole('group', { name: 'Bölmeyi onayla' });
    expect(onay.querySelector('[data-onay-tur]')?.textContent).toMatch(/Böl$/);
    expect(onay.querySelector('[data-bol-cumle="uzun"]')?.textContent).toMatch(/iki|2 paya bölünür/);
    expect(onay.querySelector('[data-bol-cumle="uzun"]')?.textContent).toMatch(/eski yer: .+ · Uygula taslağınıza yazar, plan "Canlıya al" ile değişir$/);
    expect(onay.querySelector('[data-bol-not]')?.textContent).toBe('Uygula taslağa yazar; plan Canlıya al ile değişir.');
    expect(within(onay).getAllByRole('button').map((b) => b.textContent)).toEqual(['Düzenle', 'Vazgeç', 'Uygula']);
    // Panel gizlenir (Düzenle yalnız onay çubuğundadır); komut yazıldı, canlı plan yazılmadı.
    expect(document.querySelector('.tc-pyq-elle-bol')?.hasAttribute('hidden')).toBe(true);
    expect(yollar(post, '/taslagim/komut')).toHaveLength(1);
    expect(yollar(post, '/taslagim/diz')).toHaveLength(0);
  });

  it('4288: önizlemede (salt okunur) Plan sırasındaki adım seçicileri kapalıdır; önizleme yokken açıktır', async () => {
    // 4662: Plan sırası tek seçicinin Tablo kipidir; bölme Gantt'ta açılır, önizlemedeyken Emirler · Tablo'ya dönülürse sıra salt okunurdur.
    const kip = (ad: 'Tablo' | 'Gantt') => { kipSec(ad); };
    const seciciler = () => {
      const liste = screen.getByRole('region', { name: 'Plan sırası' });
      // Emir 2'nin 2.20 adımı iki tezgâhlıdır (ikiAdayli).
      const satir = liste.querySelector<HTMLElement>('tr[data-ps-satir="k:2"]')!;
      if (satir.querySelector('.tc-tablo-ac-dugme')?.getAttribute('aria-expanded') !== 'true') fireEvent.click(satir.querySelector('.tc-tablo-ac-dugme')!);
      return [...liste.querySelectorAll<HTMLSelectElement>('.tc-pyq-ps-adimlar select')];
    };
    ac(BOS_SECIM, '/');
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    kip('Tablo');
    await screen.findByRole('region', { name: 'Plan sırası' });
    expect(seciciler().some((x) => !x.disabled)).toBe(true);
    kip('Gantt');
    await etkisiniGor();
    // Önizleme İstasyonlar · Gantt'ta açılır; Emirler · Tablo'ya dönülür.
    bakisSec('Emirler');
    kip('Tablo');
    await screen.findByRole('region', { name: 'Plan sırası' });
    expect(seciciler().length).toBeGreaterThan(0);
    expect(seciciler().map((x) => [x.disabled, x.title])).toEqual(seciciler().map(() => [true, 'Planı yalnız yazabilen kişi değiştirir']));
  });

  it('önizlemede tahta salt okunurdur: çift tık işi tutmaz, sağ tık menü açmaz', async () => {
    ac();
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    await etkisiniGor();
    const is = document.querySelector<HTMLElement>('.tc-pyq-tahta [data-is="2.30"]')!;
    fireEvent.doubleClick(is);
    expect(screen.queryByText(/Bırakmak için tıklayın/)).toBeNull();
    fireEvent.contextMenu(is);
    expect(screen.queryByRole('menu')).toBeNull();
    // 3791: pay normalde taşınır ve kardeşiyle birleşir; önizlemede taslak pay da tutulmaz, birleştirme ipucu çıkmaz.
    const pay = taslakCubuklari()[0]!;
    fireEvent.doubleClick(pay);
    fireEvent.pointerDown(pay, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(pay, { clientX: 80, clientY: 40 });
    fireEvent.contextMenu(pay);
    expect(screen.queryByText(/Bırakmak için tıklayın|Bırakın: iş taşınır|kardeş payın üstüne bırakın/i)).toBeNull();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.querySelector('.tc-pyq-tahta[data-tasima], .tc-pyq-tahta[data-birlesme]')).toBeNull();
    // Bir işe basmak seçer; önizleme sürer.
    fireEvent.click(is);
    await new Promise((t) => { setTimeout(t, 300); });
    expect(screen.getByRole('group', { name: 'Bölmeyi onayla' })).toBeTruthy();
    expect(taslakCubuklari()).toHaveLength(2);
    // Boş tahta alanına basmak da önizlemeyi bozmaz.
    fireEvent.click(document.querySelector('.tc-pyq-tahta')!);
    await new Promise((t) => { setTimeout(t, 300); });
    expect(screen.getByRole('group', { name: 'Bölmeyi onayla' })).toBeTruthy();
  });

  // 3808: önizleme salt okunurdur; seçili adımın kartı (ve kenarı) önizleme sürerken açılmaz, önizleme kalkınca (Vazgeç) geri gelmez ama seçim durur.
  it('önizleme sürerken seçili adımın kartı açılmaz', async () => {
    ac({ ...BOS_SECIM, siparis: '2', adim: '2.30' });
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    expect(document.querySelector('.tc-pyq-pano[data-kip="kart"]')).not.toBeNull();
    await etkisiniGor();
    expect(document.querySelector('.tc-pyq-pano[data-kip="kart"]')).toBeNull();
    expect(document.querySelector('.tc-pyq-pano[data-kip="kenar"]')).toBeNull();
    fireEvent.click(document.querySelector<HTMLElement>('.tc-pyq-tahta [data-is="2.30"]')!);
    expect(document.querySelector('.tc-pyq-pano[data-kip="kart"]')).toBeNull();
  });

  it('Vazgeç bölmeyi taslaktan geri alır, önizleme kalkar ve panel girilen değerlerle yeniden açılır; Esc de aynısını yapar', async () => {
    const post = ac();
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    // Önizleme ölçeği, yakınlaştırmayı ve görünümü değiştirir; kapanınca üçü de eski haline döner.
    const durum = () => ({
      olcek: document.querySelector('.tc-pyq-tahta')?.getAttribute('data-olcek'),
      yakin: document.querySelector<HTMLInputElement>('.tc-pyq-yakin')?.value,
      gorunum: [...document.querySelectorAll('.tc-pyq-kg .tc-pyq-acilir > button > span')].map((b) => b.textContent),
    });
    const once = durum();
    const girilen = await etkisiniGor();
    fireEvent.click(within(screen.getByRole('group', { name: 'Bölmeyi onayla' })).getByRole('button', { name: 'Vazgeç' }));
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Bölmeyi onayla' })).toBeNull(); });
    await waitFor(() => { expect(durum()).toEqual(once); });
    expect(yollar(post, '/taslagim/geri-al')).toHaveLength(1);
    expect(taslakCubuklari()).toEqual([]);
    await waitFor(() => { expect(document.querySelectorAll('[data-bol-ok]')).toHaveLength(0); });
    const panel = screen.getByRole('complementary', { name: 'Planda böl' });
    expect((within(panel).getAllByLabelText('Adet') as HTMLInputElement[]).map((x) => x.value)).toEqual(girilen);
    // Esc: ikinci deneme.
    fireEvent.click(within(panel).getByRole('button', { name: 'Etkisini gör' }));
    await screen.findByRole('group', { name: 'Bölmeyi onayla' });
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Bölmeyi onayla' })).toBeNull(); });
    expect(yollar(post, '/taslagim/geri-al')).toHaveLength(2);
    expect((within(screen.getByRole('complementary', { name: 'Planda böl' })).getAllByLabelText('Adet') as HTMLInputElement[]).map((x) => x.value)).toEqual(girilen);
  });

  it('Düzenle önizlemeyi kapatır ve paneli aynı değerlerle açar', async () => {
    const post = ac();
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    const girilen = await etkisiniGor();
    fireEvent.click(within(screen.getByRole('group', { name: 'Bölmeyi onayla' })).getByRole('button', { name: 'Düzenle' }));
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Bölmeyi onayla' })).toBeNull(); });
    expect(yollar(post, '/taslagim/geri-al')).toHaveLength(1);
    expect((within(screen.getByRole('complementary', { name: 'Planda böl' })).getAllByLabelText('Adet') as HTMLInputElement[]).map((x) => x.value)).toEqual(girilen);
  });

  it('Uygula bugünkü gibi dizmeyi taslağa yazar; önizleme ve panel kapanır', async () => {
    const post = ac();
    await waitFor(() => { expect(api.get).toHaveBeenCalledWith('/plan/taslagim'); });
    await etkisiniGor();
    fireEvent.click(within(screen.getByRole('group', { name: 'Bölmeyi onayla' })).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(yollar(post, '/taslagim/diz').map((c) => c.slice(0, 2))).toEqual([['/plan/taslagim/diz', { taslakSurumu: 11, is: 'ORN-is' }]]); });
    await waitFor(() => { expect(screen.queryByRole('group', { name: 'Bölmeyi onayla' })).toBeNull(); });
    expect(document.querySelector('.tc-pyq-elle-bol')).toBeNull();
  });
});
