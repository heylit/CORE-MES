import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Islem } from '#paylasilan/islemler.ts';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ApiHatasi } from '../../../../ortak/veri/api.ts';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import type { CalismaKomutu } from '../kayit.ts';
import type { PlanlamaCalismasi } from '../tipler.ts';
import { MALIYETSIZ, YONETICI, ac, sunucuKur } from '../test-ortak.tsx';
import { PLANLAMA_ANAHTARI } from '../veri.ts';
import type { DegerlendirmeCevabi, Degerlendirici } from './degerlendirme.ts';
import { PartiBolme, PartiBolmeKarti, PlanSecenekleriKarti, TerminUzatmaKarti } from './Degerlendirme.tsx';
import { kayitliPlan } from './kurallar.ts';
import { CALISMA_DEGERI, calismaKur } from './test-veri.ts';

// Ekran yer tutucu metnine değil parçanın kendi işaretlerine bakar: kap `data-parca`, kilitli kart `data-kapali`, hücre ve formun erişilebilir adı.
const KAYIT = [{ anahtar: PLANLAMA_ANAHTARI, bicim: 'json' as const, deger: CALISMA_DEGERI, surum: 9 }];
// Plan yazan, maliyet okumayan planlamacı (223 a). Ad uydurmadır.
const PLANLAMACI = { ...MALIYETSIZ, islemler: [...MALIYETSIZ.islemler, 'plan.yaz' as Islem] };
const BEKLE = { timeout: 10000 };

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const parca = async (ad: string) => { await waitFor(() => { expect(document.querySelector(`[data-parca="${ad}"]`)).toBeTruthy(); }, BEKLE); };
const s1Ac = () => { fireEvent.click(screen.getAllByRole('button', { name: /^S1, / })[0]!); };
const dugme = (ad: string | RegExp) => screen.getByRole('button', { name: ad }) as HTMLButtonElement;
const acilimAl = () => document.querySelector<HTMLElement>('.tc-pys-ac')!;
const tumAc = () => { fireEvent.click(screen.getByText('Tüm satırlar')); };

