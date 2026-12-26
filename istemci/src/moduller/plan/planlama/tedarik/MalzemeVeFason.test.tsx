import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Islem } from '#paylasilan/islemler.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { saatiSabitle } from '../test-saati.ts';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from '../test-ortak.tsx';
import { calismaKur, emir, type Is } from '../satis/test-veri.ts';
import type * as kokpitteModulu from '../kokpitte.ts';
import { kokpitteGoster } from '../kokpitte.ts';
import { PLANLAMA_ANAHTARI } from '../veri.ts';
import { ISLER, STOK_CEVAPLARI, calisma, kalanCevabi } from './test-veri.ts';

// Kokpit'e hangi emrin seçili gittiği gerçek işlevi saran casusla okunur.
vi.mock('../kokpitte.ts', async (gercek) => { const m = await gercek<typeof kokpitteModulu>(); return { ...m, kokpitteGoster: vi.fn(m.kokpitteGoster) }; });
const verilenEmir = () => vi.mocked(kokpitteGoster).mock.calls.at(-1)?.[1];
const BEKLE = { timeout: 10000 };
const TAM: Kullanici = { ...YONETICI, islemler: [...YONETICI.islemler, 'satin-alma.talep-ac'] as Islem[] };
interface Secenek { isler?: readonly Is[]; ek?: Record<string, unknown>; plan?: boolean; stok?: boolean; talep?: boolean | 'bekle' | 'adet'; catisma?: boolean; yazabilir?: boolean; baslayan?: string; kayittaDuser?: string; plansiz?: string; mrp?: number; kalan?: 'hata' | 'yetkisiz' | ReturnType<typeof kalanCevabi> }

