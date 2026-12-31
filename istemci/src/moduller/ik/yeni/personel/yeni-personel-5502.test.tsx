import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { IkKayit, IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import { IK_YONETICI, ikAc, ornekVeri } from '../test-ortak.tsx';
import { bolumAlanlari, YENI_PERSONEL_BOLUMLERI } from './alanlar.ts';

beforeAll(async () => { await Promise.all([import('../IkYeni.tsx'), import('./index.tsx'), import('../isealim/index.tsx')]); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const kayit = (tur: IkKayit['tur'], kimlik: string, govde: Record<string, unknown>): IkKayit => ({ kimlik, tur, surum: 1, govde: { id: kimlik, kind: tur, ...govde } });
type Islemler = typeof IK_YONETICI.islemler;
const HESAPLI: Islemler = [...IK_YONETICI.islemler, 'ik.hesap-ac'];
const ROLLER = { roller: [{ id: 5, kod: 'kalite', ad: 'Kalite' }, { id: 7, kod: 'operator', ad: 'Operatör' }] };
interface Giden { kimlik: string; uc: string; govde: Record<string, unknown>; rolId?: number; kartNo?: string }
const json = (g: unknown, durum = 200) => new Response(JSON.stringify(g), { status: durum });
const temel = () => ornekVeri({ secenekler: { kisiler: [], isMerkezleri: [{ id: 1, kod: 'M1', ad: 'Merkez' }] } });
interface Sunucu { veri: IkVeriCevabi; kaybet: number; ulasmaz: number; ret: Response | null; rolDuser: boolean; uyari?: string }

// Kaydı tutan sunucu: aynı kimlik ikinci kez yazılmaz. `kaybet`: yazar ama cevabı döndürmez.
function kur({ islemler = HESAPLI, adres = '/ik/personel', ...ek }: Partial<Sunucu> & { islemler?: Islemler; adres?: string } = {}) {
  const giden: Giden[] = [], s: Sunucu = { veri: temel(), kaybet: 0, ulasmaz: 0, ret: null, rolDuser: false, ...ek };
  const { istemci } = ikAc(adres, { kullanici: { ...IK_YONETICI, islemler }, veri: s.veri });
  const onceki = globalThis.fetch;
  vi.stubGlobal('fetch', vi.fn(async (a: string, istek?: RequestInit) => {
    const yol = new URL(a, 'http://yerel').pathname.replace(/^\/api/, '');
    if (yol === '/ik/veri') return json(s.veri);
    if (yol === '/ik/hesap-rolleri') return s.rolDuser ? json({ kod: 'SUNUCU', mesaj: 'ORN' }, 500) : json(ROLLER);
    const m = /^\/ik\/personel\/([^/]+)\/(ise-al|kaydet)$/.exec(yol);
    if (istek?.method !== 'POST' || m === null) return onceki(a, istek);
    const tam = JSON.parse(String(istek.body)) as Giden;
    giden.push({ ...tam, kimlik: m[1]!, uc: m[2]! });
    if (s.ulasmaz > 0) { s.ulasmaz -= 1; throw new TypeError('ORN bağlantı yok'); }
    if (s.ret !== null) { const r = s.ret; s.ret = null; return r; }
    if (s.veri.kayitlar.some((k) => k.kimlik === m[1])) return json({ kod: 'CAKISMA', mesaj: 'ORN zaten var', ...(m[2] === 'kaydet' ? { ayrinti: { neden: 'eski-surum' } } : {}) }, 409);
    const yeni = kayit('emp', m[1]!, { ...tam.govde, kisiId: 77 });
    s.veri = { ...s.veri, kayitlar: [...s.veri.kayitlar, yeni] };
    if (s.kaybet > 0) { s.kaybet -= 1; return json({ kod: 'SUNUCU', mesaj: 'ORN' }, 503); }
    if (m[2] === 'kaydet') return json({ kayit: yeni, gecmis: [] });
    return json({ kayit: yeni, gecmis: [], hesap: s.uyari === undefined ? { kisiId: 77, kullaniciAdi: 'yeni.deneme', pin: '480913' } : null, kart: null, ...(s.uyari === undefined ? {} : { uyari: s.uyari }) });
  }));
  return { giden, s, istemci };
}
const ac = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Personel ekle' })); return screen.findByRole('dialog', { name: 'Yeni personel' }); };
const kutu = (p: HTMLElement, etiket: RegExp | string) => within(p).getByLabelText<HTMLInputElement & Partial<Pick<HTMLSelectElement, 'selectedOptions'>>>(etiket);
const yaz = (p: HTMLElement, etiket: RegExp | string, value: string) => { fireEvent.change(kutu(p, etiket), { target: { value } }); };
const zorunlular = (p: HTMLElement) => { yaz(p, 'Ad *', 'Yeni'); yaz(p, 'Soyad *', 'Deneme'); yaz(p, 'Pozisyon *', 'Ayarcı'); yaz(p, 'İşe giriş tarihi *', '2026-11-02'); };
const rolGelsin = (p: HTMLElement) => waitFor(() => { expect(kutu(p, 'Rol *').value).toBe('7'); });
const kaydet = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: /^Kaydet/ })); };
const bolme = (p: HTMLElement, ad: string) => within(p).getAllByText(ad).map((x) => x.closest('details')).find((x) => x !== null)!;
const vazgec = (p: HTMLElement) => { fireEvent.click(within(p).getByRole('button', { name: 'Vazgeç' })); };
const ozet = (p: HTMLElement, ad: string) => within(within(p).getByRole('complementary', { name: 'Özet' })).queryAllByRole('listitem').find((x) => x.querySelector('span')?.textContent === ad)?.querySelector('b')?.textContent;
const otur = () => act(async () => { await new Promise((coz) => { setTimeout(coz, 100); }); });