describe('P2 Siparişler', () => {
  // 815 (699/3 a): plana yalnız emrin önceliği girer; siparişin elle çarpanı ve tutarı Planlama'da yazılmaz.
  it('yönetici siparişi açar; elle çarpan ve tutar formu yoktur, termin yerinde pasif, kayda yazma gitmez (reddedilen)', async () => {
    const govdeler: unknown[] = [];
    const istekler = sunucuKur(YONETICI, KAYIT, { govdeler });
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    s1Ac();
    const acilim = acilimAl();
    expect(within(acilim).queryByRole('form')).toBeNull();
    expect(screen.queryByRole('button', { name: /Öne al ya da geri bırak/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Fiyat ve ödeme vadesi/ })).toBeNull();
    expect(screen.queryByLabelText(/^Tutar \(TL\)/)).toBeNull();
    // Termin sahibinindir (222 a): yerinde, pasif (Soru 466/1 a).
    expect(dugme(/Termini değiştir/).disabled).toBe(true);
    expect(govdeler).toEqual([]);
    expect(istekler.filter((i) => i.includes('/carpan'))).toEqual([]);
  }, 20000);

  it('plana alınmamış sipariş haritadan önce ayrı listede durur ve emrine götürür (4948)', async () => {
    const deger = structuredClone(CALISMA_DEGERI);
    (deger.D.siparisler as Record<string, unknown>[]).push(...[31, 32, 33, 34, 35, 36].map((id) => ({ id: String(id), urun: 'U1', adet: 400, termin: '2099-01-01 17:00', havuz: true })));
    sunucuKur({ ...YONETICI, islemler: [...YONETICI.islemler, 'sayfa.uretim-emirleri' as Islem] }, [{ ...KAYIT[0]!, deger }]);
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    const liste = screen.getByRole('heading', { name: 'Planda olmayan siparişler (6)' }).closest('section')!;
    expect(liste.compareDocumentPosition(screen.getByRole('region', { name: 'Isı haritası' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(liste).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['31', '32', '33', '34', '35'].map((x) => `/uretim-emirleri/${x}`));
    fireEvent.click(within(liste).getByRole('button', { name: /Hepsini göster/ }));
    expect(within(liste).getAllByRole('link')).toHaveLength(6);
  }, 20000);

  it('Esc açılımı kapatır, odak hücreye döner', async () => {
    sunucuKur(YONETICI, KAYIT);
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    const hucre = screen.getAllByRole('button', { name: /^S1, / })[0]!;
    fireEvent.click(hucre);
    expect(screen.getByRole('region', { name: /^S1 · / }).querySelector('.tc-pys-ac-ust svg')).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('.tc-pys-ac')).toBeNull();
    await waitFor(() => { expect(document.activeElement).toBe(hucre); });
  }, 20000);

  it('Kapat düğmesiyle kapanınca da odak hücreye döner', async () => {
    sunucuKur(YONETICI, KAYIT);
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    const hucre = screen.getAllByRole('button', { name: /^S1, / })[0]!;
    fireEvent.click(hucre);
    const kapat = dugme('Kapat');
    kapat.focus();
    fireEvent.click(kapat);
    expect(document.querySelector('.tc-pys-ac')).toBeNull();
    await waitFor(() => { expect(document.activeElement).toBe(hucre); });
  }, 20000);

  it("plan yazmayan kişi form açamaz: termin yerinde pasif, Kokpit'te seçeneği Kokpit'i sipariş seçili açar (4246); kâr kartı kilitli (reddedilen)", async () => {
    sunucuKur(MALIYETSIZ, KAYIT);
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    s1Ac();
    expect(screen.queryByRole('form')).toBeNull();
    expect(dugme(/Termini değiştir/).disabled).toBe(true);
    expect(screen.getByText('Termin Üretim emirlerinde değiştirilir.')).toBeTruthy();
    expect(screen.getByText(/karar 180/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Partiyi böl' })).toBeNull();
    fireEvent.click(dugme(/S1 Kokpit'te/));
    // Yönlendirici adresi geçişle (startTransition) yazar; adres tembel yüklenen Kokpit parçası gelince değişir, yük altında bir saniyeyi aşar.
    await waitFor(() => { expect(screen.getByTestId('adres').textContent).toBe('/plan'); }, BEKLE);
  }, 20000);

  it('sunucu kayıt yazmayı vermiyorsa (ben.yazabilir false) yönetici de form görmez', async () => {
    sunucuKur(YONETICI, KAYIT, { yazabilir: false });
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    s1Ac();
    expect(within(acilimAl()).queryByRole('form')).toBeNull();
  }, 20000);

  it('motor gereken araçlar yerinde pasif, değerlendirme düğmeyle istenir (açılışta istek gitmez); kâr tablosunda tutar yazılır', async () => {
    const govdeler: unknown[] = [];
    const istekler = sunucuKur(YONETICI, KAYIT, { govdeler });
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    tumAc();
    // Parti bölme altındaki not motor notu değildir: bölme Üretim emirlerinde yapılır, etkisi burada ölçülür (1980). Kâr tablosu yazar (2053-2 a).
    expect(document.querySelectorAll('[data-kapali="motor"]').length).toBe(2);
    expect(dugme('Örtüşmeyi dene').disabled).toBe(true);
    expect(screen.getByText('Örtüşebilir bağı olan geciken iş emri yok.')).toBeTruthy();
    for (const ad of ['Partiyi böl', 'Parti taraması', 'Örtüşme', 'Siparişler: maliyet ve kâr']) {
      expect(screen.getByRole('heading', { level: 2, name: ad }).querySelector('svg')).not.toBeNull();
    }
    // Partiyi böl değerlendirme ucuyla ölçülür (576): düğme açık, basılmadıkça istek gitmez.
    expect(dugme('Böl').disabled).toBe(false);
    expect(dugme('Tara').disabled).toBe(true);
    const tutar = screen.getByLabelText('S2 tutar');
    fireEvent.change(tutar, { target: { value: '800' } });
    fireEvent.blur(tutar);
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect((govdeler[0] as { deger: typeof CALISMA_DEGERI }).deger.D.siparisler[1]).toMatchObject({ id: 'S2', gelir: 800 });
    expect(istekler.filter((i) => i.includes('planlama-degerlendirmesi'))).toEqual([]);
  }, 20000);
});

describe('P2 kâr tablosu (2053-2 a)', () => {
  it('maliyet Maliyetler hesabıyla dolu; Uygula önerilen fiyatı tutara yazar, fiyatsızlara yaz boş tutarları doldurur', async () => {
    const deger = structuredClone(CALISMA_DEGERI);
    Object.assign(deger.D.tezgahlar[0]!, { ucret: 10_000 }); Object.assign(deger.D.fasoncular[0]!, { fiyat: 1 }); deger.plan.ops['S1.a2'].m = '@F1';
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, [{ ...KAYIT[0]!, deger }], { govdeler });
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    tumAc();
    const tablo = screen.getByRole('table', { name: 'Siparişler: maliyet ve kâr' });
    expect(within(tablo).getAllByText(/^işleme \d/).length).toBeGreaterThan(0);
    // Tezgâh amortismanı girilmediği için genel gider bilinmez; sıfır yazılmaz.
    expect(within(tablo).getAllByText('genel gider —').length).toBeGreaterThan(0);
    const uygula = screen.getAllByRole('button', { name: 'Uygula' }) as HTMLButtonElement[];
    expect(uygula.length).toBeGreaterThan(0);
    expect(uygula.every((b) => !b.disabled)).toBe(true);
    type Sip = { id: string; gelir?: number | null };
    const son = () => (govdeler.at(-1) as { deger: { D: { siparisler: Sip[] } } }).deger.D.siparisler;
    // S2'nin maliyeti eksik (adımları planda değil): önerisi yok, toplu düğmenin yazacağı sipariş yok.
    expect(dugme('Fiyatsızlara önerilen fiyatı yaz').disabled).toBe(true);
    // S1'in Uygula'sı önerilen fiyatı (tam lira) tutara yazar.
    fireEvent.click(within(within(tablo).getByText('S1').closest('tr')!).getByRole('button', { name: 'Uygula' }));
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    const yeni = son()[0]?.gelir;
    expect(yeni).not.toBe(1000);
    expect(Number.isInteger(yeni) && (yeni ?? 0) > 0).toBe(true);
    // Tutarı boş S1: toplu düğme aynı önerilen fiyatı yazar.
    cleanup();
    const bos = structuredClone(deger); Object.assign(bos.D.siparisler[0]!, { gelir: null });
    const g2: unknown[] = [];
    sunucuKur(YONETICI, [{ ...KAYIT[0]!, deger: bos }], { govdeler: g2 });
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    tumAc();
    fireEvent.click(dugme('Fiyatsızlara önerilen fiyatı yaz'));
    await waitFor(() => { expect(g2).toHaveLength(1); }, { timeout: 5000 });
    expect((g2[0] as { deger: { D: { siparisler: Sip[] } } }).deger.D.siparisler[0]?.gelir).toBe(yeni);
  }, 20000);
});

describe('P2 örtüşme kartı (486/2 a)', () => {
  it('örtüşmesi açık iş emri listelenir; Kapat ve Örtüşmeyi dene pasif, yazma gitmez', async () => {
    const deger = structuredClone(CALISMA_DEGERI);
    Object.assign(deger.D.siparisler[1]!, { ortus: true });
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, [{ ...KAYIT[0]!, deger }], { govdeler });
    ac('/plan/siparisler?eski=ysiparis');
    await parca('ysiparis');
    tumAc();
    const kapat = dugme('S2 örtüşmesini kapat');
    expect(kapat.disabled).toBe(true);
    fireEvent.click(kapat);
    expect(dugme('Örtüşmeyi dene').disabled).toBe(true);
    expect(govdeler).toEqual([]);
  }, 20000);
});

describe('P2 Terminler', () => {
  it('yönetici fason dönüş tarihini sihirbazla girer; 16:00 ve planın dönüşü referans olarak yazılır', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, KAYIT, { govdeler });
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    fireEvent.click(screen.getAllByRole('button', { name: /^S1\.a2, / })[0]!);
    const form = screen.getByRole('form', { name: 'Fason dönüş tarihi gir' });
    fireEvent.change(within(form).getByLabelText(/^Dönüş tarihi/), { target: { value: '2026-10-22' } });
    fireEvent.click(within(form).getByRole('button', { name: 'İleri' }));
    fireEvent.submit(form);
    await waitFor(() => { expect(govdeler).toHaveLength(1); }, { timeout: 5000 });
    expect(govdeler[0]).toMatchObject({ deger: { D: { fasonTermin: { 'S1.a2': '2026-10-22 16:00' }, fasonRef: { 'S1.a2': '2026-10-21 20:00' } } } });
  }, 20000);

  it('malzeme satırında planın numarası değil kartın kodu yazar (4950 PL-12)', async () => {
    const deger = structuredClone(CALISMA_DEGERI);
    Object.assign(deger.D.siparisler[0]!, { malzeme: [{ kod: '7', miktar: 2 }] });
    Object.assign(deger.D, { malzemeler: [{ kod: '7', ad: 'Deneme cubuk', birim: 'kg', stok: 5, tedarikGun: 3, muayeneGun: 0 }] });
    sunucuKur(YONETICI, [{ ...KAYIT[0]!, deger }]);
    const once = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
      if (adres.startsWith('/api/stok/malzemeler?')) return new Response(JSON.stringify({ satirlar: [{ malzemeId: 7, stokKodu: 'ORN-CUBUK', birim: 'kg', serbest: '5' }], toplam: 1, sayfaBoyu: 200 }), { status: 200 });
      if (adres === '/api/stok/acik-siparis-satirlari') return new Response(JSON.stringify({ satirlar: [] }), { status: 200 });
      return once(adres, istek);
    }));
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    await waitFor(() => { expect(screen.getAllByRole('button', { name: /^ORN-CUBUK, / }).length).toBeGreaterThan(0); }, BEKLE);
    expect(screen.queryByRole('button', { name: /^7, / })).toBeNull();
  }, 20000);

  it('malzeme kalemleri satın alma planından gelir (518 a): haritada satırı, kartta termin bekleyeni; ekran yazmaz (izinli)', async () => {
    // S1'in malzemesi 20 kg, stok 5: 15 kg için sipariş verilmedi. Stok ucu cevap vermez; planın kendi kopyası kullanılır. Satın Alma termini
    // yok: malzeme olması gereken tarihte gelmiş sayılır (554 a); plan yazan malzeme başına termini girebilir (533 a).
    const deger = structuredClone(CALISMA_DEGERI);
    Object.assign(deger.D.siparisler[0]!, { malzeme: [{ kod: '7', miktar: 2 }] });
    Object.assign(deger.D, { malzemeler: [{ kod: '7', ad: 'Deneme cubuk', birim: 'kg', stok: 5, tedarikGun: 3, muayeneGun: 0 }] });
    const istekler = sunucuKur(YONETICI, [{ ...KAYIT[0]!, deger }], { ret: (y) => y.startsWith('/stok/') });
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    await waitFor(() => { expect(screen.getAllByRole('button', { name: /^7, / }).length).toBeGreaterThan(0); }, BEKLE);
    expect(document.querySelectorAll('.tc-pys-h[data-kapali]').length).toBe(0);
    expect(screen.getByText(/^En koyu satır 7: plan 19\.10 Pzt istiyor, geliş 19\.10 Pzt \(zamanında\)/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /^7, / })[0]!);
    const acilim = screen.getByRole('region', { name: '7 · Sipariş geç kaldı' });
    expect(within(acilim).queryByRole('form')).toBeNull();
    tumAc();
    for (const ad of ['Varsayılan fason dönüşü', 'Fasoncu başına katsayı', 'Tedarik terminleri', 'Malzeme: termin bekleyenler', 'Fason dönüş terminleri']) {
      expect(screen.getByRole('heading', { level: 2, name: ad }).querySelector('svg')).not.toBeNull();
    }
    const kart = screen.getByRole('table', { name: 'Malzeme: termin bekleyenler' });
    expect(within(kart).getByText('Sipariş geç kaldı')).toBeTruthy();
    expect((within(kart).getByLabelText('7 termin') as HTMLInputElement).disabled).toBe(true);
    expect((within(screen.getByRole('table', { name: 'Tedarik terminleri' })).getByLabelText('7 tedarik termini') as HTMLInputElement).disabled).toBe(false);
    expect(istekler.filter((i) => !i.startsWith('GET'))).toEqual([]);
  }, 20000);

  it('3355: firması belirlenmemiş fason hattı fasoncu katsayı tablosunda yer almaz', async () => {
    const deger = structuredClone(CALISMA_DEGERI);
    (deger.D.fasoncular as { id: string; ad: string; sureGun?: number }[]).push({ id: '~belirsiz', ad: 'Firma belirlenmedi', sureGun: 7 }, { id: '~bekleme', ad: 'Bekleme' });
    sunucuKur(YONETICI, [{ ...KAYIT[0]!, deger }]);
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    tumAc();
    const tablo = await screen.findByRole('table', { name: 'Fasoncu katsayıları' });
    expect(within(tablo).queryByText('Firma belirlenmedi')).toBeNull();
    expect(within(tablo).queryByText('Bekleme')).toBeNull();
    expect(within(tablo).getAllByRole('row').length).toBeGreaterThan(1);
    // 4381 a: dönüş günü adımındır; firmanın süresi ve ondan türeyen varsayılan dönüş gösterilmez.
    expect(within(tablo).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Fasoncu', 'Katsayı ×', 'Ek gün / 100 adet']);
  }, 20000);

  it('malzemesi stoktan karşılanan planda malzeme satırı ve termin bekleyen yoktur (eski çerçeve gibi)', async () => {
    sunucuKur(YONETICI, KAYIT);
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    tumAc();
    await waitFor(() => { expect(screen.getByText('Termini beklenen malzeme yok.')).toBeTruthy(); }, BEKLE);
    expect(screen.queryByText('Satın alma listesi plan motoruyla gelir.')).toBeNull();
    expect(document.querySelectorAll('.tc-pys-h[data-kapali]').length).toBe(0);
  }, 20000);

  it('plan yazmayan kişi fason tarihi giremez (reddedilen)', async () => {
    sunucuKur(MALIYETSIZ, KAYIT);
    ac('/plan/malzeme?eski=terminler');
    await parca('terminler');
    fireEvent.click(screen.getAllByRole('button', { name: /^S1\.a2, / })[0]!);
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.getByText('Bunu değiştirme yetkiniz yok.')).toBeTruthy();
  }, 20000);
});

