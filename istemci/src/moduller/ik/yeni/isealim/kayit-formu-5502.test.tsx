import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkKayit, IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { ikAc, ornekVeri } from '../test-ortak.tsx';
import { ADAY_ALANLARI, bolumAlanlari, EGITIM_ALANLARI, GORUSME_ALANLARI, PERFORMANS_ALANLARI, POZISYON_ALANLARI, type FormAlani } from './alanlar.ts';

beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx')]); });
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-06-15T09:00:00Z') }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const kayit = (tur: IkKayit['tur'], kimlik: string, govde: Record<string, unknown>): IkKayit => ({ kimlik, tur, surum: 1, govde: { id: kimlik, kind: tur, ...govde } });
interface Giden { yol: string; kimlik: string; surum: number | null; govde: Record<string, unknown> }
interface Sunucu { veri: IkVeriCevabi; kaybet: number; ulasmaz: number; ret: Response[]; dusen: string | null }
const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
const temel = (ek: readonly IkKayit[] = []): IkVeriCevabi => {
  const v = ornekVeri({ secenekler: { kisiler: [], isMerkezleri: [{ id: 1, kod: 'M1', ad: 'Merkez' }] } });
  return { ...v, kayitlar: [...v.kayitlar,
    kayit('job', 'job_2', { baslik: 'ORN Teknisyen', durum: 'Açık', ilanKodu: 'IK-2026-002', isMerkeziId: 1 }),
    kayit('cand', 'cand_a', { ad: 'Deniz', soyad: 'Aday', jobId: 'job_2', asama: 'Başvuru', kvkk: true }),
    kayit('cand', 'cand_b', { ad: 'Ekim', soyad: 'Aday', jobId: 'job_2', asama: 'Başvuru', kvkk: true }), ...ek] };
};

// Kaydı sürümüyle tutan sunucu. `kaybet`: yazar ama cevabı döndürmez; `ulasmaz`: istek sunucuya varmaz.
function kur(adres: string, ek: Partial<Sunucu> = {}) {
  const giden: Giden[] = [], s: Sunucu = { veri: temel(), kaybet: 0, ulasmaz: 0, ret: [], dusen: null, ...ek };
  ikAc(adres, { veri: s.veri });
  const onceki = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (a: string, istek?: RequestInit) => {
    const yol = new URL(a, 'http://yerel').pathname.replace(/^\/api/, '');
    if (yol === '/ik/veri') return json(s.veri);
    const m = /^\/ik\/([a-z]+)\/([^/]+)\/kaydet$/.exec(yol);
    if (istek?.method !== 'POST' || m === null) return onceki(a, istek);
    if (s.ulasmaz > 0) { s.ulasmaz -= 1; throw new TypeError('ORN bağlantı yok'); }
    const { govde, surum } = JSON.parse(String(istek.body)) as { govde: Record<string, unknown>; surum: number | null };
    const kimlik = m[2]!;
    giden.push({ yol: m[1]!, kimlik, surum, govde });
    const r = s.ret.shift();
    if (r) return r;
    if (kimlik === s.dusen) return json({ kod: 'GECERSIZ', mesaj: 'ORN' }, 422);
    const duran = s.veri.kayitlar.find((k) => k.kimlik === kimlik);
    if ((duran?.surum ?? null) !== surum) return json({ kod: 'CAKISMA', mesaj: 'ORN eski sürüm', ayrinti: { neden: 'eski-surum' } }, 409);
    const yeni: IkKayit = { kimlik, tur: govde['kind'] as IkKayit['tur'], surum: (surum ?? 0) + 1, govde };
    s.veri = { ...s.veri, kayitlar: [...s.veri.kayitlar.filter((k) => k !== duran), yeni] };
    if (s.kaybet > 0) { s.kaybet -= 1; return json({ kod: 'SUNUCU', mesaj: 'ORN' }, 503); }
    return json({ kayit: yeni, gecmis: [] });
  }));
  const duran = (kimlik: string) => s.veri.kayitlar.find((k) => k.kimlik === kimlik)?.govde;
  return { giden, s, duran };
}
const ac = async (dugme: string, baslik: string | RegExp = dugme) => { fireEvent.click((await screen.findAllByRole('button', { name: dugme }))[0]!); return screen.findByRole('dialog', { name: baslik }); };
const kutu = (p: HTMLElement, etiket: string) => within(p).getByLabelText<HTMLInputElement>(etiket);
const yaz = (p: HTMLElement, etiket: string, value: string) => { fireEvent.change(kutu(p, etiket), { target: { value } }); };
const kaydet = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: /^(Kaydet|Adayı reddet)/ })); };
const vazgec = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' })); };
const ozet = (p: HTMLElement, ad: string) => within(within(p).getByRole('complementary', { name: 'Özet' })).queryAllByRole('listitem').find((x) => x.querySelector('span')?.firstChild?.textContent === ad)?.querySelector('b')?.textContent;
const bolme = (p: HTMLElement, ad: string) => [...p.querySelectorAll('details')].find((x) => x.querySelector('summary b')?.textContent === ad)!;
const otur = () => act(async () => { await new Promise((coz) => { setTimeout(coz, 60); }); });
const cevapsiz = async (p: HTMLElement) => { kaydet(p); await within(p).findByText(/kayıt yazılmış olabilir/); await otur(); };