describe('Yeni personel ortak özetli düzende (5502)', () => {
  it('bütün alanlar bugünkü bölümleriyle durur ve yazıldığı gibi gider', async () => {
    const { giden } = kur();
    const p = await ac(); await rolGelsin(p);
    const beklenen: Record<string, unknown> = {};
    const ORNEK: Record<string, string> = { tckn: '10000000146', iban: 'TR200000000000000000000001', iseGiris: '2026-11-02' };
    for (const f of bolumAlanlari(YENI_PERSONEL_BOLUMLERI)) {
      if (f.salt === true || f.tur === 'primler' || f.tur === 'tmikisi') { beklenen[f.k] = ''; continue; }
      const el = kutu(p, f.zorunlu ? `${f.l} *` : f.l);
      const deger = ORNEK[f.k] ?? (el instanceof HTMLSelectElement ? [...(el as HTMLSelectElement).options].findLast((o) => o.value !== '')?.value ?? '' : f.tur === 'tarih' ? '2027-01-05' : f.tur === 'sayi' || f.tur === 'para' ? '12.5' : f.tur === 'eposta' ? 'ornek@example.com' : `ORN ${f.k}`);
      fireEvent.change(el, { target: { value: deger } });
      beklenen[f.k] = f.tur === 'sayi' || f.tur === 'para' ? 12.5 : f.tur === 'ismerkezi' ? 1 : deger;
    }
    kaydet(p);
    await screen.findByText('480913');
    const { id, kind, ucretGecmisi, ...alanlar } = giden[0]!.govde;
    expect(id).toBe(giden[0]!.kimlik); expect(kind).toBe('emp');
    expect(ucretGecmisi).toEqual([{ tarih: '2026-11-02', brut: 12.5, neden: 'İşe giriş' }]);
    expect(alanlar).toEqual(beklenen);
    expect(giden[0]).not.toHaveProperty('kartNo');
  });

  it('eksikler birlikte yazar; roller okunamadıysa nedeni ve yeniden okuma yolu Rol kutusundadır', async () => {
    const { giden, s } = kur({ rolDuser: true });
    const p = await ac();
    await within(p).findByRole('button', { name: 'Rolleri yeniden oku' });
    kaydet(p);
    expect(within(p).getAllByText('Bu alan zorunlu.')).toHaveLength(4);
    expect(ozet(p, 'Ad soyad')).toBe('eksik'); expect(ozet(p, 'Soyad')).toBeUndefined();
    expect(within(p).getByText(/^Roller okunamadı\./)).toBeTruthy();
    expect(giden).toEqual([]);
    s.rolDuser = false;
    fireEvent.click(within(p).getByRole('button', { name: 'Rolleri yeniden oku' }));
    await rolGelsin(p);
    zorunlular(p); kaydet(p);
    await screen.findByText('480913');
    expect(giden[0]!.rolId).toBe(7);
  });

  it('kapalı bölmedeki hata bölmeyi açar; başlık alan adını yazar, değeri yazmaz', async () => {
    const { giden } = kur();
    const p = await ac(); await rolGelsin(p); zorunlular(p);
    expect(bolme(p, 'İletişim').textContent).toContain('isteğe bağlı');
    yaz(p, 'Aylık brüt ücret (₺)', '45678'); yaz(p, 'IBAN', 'TR12'); yaz(p, 'Kişisel e-posta', 'ornek');
    const baslik = bolme(p, 'Ücret').querySelector('summary')!.textContent;
    expect(baslik).toContain('Aylık brüt ücret, IBAN');
    expect(baslik).not.toMatch(/45678|TR12/);
    expect(bolme(p, 'Ücret').open).toBe(false);
    expect(ozet(p, 'IBAN')).toBeUndefined();
    kaydet(p);
    expect(ozet(p, 'IBAN')).toMatch(/eksik/i); expect(ozet(p, 'Kişisel e-posta')).toMatch(/eksik/i);
    expect(within(p).getByText(/^Geçerli bir TR IBAN/)).toBeTruthy();
    expect(bolme(p, 'Ücret').open).toBe(true); expect(bolme(p, 'İletişim').open).toBe(true); expect(bolme(p, 'Kimlik').open).toBe(false);
    expect(giden).toEqual([]);
  });

  const cevapsiz = async (p: HTMLElement) => { kaydet(p); await within(p).findByText(/kayıt yazılmış olabilir/); await otur(); };

  it('cevabı kaybolan işe alma ikinci basışta aynı kimlikle gider, kişi ikinci kez açılmaz; PIN yolu yetkiye göre yazar', async () => {
    const { giden, s } = kur({ kaybet: 1 });
    const p = await ac(); await rolGelsin(p); zorunlular(p); yaz(p, 'T.C. kimlik no', '10000000146');
    await cevapsiz(p);
    kaydet(p);
    const w = await screen.findByRole('dialog', { name: 'Kişi kaydedilmiş' });
    expect(within(w).getByText(/Sistem Yöneticisi'nden yeni PIN isteyin/)).toBeTruthy();
    expect(within(w).queryByText(/Sonradan değiştirdikleriniz/)).toBeNull();
    expect(new Set(giden.map((g) => g.kimlik)).size).toBe(1);
    expect(giden).toHaveLength(2);
    expect(s.veri.kayitlar.filter((k) => k.govde['soyad'] === 'Deneme' && k.govde['ad'] === 'Yeni')).toHaveLength(1);
    cleanup();
    kur({ kaybet: 1, islemler: [...HESAPLI, 'kisiler.parola-degistir'] });
    const q = await ac(); await rolGelsin(q); zorunlular(q);
    await cevapsiz(q);
    yaz(q, 'Ad *', 'Başka'); kaydet(q);
    const v = await screen.findByRole('dialog', { name: 'Kişi kaydedilmiş' });
    expect(within(v).getByRole('button', { name: 'Personel listesinde göster' })).toBeTruthy();
    expect(within(v).getByText(/Sonradan değiştirdikleriniz yazılmadı/)).toBeTruthy();
    expect(within(v).getByText(/^Yeni Deneme ilk Kaydet'te/)).toBeTruthy();
  });

  it('hesap yetkisi olmayan yolda da ikinci kişi açılmaz, sonradan yazılan sessizce kaybolmaz', async () => {
    const { giden, s } = kur({ kaybet: 1, islemler: IK_YONETICI.islemler });
    const p = await ac(); zorunlular(p);
    expect(within(p).queryByLabelText('Rol *')).toBeNull();
    await cevapsiz(p);
    yaz(p, 'Ad *', 'Başka'); kaydet(p);
    expect(await screen.findByText(/^Kişi ilk Kaydet'te kaydedilmiş\. Sonradan/)).toBeTruthy();
    expect(new Set(giden.map((g) => g.kimlik)).size).toBe(1);
    expect(s.veri.kayitlar.filter((k) => k.govde['soyad'] === 'Deneme' && k.tur === 'emp' && k.kimlik.startsWith('emp_') && !['emp_b'].includes(k.kimlik))).toHaveLength(1);
  });

  it('kesin ret kendi kutusunda yazar; düzeltilince aynı pencerede kaydeder', async () => {
    const { giden } = kur({ ret: json({ kod: 'CAKISMA', mesaj: 'ORN kart başkasında.', alan: 'kartNo' }, 409) });
    const p = await ac(); await rolGelsin(p); zorunlular(p); yaz(p, 'Giriş kartı', '0000123456');
    kaydet(p);
    await within(p).findByText('ORN kart başkasında.');
    expect(kutu(p, 'Giriş kartı').getAttribute('aria-invalid')).toBe('true');
    yaz(p, 'Giriş kartı', ''); kaydet(p);
    await screen.findByText('480913');
    expect(giden[1]).not.toHaveProperty('kartNo');
  });

  it('ilk istek sunucuya ulaşmadıysa sonraki ret kendi nedeniyle kutusunda yazar; düzeltilince kaydeder', async () => {
    const { giden } = kur({ ulasmaz: 1, ret: json({ kod: 'CAKISMA', mesaj: 'ORN kart başkasında.', alan: 'kartNo' }, 409) });
    const p = await ac(); await rolGelsin(p); zorunlular(p); yaz(p, 'Giriş kartı', '0000123456');
    await cevapsiz(p); kaydet(p);
    await within(p).findByText('ORN kart başkasında.');
    expect(kutu(p, 'Giriş kartı').getAttribute('aria-invalid')).toBe('true');
    expect(kutu(p, 'Ad *').value).toBe('Yeni');
    yaz(p, 'Giriş kartı', ''); kaydet(p);
    await screen.findByText('480913');
    expect(new Set(giden.map((g) => g.kimlik)).size).toBe(1);
  });

  it('elle seçilen yaka pozisyonla değişmez; boş deneme bitişi ayardaki aydan hesaplanır', async () => {
    const veri = temel();
    const { giden } = kur({ veri: { ...veri, ayarlar: { ...veri.ayarlar, govde: { ...veri.ayarlar.govde, denemeAy: 4 } }, kayitlar: [...veri.kayitlar, kayit('title', 'title_x', { ad: 'Ayarcı', yakaTipi: 'Mavi yaka', kademe: 'Uzman' })] } as IkVeriCevabi });
    const p = await ac(); await rolGelsin(p);
    const yakalar = [...(kutu(p, 'Yaka tipi') as unknown as HTMLSelectElement).options].map((o) => o.value).filter((x) => x !== '');
    const secilen = yakalar.find((x) => x !== 'Mavi yaka')!;
    yaz(p, 'Yaka tipi', secilen); zorunlular(p);
    expect(kutu(p, 'Yaka tipi').value).toBe(secilen); expect(kutu(p, 'Rol kademesi').value).toBe('Uzman');
    kaydet(p);
    await screen.findByText('480913');
    expect(giden[0]!.govde).toMatchObject({ yakaTipi: secilen, denemeBitis: '2027-03-01' });
  });

  it('kart okuyucunun Enter\'ı göndermez; yalnız kart ya da rol değişse de kapanırken sorar', async () => {
    const { giden } = kur();
    const p = await ac(); await rolGelsin(p); zorunlular(p);
    const kart = kutu(p, 'Giriş kartı'); kart.focus();
    yaz(p, 'Giriş kartı', '0000123456');
    expect(fireEvent.keyDown(kart, { key: 'Enter' })).toBe(false);
    expect(document.activeElement).toBe(kart); expect(giden).toEqual([]);
    cleanup(); kur();
    const q = await ac(); await rolGelsin(q);
    fireEvent.change(kutu(q, 'Rol *'), { target: { value: '5' } }); vazgec(q);
    expect(screen.getByText('Kaydedilmemiş değişiklikler')).toBeTruthy();
    cleanup(); kur();
    const t = await ac(); await rolGelsin(t); vazgec(t);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Yeni personel' })).toBeNull(); });
  });

  it('kapatılıp açılan formda önceki kişinin kartı, rolü, kimliği ve PIN\'i kalmaz', async () => {
    const { giden, s } = kur({ kaybet: 1 });
    const p = await ac(); await rolGelsin(p); zorunlular(p); yaz(p, 'Giriş kartı', '0000123456'); fireEvent.change(kutu(p, 'Rol *'), { target: { value: '5' } });
    await cevapsiz(p); vazgec(p); fireEvent.click(await screen.findByRole('button', { name: 'Kaydetmeden çık' }));
    const q = await ac();
    expect(kutu(q, 'Giriş kartı').value).toBe(''); await rolGelsin(q); expect(kutu(q, 'Ad *').value).toBe('');
    zorunlular(q); yaz(q, 'Ad *', 'İkinci'); kaydet(q);
    await screen.findByText('480913');
    expect(giden[1]!.kimlik).not.toBe(giden[0]!.kimlik);
    expect(s.veri.kayitlar.filter((k) => k.govde['ad'] === 'İkinci')).toHaveLength(1);
  });

  it('kişinin hesabı varsa sunucunun uyarısı görünür, PIN penceresi açılmaz', async () => {
    kur({ uyari: 'ORN hesabı zaten vardı.' });
    const p = await ac(); await rolGelsin(p); zorunlular(p); kaydet(p);
    expect(await screen.findByText('ORN hesabı zaten vardı.')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: /Giriş hesabı|Kişi kaydedilmiş/ })).toBeNull();
  });

  it('adaydan dolu açılır; silinmiş departman boş görünmez; dokunulmadan kapanırken sormaz', async () => {
    const veri = temel();
    kur({ adres: '/ik/aday/cand_x', veri: { ...veri, kayitlar: [...veri.kayitlar, kayit('job', 'job_x', { baslik: 'ORN Ayarcı', departmanId: 'dept_yok', durum: 'Açık' }), kayit('cand', 'cand_x', { ad: 'Örnek', soyad: 'Aday', telefon: 'ORN tel', teklifUcret: 1234, jobId: 'job_x', asama: 'Teklif', kvkk: true })] } });
    fireEvent.click(await screen.findByRole('button', { name: 'İşe al' }));
    const p = await screen.findByRole('dialog', { name: 'Yeni personel' }); await rolGelsin(p);
    expect(kutu(p, 'Ad *').value).toBe('Örnek'); expect(kutu(p, 'Pozisyon *').value).toBe('ORN Ayarcı');
    expect(kutu(p, 'Departman').selectedOptions?.[0]?.textContent ?? '').toBe('Listede olmayan departman');
    expect(ozet(p, 'Departman')).toBe('listede yok');
    expect(bolme(p, 'Ücret').querySelector('summary')!.textContent).toContain('Aylık brüt ücret');
    vazgec(p);
    await waitFor(() => { expect(screen.queryByRole('dialog', { name: 'Yeni personel' })).toBeNull(); });
  });
});