describe('P2 Termin ve kâr', () => {
  it('815: plan dengesi çubuğu yöneticide de pasif; plana yalnız emrin önceliği girer', async () => {
    const govdeler: unknown[] = [];
    sunucuKur(YONETICI, KAYIT, { govdeler });
    ac('/plan/siparisler?eski=denge');
    await parca('denge');
    const cubuk = screen.getByRole('slider', { name: /Plan dengesi/ });
    expect((cubuk as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/Çubuk etkisizdir: plan sırasına ve ağırlığına yalnız üretim emrinin önceliği girer/)).toBeTruthy();
    fireEvent.change(cubuk, { target: { value: '75' } });
    fireEvent.blur(cubuk);
    expect(govdeler).toEqual([]);
  }, 20000);

  it('kâr sütunu yerinde; Motorla ölç uzatma önerisi kartını açar (2171); termin uzatma formu Üretim emirlerine yönlendirir', async () => {
    sunucuKur(YONETICI, KAYIT);
    ac('/plan/siparisler?eski=denge');
    await parca('denge');
    expect(screen.getByText('Kâr')).toBeTruthy();
    const olc = screen.getAllByRole('button', { name: 'Uzatma etkisini motorla ölç' })[0]!;
    expect(olc.hasAttribute('disabled')).toBe(false);
    const kart = document.querySelector('[data-parca="uzatma"]')!;
    expect(kart.closest('details')!.open).toBe(false);
    fireEvent.click(olc);
    expect(kart.closest('details')!.open).toBe(true);
    fireEvent.click(screen.getAllByRole('button', { name: /^S1, / })[1]!);
    expect(dugme(/Termini 1 gün uzat/).disabled).toBe(true);
    expect(screen.getByText(/Termin Üretim emirlerinde değiştirilir; plan yeniden/)).toBeTruthy();
    expect(screen.queryByRole('form')).toBeNull();
  }, 20000);

  it('maliyet okumayan kişi görünümü açamaz (reddedilen)', async () => {
    sunucuKur(PLANLAMACI, KAYIT);
    ac('/plan/denge');
    expect(await screen.findByText('Bu sayfayı görme yetkiniz yok.', {}, BEKLE)).toBeTruthy();
    expect(document.querySelector('[data-parca="denge"]')).toBeNull();
  }, 20000);
});