// Bütün alanları doldurur; giden gövdeyi alan listesinden çıkarır.
function doldur(p: HTMLElement, alanlar: readonly FormAlani[]): Record<string, unknown> {
  const beklenen: Record<string, unknown> = {};
  for (const f of alanlar) {
    if (f.tur === 'soruSeti') continue;
    if (f.tur === 'isaret') { fireEvent.click(kutu(p, f.l)); beklenen[f.k] = true; continue; }
    if (f.tur === 'personeller') { fireEvent.click(within(within(p).getByRole('group', { name: f.l })).getByLabelText('Ayşe Örnek (Üretim)')); beklenen[f.k] = ['emp_a']; continue; }
    if (f.tur === 'puanlar') { const g = within(p).getAllByRole('radiogroup')[0]!; fireEvent.click(within(g).getByLabelText('4')); beklenen[f.k] = { [g.getAttribute('aria-label')!]: 4 }; continue; }
    const el = kutu(p, f.zorunlu ? `${f.l} *` : f.l) as HTMLElement & { value: string };
    const deger = el instanceof HTMLSelectElement ? [...el.options].findLast((o) => o.value !== '')?.value ?? '' : f.tur === 'tarih' ? '2027-01-05' : f.tur === 'saat' ? '11:30' : f.tur === 'sayi' || f.tur === 'para' ? '7.5' : f.tur === 'eposta' ? 'ornek@example.com' : `ORN ${f.k}`;
    fireEvent.change(el, { target: { value: deger } });
    beklenen[f.k] = f.tur === 'sayi' || f.tur === 'para' ? 7.5 : f.tur === 'ismerkezi' ? 1 : deger;
  }
  return beklenen;
}

