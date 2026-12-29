import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { api, ApiHatasi } from '../../../../ortak/veri/api.ts';
import { PLANLAMA_ISLEMI } from '../../planlama-menusu.ts';
import { ACILIS_OLCEGI, BOS_SECIM } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { ESKI_LISTE, otomatikUygulaSifirla } from '../motor/atolye/gonder.ts';
import { planKurSifirla } from '../motor/coz.ts';
import { ornekCalisma } from '../motor/ornek.ts';
import { saatiSabitle } from '../test-saati.ts';
import type { PlanlamaDeposu } from '../veri.ts';
import { yetkiKur } from '../yetki.ts';
import { Kokpit } from './index.tsx';

// Canlıya alma şeridi (4838). Sunucu yerine api taklit edilir; örnek çalışma ve planlar uydurmadır.
saatiSabitle(ornekCalisma);
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); otomatikUygulaSifirla(); planKurSifirla(); });

const CANLI = '/plan/planlama-calismasi/canliya-al', ONAY = '/plan/planlama-calismasi/onaya-gonder';
const ONIZLEME = '/plan/planlama-calismasi/gonderme-onizlemesi', FARK_YOLU = '/plan/planlama-calismasi/canli-farki?taslak=1';
const IKI_YETKI = ['plan.yaz', 'plan.canliya-al'];
const DORT_SAAT = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'İş 4 saatten kısa sürede başlayacak.', ayrinti: { neden: 'dort-saat', gerekceIle: true } });
const CANLI_DEGISTI = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Canlı plan değişti.', ayrinti: { neden: 'canli-degisti', tabanSurumu: 3, canliSurumu: 4 } });
const ESKI = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Kayıt değişti.', ayrinti: { neden: 'eski-surum' } });
const BASLAYAN = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'ORN-E-1 OP 10 başladı.', ayrinti: { neden: 'sonradan-baslayan' } });

const KAPALI_SAATTE = new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Kapalı saate düşen iş var.', ayrinti: { neden: 'kapali-saat', isler: [{ isEmriId: 41, emirNo: 'ORN-E-1', opNo: 10, kaynak: 'ORN-T1', baslangic: '2026-10-26T14:00:00Z', bitis: '2026-10-26T15:30:00Z' }] } });

const yer = (id: number, baslangic: string) => ({ kaynak: { tur: 'makine', id }, baslangic, bitis: baslangic });
const IS = { anahtar: 'ORN-E-1|10', k: null as string | null, tur: 'tezgah', eski: yer(1, '2026-10-21T05:00:00Z'), yeni: yer(2, '2026-10-21T07:30:00Z') };
const GONDERME = { calismaSurumu: 4, taslakSurumu: null as number | null, komut: 0, bozuk: [] as unknown[], secim: false };
const farkKur = (ek: Record<string, unknown> = {}) => ({ planSurumu: 3, ayni: false, yayinda: false, guncel: true, tasinan: 1, tezgah: 1, sira: 0, yeni: 0, eksik: 0, isler: [IS] as unknown[], yazilamaz: [], gonderme: GONDERME, ...ek });
const YAYINDA = farkKur({ planSurumu: 4, ayni: true, yayinda: true, isler: [], tasinan: 0, tezgah: 0 });
const DENETIM = { kapali: [], kilitYetkisi: true, oneri: null, oneriNedeni: null, ihlaller: [] };

const yerlesim = (isEmriId: number, emirNo: string, opNo: number, kaynak: number, baslangic: string) => ({ isEmriId, emirNo, opNo, kaynak: { tur: 'makine', id: kaynak }, baslangic, bitis: baslangic, kilitli: false, dondurulmus: false, durum: 'planli' });
const planKur = (yerlesimler: unknown[]) => ({ kaynaklar: [{ tur: 'makine', id: 1, kod: 'ORN-T1', ad: 'ORN-T1' }, { tur: 'makine', id: 2, kod: 'ORN-T2', ad: 'ORN-T2' }], yerlesimler, emirler: [], gostergeler: { agirlikliGecikmeSaat: 0 } });
const CANLI_PLANI = planKur([yerlesim(1, 'ORN-E-1', 10, 1, '2026-10-21T05:00:00Z'), yerlesim(2, 'ORN-E-2', 10, 1, '2026-10-21T08:00:00Z'), yerlesim(3, 'ORN-E-3', 10, 2, '2026-10-21T09:00:00Z')]);
const ONAY_PLANI = planKur([yerlesim(1, 'ORN-E-1', 10, 2, '2026-10-21T05:00:00Z'), yerlesim(2, 'ORN-E-2', 10, 1, '2026-10-21T08:10:00Z'), yerlesim(4, 'ORN-E-4', 20, 1, '2026-10-22T05:00:00Z')]);
const KAPALI = { onayaGonder: false, onaydanCek: false, geriGonder: false, canliyaAl: false };
const senaryo = (ek: Record<string, unknown>) => ({
  id: 12, ad: 'ORN-Onay plani', aciklama: null, durum: 'onayda', acan: 'ORN-Planlamaci', benim: false, acilma: '2026-10-20T08:00:00Z', surum: 1, tabanPlanSurumu: 3, canliDegisti: false,
  gostergeler: null, degisiklikler: [], etki: null, bekleyenler: [], onay: { gonderen: 'ORN-Planlamaci', gonderme: '2026-10-20T09:00:00Z', not: 'ORN gönderme notu' }, yapabilir: KAPALI, ...ek,
});
const liste = (canliSurum: number, senaryolar: unknown[] = []) => ({ canli: null, canliSurum, senaryolar });
const TAMAM = { taslak: { id: 12, surum: 1 }, yazilan: 5, atlanan: 0, yazilamaz: [], senaryolar: liste(4) };

const guncelCalisma = () => { const c = ornekCalisma(); return c.plan ? { ...c, plan: { ...c.plan, dataVer: c.dataVer } } : c; };
type Cevap = unknown;
// fark: her okumada yeniden sorulur. ret: yola göre sıradaki hatalar; bitince kabul eder.
function sunucu(a: { fark?: () => Cevap; ret?: ApiHatasi[]; taslak?: () => Cevap; planlar?: Record<string, Cevap>; onizleme?: () => Cevap; ek?: Record<string, (g: unknown) => Cevap> } = {}) {
  const kalan = [...(a.ret ?? [])];
  const get = vi.spyOn(api, 'get').mockImplementation(((yol: string) => {
    if (yol === FARK_YOLU) return Promise.resolve(a.fark?.() ?? farkKur());
    if (yol === '/plan/surum') return Promise.resolve({ planSurumu: 3, sonCanliyaAlma: null });
    if (yol === '/plan/taslagim' && a.taslak) return Promise.resolve(a.taslak());
    if (yol === '/plan') return Promise.resolve(a.planlar?.['canli'] ?? CANLI_PLANI);
    if (yol.startsWith('/plan?taslak=')) { const p = a.planlar?.[yol.slice(13)]; return p ? Promise.resolve(p) : Promise.reject(new Error('yok')); }
    return Promise.reject(new Error('yok'));
  }) as never);
  const post = vi.spyOn(api, 'post').mockImplementation(((yol: string, g: unknown) => {
    if (a.ek?.[yol]) { try { return Promise.resolve(a.ek[yol]!(g)); } catch (h) { return Promise.reject(h as Error); } }
    if (yol === ONIZLEME) return Promise.resolve(a.onizleme?.() ?? DENETIM);
    if (yol !== CANLI && yol !== ONAY) return Promise.reject(new Error(`beklenmeyen istek ${yol}`));
    const r = kalan.shift();
    return r ? Promise.reject(r) : Promise.resolve(TAMAM);
  }) as never);
  return { get, post };
}
const govdeler = (post: { mock: { calls: unknown[][] } }, yol = CANLI) => post.mock.calls.filter((x) => x[0] === yol).map((x) => x[1] as Record<string, unknown>);