describe('Değerlendirme kartı (uç açılınca)', () => {
  const cevap = (maliyetGorunur: boolean): DegerlendirmeCevabi<'plan-secenekleri'> => ({
    calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur,
    sonuc: { tur: 'plan-secenekleri', bedeliBilinmeyenEkMesai: false, secenekler: [{ denge: 25, carpan: 4, ekMesai: [], ekMesaiTl: null, geciken: 1, isSayisi: 2, gecikmeSaat: 15, netKar: maliyetGorunur ? 500 : null, eksik: 0, plan: { dataVer: 3, ops: {}, J: {} } }] },
  });
  const ciz = (d: Degerlendirici | null, komut: CalismaKomutu | null, alabilir: boolean, yenile = vi.fn()) => render(
    <BildirimSaglayici>
      <PlanSecenekleriKarti degerlendir={d} yenile={yenile} komut={komut} alabilir={alabilir} kim="Deneme Kisi" simdikiDenge={50} />
    </BildirimSaglayici>,
  );
  const HESAPLA = 'Seçenekleri hesapla';

  it('kapalıyken kart eski gövdesiyle yerinde, hesap düğmesi pasif, not yazılır', () => {
    ciz(null, null, true);
    expect(document.querySelector('[data-kapali="motor"]')).toBeTruthy();
    expect(dugme(HESAPLA).disabled).toBe(true);
    expect(screen.getByText(/termin önce, dengeli ve kâr önce/)).toBeTruthy();
  });

  it('hesap düğmeyle istenir; plan yazan seçeneği alır, komut yalnız bir değişiklik yapar', async () => {
    const d = vi.fn(async () => cevap(true)) as unknown as Degerlendirici;
    const komut = { degistir: vi.fn(() => true), geriAl: vi.fn(), geriAlinabilir: vi.fn() } as unknown as CalismaKomutu;
    ciz(d, komut, true);
    expect(d).not.toHaveBeenCalled();
    fireEvent.click(dugme(HESAPLA));
    fireEvent.click(await screen.findByRole('button', { name: 'Bu planı al' }));
    expect(d).toHaveBeenCalledWith({ tur: 'plan-secenekleri' });
    expect(komut.degistir).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Net kâr')).toBeTruthy();
    expect(dugme('Yeniden hesapla')).toBeTruthy();
  });

  it('maliyet görünmeyen cevapta kâr sütunu yoktur; plan yazmayan seçeneği alamaz (reddedilen)', async () => {
    const d = vi.fn(async () => cevap(false)) as unknown as Degerlendirici;
    ciz(d, null, false);
    fireEvent.click(dugme(HESAPLA));
    expect(await screen.findByText('Termine yakın')).toBeTruthy();
    expect(screen.queryByText('Net kâr')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bu planı al' })).toBeNull();
  });

  // 2761 (2745 a, 2759): bedeli bilinmeyen ek mesai adayı ele alınmadıysa seçenek kartı bunu söyler; yoksa söylemez.
  it('bedeli bilinmeyen ek mesai varsa seçenek kartında not çıkar, yoksa çıkmaz', async () => {
    const NOT = /^ ?Mesai bedeli bilinmiyor, ek mesai önerilmedi/;
    const c = cevap(false);
    const d = vi.fn(async () => ({ ...c, sonuc: { ...c.sonuc, bedeliBilinmeyenEkMesai: true } })) as unknown as Degerlendirici;
    ciz(d, null, false);
    fireEvent.click(dugme(HESAPLA));
    expect((await screen.findByRole('note')).textContent).toMatch(NOT);
    cleanup();
    ciz(vi.fn(async () => cevap(false)) as unknown as Degerlendirici, null, false);
    fireEvent.click(dugme(HESAPLA));
    expect(await screen.findByText('Termine yakın')).toBeTruthy();
    expect(screen.queryByRole('note')).toBeNull();
  });

  it('409 cevabında yenile düğmesi çıkar', async () => {
    const yenile = vi.fn();
    const d = vi.fn(async () => { throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'eski' }); }) as unknown as Degerlendirici;
    ciz(d, null, false, yenile);
    fireEvent.click(dugme(HESAPLA));
    fireEvent.click(await screen.findByRole('button', { name: 'Yenile' }));
    expect(yenile).toHaveBeenCalled();
  });

  it('termin uzatmada gün düğme grubuyla seçilir; plan yoksa hesap istenmez', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    render(<BildirimSaglayici><TerminUzatmaKarti planVar={false} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    const grup = screen.getByRole('group', { name: 'Uzatma süresi' });
    expect(within(grup).getAllByRole('button').map((b) => b.textContent)).toEqual(['1 gün', '2 gün', '3 gün', '5 gün']);
    fireEvent.click(within(grup).getByRole('button', { name: '5 gün' }));
    expect(within(grup).getByRole('button', { name: '5 gün' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Önce planı çözün.')).toBeTruthy();
    expect(dugme('Önerileri hesapla').disabled).toBe(true);
  });
});

describe('Partiyi böl (uç açılınca)', () => {
  it('adetler eşit gelir, tek tek değişir; toplam tutmazsa hesap istenmez, tutunca elle adetler gider', async () => {
    const d = vi.fn(async () => ({ calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: true, sonuc: { siparisId: 'S1', darbogaz: null, sonuc: null } })) as unknown as Degerlendirici;
    const c = calismaKur();
    render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    expect((screen.getByRole('combobox', { name: 'İş emri' }) as HTMLSelectElement).value).toBe('S1');
    const grup = screen.getByRole('group', { name: 'Parti adetleri' });
    const kutular = within(grup).getAllByRole('spinbutton') as HTMLInputElement[];
    expect(kutular.map((k) => k.value)).toEqual(['5', '5']);
    fireEvent.change(kutular[0]!, { target: { value: '4' } });
    expect(screen.getByRole('alert').textContent).toContain('toplamı 9');
    expect(dugme('Böl').disabled).toBe(true);
    fireEvent.change(kutular[1]!, { target: { value: '6' } });
    fireEvent.click(dugme('Böl'));
    await waitFor(() => { expect(d).toHaveBeenCalledWith({ tur: 'parti-bolme', siparisId: 'S1', dagitim: 'ayni', adetler: [4, 6] }); });
    fireEvent.click(dugme('Eşit dağıt'));
    expect((within(grup).getAllByRole('spinbutton') as HTMLInputElement[]).map((k) => k.value)).toEqual(['5', '5']);
  });

  it('3520: ölçüm planının parti bilgisi adım adıyla sonuçta yazılır; bilgi yoksa satır yoktur', () => {
    const cevap = (partiBilgi?: unknown[]) => ({ calismaSurumu: 9, dataVer: 3, baslangic: '2026-10-19', simdi: 7, maliyetGorunur: false, sonuc: { tur: 'parti-bolme', siparisId: 'S1', darbogaz: null, sonuc: {
      partiler: [{ siparisId: 'S1/1', adet: 4, makineId: 'M1' }, { siparisId: 'S1/2', adet: 6, makineId: null }], gecikmeOnce: 5, gecikmeSonra: 2, bitisSonra: 40, tl: null,
      siparisler: [], plan: { dataVer: 3, ops: {}, J: {}, ...(partiBilgi ? { partiBilgi } : {}) },
    } } }) as unknown as DegerlendirmeCevabi<'parti-bolme'>;
    const { container, rerender } = render(<PartiBolme cevap={cevap([{ id: 'S1/1.a1', k: 'a1', tur: 'yenilendi', adet: 4 }, { id: 'S1/1.a2', k: 'a2', tur: 'erken', adet: 4 }])} adim={(k) => (k === 'a1' ? 'Torna' : k)} />);
    expect([...container.querySelectorAll('[data-parti-bilgi]')].map((x) => [x.getAttribute('data-parti-bilgi'), x.textContent.trim()])).toEqual([
      ['yenilendi', 'Torna adımı: 1. parti tezgâhtaki adımı sürdürür; süre yeni adede (4 adet) göre yenilendi.'],
      ['erken', 'a2 adımı: kaydı girilmediği için şimdiden sonra başlıyor sayıldı; bu yüzden gecikme gerçekte olandan fazla görünüyor olabilir. Başlangıç kaydı girilirse bölme daha erken biter.'],
    ]);
    rerender(<PartiBolme cevap={cevap()} />);
    expect(container.querySelectorAll('[data-parti-bilgi]').length).toBe(0);
  });

  it('1. partide kalanlar adım başına tek satırda yazılır: elle bölme, ek süre, adet fazlalığı; hiçbiri yoksa satır yoktur', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    const satirlar = (c: PlanlamaCalismasi) => {
      const { container, unmount } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
      const l = [...container.querySelectorAll('[data-ilk-parti]')].map((x) => x.textContent);
      unmount();
      return l;
    };
    expect(satirlar(calismaKur())).toEqual([]);
    // S2'nin kayıtları S1'in kartına girmez; tek paylı bölme bölme değildir.
    const elle = { 'S1.a1': [{ adet: 6, m: 'M1' }, { adet: 4, m: 'M2' }], 'S1.a2': [{ adet: 10, m: 'M1' }], 'S2.a1': [{ adet: 1, m: 'M1' }, { adet: 1, m: 'M2' }] };
    expect(satirlar(calismaKur((x) => { Object.assign(x, { elleBol: elle }); }))).toEqual(['a1 adımı: elle bölme (M1, M2) 1. partide kalır; öteki partilerin tezgâhını plan seçer.']);
    const hepsi = calismaKur((x) => {
      Object.assign(x, { elleBol: elle, w: { adimEk: { 'S1.a1': { ekSaat: 9 }, 'S1.a3': { ekSaat: 1.5 }, 'S2.a1': { ekSaat: 4 }, 'S1.a2': { ekSaat: 0 } } } });
      Object.assign(x.D, { opAdet: { 'S1.a1': 13, 'S1.a2': 10, 'S1.a3': 8, 'S2.a1': 9 } });
    });
    // Rotadaki sırayla; adedi emrinkine eşit olan adım (a2) satır üretmez, az olan (a3) eksik diye aynı satıra girer.
    expect(satirlar(hepsi)).toEqual([
      'a1 adımı: elle bölme (M1, M2), ek süre (9 sa) ve 3 adet fazlalık 1. partide kalır; öteki partilerin tezgâhını plan seçer.',
      'a3 adımı: ek süre (1,5 sa) 1. partide kalır; 2 adet eksik (önceki adımın hurdası) 1. partiden düşülür.',
    ]);
    expect(satirlar(calismaKur((x) => { Object.assign(x.D, { opAdet: { 'S1.a2': 12 } }); }))).toEqual(['a2 adımı: 2 adet fazlalık 1. partide kalır.']);
  });

  it('adım adıyla yazılır; aynı adlı adımda adın kaçıncısı olduğu başa gelir, adı olmayan adım anahtarıyla kalır', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    const c = calismaKur((x) => {
      (x.D.urunler[0] as Record<string, unknown>).rota = [{ k: 'a1', ad: 'Torna' }, { k: 'a2', ad: 'Freze' }, { k: 'a3', ad: 'Torna' }, { k: 'a4', ad: '' }];
      Object.assign(x, { w: { adimEk: { 'S1.a1': { ekSaat: 1 }, 'S1.a2': { ekSaat: 2 }, 'S1.a3': { ekSaat: 3 }, 'S1.a4': { ekSaat: 4 } } } });
    });
    const { container } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    expect([...container.querySelectorAll('[data-ilk-parti]')].map((x) => x.textContent)).toEqual([
      '1. Torna adımı: ek süre (1 sa) 1. partide kalır.', 'Freze adımı: ek süre (2 sa) 1. partide kalır.',
      '2. Torna adımı: ek süre (3 sa) 1. partide kalır.', 'a4 adımı: ek süre (4 sa) 1. partide kalır.',
    ]);
  });

  it('adımın adedi emrinkinden azsa eksik 1. partiden düşülür; ilk partiye adet bırakmıyorsa yazılmaz, ilk partinin adedi değişince yeniden bakılır', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    // Emir 10 adet, eşit iki parti 5 + 5. a1'de 4 eksik ilk partiye 1 adet bırakır; a3'te 5 eksik bırakmaz.
    const c = calismaKur((x) => { Object.assign(x.D, { opAdet: { 'S1.a1': 6, 'S1.a3': 5 } }); });
    const { container } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    const satirlar = () => [...container.querySelectorAll('[data-ilk-parti]')].map((x) => x.textContent);
    expect(satirlar()).toEqual(['a1 adımı: 4 adet eksik (önceki adımın hurdası) 1. partiden düşülür.']);
    const kutular = within(screen.getByRole('group', { name: 'Parti adetleri' })).getAllByRole('spinbutton');
    fireEvent.change(kutular[0]!, { target: { value: '6' } });
    expect(satirlar()).toEqual(['a1 adımı: 4 adet eksik (önceki adımın hurdası) 1. partiden düşülür.', 'a3 adımı: 5 adet eksik (önceki adımın hurdası) 1. partiden düşülür.']);
    fireEvent.change(kutular[0]!, { target: { value: '' } });
    expect(satirlar()).toEqual([]);
  });

  it('darboğaz plandan yazılır, tezgâh dağılımı seçilir; en küçük partinin altında Böl kilitli', () => {
    const d = vi.fn() as unknown as Degerlendirici;
    const c = calismaKur((x) => {
      (x.D.urunler[0] as Record<string, unknown>).rota = [{ k: 'a1', minParti: 4, tezgahlar: [{ id: 'M1', cevrim: 6 }, { id: 'M2', cevrim: 3 }] }];
      (x.D.tezgahlar as Record<string, unknown>[]).push({ id: 'M2', ad: 'Deneme 2' });
      x.plan.ops = { 'S1.a1': { job: 'S1', m: 'M1', S: 8, C: 20 } } as typeof x.plan.ops;
    });
    render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={d} yenile={vi.fn()} /></BildirimSaglayici>);
    expect(screen.getByText(/Darboğaz adımı a1 \(M1\)/)).toBeTruthy();
    expect(screen.getByText(/a1 adımında en küçük parti 4 adet/)).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Tezgâh' }), { target: { value: 'dag' } });
    expect(screen.getByText('M2')).toBeTruthy();
    const kutular = within(screen.getByRole('group', { name: 'Parti adetleri' })).getAllByRole('spinbutton');
    fireEvent.change(kutular[0]!, { target: { value: '3' } });
    fireEvent.change(kutular[1]!, { target: { value: '7' } });
    expect(screen.getByRole('alert').textContent).toContain('1. parti 3 adet; bu adımda en küçük parti 4.');
    expect(dugme('Böl').disabled).toBe(true);
  });

  // 3525: kart adımı her satırda adıyla söyler; aynı adlı adım varsa kaçıncısı olduğuyla ("2. Torna"), adı yoksa anahtarıyla.
  it('darboğaz, en küçük parti ve tezgâh seçimi satırları adımı adıyla yazar; aynı adlı adımda kaçıncısı olduğu başa gelir', () => {
    const kur = (rota: Record<string, unknown>[]) => calismaKur((x) => {
      (x.D.urunler[0] as Record<string, unknown>).rota = rota;
      (x.D.tezgahlar as Record<string, unknown>[]).push({ id: 'M2', ad: 'Deneme 2' });
      x.plan.ops = { 'S1.a2': { job: 'S1', m: 'M1', S: 8, C: 20 } } as typeof x.plan.ops;
    });
    const dar = { k: 'a2', minParti: 4, tezgahlar: [{ id: 'M1', cevrim: 6 }, { id: 'M2', cevrim: 3 }] };
    const yazilar = (c: PlanlamaCalismasi) => {
      const { container, unmount } = render(<BildirimSaglayici><PartiBolmeKarti c={c} p={kayitliPlan(c)} degerlendir={vi.fn() as unknown as Degerlendirici} yenile={vi.fn()} /></BildirimSaglayici>);
      const y = [/Darboğaz adımı .+? \(M1\)\./.exec(container.textContent)?.[0], [...container.querySelectorAll('p')].map((x) => x.textContent.trim()).find((x) => x.includes('en küçük parti'))?.replace(/\.$/, ''),
        within(screen.getByRole('combobox', { name: 'Tezgâh' })).getAllByRole('option')[1]?.textContent];
      unmount();
      return y;
    };
    expect(yazilar(kur([{ k: 'a1', ad: 'Testere' }, { ...dar, ad: 'Torna' }])))
      .toEqual(['Darboğaz adımı Torna (M1).', 'Torna adımında en küçük parti 4 adet', 'Torna adımında partiler M1, M2 arasında dağılır']);
    expect(yazilar(kur([{ k: 'a1', ad: 'Torna' }, { ...dar, ad: 'Torna' }])))
      .toEqual(['Darboğaz adımı 2. Torna (M1).', '2. Torna adımında en küçük parti 4 adet', '2. Torna adımında partiler M1, M2 arasında dağılır']);
    expect(yazilar(kur([{ k: 'a1', ad: 'Torna' }, dar])))
      .toEqual(['Darboğaz adımı a2 (M1).', 'a2 adımında en küçük parti 4 adet', 'a2 adımında partiler M1, M2 arasında dağılır']);
  });
});