describe('İşe alım, eğitim ve performans formları ortak özetli düzende (5502)', () => {
  it.each<[string, string, string, readonly FormAlani[], Record<string, unknown>]>([
    ['/ik/ise-alim', 'Pozisyon aç', 'Pozisyon aç', POZISYON_ALANLARI, { kind: 'job', yayinlar: {} }],
    ['/ik/ise-alim', 'Aday ekle', 'Aday ekle', bolumAlanlari(ADAY_ALANLARI, ['Aday', 'Profil']), { kind: 'cand' }],
    ['/ik/ise-alim', 'Görüşme planla', 'Görüşme planla', bolumAlanlari(GORUSME_ALANLARI, ['Planlama']), { kind: 'intv' }],
    ['/ik/egitim', 'Eğitim ekle', 'Eğitim ekle', EGITIM_ALANLARI, { kind: 'train' }],
    ['/ik/performans', 'Değerlendirme ekle', 'Yeni değerlendirme', PERFORMANS_ALANLARI, { kind: 'perf' }],
  ])('%s %s: bütün alanlar durur ve yazıldığı gibi gider', async (adres, dugme, baslik, alanlar, ek) => {
    const { giden } = kur(adres);
    const p = await ac(dugme, baslik), beklenen = doldur(p, alanlar);
    kaydet(p);
    await waitFor(() => { expect(giden.length).toBeGreaterThan(0); });
    expect(giden[0]!.govde).toEqual({ ...beklenen, ...ek, id: giden[0]!.kimlik });
  });

  it('eksikler birlikte, alanında ve özette yazar; dokunulmamış form sormadan, yazılmış form sorarak kapanır', async () => {
    const { giden } = kur('/ik/ise-alim');
    const p = await ac('Aday ekle');
    vazgec(p);
    await waitFor(() => { expect(screen.queryByRole('dialog')).toBeNull(); });
    const q = await ac('Aday ekle');
    expect(ozet(q, 'KVKK')).toBe('onay yok');
    kaydet(q);
    expect(within(q).getByText('Ad gerekli.')).toBeTruthy(); expect(within(q).getByText('Soyad gerekli.')).toBeTruthy(); expect(within(q).getByText('Başvurduğu pozisyon gerekli.')).toBeTruthy();
    expect(ozet(q, 'Ad')).toBe('eksik');
    fireEvent.click(kutu(q, 'Aday KVKK aydınlatma metnini onayladı'));
    expect(ozet(q, 'KVKK')).toBe('onaylı');
    expect(giden).toEqual([]);
    vazgec(q);
    expect(await screen.findByText('Kaydedilmemiş değişiklikler')).toBeTruthy();
  });

  it('bölme başlığı alan adını yazar, tutarı yazmaz', async () => {
    kur('/ik/ise-alim');
    const p = await ac('Pozisyon aç');
    expect(bolme(p, 'İlan').textContent).toContain('isteğe bağlı');
    expect(bolme(p, 'Kadro ayrıntısı').textContent).toContain('isteğe bağlı');
    yaz(p, 'Ücret aralığı, en az (brüt)', '45678');
    const baslik = bolme(p, 'Kadro ayrıntısı').querySelector('summary')!.textContent;
    expect(baslik).toContain('Ücret aralığı, en az'); expect(baslik).not.toContain('45678');
    expect(within(p).getByRole('complementary', { name: 'Özet' }).textContent).not.toContain('45678');
  });

  const gorusme = async (p: HTMLElement, aday: string) => { yaz(p, 'Aday *', aday); await otur(); };

  it('cevabı kaybolan görüşme ikinci basışta bir kez yazılır, adayın aşaması bir kez değişir', async () => {
    const { giden, s, duran } = kur('/ik/ise-alim', { kaybet: 1 });
    const p = await ac('Görüşme planla'); await gorusme(p, 'cand_a');
    await cevapsiz(p);
    expect(duran('cand_a')!['asama']).toBe('Başvuru');
    kaydet(p);
    await waitFor(() => { expect(duran('cand_a')!['asama']).not.toBe('Başvuru'); });
    expect(s.veri.kayitlar.filter((k) => k.tur === 'intv')).toHaveLength(1);
    expect(giden.filter((g) => g.yol === 'adaylar').map((g) => g.kimlik)).toEqual(['cand_a']);
  });

  it('arada aday değiştirildiyse söyler; yeniden kaydedilince duran kaydın adayı ilerler, öteki değişmez', async () => {
    const { s, duran } = kur('/ik/ise-alim', { kaybet: 1 });
    const p = await ac('Görüşme planla'); await gorusme(p, 'cand_a');
    await cevapsiz(p);
    yaz(p, 'Aday *', 'cand_b'); kaydet(p);
    expect(await within(p).findByText(/önceki basışta yazılmış, ama yazdıklarınız ondan farklı/)).toBeTruthy();
    expect(duran('cand_b')!['asama']).toBe('Başvuru');
    kaydet(p);
    await waitFor(() => { expect(duran('cand_b')!['asama']).not.toBe('Başvuru'); });
    expect(duran('cand_a')!['asama']).toBe('Başvuru');
    const g = s.veri.kayitlar.filter((k) => k.tur === 'intv');
    expect(g).toHaveLength(1); expect(g[0]!.govde['candId']).toBe('cand_b');
  });

  it('cevap kaybolduktan sonra vazgeçilirse kaydın yazılmış olabileceği söylenir', async () => {
    kur('/ik/ise-alim', { kaybet: 1 });
    const p = await ac('Görüşme planla'); await gorusme(p, 'cand_a');
    await cevapsiz(p); vazgec(p);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByText(/^Kayıt yazılmış olabilir; listeden bakın\. Yazıldıysa adayın aşamasını/)).toBeTruthy();
  });

  it('cevabı kaybolan pozisyondan vazgeçilince adayın aşamasından söz edilmez', async () => {
    kur('/ik/ise-alim', { kaybet: 1 });
    const p = await ac('Pozisyon aç'); yaz(p, 'Pozisyon adı *', 'ORN Ayarcı');
    await cevapsiz(p); vazgec(p);
    fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    expect(await screen.findByText('Kayıt yazılmış olabilir; listeden bakın.')).toBeTruthy();
  });

  it.each(['Planlandı', 'İptal'])('değerlendirme planlı görüşmeyi tamamlar, arada iptal edileni ezmez: %s', async (durum) => {
    const g = { candId: 'cand_a', tur: 'İK mülakatı', tarih: '2026-06-10', durum: 'Planlandı' };
    const { s, duran } = kur('/ik/aday/cand_a', { veri: temel([kayit('intv', 'intv_1', g)]) });
    fireEvent.click(await screen.findByRole('tab', { name: /Görüşmeler/ }));
    const p = await ac('Değerlendir', /^Değerlendirme: /);
    if (durum === 'İptal') {
      s.veri = { ...s.veri, kayitlar: [...s.veri.kayitlar.filter((k) => k.kimlik !== 'intv_1'), { ...kayit('intv', 'intv_1', { ...g, durum }), surum: 2 }] };
      kaydet(p); fireEvent.click(await within(p).findByRole('button', { name: 'Kaydı yenile' })); await otur();
    }
    fireEvent.click(within(within(p).getAllByRole('radiogroup')[0]!).getByLabelText('4')); kaydet(p);
    await waitFor(() => { expect(duran('intv_1')!['degerlendirmeTarihi']).toBe('2026-06-15'); });
    expect(duran('intv_1')!['durum']).toBe(durum === 'İptal' ? 'İptal' : 'Tamamlandı');
  });

  it('özet puan ortalamasını yazar, boş kriteri saymaz', async () => {
    kur('/ik/performans');
    const p = await ac('Değerlendirme ekle', 'Yeni değerlendirme'), g = within(p).getAllByRole('radiogroup');
    fireEvent.click(within(g[0]!).getByLabelText('4')); fireEvent.click(within(g[1]!).getByLabelText('5'));
    expect(ozet(p, 'Yetkinlik puanları')).toBe('4,5 / 5');
  });

  it('form açıkken silinen aday özette "listede yok" yazar, boş görünmez', async () => {
    const { s } = kur('/ik/ise-alim', { ulasmaz: 1 });
    const p = await ac('Görüşme planla'); await gorusme(p, 'cand_b');
    s.veri = { ...s.veri, kayitlar: s.veri.kayitlar.filter((k) => k.kimlik !== 'cand_b') };
    await cevapsiz(p);
    await waitFor(() => { expect(ozet(p, 'Aday')).toBe('listede yok'); });
    expect(kutu(p, 'Aday *').value).toBe('cand_b');
  });

  it('ilk istek ulaşmadıysa ikinci basışın reddi kendi kutusunda yazar; ilan kodu sonraki basışta yeniden verilir', async () => {
    const { giden, s } = kur('/ik/ise-alim', { ulasmaz: 1, ret: [json({ kod: 'CAKISMA', mesaj: 'ORN kod başkasında.', alan: 'govde.ilanKodu' }, 409)] });
    const p = await ac('Pozisyon aç'); yaz(p, 'Pozisyon adı *', 'ORN Ayarcı');
    await cevapsiz(p);
    // Aynı anda başkası sıradaki kodu aldı.
    s.veri = { ...s.veri, kayitlar: [...s.veri.kayitlar, kayit('job', 'job_9', { baslik: 'ORN öteki', durum: 'Taslak', ilanKodu: 'IK-2026-003' })] };
    kaydet(p);
    expect(await within(p).findByText('ORN kod başkasında.')).toBeTruthy();
    expect(kutu(p, 'İlan kodu').getAttribute('aria-invalid')).toBe('true');
    expect(bolme(p, 'Başvuru').open).toBe(true);
    await otur(); kaydet(p);
    await waitFor(() => { expect(giden).toHaveLength(2); });
    expect(giden[1]!.kimlik).toBe(giden[0]!.kimlik);
    expect(giden[1]!.govde['ilanKodu']).toBeTruthy(); expect(giden[1]!.govde['ilanKodu']).not.toBe(giden[0]!.govde['ilanKodu']);
  });

  it('cevabı kaybolan pozisyon ikinci basışta aynı ilan koduyla bulunur, ikinci kayıt açılmaz', async () => {
    const { giden, s } = kur('/ik/ise-alim', { kaybet: 1 });
    const p = await ac('Pozisyon aç'); yaz(p, 'Pozisyon adı *', 'ORN Ayarcı');
    await cevapsiz(p); kaydet(p);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Pozisyon aç' })).toBeNull(); });
    expect(s.veri.kayitlar.filter((k) => k.govde['baslik'] === 'ORN Ayarcı')).toHaveLength(1);
    expect(giden).toHaveLength(2); expect(giden[1]!.govde['ilanKodu']).toBe(giden[0]!.govde['ilanKodu']);
  });

  it('listeden düşen görüşmeci ve aday durur, düzenlemede sessizce kaybolmaz; boşaltılan alan gövdeden çıkar', async () => {
    const { giden } = kur('/ik/aday/cand_a', { veri: temel([kayit('intv', 'intv_1', { candId: 'cand_a', tur: 'İK mülakatı', tarih: '2099-01-10', saat: '10:00', durum: 'Planlandı', yer: 'ORN oda', gorusmeciler: ['emp_yok'], skorlar: { 'ORN eski kriter': 4 } })]) });
    fireEvent.click(await screen.findByRole('tab', { name: /Görüşmeler/ }));
    const p = await ac('Düzenle', 'Görüşmeyi düzenle');
    expect(ozet(p, 'Görüşmeciler')).toBe('1 kişi');
    expect((within(p).getByLabelText('Listede olmayan çalışan') as HTMLInputElement).checked).toBe(true);
    fireEvent.click(within(p).getByLabelText('Ayşe Örnek (Üretim)')); yaz(p, 'Yer veya görüşme bağlantısı', '');
    kaydet(p);
    await waitFor(() => { expect(giden).toHaveLength(1); });
    expect(new Set(giden[0]!.govde['gorusmeciler'] as string[])).toEqual(new Set(['emp_a', 'emp_yok']));
    expect(giden[0]!.govde).not.toHaveProperty('yer');
    expect(giden[0]!.govde['skorlar']).toEqual({ 'ORN eski kriter': 4 });
  });

  it('soru bankasından eklenen yazılmış soruyu silmez', async () => {
    kur('/ik/ise-alim');
    const p = await ac('Pozisyon aç'); yaz(p, 'Mülakat soru seti', 'ORN soru');
    const sec = kutu(p, 'Soru bankasından ekle') as unknown as HTMLSelectElement;
    fireEvent.change(sec, { target: { value: [...sec.options].find((o) => o.value !== '')!.value } });
    fireEvent.click(within(p).getByRole('button', { name: 'Sorulara ekle' }));
    const satirlar = kutu(p, 'Mülakat soru seti').value.split('\n');
    expect(satirlar[0]).toBe('ORN soru'); expect(satirlar.length).toBeGreaterThan(1);
  });

  it('reddetmede cevap kaybolursa kaydı yenileyip basınca görüşmeler bir kez iptal edilir; iptal düşerse söylenir', async () => {
    const planli = (n: number) => kayit('intv', `intv_${String(n)}`, { candId: 'cand_a', tur: 'İK mülakatı', tarih: '2099-01-10', durum: 'Planlandı' });
    const { giden, s, duran } = kur('/ik/aday/cand_a', { kaybet: 1, dusen: 'intv_2', veri: temel([planli(1), planli(2)]) });
    const p = await ac('Reddet', /adayı reddet/);
    kaydet(p); await otur(); await otur();
    kaydet(p);
    fireEvent.click(await within(p).findByRole('button', { name: 'Kaydı yenile' })); await otur();
    kaydet(p);
    expect(await screen.findByText(/Bağlı kayıtlar güncellenemedi/)).toBeTruthy();
    expect(duran('cand_a')).toMatchObject({ asama: 'Reddedildi', redTarihi: '2026-06-15' }); expect(duran('intv_1')!['durum']).toBe('İptal'); expect(duran('intv_2')!['durum']).toBe('Planlandı');
    expect(giden.filter((g) => g.kimlik === 'intv_1')).toHaveLength(1);
    expect(s.veri.kayitlar.filter((k) => k.tur === 'cand')).toHaveLength(2);
  });
});