function ac(a: { senaryolar?: unknown; calisma?: ReturnType<typeof ornekCalisma>; islemler?: string[]; surum?: unknown; sec?: ReturnType<typeof vi.fn>; yol?: string } = {}) {
  vi.stubGlobal('CSS', { escape: (x: string) => x });
  const komut = { degistir: () => false, geriAl: () => true, geriAlinabilir: () => false, geriAdimlari: () => [], geriDon: () => true, yinele: () => true, yinelenebilir: () => false, kaydet: () => Promise.resolve(4), komutBasladi: vi.fn(), komutDustu: vi.fn() } as unknown as CalismaKomutu;
  const depo = { ben: { kisi: { ad: 'ORN-Planlamaci' } }, durum: null, planSurumu: a.surum ?? { planSurumu: 3, sonCanliyaAlma: null, bayat: null }, senaryolar: a.senaryolar ?? liste(3), calismaSurumu: 4, receteRotaKaydi: null } as unknown as PlanlamaDeposu;
  render(
    <MemoryRouter initialEntries={[a.yol ?? '/']}><BildirimSaglayici>
      <Kokpit
        depo={depo} calisma={a.calisma ?? guncelCalisma()} komut={komut} git={vi.fn()} yenile={vi.fn()} yetki={yetkiKur([PLANLAMA_ISLEMI, ...(a.islemler ?? IKI_YETKI)])}
        olcek={ACILIS_OLCEGI} olcekSec={vi.fn()} kaydir={vi.fn()} secim={BOS_SECIM} sec={(a.sec ?? vi.fn()) as never}
      />
    </BildirimSaglayici></MemoryRouter>,
  );
}
const kapi = () => document.querySelector<HTMLButtonElement>('[data-yayin-kapisi] button')!;
const serit = () => screen.getByRole('region', { name: 'Canlıya alma' });
const seritAc = () => { fireEvent.click(kapi()); return within(serit()); };
const kararDugmesi = (ad = 'Canlıya al') => within(serit()).findByRole<HTMLButtonElement>('button', { name: ad }, { timeout: 5000 });
const acikDugme = async (ad?: string) => { await waitFor(async () => { expect((await kararDugmesi(ad)).disabled).toBe(false); }, { timeout: 5000 }); return kararDugmesi(ad); };
const satirlar = () => [...document.querySelectorAll('.ypn-liste li')].map((x) => (x.textContent ?? '').replace(/\s+/g, ' ').trim());