function kur(kisi: Kullanici = TAM, { isler = ISLER, ek = {}, plan = true, stok = true, talep = true, catisma = false, yazabilir = true, baslayan, kayittaDuser, plansiz, mrp, kalan = kalanCevabi(isler) }: Secenek = {}): { govdeler: unknown[]; istekler: string[]; terminler: unknown[] } {
  const govdeler: unknown[] = []; const terminler: unknown[] = [];
  const deger = calisma(isler, ek, plan) as { plan: { ops: Record<string, { S: number }> } | null; D: { siparisler: { malzeme?: { kod: string }[] }[] } };
  if (baslayan !== undefined && deger.plan !== null) deger.plan.ops[baslayan]!.S = 1;
  if (plansiz !== undefined && deger.plan !== null) deger.plan.ops = Object.fromEntries(Object.entries(deger.plan.ops).filter(([k]) => !k.startsWith(`${plansiz}.`)));
  const istekler = sunucuKur(kisi, [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json', deger: deger as never, surum: 4 }], { govdeler, yazabilir });
  const asil = globalThis.fetch; const json = (x: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(x), { status }));
  vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => {
    const yol = adres.replace(/^\/api/, '');
    if (yol === '/plan/planlama-kaynagi') return json({ siparisBaglari: {}, emirler: { orders: isler.map((x) => emir(x.id)), opStatus: {}, opProg: {} } });
    if (yol.startsWith('/stok/malzemeler?')) return stok ? json(STOK_CEVAPLARI.kartlar) : json({ kod: 'HATA', mesaj: 'yok' }, 500);
    if (yol === '/plan/malzeme-kalani') return kalan === 'hata' ? json({ kod: 'HATA', mesaj: 'yok' }, 500) : json(kalan === 'yetkisiz' ? { emirler: null, stok: null } : kalan);
    if (yol === '/plan/mrp-ihtiyaci' && mrp !== undefined) return json({ satirlar: [{ malzeme: { id: 17 }, net: mrp }] });
    if (yol === '/stok/acik-siparis-satirlari') return stok ? json(STOK_CEVAPLARI.siparisler) : json({ kod: 'HATA', mesaj: 'yok' }, 500);
    if (yol === '/satin-alma-tedarik-terminleri/kaydet') {
      terminler.push(JSON.parse(String(istek?.body)));
      // Kayıttan sonraki okumada malzeme planda yoktur.
      if (kayittaDuser !== undefined && typeof kalan === 'object') for (const l of Object.values(kalan.emirler)) l.splice(0, l.length, ...l.filter((x) => x.kod !== kayittaDuser));
      if (kayittaDuser !== undefined) for (const s of deger.D.siparisler) s.malzeme = (s.malzeme ?? []).filter((m) => m.kod !== kayittaDuser);
      return json({});
    }
    if (yol === '/satin-alma-tedarik-terminleri') return talep === 'bekle' ? new Promise<Response>(() => undefined) : talep === 'adet' ? json({ takip: [{ tur: 'malzeme', malzemeNo: 11, birim: 'kg', karsilayanlar: [{ tur: 'talep', miktar: '3.000', birim: 'adet' }] }] }) : talep ? json(STOK_CEVAPLARI.talepler) : json({ kod: 'YETKI', mesaj: 'yok' }, 403);
    if (catisma && yol === '/plan/planlama-kayitlari/yaz') return json({ kod: 'CAKISMA', mesaj: 'eski' }, 409);
    return asil(adres, istek);
  });
  return { govdeler, istekler, terminler };
}
const genisYap = (): void => { vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('min-width: 1100px'), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })); };
const suzgec = (ad: RegExp) => screen.findByRole('group', { name: 'Süzgeç' }, BEKLE).then((g) => within(g).getByRole('button', { name: ad }));
const satirlar = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);
const ozet = () => satirlar().map((s) => { const h = within(s).getAllByRole('cell'); return [within(s).getByRole('rowheader').querySelector('button')?.textContent, h[0]!.textContent, h[1]!.textContent]; });
const satir = (ad: string) => satirlar().find((s) => within(s).queryByRole('button', { name: ad }) !== null)!;
const menu = (ad: string): void => { fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' })); fireEvent.click(screen.getByRole('menuitem', { name: ad })); };
const hepsi = async (): Promise<void> => { fireEvent.click(await suzgec(/^Hepsi/)); };

saatiSabitle(() => calismaKur([]));
beforeAll(async () => { await import('./MalzemeVeFason.tsx'); await import('./araclar.tsx'); }, 60000);
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('Malzeme ve fason listesi', () => {
  it('Yapılacak ile açılır; her durum kendi adıyla ve sırasıyla yazar, süzgeç sayıları satır sayısıdır', async () => {
    const { istekler } = kur(); ac('/plan/malzeme');
    expect((await suzgec(/^Yapılacak 5/)).getAttribute('aria-pressed')).toBe('true');
    expect(ozet()).toEqual([
      ['ORN-HM-11', 'Eksik', '25 kg alınmalı'], ['ORN-HM-16', 'Satın alma günü geçti', '10 kg alınmalı'],
      ['ORNEK Fason', 'Geliş günü yok', 'Gidiş 19.10 Pzt'],
      ['ORN-HM-14', 'Geliş günü yok', '10 kg geliyor, ORNEK Tedarik'], ['ORN-HM-15', 'Satın alınmalı', '10 kg alınmalı'],
    ]);
    for (const [ad, adlar] of [
      [/^Malzeme 7/, ['ORN-HM-11', 'ORN-HM-16', 'ORN-HM-14', 'ORN-HM-15', 'ORN-HM-17', 'ORN-HM-12', 'ORN-HM-13']], [/^Fason 1/, ['ORNEK Fason']], [/^Yolda 3/, ['ORN-HM-14', 'ORN-HM-17', 'ORN-HM-13']],
    ] as const) { fireEvent.click(await suzgec(ad)); expect(ozet().map((x) => x[0])).toEqual(adlar); }
    await hepsi();
    expect(satirlar()).toHaveLength(8);
    expect(satir('ORN-HM-17').textContent).toContain('Talep açıldı'); expect(satir('ORN-HM-13').textContent).toContain('Geliyor 20.10 Sal'); expect(satir('ORN-HM-12').textContent).toContain('Yeterli');
    // Eski dil (sipariş verilmeli, termin, dönüş günü) bu sayfada yoktur.
    expect(document.querySelector('.tc-yp')?.textContent).not.toMatch(/dönüş günü|termin|sipariş verilmeli/i);
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 20000);

  it('talep: tek satır ya da bütün acil eksikler dolu taslakla açılır; açık talep düşülür, yetkisi olmayana düğme çizilmez', async () => {
    kur(); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(within(satir('ORN-HM-14')).queryByRole('button', { name: /talep aç/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '2 eksik için talep aç' }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/taleplerim'); }, BEKLE);
    cleanup(); vi.unstubAllGlobals();
    kur(YONETICI); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(screen.queryByRole('button', { name: /talep aç/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    expect(screen.queryByRole('button', { name: /talebi aç/ })).toBeNull();
  }, 20000);

  it('açık talepler okunurken düğme bekler; okunamazsa ve stok okunamazsa tek satır yazar', async () => {
    kur(TAM, { talep: 'bekle' }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(within(satir('ORN-HM-11')).getByRole<HTMLButtonElement>('button', { name: 'ORN-HM-11 için talep aç' }).disabled).toBe(true);
    cleanup(); vi.unstubAllGlobals();
    // Açık talebi okuyamayan kişi toplu düğmeyle aynı malzemeyi ikinci kez istemesin; tek satırın düğmesi kalır.
    kur(TAM, { talep: false }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/); await screen.findByText('Açık talepler okunamadı; eksikten düşülmedi.');
    expect(screen.queryByRole('button', { name: /eksik için talep aç/ })).toBeNull();
    expect(within(satir('ORN-HM-11')).getByRole<HTMLButtonElement>('button', { name: 'ORN-HM-11 için talep aç' }).disabled).toBe(false);
    cleanup(); vi.unstubAllGlobals();
    kur(TAM, { talep: false, stok: false }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(await screen.findByText('Açık talepler okunamadı; eksikten düşülmedi.')).toBeTruthy();
    expect(screen.getByText(/^Stok okunamadı/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '11' }));
    // Okunamayan stok sıfır diye yazılmaz.
    expect(screen.getByText('Stokta').nextElementSibling?.textContent).toBe('bilinmiyor');
  }, 20000);

  it('arama süzgece bakmadan ad, kod, tedarikçi ve iş emrinde arar', async () => {
    kur(); ac('/plan/malzeme?liste=fason'); await suzgec(/^Fason 1/);
    const kutu = screen.getByRole('searchbox', { name: 'Malzeme, fasoncu, iş emri ara' });
    for (const [q, adlar] of [['levha', ['ORN-HM-12']], ['ornek tedarik', ['ORN-HM-14', 'ORN-HM-13']], ['orn-10', ['ORN-HM-11', 'ORNEK Fason']]] as const) {
      fireEvent.change(kutu, { target: { value: q } }); expect(ozet().map((x) => x[0])).toEqual(adlar);
    }
    fireEvent.change(kutu, { target: { value: 'yok-böyle' } }); expect(screen.getByText('Aramaya uyan kayıt yok.')).toBeTruthy();
  }, 20000);

  it('plan yoksa ne olacağını söyler ve Kokpit\'e götürür; sayfa yazma göndermez', async () => {
    const { istekler } = kur(TAM, { plan: false }); ac('/plan/malzeme');
    expect(await screen.findByText('Plan yok. Kurulunca eksik malzeme ve fason işleri burada görünür.', {}, BEKLE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Kokpit'e git" }));
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE);
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 20000);
});

describe('Malzeme ve fason ayrıntısı', () => {
  it('malzemede neden, günler, miktarlar ve tutar yazar; tedarikçi günü Satın Alma kaydına gider; iş emri Kokpit\'te açılır', async () => {
    const { terminler } = kur(); genisYap(); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    const panel = screen.getByRole('complementary', { name: 'ORN-HM-11' });
    expect(panel.textContent).toContain('başlıyor, stok yetmiyor. Tedarik süresi tanımlı olmadığı için en geç satın alma günü hesaplanamıyor.');
    for (const [ad, deger] of [['İlk gerektiği gün', '19.10 Pzt'], ['Eksik', '25 kg'], ['Yolda', 'yok'], ['Stokta', '5 kg'], ['Eksiğin tutarı', '250 TL']] as const) expect(within(panel).getByText(ad, { selector: 'dt' }).nextElementSibling?.textContent).toBe(deger);
    const kutu = within(panel).getByLabelText('ORN-HM-11 tedarik termini');
    fireEvent.change(kutu, { target: { value: '2026-10-22' } }); fireEvent.blur(kutu);
    await waitFor(() => { expect(terminler).toHaveLength(1); }, BEKLE);
    expect(terminler[0]).toMatchObject({ malzemeNo: 11, termin: '2026-10-22' });
    fireEvent.click(await screen.findByRole('button', { name: "ORN-10 Kokpit'te aç" }, BEKLE));
    expect(verilenEmir()).toBe('10');
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE);
  }, 30000);

  it('ayrıntısı açık kayıt yenilenince listeden düşerse ayrıntı kapanır ve nedeni yazar', async () => {
    kur(TAM, { kayittaDuser: '11' }); genisYap(); ac('/plan/malzeme'); await suzgec(/^Yapılacak/); fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    const kutu = screen.getByLabelText('ORN-HM-11 tedarik termini'); fireEvent.change(kutu, { target: { value: '2026-10-22' } }); fireEvent.blur(kutu);
    expect(await screen.findByText('ORN-HM-11 artık listede yok; ayrıntısı kapandı.', {}, BEKLE)).toBeTruthy();
    expect(screen.queryByRole('complementary')).toBeNull(); expect(satir('ORN-HM-11')).toBeUndefined();
  }, 30000);

  it('müdür kararı ayrıntıda yönüyle yazar; planı değiştiremeyen kararı ve geliş günlerini değiştiremez', async () => {
    for (const [karar, yazi, yazar] of [['kabul', 'fasona verilsin, ORNEK', true], ['ret', 'içeride yapılsın, ORNEK', false]] as const) {
      const kisi: Kullanici = yazar ? TAM : { ...MALIYETSIZ, islemler: MALIYETSIZ.islemler.filter((i) => i !== 'plan.yaz') };
      kur(kisi, { yazabilir: yazar, ek: { fasonKarar: { '10.a2': { karar, kim: 'ORNEK' } } } }); genisYap(); ac('/plan/malzeme?liste=fason'); await suzgec(/^Fason 1/);
      fireEvent.click(screen.getByRole('button', { name: 'ORNEK Fason' }));
      expect(screen.getByText('Müdür kararı', { selector: 'dt' }).nextElementSibling?.textContent).toBe(yazi);
      expect(screen.queryAllByRole('button', { name: 'Müdür kararını kaldır' })).toHaveLength(yazar ? 1 : 0);
      menu('Tedarikçi geliş günleri'); const p = await screen.findByRole('dialog', { name: 'Tedarikçi geliş günleri' }, BEKLE);
      expect(within(p).queryAllByLabelText(/tedarik termini/).length > 0).toBe(yazar);
      fireEvent.click(within(p).getByRole('button', { name: 'Kapat' })); menu('Fason kararları'); const k = await screen.findByRole('dialog', { name: 'Fason kararları' }, BEKLE);
      expect(k.textContent).toContain(karar === 'kabul' ? 'Fasona verilsin, ORNEK' : 'İçeride yapılsın, ORNEK');
      expect(within(k).queryAllByRole('button', { name: /kararını kaldır$/ })).toHaveLength(yazar ? 1 : 0);
      cleanup(); vi.unstubAllGlobals();
    }
  }, 30000);

  it('günü geçen ve yolda olan malzemede cümle nedenine göre değişir; maliyet görmeyene tutar yazmaz', async () => {
    kur(MALIYETSIZ); genisYap(); ac('/plan/malzeme'); await hepsi();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-16' }));
    expect(screen.getByRole('complementary').textContent).toMatch(/ORN-40 19\.10 Pzt başlıyor, stok yetmiyor\. Siparişi geciktirmemek için en geç \d\d\.10 \S+ satın alınmalıydı\./);
    expect(screen.queryByText('Eksiğin tutarı')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-13' }));
    expect(screen.getByRole('complementary').textContent).toContain('Verilen satın alma siparişi 20.10 Sal geliyor ve işi karşılıyor.');
    expect(within(screen.getByRole('complementary')).getByText('ORN-SA-1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'ORNEK Fason' }));
    expect(screen.queryByText('Fason tutarı')).toBeNull();
  }, 20000);

  it('fasonda geliş günü satırdaki düğmeyle açılıp girilir: durum değişir, plan eskir, Geri al eski hâline döndürür', async () => {
    const { govdeler } = kur(); genisYap(); ac('/plan/malzeme?liste=fason'); await suzgec(/^Fason 1/);
    fireEvent.click(screen.getByRole('button', { name: /^ORNEK Fason, ORN-10, 10 adet: fasondan geliş günü gir/ }));
    const panel = () => screen.getByRole('complementary', { name: 'ORNEK Fason' }); const kutu = () => within(panel()).getByLabelText<HTMLInputElement>('Fasondan geliş günü');
    await waitFor(() => { expect(document.activeElement).toBe(kutu()); });
    fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    expect(within(panel()).getByRole('alert').textContent).toBe('Fasoncunun söylediği günü girin.');
    fireEvent.change(kutu(), { target: { value: '2026-10-20' } }); fireEvent.click(within(panel()).getByRole('button', { name: 'Kaydet' }));
    await waitFor(() => { expect(satirlar()[0]!.textContent).not.toContain('Geliş günü yok'); });
    expect(within(satirlar()[0]!).queryByRole('button', { name: /geliş günü gir/ })).toBeNull();
    await waitFor(() => { expect(JSON.stringify(govdeler)).toContain('"10.a2":"2026-10-20 16:00"'); }, BEKLE);
    fireEvent.click(screen.getByRole('button', { name: 'Plan eskidi, 1 değişiklik' })); fireEvent.click(screen.getByRole('button', { name: 'Geri al' }));
    await waitFor(() => { expect(satirlar()[0]!.textContent).toContain('Geliş günü yok'); });
  }, 30000);

  it('başkası planı değiştirdiyse gün kaydedilmez: ekrandaki değer sunucudakine döner, yeni yazma reddedilir', async () => {
    kur(TAM, { catisma: true }); genisYap(); ac('/plan/malzeme?liste=fason'); await suzgec(/^Fason 1/);
    fireEvent.click(screen.getByRole('button', { name: 'ORNEK Fason' }));
    const kutu = () => screen.getByLabelText<HTMLInputElement>('Fasondan geliş günü'); const gir = (g: string): void => { fireEvent.change(kutu(), { target: { value: g } }); fireEvent.click(screen.getByRole('button', { name: 'Kaydet' })); };
    gir('2026-10-20');
    await waitFor(() => { expect(satirlar()[0]!.textContent).not.toContain('Geliş günü yok'); });
    expect(await screen.findByText(/başka bir kişi tarafından değiştirildi/, {}, BEKLE)).toBeTruthy();
    await waitFor(() => { expect(satirlar()[0]!.textContent).toContain('Geliş günü yok'); });
    expect(kutu().value).toBe(''); expect(screen.getByText('Plan güncel')).toBeTruthy();
    gir('2026-10-21'); expect(satirlar()[0]!.textContent).toContain('Geliş günü yok');
  }, 30000);

  it('planı değiştiremeyen kişi okur: kutu, düğme ve Olay ekle çizilmez', async () => {
    const OKUR: Kullanici = { ...MALIYETSIZ, islemler: MALIYETSIZ.islemler.filter((i) => i !== 'plan.yaz') };
    kur(OKUR, { yazabilir: false }); genisYap(); ac('/plan/malzeme'); await hepsi();
    expect(screen.queryByRole('button', { name: /geliş günü gir/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'ORNEK Fason' }));
    expect(screen.queryByLabelText('Fasondan geliş günü')).toBeNull();
    expect(screen.getByText('Fasondan geliş günü').nextElementSibling?.textContent).toBe('girilmemiş');
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    expect(screen.queryByLabelText('ORN-HM-11 tedarik termini')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' }));
    expect(screen.queryByRole('menuitem', { name: 'Olay ekle' })).toBeNull();
  }, 20000);
});

describe('14 gün ve araçlar', () => {
  it('14 gün: malzeme gereken miktarı, fasoncu iş sayısını yazar; hücre ayrıntıyı, fasoncu listeyi açar', async () => {
    kur(TAM, { ek: { fasoncular: [{ id: 'F1', ad: 'ORNEK Fason', sureGun: 2, kapasite: 0 }] } }); genisYap(); ac('/plan/malzeme?bakis=takvim');
    expect(await screen.findByRole('button', { name: 'ORN-HM-12, 19.10 Pzt: 10 kg gerekli, yeterli' }, BEKLE)).toBeTruthy();
    expect(screen.getByText('fasoncudaki iş, en çok 0')).toBeTruthy();
    const eksik = screen.getByRole('button', { name: 'ORN-HM-11, 19.10 Pzt: 30 kg gerekli, 25 kg eksik' }); expect(eksik.getAttribute('data-kd')).toBe('4');
    fireEvent.click(eksik); expect(screen.getByRole('complementary', { name: 'ORN-HM-11' })).toBeTruthy();
    expect(screen.getAllByRole('columnheader')).toHaveLength(15);
    fireEvent.click(screen.getByRole('button', { name: 'ORNEK Fason, 20.10 Sal: 1 iş, geliş günü girilmemiş iş var; sınırı 0 iş, aşılıyor' }));
    expect(ozet().map((x) => x[0])).toEqual(['ORNEK Fason']);
  }, 20000);

  it('toplu talep, öne çekme, geliş günleri, bütçe ve fason kararları menüden pencerede açılır; karar kaldırılınca kayda yazılır', async () => {
    const { govdeler } = kur(TAM, { ek: { fasonKarar: { '10.a2': { karar: 'kabul', kim: 'ORNEK Müdür' } } } }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    const pencere = (ad: string) => screen.findByRole('dialog', { name: ad }, BEKLE); const kapat = (): void => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Kapat' })); };
    menu('Toplu talep hazırla'); expect(within(await pencere('Toplu talep hazırla')).getByRole('table', { name: 'Günlük tüketim' })).toBeTruthy(); kapat();
    menu('Malzeme bütçesi'); expect(within(await pencere('Malzeme bütçesi')).getByRole('group', { name: 'Kırılım' })).toBeTruthy();
    expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Hesapla' })).toBeNull(); kapat();
    menu('Öne çekme önerileri'); expect(within(await pencere('Öne çekme önerileri')).getByRole('button', { name: 'Hesapla' })).toBeTruthy(); kapat();
    menu('Tedarikçi geliş günleri'); expect(within(await pencere('Tedarikçi geliş günleri')).getByLabelText('ORN-HM-14 tedarik termini')).toBeTruthy(); kapat();
    menu('Fason kararları'); const p = await pencere('Fason kararları');
    expect(p.textContent).toContain('Fasona verilsin, ORNEK Müdür');
    fireEvent.click(within(p).getByRole('button', { name: /kararını kaldır$/ }));
    await waitFor(() => { expect(within(p).getByText('Verilmiş müdür kararı yok.')).toBeTruthy(); });
    await waitFor(() => { expect(JSON.stringify(govdeler)).toContain('"fasonKarar":{}'); }, BEKLE);
  }, 40000);

  it('5195: işe verilen düşer, başlamış işin kalanı sayılır; liste, ayrıntı, talep taslağı ve toplu talep aynı miktarı yazar', async () => {
    // 10: 20 kg isterdi, 15'i verilmiş ve iş başlamış; 20: 10 kg, hiç verilmemiş; stok 5. Eksik 5 + 10 - 5 = 10.
    const kalan = kalanCevabi(ISLER, { 10: { 11: 15 } });
    kur(TAM, { baslayan: '10.a1', kalan }); genisYap(); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(ozet()[0]).toEqual(['ORN-HM-11', 'Eksik', '10 kg alınmalı']);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    expect(screen.getByRole('complementary', { name: 'ORN-HM-11' }).textContent).toContain('Eksik10 kg'); fireEvent.keyDown(document, { key: 'Escape' });
    menu('Toplu talep hazırla'); const p = await screen.findByRole('dialog', { name: 'Toplu talep hazırla' }, BEKLE);
    expect(within(p).getByRole('row', { name: /ORNEK Çubuk/ }).textContent).toContain('eksik 10 kg');
    cleanup(); vi.unstubAllGlobals();
    // Hepsi verilmiş: iki işte de eksik yok, malzeme yapılacaklarda durmaz.
    kur(TAM, { kalan: kalanCevabi(ISLER, { 10: { 11: 20 }, 20: { 11: 12 } }) }); ac('/plan/malzeme'); await suzgec(/^Yapılacak 4/);
    expect(ozet().map((x) => x[0])).not.toContain('ORN-HM-11');
  }, 30000);

  it('5195: kabulde ya da fasonda duran malzeme yeniden istenmez; ayrıntı onu eldeki stoktan ayrı yazar', async () => {
    kur(TAM, { kalan: kalanCevabi(ISLER, {}, { 11: 18 }) }); genisYap(); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(ozet()[0]).toEqual(['ORN-HM-11', 'Eksik', '7 kg alınmalı']);
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    const p = screen.getByRole('complementary', { name: 'ORN-HM-11' }).textContent;
    expect(p).toContain('Stokta5 kg'); expect(p).toContain('Kabulde ya da fasonda18 kg'); expect(p).not.toContain('okunamadı'); fireEvent.keyDown(document, { key: 'Escape' });
    menu('Toplu talep hazırla'); const t = await screen.findByRole('dialog', { name: 'Toplu talep hazırla' }, BEKLE);
    expect(within(t).getByRole('row', { name: /ORNEK Çubuk/ }).textContent).toContain('Stokta 5 kg, kabulde ya da fasonda 18 kg · Stok yeter');
  }, 20000);

  it('5195: birimi kartınkinden farklı açık talep düşülmez, ayrıntıda yazar', async () => {
    kur(TAM, { talep: 'adet' }); genisYap(); ac('/plan/malzeme'); await suzgec(/^Yapılacak/); fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
    const p = screen.getByRole('complementary', { name: 'ORN-HM-11' }).textContent; expect(p).toContain('Birimi farklı açık talep3 adet, eksikten düşülmedi'); expect(p).toContain('Eksik25 kg');
  }, 20000);

  it.each(['hata', 'yetkisiz'] as const)('5195: işe verilen okunamazsa (%s) miktar düşülmeden yazar, bunu söyler ve toplu talep açılmaz', async (kalan) => {
    kur(TAM, { kalan }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(ozet()[0]).toEqual(['ORN-HM-11', 'Eksik', '25 kg alınmalı']);
    expect(screen.getByText('İşe verilen malzeme okunamadı; miktar fazla olabilir.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /eksik için talep aç/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'ORN-HM-11 için talep aç' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Diğer işlemler' }));
    const toplu = screen.getByRole('menuitem', { name: /^Toplu talep hazırla/ }); expect(toplu.textContent).toContain('İşe verilen malzeme okunamadı.'); fireEvent.click(toplu); expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Malzeme bütçesi' })).toBeTruthy();
    // Dar ekranda ayrıntı listenin üstünü örter: uyarı miktarın altında da durur.
    fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' })); const u = 'İşe verilen malzeme okunamadı; miktar fazla olabilir.';
    expect(within(screen.getByRole('dialog', { name: 'ORN-HM-11' })).getByText(u)).toBeTruthy();
  }, 20000);

  it('işe verilen okunamayınca "Yeniden dene" verileni yeniden okur: uyarı kalkar, miktar düşer (listede ve ayrıntıda)', async () => {
    for (const yer of ['liste', 'ayrinti']) {
      kur(TAM, { kalan: 'hata' }); genisYap(); const once = globalThis.fetch;
      ac('/plan/malzeme'); await suzgec(/^Yapılacak/); expect(ozet()[0]![2]).toBe('25 kg alınmalı');
      vi.stubGlobal('fetch', (adres: string, istek?: RequestInit) => (adres === '/api/plan/malzeme-kalani' ? Promise.resolve(new Response(JSON.stringify(kalanCevabi(ISLER, { 10: { 11: 12 } })))) : once(adres, istek)));
      if (yer === 'ayrinti') fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-11' }));
      fireEvent.click(yer === 'liste' ? screen.getByRole('button', { name: 'Yeniden dene' }) : within(screen.getByRole('complementary', { name: 'ORN-HM-11' })).getByRole('button', { name: 'Yeniden dene' }));
      await waitFor(() => { expect(screen.queryByText(/^İşe verilen malzeme okunamadı/)).toBeNull(); }, BEKLE); expect(ozet()[0]![2]).toBe('13 kg alınmalı'); cleanup(); vi.unstubAllGlobals();
    }
  }, 30000);

  it('5195: bütün açık işlerin eksiği plandakinden büyükse açık talep düşülerek yazar, değilse yazmaz', async () => {
    const ad = 'Plana girmemiş işler ve emniyet stoğu dahil eksik'; const ayrinti = async (mrp: number): Promise<string> => {
      kur(TAM, { mrp }); genisYap(); ac('/plan/malzeme'); await hepsi(); fireEvent.click(screen.getByRole('button', { name: 'ORN-HM-17' }));
      const p = screen.getByRole('complementary', { name: 'ORN-HM-17' }); await act(async () => { await new Promise((c) => { setTimeout(c, 50); }); }); const y = p.textContent; cleanup(); vi.unstubAllGlobals(); return y;
    };
    const y = await ayrinti(60); expect(y).toContain('Açık talep10 kg'); expect(y).toContain(`${ad}50 kg`);
    expect(await ayrinti(10)).not.toContain(ad);
  }, 20000);

  it('5195: plana girmemiş işin malzemesi listeye girmez, kaç iş olduğu yazar', async () => {
    const isler = [...ISLER, { ...ISLER[1]!, id: '50' }];
    kur(TAM, { isler }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(screen.queryByText(/^Plana girmemiş/)).toBeNull(); expect(ozet()[0]![2]).toBe('35 kg alınmalı');
    cleanup(); vi.unstubAllGlobals();
    kur(TAM, { isler, plansiz: '50' }); ac('/plan/malzeme'); await suzgec(/^Yapılacak/);
    expect(screen.getByText('Plana girmemiş 1 iş emrinin malzemesi bu listede yok.')).toBeTruthy(); expect(ozet()[0]![2]).toBe('25 kg alınmalı');
  }, 20000);

});