describe('canlıya alma şeridi: kişinin planı', () => {
  it('kontrol malzemesi eksik emri yazar; canlıya almayı kapatmaz (4950 PL-8)', async () => {
    sunucu({ fark: () => farkKur() });
    const c = guncelCalisma(), job = Object.values(c.plan!.ops as Record<string, { job: string }>)[0]!.job;
    ac({ calisma: { ...c, plan: { ...c.plan!, mal: { [job]: [{ kod: 'ORN-M', adim: null, need: 5, t: null, stok: 0, eksik: 5, pay: [] }] } } } as typeof c });
    await waitFor(() => { expect(kapi().textContent).toBe('Canlıya al · 1'); });
    seritAc();
    expect(await within(serit()).findByText(/^1 emrin malzemesi eksik, siparişi yok/)).toBeTruthy();
    expect((await acikDugme()).disabled).toBe(false);
  });

  it('kapı sayıyı yazar; şerit değişen işi eski ve yeni yeriyle listeler; karar tek istektir ve görülen sürümlerle gider; sonra plan canlıda yazar', async () => {
    let yayinda = false;
    const { post } = sunucu({ fark: () => (yayinda ? YAYINDA : farkKur()), ek: { [CANLI]: () => { yayinda = true; return TAMAM; } } });
    ac();
    await waitFor(() => { expect(kapi().textContent).toBe('Canlıya al · 1'); });
    expect(kapi().className).toContain('tc-dugme-birincil');
    seritAc();
    expect(kapi().textContent).toBe('1 değişiklik');
    await waitFor(() => { expect(satirlar()).toEqual(['ORN-E-1 OP 10ORN-T1 21.10 Çar 08:00yeni yeriORN-T2 21.10 Çar 10:30']); });
    // Açmak hiçbir şey yazmaz.
    expect(post.mock.calls.every((x) => x[0] === ONIZLEME)).toBe(true);
    const d = await acikDugme();
    fireEvent.click(d); fireEvent.click(d);
    expect(await within(serit()).findByText('Plan canlıda')).toBeTruthy();
    expect(govdeler(post)).toHaveLength(1);
    expect(govdeler(post)[0]).toMatchObject({ calismaSurumu: 4, planSurumu: 3, dortSaatGerekcesi: null, not: null });
    expect(within(serit()).queryByRole('button', { name: 'Canlıya al' })).toBeNull();
    expect(within(serit()).queryByRole('button', { name: 'Onaya gönder' })).toBeNull();
    expect(within(serit()).getByText(/^(\d+ iş değişti · )?atölyede toplam 5 iş · Sürüm 4 · \d\d:\d\d$/)).toBeTruthy();
    // Sonuç yalnız pencerede yazar; bildirim çıkmaz.
    expect(screen.getAllByText(/Plan canlıda/)).toHaveLength(1);
    await waitFor(() => { expect(kapi().textContent).toBe('Canlı · sürüm 4'); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('5518: pencereyi ve sonucu açan çift tıklamanın ikinci basışı sayılmaz: iki düğme de ilk yarım saniyede kapalıdır', async () => {
    const { post } = sunucu();
    ac(); await waitFor(() => { expect(kapi().textContent).toBe('Canlıya al · 1'); });
    // Yarım saniyelik bekletme elde tutulur: denetim bittiği hâlde düğmenin kapalı kaldığı ancak böyle görünür.
    const asil = window.setTimeout.bind(window), tutulan: (() => void)[] = [];
    const saat = vi.spyOn(window, 'setTimeout').mockImplementation(((f: () => void, ms?: number) => (ms === 500 ? tutulan.push(f) : asil(f, ms))) as never);
    seritAc();
    await waitFor(() => { expect(post.mock.calls.some((x) => x[0] === ONIZLEME)).toBe(true); });
    await act(async () => { await new Promise((r) => { asil(r, 300); }); });
    expect((await kararDugmesi()).disabled).toBe(true);
    expect(tutulan.length).toBeGreaterThan(0);
    saat.mockRestore();
    act(() => { for (const f of tutulan) f(); });
    const d = await kararDugmesi();
    expect(d.disabled).toBe(false);
    fireEvent.click(d);
    await within(serit()).findByText('Plan canlıda');
    expect(within(serit()).getByRole<HTMLButtonElement>('button', { name: 'Tamam' }).disabled).toBe(true);
    await acikDugme('Tamam');
    expect(govdeler(post)).toHaveLength(1);
  });

  it('4837, 5518: canlıya alınınca liste yenilenirken alma öncesi liste ve düğme çizilmez; sonuç durur', async () => {
    let coz: (v: unknown) => void = () => undefined;
    let alindi = false;
    const { post } = sunucu({ fark: () => (alindi ? new Promise((r) => { coz = r; }) : farkKur()), ek: { [CANLI]: () => { alindi = true; return TAMAM; } } });
    ac(); seritAc();
    fireEvent.click(await acikDugme());
    await within(serit()).findByText('Plan canlıda');
    const yalnizSonuc = (): void => {
      expect(within(serit()).queryByRole('button', { name: 'Canlıya al' })).toBeNull();
      expect(within(serit()).queryAllByText(/Kontrol ediliyor|yenileniyor|eski olabilir|iş değişiyor/).filter((x) => x.closest('[hidden]') === null)).toEqual([]);
      expect(within(serit()).getByText('Plan canlıda')).toBeTruthy();
    };
    yalnizSonuc();
    act(() => { coz(YAYINDA); });
    await waitFor(() => { expect(kapi().textContent).toBe('Canlı · sürüm 4'); });
    yalnizSonuc();
    expect(govdeler(post)).toHaveLength(1);
  });

  it('plan canlıdayken liste yeniden okunurken Canlıya al düğmesi geri gelmez; yeni cevap değişiklik söylerse gelir', async () => {
    let coz: ((v: unknown) => void) | null = null;
    let okuma: 'canlida' | 'bekle' = 'canlida';
    sunucu({ fark: () => (okuma === 'canlida' ? YAYINDA : new Promise((r) => { coz = r; })) });
    ac(); seritAc();
    await within(serit()).findByText(/^Bu plan canlıda/);
    fireEvent.click(kapi());
    okuma = 'bekle';
    seritAc();
    expect(within(serit()).getByText(/^Bu plan canlıda/)).toBeTruthy();
    expect(within(serit()).queryByRole('button', { name: 'Canlıya al' })).toBeNull();
    await waitFor(() => { expect(coz).not.toBeNull(); });
    act(() => { coz!(farkKur()); });
    expect(await kararDugmesi()).toBeTruthy();
  });

  it('4837 K3: canlı plan bu çalışma olsa da bekleyen veri değişikliği varsa plan canlıda yazmaz; bekleyen şeritte uygulanır ya da reddedilir', async () => {
    sunucu({ fark: () => ({ ...YAYINDA, planSurumu: 3 }) });
    const bekleyen = [{ id: 'ORN-a', ne: 'Rota değişti ORN-R1', ayrinti: 'ORN-ayrinti', kim: 'Deneme Kisi', t: 1, isler: ['3'], geri: null }];
    ac({ calisma: { ...guncelCalisma(), bekleyen } as ReturnType<typeof ornekCalisma> });
    const s = seritAc();
    expect(await s.findByText(/Rota değişti ORN-R1/)).toBeTruthy();
    expect(s.getByRole('button', { name: 'Uygula' })).toBeTruthy();
    expect(s.queryByText(/Bu plan canlıda/)).toBeNull();
    expect(kapi().textContent).not.toContain('Canlı ·');
  });

  it('yeri değişen iş yokken kilit ya da ek mesai farklıysa gönderme açık kalır ve nedeni yazar', async () => {
    sunucu({ fark: () => ({ ...YAYINDA, planSurumu: 3, yayinda: false }) });
    ac();
    const s = seritAc();
    expect(await s.findByText('İşlerin yeri değişmiyor; kilit, ek mesai ya da plan ayarı farklı.')).toBeTruthy();
    expect((await acikDugme()).disabled).toBe(false);
  });

  it('4 saat kuralında gerekçe şeritte sorulur; boşken iki düğme kapalıdır, yazılınca gerekçeyle gider', async () => {
    const { post } = sunucu({ ret: [DORT_SAAT] });
    ac(); const s = seritAc();
    fireEvent.click(await acikDugme());
    const alan = await s.findByRole('textbox', { name: /^Gerekçe \(zorunlu: 4 saat kuralı/ });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(s.getByText('İş 4 saatten kısa sürede başlayacak.', { exact: false })).toBeTruthy();
    fireEvent.change(alan, { target: { value: '  ' } });
    expect((await kararDugmesi()).disabled).toBe(true);
    expect((await kararDugmesi('Onaya gönder')).disabled).toBe(true);
    expect(await s.findByText('Gerekçe yazınca açılır.')).toBeTruthy();
    fireEvent.change(alan, { target: { value: 'Acil sevkiyat' } });
    fireEvent.click(await acikDugme());
    await waitFor(() => { expect(govdeler(post)).toHaveLength(2); });
    expect(govdeler(post)[1]).toMatchObject({ planSurumu: 3, dortSaatGerekcesi: 'Acil sevkiyat' });
  });

  it('canlıya alınınca 4 saat gerekçesi kapanır; sonraki gönderime taşınmaz', async () => {
    let surum = 3;
    const ret = [DORT_SAAT];
    const { post } = sunucu({ fark: () => farkKur({ planSurumu: surum }), ek: { [CANLI]: () => { const r = ret.shift(); if (r) throw r; surum = 4; return TAMAM; } } });
    ac(); const s = seritAc();
    fireEvent.click(await acikDugme());
    fireEvent.change(await s.findByRole('textbox', { name: /^Gerekçe/ }), { target: { value: 'Acil sevkiyat' } });
    fireEvent.click(await acikDugme());
    await s.findByText('Plan canlıda');
    fireEvent.click(await acikDugme('Tamam'));
    seritAc();
    expect(within(serit()).queryByRole('textbox')).toBeNull();
    fireEvent.click(await acikDugme());
    await waitFor(() => { expect(govdeler(post)).toHaveLength(3); });
    expect(govdeler(post)[2]).toMatchObject({ dortSaatGerekcesi: null, not: null });
  });

  it('4931: düzen değiştiği için kapalı saate düşen işler listelenir; önerilen planı yeniden kurmaktır, yine de canlıya alınırsa görülen işler istekle gider', async () => {
    const isler = Array.from({ length: 10 }, (_, i) => ({ isEmriId: 40 + i, emirNo: `ORN-E-${String(i + 1)}`, opNo: 10, kaynak: 'ORN-T1', baslangic: '2026-10-26T14:00:00Z', bitis: '2026-10-26T15:30:00Z' }));
    const komutlar: unknown[] = [];
    const { post } = sunucu({
      taslak: () => ({ taslak: null, calisma: guncelCalisma(), surum: 4 }), onizleme: () => ({ ...DENETIM, kapaliSaat: isler }),
      ek: { '/plan/taslagim/komut': (g) => { komutlar.push((g as { komut: unknown }).komut); throw ESKI; } },
    });
    ac(); seritAc();
    const u = within(await within(serit()).findByRole('alert', { name: 'Kapalı saate düşen işler' }, { timeout: 5000 }));
    expect(u.getByRole('button', { name: 'Planı yeniden kur' }).className).toContain('tc-dugme-birincil');
    expect(u.getByRole('heading').textContent).toBe('Kapalı saate düşen iş 10');
    expect(u.getAllByRole('listitem')).toHaveLength(4);
    expect(u.getAllByRole('listitem')[0]!.textContent).toBe('ORN-E-1OP 10ORN-T126.10 Pzt 17:00 → 18:30');
    // Önerilen yol ana düğmedir; karar düğmesinin üstünde sayı yazar.
    expect((await acikDugme('Yine de canlıya al')).className).not.toContain('tc-dugme-birincil');
    expect(within(serit()).getByText('10 iş kapalı saate düşüyor; liste aşağıda.')).toBeTruthy();
    fireEvent.click(u.getByRole('button', { name: '6 tane daha' }));
    expect(u.getAllByRole('listitem')).toHaveLength(10);
    fireEvent.click(await acikDugme('Yine de canlıya al'));
    await waitFor(() => { expect(govdeler(post)).toEqual([expect.objectContaining({ kapaliSaatKabul: isler.map((x) => x.isEmriId) })]); });
    cleanup(); ac(); seritAc();
    fireEvent.click(await within(serit()).findByRole('button', { name: 'Planı yeniden kur' }, { timeout: 5000 }));
    await waitFor(() => { expect(komutlar[0]).toEqual({ tur: 'yeniden-planla', isler: ['*'] }); });
  });

  it('4931: kapalı saat ilk kez canlıya alırken çıkarsa (409) hiçbir şey yazılmaz, işler şeritte listelenir, ikinci basış onları kabul eder; önizleme boşsa uyarı yoktur', async () => {
    const { post } = sunucu({ ret: [KAPALI_SAATTE] });
    ac(); seritAc();
    fireEvent.click(await acikDugme());
    const u = within(await within(serit()).findByRole('alert', { name: 'Kapalı saate düşen işler' }, { timeout: 5000 }));
    expect(u.getAllByRole('listitem')).toHaveLength(1);
    // Ret gelince odak listededir: ikinci basış görülmeden yapılmaz.
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Kapalı saate düşen işler');
    expect(govdeler(post)[0]).not.toHaveProperty('kapaliSaatKabul');
    fireEvent.click(await acikDugme('Yine de canlıya al'));
    await waitFor(() => { expect(govdeler(post)).toHaveLength(2); });
    expect(govdeler(post)[1]).toMatchObject({ kapaliSaatKabul: [41] });
  });

  it('canlı bu arada değiştiyse şerit söyler ve listeyi yeni sürüme göre yeniler; ikinci basış o sürümle gider', async () => {
    let surum = 3;
    const { post, get } = sunucu({ fark: () => farkKur({ planSurumu: surum }), ek: { [CANLI]: () => { if (surum === 3) { surum = 4; throw CANLI_DEGISTI; } return TAMAM; } } });
    ac(); const s = seritAc();
    fireEvent.click(await acikDugme());
    expect(await s.findByText(/canlı plan değişti\. Canlıya alırsanız/)).toBeTruthy();
    fireEvent.click(await acikDugme('Yine de canlıya al'));
    await waitFor(() => { expect(govdeler(post)).toHaveLength(2); });
    expect(govdeler(post).map((x) => x['planSurumu'])).toEqual([3, 4]);
    expect(get.mock.calls.filter((x) => x[0] === '/plan/senaryolar').length).toBeGreaterThan(0);
  });

  it('plan bakarken değiştiyse (409) hiçbir şey gönderilmez, neden şeritte kalır, liste yeniden okunur; komut kendiliğinden yinelenmez', async () => {
    const { post, get } = sunucu({ ret: [ESKI] });
    ac(); const s = seritAc();
    const d = await acikDugme();
    const once = get.mock.calls.filter((x) => x[0] === FARK_YOLU).length;
    fireEvent.click(d);
    expect(await s.findByText(ESKI_LISTE)).toBeTruthy();
    await waitFor(() => { expect(get.mock.calls.filter((x) => x[0] === FARK_YOLU).length).toBeGreaterThan(once); });
    expect(govdeler(post)).toHaveLength(1);
  });

  it('sunucu reddederse neden şeritte kalır', async () => {
    sunucu({ ret: [new ApiHatasi(422, { kod: 'GECERSIZ', mesaj: 'Kendi gönderdiğiniz planı canlıya alamazsınız.' })] });
    ac(); const s = seritAc();
    fireEvent.click(await acikDugme());
    expect((await s.findByText(/Kendi gönderdiğiniz planı canlıya alamazsınız/)).closest('[role="alert"]')).not.toBeNull();
  });

  it('değişenler gruplarına ayrılır, başlık toplamdır; grupta ilk 8 satır ve "1 tane daha"; satıra basınca iş Kokpit\'te seçilir, şerit açık kalır', async () => {
    const c = guncelCalisma();
    const no = c.D.siparisler.find((x) => x.id === '3')!['no'] as string | undefined ?? '3';
    const l = [{ ...IS, anahtar: `${no}|10`, k: '3.10' }, { ...IS, anahtar: 'ORN-Z-1|10', tur: 'yeni', eski: undefined }, { ...IS, anahtar: 'ORN-Z-2|10', tur: 'eksik', yeni: undefined },
      ...Array.from({ length: 8 }, (_, i) => ({ ...IS, anahtar: `ORN-Z-${String(i + 3)}|10` }))];
    sunucu({ fark: () => farkKur({ isler: l }) });
    const sec = vi.fn();
    ac({ sec }); const s = seritAc();
    expect(await s.findByRole('heading', { name: '11 iş değişiyor' })).toBeTruthy();
    // Taslak yokken taşınmayanlar açık gelir: 8 + 1 yeni + 1 çıkan.
    expect(s.getByText('Sizin taşımadığınız 11 iş').closest('details')!.open).toBe(true);
    expect(s.getAllByRole('heading', { level: 4 }).map((x) => x.textContent).slice(0, 3)).toEqual(['Daha geç başlayan 9', 'Yeni yerleşen 1', 'Plandan çıkan 1']);
    expect(satirlar()).toHaveLength(10);
    fireEvent.click(s.getByRole('button', { name: '1 tane daha' }));
    expect(satirlar()).toHaveLength(11);
    await waitFor(() => { expect(satirlar().join('\n')).toMatch(/ORN-Z-1 OP 10Yeni yerleşti: ORN-T2 /); });
    expect(satirlar().join('\n')).toMatch(/ORN-Z-2 OP 10Plandan çıktı: ORN-T1 /);
    fireEvent.click([...document.querySelectorAll<HTMLElement>('.ypn-liste button')].find((x) => x.textContent?.startsWith(no) === true)!);
    expect(sec).toHaveBeenLastCalledWith({ siparis: '3', adim: '3.10' });
    fireEvent.click(await screen.findByRole('button', { name: 'Listeye dön' }));
    expect(screen.queryByRole('button', { name: 'Listeye dön' })).toBeNull();
    expect(serit()).toBeTruthy();
  });

  it('Esc şeridi kapatır, istek göndermez, odak kapıya döner; yazı alanında önce alandan çıkar', async () => {
    const { post } = sunucu();
    ac(); const s = seritAc();
    await acikDugme();
    expect(document.activeElement).toBe(serit());
    fireEvent.click(s.getByRole('button', { name: 'Not ekle' }));
    expect(document.activeElement?.tagName).toBe('TEXTAREA');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(serit());
    fireEvent.keyDown(serit(), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Canlıya alma' })).toBeNull();
    expect(document.activeElement).toBe(kapi());
    expect(post.mock.calls.every((x) => x[0] === ONIZLEME)).toBe(true);
  });

  it('yetkiye göre düğmeler: yalnız yazan Onaya gönder\'i birincil görür; yazamayan onaylayan kendi planını gönderemez', async () => {
    sunucu();
    ac({ islemler: ['plan.yaz'] }); seritAc();
    expect((await acikDugme('Onaya gönder')).className).toContain('tc-dugme-birincil');
    expect(within(serit()).queryByRole('button', { name: 'Canlıya al' })).toBeNull();
    cleanup(); vi.restoreAllMocks();
    const { post } = sunucu();
    ac({ islemler: ['plan.canliya-al'] }); const s = seritAc();
    expect(await s.findByText(/^Onay bekleyen plan listeden açılıp onaylanır/)).toBeTruthy();
    expect(s.queryByRole('button', { name: 'Onaya gönder' })).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });
});

describe('canlıya alma penceresi: okunamayan kontrol temiz sayılmaz (5518)', () => {
  const bakilacak = async (yazi: string | RegExp): Promise<HTMLElement> => {
    const x = await within(serit()).findByText(yazi, undefined, { timeout: 5000 });
    expect(x.closest('section')?.getAttribute('aria-label')).toBe('Bakmanız gerekenler');
    return x;
  };

  it('canlıdaki plan okunamadıysa yazar; okunduysa yazmaz', async () => {
    const { get } = sunucu(), asil = get.getMockImplementation()!;
    get.mockImplementation(((yol: string) => (yol === '/plan' ? Promise.reject(new Error('yok')) : asil(yol))) as never);
    ac(); seritAc();
    await bakilacak('Canlıdaki plan okunamadı');
    cleanup(); vi.restoreAllMocks();
    sunucu(); ac(); seritAc();
    await acikDugme();
    expect(within(serit()).queryByText('Canlıdaki plan okunamadı')).toBeNull();
  });

  it('planda malzeme kaydı yoksa malzeme durumunun okunamadığını yazar; varsa yazmaz', async () => {
    sunucu();
    const plan = { ...guncelCalisma().plan!, mal: undefined };
    ac({ calisma: { ...guncelCalisma(), plan } as ReturnType<typeof ornekCalisma> }); seritAc();
    await bakilacak('Malzeme durumu okunamadı');
    cleanup();
    ac({ calisma: { ...guncelCalisma(), plan: { ...plan, mal: {} } } as ReturnType<typeof ornekCalisma> }); seritAc();
    await acikDugme();
    expect(within(serit()).queryByText('Malzeme durumu okunamadı')).toBeNull();
  });

  it('kontrol ekrandakinden başka kısıtlarla yapıldıysa yazar; aynıysa yazmaz', async () => {
    sunucu({ onizleme: () => ({ ...DENETIM, kapali: ['malzeme'] }) });
    ac({ calisma: { ...guncelCalisma(), kapali: [] } }); seritAc();
    await bakilacak('Kaydedilmemiş kısıt değişikliği var');
    cleanup();
    ac({ calisma: { ...guncelCalisma(), kapali: ['malzeme'] } }); seritAc();
    await acikDugme();
    expect(within(serit()).queryByText('Kaydedilmemiş kısıt değişikliği var')).toBeNull();
  });

  it('plandan çıkarılan emrin canlıda kilitli işi yerinde kalır, adıyla yazar', async () => {
    sunucu({ fark: () => farkKur({ cikarilan: { isler: [], kilitli: ['ORN-E-9', 'ORN-E-8'] } }) });
    ac(); seritAc();
    await bakilacak('Canlıda yerinde kalır: ORN-E-9, ORN-E-8');
  });

  it('yalnız emir çıkaran almada sonuç plan canlıdadır, çıkan emri ve geçmeyen ek vardiyayı yazar', async () => {
    const c = guncelCalisma(), id = c.D.siparisler[0]!.id;
    sunucu({
      fark: () => farkKur({ isler: [{ ...IS, tur: 'eksik', yeni: null }], cikarilan: { isler: [IS.anahtar], kilitli: [] } }),
      ek: { [CANLI]: () => ({ ...TAMAM, yazilan: 0, ekMesai: { yazilan: 0, atlanan: 2 } }) },
    });
    ac({ calisma: { ...c, w: { ...c.w, cikarilan: { [id]: 'disarida' } } } as ReturnType<typeof ornekCalisma> }); seritAc();
    fireEvent.click(await acikDugme());
    expect(await within(serit()).findByText('Plan canlıda')).toBeTruthy();
    expect(within(serit()).getByRole('status').textContent).toContain('1 emir canlıdan çıktı');
    expect(within(serit()).getByText('2 ek vardiya canlıya geçmedi')).toBeTruthy();
  });

  it('kişiye geçen işin yeni yeri Kokpit\'teki kişi tezgâhının adıyla yazar; canlıda işi olmayan kişinin adı orada yoktur', async () => {
    const c = guncelCalisma(), [k, op] = Object.entries(c.plan!.ops as Record<string, { m: string }>)[0]!, eski = op.m;
    const calisma = {
      ...c, D: { ...c.D, tezgahlar: [...c.D.tezgahlar, { ...c.D.tezgahlar.find((t) => t.id === eski)!, id: 'kisi-7', kod: 'ORN Usta' }] },
      plan: { ...c.plan!, ops: { ...(c.plan!.ops as Record<string, unknown>), [k]: { ...op, m: 'kisi-7' } } },
    } as ReturnType<typeof ornekCalisma>;
    sunucu({ fark: () => farkKur({ isler: [{ ...IS, k, yeni: { ...IS.yeni, kaynak: { tur: 'kisi', id: 7 } } }] }) });
    ac({ calisma }); seritAc();
    await waitFor(() => { expect(satirlar()).toEqual(['ORN-E-1 OP 10ORN-T1 21.10 Çar 08:00yeni yeriORN Usta 21.10 Çar 10:30']); });
  });
});

describe('canlıya alma şeridi: kişinin taslağı', () => {
  const satir = (ne: string, ek: Record<string, unknown> = {}) => ({ komut: { tur: 'tasi', isId: '3.10', tezgah: 'T2', baslangic: 40 }, ne, t: 1, hata: null, ...ek });
  const DIZ = { komut: { tur: 'diz', isler: ['*'] }, ne: 'Plan yeniden dizildi', t: 1, hata: null as string | null };
  const taslakCevabi = (l: unknown[]) => ({ taslak: l.length === 0 ? null : { surum: 12, tabanSurum: 4, satirlar: l }, calisma: { ...guncelCalisma(), bekleyen: [] }, surum: 4 });
  const TASLAKLI = { ...GONDERME, taslakSurumu: 12, komut: 1 };
  const CATISMA = { anahtar: 'is:3', ad: 'ORN-E-3', komutlar: ['OP 10 taşındı'], kaynaklar: [{ sinif: 'diger', kim: 'Deneme B', zaman: null, ne: 'Taşındı', ayrinti: 'OP 10' }] };

  it('5518: taşınan iş ayrı ve açıkta durur; alınırken pencere kapanmaz; çıkmayan iş sonuçta emir başına yazar', async () => {
    let coz: (v: unknown) => void = () => undefined;
    const kapat = () => within(serit()).getByRole<HTMLButtonElement>('button', { name: 'Kapat' });
    const { post } = sunucu({
      taslak: () => taslakCevabi([{ ...satir('3.10 → T2'), komut: { tur: 'tasi', isId: '3.10', tezgah: 'T2', baslangic: 5 } }]),
      fark: () => farkKur({ gonderme: TASLAKLI, isler: [IS, { ...IS, anahtar: 'ORN-E-3|10', k: '3.10' }] }),
      ek: { [CANLI]: () => new Promise((r) => { coz = r; }) },
    });
    ac(); const s = seritAc();
    expect(within(await s.findByRole('region', { name: 'Taşıdıklarınız' })).getByRole('listitem').textContent).toContain('ORN-E-3');
    expect(s.getByText('Sizin taşımadığınız 1 iş')).toBeTruthy();
    const d = await acikDugme();
    // Basılı tutulan Enter karar değildir; tek basış karardır.
    expect(fireEvent.keyDown(d, { key: 'Enter', repeat: true })).toBe(false);
    expect(fireEvent.keyDown(d, { key: 'Enter' })).toBe(true);
    fireEvent.click(d);
    expect(await s.findByText('2 iş atölyeye yazılıyor')).toBeTruthy();
    expect(kapat().disabled).toBe(true);
    expect(kapi().disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(s.getByText('2 iş atölyeye yazılıyor')).toBeTruthy();
    act(() => { coz({ ...TAMAM, yazilamaz: ['ORN-E-7|10', 'ORN-E-7|20', 'ORN-E-8|10'] }); });
    const cikmayan = within(await s.findByRole('region', { name: 'Çıkmayanlar' }));
    expect(cikmayan.getByRole('heading').textContent).toBe('Çıkmayan 3 iş');
    expect(cikmayan.getAllByRole('listitem').map((x) => x.querySelector('b')?.textContent)).toEqual(['ORN-E-7 OP 10, 20 çıkmadı', 'ORN-E-8 OP 10 çıkmadı']);
    expect(kapat().disabled).toBe(false);
    expect(kapi().disabled).toBe(false);
    expect(govdeler(post)).toHaveLength(1);
  });

  it('taslak ortak plana ayrıca yazılmaz: sürümü kararla birlikte gider', async () => {
    const { post } = sunucu({ taslak: () => taslakCevabi([satir('3.10 → T2'), DIZ]), fark: () => farkKur({ gonderme: TASLAKLI }) });
    ac(); await waitFor(() => { expect(kapi().textContent).toBe('Canlıya al · 1'); }); seritAc();
    fireEvent.click(await acikDugme());
    await waitFor(() => { expect(govdeler(post)).toHaveLength(1); });
    expect(govdeler(post)[0]).toMatchObject({ calismaSurumu: 4, taslak: { surum: 12 }, planSurumu: 3 });
    expect(post.mock.calls.map((x) => x[0])).not.toContain('/plan/taslagim/uygula');
  });

  it('araya giren değişiklikte seçim şeritte sorulur, sorulurken karar kapalıdır; hepsi seçilince seçim taslağa yazılır', async () => {
    let secildi = false;
    const { post } = sunucu({
      taslak: () => taslakCevabi([satir('3.10 → T2'), DIZ]), fark: () => farkKur({ gonderme: { ...TASLAKLI, secim: !secildi } }),
      onizleme: () => (secildi ? DENETIM : { durum: 'secim', catismalar: [CATISMA] }),
      ek: { '/plan/taslagim/secim': () => { secildi = true; return taslakCevabi([satir('3.10 → T2'), DIZ]); } },
    });
    ac(); seritAc();
    const kutu = within(await screen.findByRole('region', { name: 'Seçim gereken değişiklikler' }, { timeout: 5000 }));
    expect(kutu.getByRole('heading', { name: /Başkası da değiştirdi/ })).toBeTruthy();
    expect(kutu.getByText('Deneme B · Taşındı: OP 10')).toBeTruthy();
    expect((await kararDugmesi()).disabled).toBe(true);
    expect(within(serit()).getByText('Seçimi uygulayınca açılır.')).toBeTruthy();
    const uygula = kutu.getByRole<HTMLButtonElement>('button', { name: 'Seçimi uygula' });
    expect(uygula.disabled).toBe(true);
    fireEvent.click(kutu.getByRole('button', { name: 'Şimdiki plan' }));
    fireEvent.click(uygula);
    await waitFor(() => { expect(govdeler(post, '/plan/taslagim/secim')).toEqual([{ taslakSurumu: 12, calismaSurumu: 4, secimler: { 'is:3': 'onun' } }]); });
    expect(govdeler(post)).toHaveLength(0);
  });

  it('taşınan iş sahada başlayınca uyarı yazılır, karar açık kalır (5527)', async () => {
    const uyari = 'ORN-E-3 OP 10 sahada başladı (ORN-T2, Çar 08:00); bu taşımanın hükmü kalmadı.';
    sunucu({ taslak: () => taslakCevabi([satir('3.10 → T2', { uyari }), DIZ]), fark: () => farkKur({ gonderme: TASLAKLI }) });
    ac(); const s = seritAc();
    expect((await s.findByText(uyari)).closest('section')?.getAttribute('aria-label')).toBe('Bakmanız gerekenler');
    expect(s.queryByText(/Artık geçerli değil/)).toBeNull();
    await waitFor(async () => { expect((await kararDugmesi()).disabled).toBe(false); });
  });

  it('artık geçerli olmayan değişiklik ve bayat dizme nedeniyle yazılır, karar kapalıdır', async () => {
    sunucu({ taslak: () => taslakCevabi([satir('3.10 → T2', { hata: 'İş bitti' }), satir('3.10 → T2', { hata: 'İş bitti' })]), fark: () => farkKur({ gonderme: TASLAKLI }) });
    ac(); let s = seritAc();
    expect(await s.findAllByText(/Artık geçerli değil: 3\.10 → T2 \(İş bitti\)/)).toHaveLength(2);
    expect(await s.findByText('Artık geçerli olmayan değişikliği geri alınca açılır.')).toBeTruthy();
    cleanup(); vi.restoreAllMocks();
    const { post } = sunucu({ taslak: () => taslakCevabi([satir('3.10 → T2'), { ...DIZ, hata: 'Plan değişti' }]), fark: () => farkKur({ gonderme: TASLAKLI }) });
    ac(); s = seritAc();
    expect(await s.findByRole('button', { name: 'Planı güncelle' })).toBeTruthy();
    expect((await kararDugmesi()).disabled).toBe(true);
    expect(govdeler(post, ONIZLEME)).toHaveLength(0);
  });

  it('4857: plan eskimişse şerit kaç işin geciktiğini söyler ve karar kapanır; Planı güncelle bütün işleri yeniden dizer, sonra karar açılır', async () => {
    let l: unknown[] = [];
    const ESKIMIS = { ...DENETIM, planEskidi: { adet: 4, baslangic: '2026-10-21T07:00:00Z', dakika: 60 }, itilen: [{ emirNo: 'ORN-E-1', opNo: 10, parca: null, k: '3.10', onizleme: '2026-10-21T07:00:00Z', yeni: '2026-10-21T08:00:00Z' }] };
    const { post } = sunucu({
      taslak: () => taslakCevabi(l), fark: () => farkKur({ gonderme: l.length > 0 ? TASLAKLI : GONDERME }), onizleme: () => (l.length > 0 ? { ...DENETIM, planEskidi: null } : ESKIMIS),
      ek: { '/plan/taslagim/komut': () => { l = [satir('Plan yeniden planlandı'), DIZ]; return taslakCevabi(l); } },
    });
    ac(); const s = seritAc();
    expect(await s.findByText(/Plan eskidi: başlama saati geçmiş 4 iş başlamadı \(en eskisi 21\.10 Çar 10:00\)/)).toBeTruthy();
    expect(s.getByText('Plan güncellenince açılır.')).toBeTruthy();
    for (const ad of ['Canlıya al', 'Onaya gönder']) expect((await kararDugmesi(ad)).disabled).toBe(true);
    // İtilen işler güncellenince kalkar; eskimiş planda ayrıca listelenmez.
    expect(s.queryByText(/ORN-E-1 OP 10.*yerleş/)).toBeNull();
    // Veri güncel ama saatler geride: iki satır yan yana durmaz.
    expect(s.queryByText('Plan güncel veriyle kuruldu')).toBeNull();
    fireEvent.click(s.getByRole('button', { name: 'Planı güncelle' }));
    await acikDugme();
    expect(s.queryByText(/Plan eskidi/)).toBeNull();
    expect(s.getByText('Plan güncel veriyle kuruldu')).toBeTruthy();
    const komutlar = post.mock.calls.filter((x) => String(x[0]).startsWith('/plan/taslagim') && JSON.stringify(x[1]).includes('yeniden-planla'));
    expect(komutlar).toHaveLength(1);
    expect(JSON.stringify(komutlar[0]![1])).toContain('{"tur":"yeniden-planla","isler":["*"]}');
    expect(govdeler(post)).toHaveLength(0);
  });

  it('Değişiklikleri sil şeritte onay ister; Kalsın hiçbir şey yazmaz', async () => {
    let l: unknown[] = [satir('3.10 → T2'), DIZ];
    const { post } = sunucu({ taslak: () => taslakCevabi(l), fark: () => farkKur({ gonderme: l.length > 0 ? TASLAKLI : GONDERME }), ek: { '/plan/taslagim/vazgec': () => { l = []; return taslakCevabi([]); } } });
    ac(); const s = seritAc();
    await acikDugme();
    fireEvent.click(s.getByRole('button', { name: 'Değişiklikleri sil' }));
    expect(s.getByText('1 değişikliğiniz silinir; ortak plan ve canlı plan değişmez.')).toBeTruthy();
    fireEvent.click(s.getByRole('button', { name: 'Kalsın' }));
    expect(govdeler(post, '/plan/taslagim/vazgec')).toHaveLength(0);
    fireEvent.click(s.getByRole('button', { name: 'Değişiklikleri sil' }));
    fireEvent.click(s.getByRole('button', { name: 'Değişiklikleri sil' }));
    await waitFor(() => { expect(govdeler(post, '/plan/taslagim/vazgec')).toHaveLength(1); });
  });
});

describe('canlıya alma şeridi: onay bekleyen plan ve geçmiş', () => {
  const ONAYLAYAN = { ...KAPALI, geriGonder: true, canliyaAl: true };

  it('onaya gönderilen plan şeritte satır olur; açılınca Onaydan çek ve taslağa dönmeyeceği yazar', async () => {
    const benimki = senaryo({ benim: true, yapabilir: { ...KAPALI, onaydanCek: true } });
    const { post } = sunucu({ ek: { [ONAY]: () => ({ ...TAMAM, senaryolar: liste(3, [benimki]) }) }, planlar: { 12: ONAY_PLANI } });
    ac(); const s = seritAc();
    fireEvent.click(await acikDugme('Onaya gönder'));
    expect(await s.findByText('Plan onaya gönderildi')).toBeTruthy();
    expect(s.getByText('Onaylanana kadar atölye eski planı görür.')).toBeTruthy();
    fireEvent.click(await acikDugme('Tamam'));
    seritAc();
    fireEvent.click(await within(serit()).findByRole('button', { name: /^Onaya gönderdiğiniz plan/ }));
    expect(govdeler(post, ONAY)).toHaveLength(1);
    expect(within(serit()).getByRole('button', { name: 'Onaydan çek' })).toBeTruthy();
    expect(within(serit()).getByText('Değişiklikleriniz ortak planda; onaydan çekerseniz taslağınıza dönmez.')).toBeTruthy();
    expect(within(serit()).queryByRole('button', { name: /canlıya al/i })).toBeNull();
  });

  it('kapı bekleyen sayısını yazar; değişenler iki planın yerleşiminden kurulur (çeyrek saat altı kayma sayılmaz); onay şeritten verilir', async () => {
    const { post } = sunucu({ planlar: { 12: ONAY_PLANI }, ek: { '/plan/senaryolar/12/canliya-al': () => liste(4) } });
    ac({ senaryolar: liste(3, [senaryo({ yapabilir: ONAYLAYAN })]) });
    expect(screen.getByRole('button', { name: '1 onay' })).toBeTruthy();
    const s = seritAc();
    // Şerit hep kişinin kendi planıyla açılır; onaydaki plan kendi planı sanılıp canlıya alınmaz.
    expect(s.queryByRole('button', { name: 'Onayla ve canlıya al' })).toBeNull();
    fireEvent.click(s.getByRole('button', { name: /^ORN-Planlamaci onay bekliyor/ }));
    await waitFor(() => { expect(satirlar()).toEqual([
      'ORN-E-1 OP 10ORN-T1 21.10 Çar 08:00yeni yeriORN-T2 21.10 Çar 08:00', 'ORN-E-3 OP 10Plandan çıktı: ORN-T2 21.10 Çar 12:00', 'ORN-E-4 OP 20Yeni yerleşti: ORN-T1 22.10 Per 08:00',
    ]); });
    const d = s.getByRole('button', { name: 'Onayla ve canlıya al' });
    fireEvent.click(d); fireEvent.click(d);
    expect(await s.findByText(/^Sürüm 4 canlıda\./)).toBeTruthy();
    expect(govdeler(post, '/plan/senaryolar/12/canliya-al')).toEqual([{ surum: 1 }]);
  });

  it('sunucunun soruları şeritte birikir: canlı değişti, sonradan başlayan iş ve 4 saat gerekçesi aynı komutta gider', async () => {
    const ret = [CANLI_DEGISTI, BASLAYAN, DORT_SAAT];
    const { post } = sunucu({ planlar: { 12: ONAY_PLANI }, ek: { '/plan/senaryolar/12/canliya-al': () => { const r = ret.shift(); if (r) throw r; return liste(5); } } });
    ac({ senaryolar: liste(3, [senaryo({ yapabilir: ONAYLAYAN })]) }); const s = seritAc();
    fireEvent.click(s.getByRole('button', { name: /onay bekliyor/ }));
    fireEvent.click(s.getByRole('button', { name: 'Onayla ve canlıya al' }));
    fireEvent.click(await s.findByRole('button', { name: 'Yine de canlıya al' }));
    fireEvent.click(await s.findByRole('button', { name: 'Sabitle ve canlıya al' }));
    fireEvent.change(await s.findByRole('textbox', { name: /^Gerekçe/ }), { target: { value: 'Acil' } });
    fireEvent.click(s.getByRole('button', { name: 'Sabitle ve canlıya al' }));
    await waitFor(() => { expect(govdeler(post, '/plan/senaryolar/12/canliya-al')).toHaveLength(4); });
    expect(govdeler(post, '/plan/senaryolar/12/canliya-al')[3]).toEqual({ surum: 1, cakismalariKabul: true, baslayanlar: 'sabitle', dortSaatGerekcesi: 'Acil' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('4931: onaydaki planda kapalı saate düşen iş varsa onaylayan listeyi görür; ikinci basış işleri kabul ederek gider', async () => {
    const ret = [KAPALI_SAATTE];
    const { post } = sunucu({ planlar: { 12: ONAY_PLANI }, ek: { '/plan/senaryolar/12/canliya-al': () => { const r = ret.shift(); if (r) throw r; return liste(5); } } });
    ac({ senaryolar: liste(3, [senaryo({ yapabilir: ONAYLAYAN })]) }); const s = seritAc();
    fireEvent.click(s.getByRole('button', { name: /onay bekliyor/ }));
    fireEvent.click(s.getByRole('button', { name: 'Onayla ve canlıya al' }));
    const u = await s.findByRole('alert', { name: 'Kapalı saate düşen işler' });
    expect(u.textContent).toContain('Önerilen: Çalışmaya aç ile planı yeniden kurun.');
    expect(within(u).getAllByRole('listitem')).toHaveLength(1);
    expect(document.activeElement).toBe(u);
    expect(s.getByText('1 iş kapalı saate düşüyor; liste yukarıda.')).toBeTruthy();
    fireEvent.click(s.getByRole('button', { name: 'Yine de canlıya al' }));
    await waitFor(() => { expect(govdeler(post, '/plan/senaryolar/12/canliya-al')).toEqual([{ surum: 1 }, { surum: 1, kapaliSaatKabul: [41] }]); });
  });

  it('Geri gönder neden ister; Esc önce kişinin planına döner, sonra şeridi kapatır', async () => {
    const { post } = sunucu({ planlar: { 12: ONAY_PLANI }, ek: { '/plan/senaryolar/12/geri-gonder': () => liste(3) } });
    ac({ senaryolar: liste(3, [senaryo({ yapabilir: ONAYLAYAN })]) }); const s = seritAc();
    fireEvent.click(s.getByRole('button', { name: /onay bekliyor/ }));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(serit()).toBeTruthy();
    fireEvent.click(s.getByRole('button', { name: /onay bekliyor/ }));
    fireEvent.click(s.getByRole('button', { name: 'Geri gönder' }));
    expect(s.getByRole<HTMLButtonElement>('button', { name: 'Geri gönder' }).disabled).toBe(true);
    fireEvent.change(s.getByRole('textbox', { name: /^Geri gönderme nedeni/ }), { target: { value: ' ORN neden ' } });
    fireEvent.click(s.getByRole('button', { name: 'Geri gönder' }));
    await waitFor(() => { expect(govdeler(post, '/plan/senaryolar/12/geri-gonder')).toEqual([{ surum: 1, neden: 'ORN neden' }]); });
  });

  it('geçmiş sürüm önceki sürüme göre değişenleri gösterir ve karar düğmesi taşımaz; ilk sürümde önceki yoktur', async () => {
    const eski = (id: number, ad: string, gonderme: string) => senaryo({ id, ad, durum: 'canliya_alindi', acilma: gonderme, onay: { gonderen: 'ORN-Planlamaci', gonderme, not: null } });
    sunucu({ planlar: { 21: ONAY_PLANI, 20: CANLI_PLANI } });
    ac({ senaryolar: liste(3, [eski(21, 'ORN-ikinci', '2026-10-20T09:00:00Z'), eski(20, 'ORN-ilk', '2026-10-19T09:00:00Z')]) }); const s = seritAc();
    fireEvent.click(s.getByRole('button', { name: 'Not ekle' }));
    fireEvent.change(s.getByRole('textbox'), { target: { value: 'ORN not' } });
    fireEvent.click(s.getByRole('button', { name: 'Geçmiş' }));
    expect(s.queryByRole('textbox')).toBeNull();
    const gecmis = within(s.getByRole('region', { name: 'Geçmiş' }));
    fireEvent.click(gecmis.getByRole('button', { name: /^Sürüm 3/ }));
    await waitFor(() => { expect(satirlar()).toHaveLength(3); });
    expect(s.queryByRole('button', { name: /canlıya al|onaya gönder|çalışmaya aç/i })).toBeNull();
    fireEvent.click(s.getByRole('button', { name: 'Geçmişe dön' }));
    fireEvent.click(within(s.getByRole('region', { name: 'Geçmiş' })).getByRole('button', { name: /^ORN-ilk/ }));
    expect(await s.findByText('Önceki sürüm yok; değişenler yazılamaz.')).toBeTruthy();
    // Esc bir önceki görünüme döner; yazılan not silinmez.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(s.getByRole('region', { name: 'Geçmiş' })).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(s.queryByRole('region', { name: 'Geçmiş' })).toBeNull();
    expect(s.getByRole<HTMLTextAreaElement>('textbox').value).toBe('ORN not');
  });
});
