import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import '../merkez/store.ts';
import { S, V } from '../merkez/store.ts';
import { SIPARIS_PENCERESI, siparisDuzenleAc, siparisVerAc, siparisVerKapat, siparisVerilecekMi } from '../merkez/siparis-penceresi.ts';
import { merkezAc } from '../merkez/bagla.ts';
import { firmaSec, taslagiBirak, taslak } from '../merkez/siparis-satirlari.ts';
import { YAZAN_OTURUM, bas, dugmesi, ekranliBagla, reactYaz, talepYuklendi, testOturumuYaz } from '../merkez/test-ekrani.ts';

// 4467: sipariş, talebin adım adım sayfasında değil, bulunulan sayfanın üstünde pencerede verilir; alanlar Sipariş Emri düzenindedir.
const K1 = '00000000-0000-4000-8000-000000446701';
const K2 = '00000000-0000-4000-8000-000000446702';
const QA = '00000000-0000-4000-8000-0000004467a1';
const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000446700', no: 'ST-ORN-4467', baslik: 'ORN rulman alımı', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'onayda', iptalNedeni: '', agirliklar: null,
  kalemler: [
    { id: K1, katalogId: null, ad: 'ORN-RULMAN-6204', ozellik: '', miktar: '10', birim: 'adet', kategori: '' },
    { id: K2, katalogId: null, ad: 'ORN-LAMA-20', ozellik: '', miktar: '4', birim: 'kg', kategori: '' },
  ],
  teklifIstekleri: [],
  teklifler: [{ id: QA, firmaId: 3, tedarikciAdi: 'ORN Tedarik', teklifTarihi: '2026-12-05', gecerlilik: null, paraBirimi: 'USD', kur: '34', iskontoYuzdesi: '0',
    nakliye: '40', digerMasraf: '0', teslimSekli: 'DAP', nakliyeDahil: false, terminGun: 7, vadeGun: 60, avansYuzdesi: '30', garantiAy: null,
    teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: '10' }, { kalemId: K2, birimFiyat: '5' }] }],
  karar: {
    mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararVerenAdi: 'ORN Alıcı', kararTarihi: '2026-12-06', ogrenilenler: '',
    sabitKurlar: [{ paraBirimi: 'USD', kur: '34', aylikFaizYuzdesi: null }], siparisler: [],
  },
  onaylar: [{ id: '00000000-0000-4000-8000-0000004467d1', zaman: '2026-12-06T10:00:00.000Z', kisiId: 9, kisiAdi: 'ORN Müdür', sonuc: 'onay', dortGozsuz: false, notlar: '' }],
  hareketler: [], senaryolar: [], surum: 3, olusturma: '2026-12-01T08:00:00.000Z', guncelleme: '2026-12-06T08:00:00.000Z',
};
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'ORN Alıcı' }, talepler: [TALEP], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }, { paraBirimi: 'USD', kur: '34', aylikFaizYuzdesi: null }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });
let degistirReddi = false;
// 4921: tedarikçinin değerlendirme durumu; undefined: durum okunamadı (403), 'yok': listede değerlendirmesiz.
let tdCevabi: 'onayli' | 'aday' | 'askida' | 'yok' | undefined = 'onayli';
let yontemReddi = false;
// 5580: tedarikçinin kartı ve ek adresleri; null: okunamadı (403).
let firmaKarti: object | null = null;
const ADRES = { adres: null, ilce: null, il: null, postaKodu: null };
const yontemIstekleri: unknown[] = [];
const kayitlar: unknown[] = [];
const kdvSorgulari: string[] = [];
const bekle = () => new Promise((c) => { setTimeout(c, 50); });

afterEach(() => { firmaKarti = null; tdCevabi = 'onayli'; degistirReddi = false; yontemReddi = false; yontemIstekleri.length = 0; kayitlar.length = 0; kdvSorgulari.length = 0; });
const acikKapatmalar: Array<() => void> = [];
afterEach(() => { for (const k of acikKapatmalar.splice(0)) k(); vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; SIPARIS_PENCERESI.talepId = null; SIPARIS_PENCERESI.duzenle = null; V.siparis = null; V.page = 'dash'; V.id = null; V.tab = null; window.history.replaceState(null, '', '/'); });

let butceyiAsar = false;
async function bagla(gonderilen: unknown[] = [], once?: () => void, talep: Talep = TALEP) {
  testOturumuYaz(YAZAN_OTURUM);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (adres: string, istek?: RequestInit) => {
    const yol = String(adres).replace('/api', '');
    if (yol.endsWith('/siparis-ver')) {
      gonderilen.push(JSON.parse(String(istek?.body)));
      if (butceyiAsar && (gonderilen.at(-1) as { gerekce: string }).gerekce === '') return new Response(JSON.stringify({ kod: 'DOGRULAMA', mesaj: 'Bu sipariş bütçeyi aşıyor ve onaya gidecek; gerekçe yazın.', alan: 'gerekce' }), { status: 400, headers: { 'content-type': 'application/json' } });
      return json({ ...TALEP, durum: 'siparis_verildi', surum: 4 });
    }
    if (yol === '/kalite-merkezi/tedarikci-degerlendirmeleri') {
      return tdCevabi === undefined ? new Response(JSON.stringify({ mesaj: 'Yetki yok' }), { status: 403, headers: { 'content-type': 'application/json' } })
        : json({ firmalar: [{ id: 3, ad: 'ORN Tedarik', durum: tdCevabi === 'yok' ? null : tdCevabi }] });
    }
    if (yol.startsWith('/satin-alma-kdv-secenekleri')) { kdvSorgulari.push(yol); return json({ genel: '20', oranlar: ['20', '10', '1', '0'] }); }
    if (yol === '/musteri-tedarikci/firmalar/3') return firmaKarti === null ? new Response(JSON.stringify({ mesaj: 'Yetki yok' }), { status: 403, headers: { 'content-type': 'application/json' } }) : json(firmaKarti);
    if (yol.includes('/cizimler')) return json({ cizimler: [], kaldirilanlar: [] });
    if (yol.endsWith('/siparis-degistir')) {
      gonderilen.push(JSON.parse(String(istek?.body)));
      return degistirReddi ? new Response(JSON.stringify({ mesaj: 'ORN sunucu reddi' }), { status: 422, headers: { 'content-type': 'application/json' } }) : json({ ...talep, surum: 5 });
    }
    if (yol.endsWith('/teslim-yontemi')) {
      yontemIstekleri.push(JSON.parse(String(istek?.body)));
      if (yontemReddi) return new Response(JSON.stringify({ mesaj: 'ORN sunucu reddi' }), { status: 422, headers: { 'content-type': 'application/json' } });
      const { teslimYontemi, surum } = JSON.parse(String(istek?.body)) as { teslimYontemi: Talep['teslimYontemi']; surum: number };
      return json({ ...talep, teslimYontemi, surum: surum + 1 });
    }
    if (yol.endsWith('/kaydet')) { kayitlar.push(JSON.parse(String(istek?.body))); return json({ ...talep, surum: talep.surum + 1 }); }
    // Sipariş Emri ayarı açılışla gelir (siparişi veren için; ayar yetkisi gerekmez).
    if (yol.startsWith('/satin-alma-acilis')) return json({ ...ACILIS, talepler: [talep], teklifIstekFormu: { icerik: { siparisEmri: { teslimYeri: 'ORN ambar', kdvOrani: '' } }, surum: 1, kurum: { unvan: '' } } });
    return new Response('{}', { status: 404 });
  }));
  const kok = document.createElement('div');
  document.body.append(kok);
  const kapatHam = ekranliBagla(kok, { rol: 'buyer', sayfa: 'orders', yol: '/satin-alma/siparisler', git: () => {}, fiyatGorur: true });
  let kapali = false;
  const kapat = () => { if (kapali) return; kapali = true; kapatHam(); };
  acikKapatmalar.push(kapat);
  once?.();
  await vi.waitFor(() => expect(talepYuklendi(talep.id)).toBe(true));
  return { kok, kapat };
}
const pencere = () => document.querySelector<HTMLElement>('[role="dialog"]');

describe('4467 sipariş penceresi', () => {
  it('5259: tedarikçiye ödenen masraf özette yazar ve toplama girer; başkasına ödenen yazmaz, eski kayıtta masraf satırı yoktur', async () => {
    let alt = '';
    const ozet = async (digerMasraf: string, baskaMasraf: string | null, genel: string) => {
      const { kapat } = await bagla([], undefined, { ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, digerMasraf, baskaMasraf }] });
      siparisVerAc(TALEP.id);
      await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain(genel));
      const satirlar = [...pencere()!.querySelectorAll('.sa-sv-toplam dt')].map((x) => [x.textContent, x.nextElementSibling!.textContent]);
      alt = pencere()!.querySelector('.sa-sv-ozet')!.textContent!;
      kapat(); document.body.innerHTML = '';
      return satirlar.filter(([ad]) => ad !== 'TL karşılığı (KDV hariç)').map(([ad, t]) => `${ad!.trim()}: ${t!.replace(/[^\d.,]/g, '')}`);
    };
    // Mal 10 x 10 + 4 x 5 = 120, nakliye 40, KDV %20.
    expect(await ozet('50', '120', '252,00')).toEqual(['Nakliye: 40,00', 'Diğer masraf: 50,00', 'Ara toplam: 210,00', 'KDV %20: 42,00', 'Genel toplam: 252,00']);
    // Onay tutarı bütün maliyettir (330 x kur 34); farkın nedeni yanında yazar.
    expect(alt).toMatch(/11\.220.*11\.220.*KDV hariç, başkasına ödenen masraf dahil$/);
    expect(await ozet('170', null, '192,00')).toEqual(['Nakliye: 40,00', 'Ara toplam: 160,00', 'KDV %20: 32,00', 'Genel toplam: 192,00']);
    expect(alt).toMatch(/KDV hariç$/);
  });

  it('bölünen talepte nakliyesi iptal edilen parçada kalan tedarikçi siparişi verene yazar; bölünmemiş talepte uyarı yoktur', async () => {
    await bagla();
    const r = S.requests[TALEP.id]!, q = r.quotes[0]!;
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-ozet')).not.toBeNull());
    expect(pencere()!.textContent).not.toContain('Nakliye ve masraf');
    siparisVerKapat();
    S.requests['orn-ek'] = { ...r, id: 'orn-ek', no: 'ST-ORN-4467-2', status: 'cancelled', quotes: [{ ...q, id: 'orn-ek-q' }], award: { ...r.award!, quoteId: 'orn-ek-q' } };
    S.requests[TALEP.id] = { ...r, ayrilma: { ayrilanlar: [{ id: 'orn-ek' }] } as unknown as NonNullable<typeof r.ayrilma>, quotes: [{ ...q, shipping: 0 }] };
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('ORN Tedarik: Nakliyesi ve masrafı ST-ORN-4467-2 talebinde kaldı, oradaki karar kalktı; bu tutara girmedi'));
    delete S.requests['orn-ek'];
  });

  it('5259: sipariş kararda olmayan firmaya verilirse onaylı tutarın başkasına ödeneni içerdiği yine yazar', async () => {
    const [a] = TALEP.teklifler, baska = '00000000-0000-4000-8000-0000005259b1';
    await bagla([], undefined, { ...TALEP, teklifler: [{ ...a!, digerMasraf: '50', baskaMasraf: '120' }, { ...a!, id: baska, firmaId: 4, tedarikciAdi: 'ORN Öteki', digerMasraf: '0', baskaMasraf: '0' }] });
    const r = S.requests[TALEP.id]!, t = taslak(r);
    for (const x of t.pays) firmaSec(r, t, x.id, `q:${baska}`);
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-ozet')?.textContent).toMatch(/11\.220.*5\.440/));
    expect(pencere()!.querySelector('.sa-sv-ozet')!.textContent).toMatch(/başkasına ödenen masraf dahil$/);
  });

  it('5260: kademeli kalemin tutarı ve toplamı miktarın kademesinden; kutuda taban fiyat kalır, taban gönderilir', async () => {
    const gonderilen: unknown[] = [];
    const teklif = TALEP.teklifler[0]!;
    const talep: Talep = { ...TALEP, teklifler: [{ ...teklif, avansYuzdesi: '0', fiyatlar: [
      { kalemId: K1, birimFiyat: '10', basamaklar: [{ esik: '5', birimFiyat: '8' }, { esik: '20', birimFiyat: '6' }] }, { kalemId: K2, birimFiyat: '5' }] }] };
    const { kapat } = await bagla(gonderilen, undefined, talep);
    siparisVerAc(TALEP.id);
    // 10 x 8 + 4 x 5 + 40 nakliye = 140; KDV %20 = 28; genel 168.
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('168,00'));
    const p = pencere()!;
    const miktar = p.querySelector<HTMLInputElement>('input[aria-label="ORN-MIL-20 miktarı"]') ?? p.querySelector<HTMLInputElement>('input[id$="-qty"]')!;
    const fiyat = document.getElementById(miktar.id.replace('-qty', '-price')) as HTMLInputElement;
    expect(fiyat.value).toBe('10');
    expect(fiyat.parentElement?.textContent).toMatch(/5\+ \S+: 8/);
    // Sunucu kademeli kalemin fiyatını değiştirmez; kutu yalnız onda kilitlidir.
    expect(fiyat.disabled).toBe(true);
    expect([...p.querySelectorAll<HTMLInputElement>('input[id$="-price"]')].map((x) => x.disabled)).toEqual([true, false]);
    reactYaz(miktar, '20');
    // 20 x 6 + 20 + 40 = 180; genel 216.
    await vi.waitFor(() => expect(p.querySelector('.sa-sv-toplam')?.textContent).toContain('216,00'));
    reactYaz(miktar, '4');
    // Eşiğin altında taban: 40 + 20 + 40 = 100; genel 120.
    await vi.waitFor(() => expect(p.querySelector('.sa-sv-toplam')?.textContent).toContain('120,00'));
    expect(fiyat.parentElement?.textContent).not.toContain('+');
    taslagiBirak(TALEP.id);
    kapat();
  });
  it('Siparişi ver sayfadan çıkmadan pencereyi açar: para birimi, ödeme, nakliye, KDV ve toplam teklif para biriminde', async () => {
    const { kapat } = await bagla();
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Satın alma siparişi · ST-ORN-4467'));
    expect(V.page).toBe('orders');
    const p = pencere()!;
    // Alanlar etiket üstte; teklif koşulları girilebilir kutularda tekliften dolu gelir, para birimi salt okunur.
    const alan = (etiket: string) => [...p.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement | null;
    expect(alan('Para birimi (tekliften)')?.value).toBe('USD (ABD doları)');
    expect(alan('Para birimi (tekliften)')?.readOnly).toBe(true);
    expect(alan('Avans (%)')?.value).toBe('30');
    expect(alan('Vade (gün)')?.value).toBe('60');
    expect(alan('Nakliye (USD)')?.value).toBe('40');
    expect(alan('Teslim şekli')?.value).toBe('DAP');
    // 10 x 10 + 4 x 5 + 40 nakliye = 160 USD; KDV %20 = 32; genel 192.
    await vi.waitFor(() => expect(p.querySelector('.sa-sv-toplam')?.textContent).toContain('192,00'));
    expect(p.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20');
    // D3: KDV sipariş gününün oranlarından seçilir; %10 seçilince toplam yeniden hesaplanır.
    const kdvSecimi = alan('KDV') as unknown as HTMLSelectElement;
    await vi.waitFor(() => expect(kdvSecimi.disabled).toBe(false));
    expect([...kdvSecimi.options].map((o) => o.text)).toEqual(['Genel oran (%20)', '%20', '%10', '%1', '%0']);
    reactYaz(kdvSecimi, '10');
    await vi.waitFor(() => expect(p.querySelector('.sa-sv-toplam')?.textContent).toContain('176,00'));
    // Teklif koşulu siparişte değişir: iskonto %10 toplamı düşürür, vade değişimi siparişi onaya gönderir.
    reactYaz(alan('İskonto (%)')!, '10');
    await vi.waitFor(() => expect(p.querySelector('.sa-sv-toplam')?.textContent).toContain('148,00'));
    expect(dugmesi(p, 'Siparişi ver')).toBeTruthy();
    reactYaz(alan('Vade (gün)')!, '90');
    await vi.waitFor(() => expect(p.textContent).toContain('Tekliften farklı vade onaya gider'));
    expect(dugmesi(p, 'Onaya gönder')).toBeTruthy();
    taslagiBirak(TALEP.id);
    kapat();
  });

  it('eksik termin kayıt yapmaz, hata listesi çizilir; tam form siparis-ver komutunu teslim yeri ayardan dolu gönderir', async () => {
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    // Formun ayarı (teslim yeri, KDV) gelmeden kaydedilirse teslim yeri boş gider; ayar gelince toplamda KDV yazar.
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    const termin = pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 teslim tarihi"]')!;
    const eski = termin.value;
    reactYaz(termin, '');
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(pencere()?.querySelector('[role="alert"]')?.textContent).toContain('ORN-RULMAN-6204: termin girin.'));
    expect(gonderilen).toHaveLength(0);
    reactYaz(pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 teslim tarihi"]')!, eski);
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    const g = gonderilen[0] as { siparisler: { teklifId: string; teslimYeri: string }[]; paylar: { kalemId: string; miktar: string; birimFiyat: string }[] };
    expect(g.siparisler).toEqual([expect.objectContaining({ teklifId: QA, teslimYeri: 'ORN ambar', kdvOrani: null, kosul: null })]);
    expect(g.paylar).toEqual([expect.objectContaining({ kalemId: K1, miktar: '10', birimFiyat: '10' }), expect.objectContaining({ kalemId: K2, miktar: '4', birimFiyat: '5' })]);
    kapat();
  });

  // 4921 (4872 madde 17 a): onaylı olmayan tedarikçide uyarı ve zorunlu gerekçe; sipariş engellenmez.
  const tedGerekce = () => pencere()!.querySelector<HTMLTextAreaElement>(`[name="sv-ted-gerekce-${QA}"]`) as unknown as HTMLInputElement | null;
  const tedBolumu = () => pencere()!.querySelector('[aria-label="Tedarikçi"]')!;
  const hazir = () => vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
  it.each([['aday', 'Aday', 'Bu tedarikçi onaylı değil (Aday).'], ['yok', 'Değerlendirme yok', 'Bu tedarikçinin değerlendirmesi yok.']] as const)(
    '4921: %s tedarikçide uyarı çıkar, gerekçesiz istek gitmez, gerekçeyle sipariş gider', async (durum, rozet, uyari) => {
      tdCevabi = durum;
      const gonderilen: unknown[] = [];
      const { kapat } = await bagla(gonderilen);
      siparisVerAc(TALEP.id);
      await hazir();
      await vi.waitFor(() => expect(tedBolumu().querySelector('[role="note"]')?.textContent).toContain(uyari));
      expect(tedBolumu().textContent).toContain(rozet);
      reactYaz(tedGerekce()!, '   ');
      bas(dugmesi(pencere()!, 'Siparişi ver')!);
      await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-hatalar')?.textContent).toContain('ORN Tedarik: onaylı olmayan tedarikçiye sipariş gerekçesini yazın.'));
      expect(document.activeElement).toBe(tedGerekce());
      await bekle();
      expect(gonderilen).toHaveLength(0);
      reactYaz(tedGerekce()!, 'ORN tek kaynak ');
      bas(dugmesi(pencere()!, 'Siparişi ver')!);
      await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
      expect((gonderilen[0] as { siparisler: { tedarikciGerekcesi: string }[] }).siparisler[0]!.tedarikciGerekcesi).toBe('ORN tek kaynak');
      taslagiBirak(TALEP.id);
      kapat();
    });
  it('4921: onaylı tedarikçide alan yok; Askıda alan çizilmez ve gönderilmez; durum okunamazsa alan isteğe bağlı', async () => {
    const gonderilen: unknown[] = [];
    const ilk = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await hazir();
    await vi.waitFor(() => expect(tedBolumu().textContent).toContain('Onaylı'));
    expect([tedGerekce(), tedBolumu().querySelector('[role="note"]')]).toEqual([null, null]);
    ilk.kapat();
    SIPARIS_PENCERESI.talepId = null;
    tdCevabi = 'askida';
    const ikinci = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await hazir();
    await vi.waitFor(() => expect(tedBolumu().querySelector('[role="note"]')?.textContent).toContain('sipariş verilemez (Askıda)'));
    expect(tedGerekce()).toBeNull();
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(pencere()!.textContent).toContain('ORN Tedarik: Bu tedarikçiye sipariş verilemez (Askıda).'));
    expect(gonderilen).toEqual([]);
    taslagiBirak(TALEP.id);
    ikinci.kapat();
    SIPARIS_PENCERESI.talepId = null;
    tdCevabi = undefined;
    const ucuncu = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await hazir();
    await vi.waitFor(() => expect(tedBolumu().querySelector('[role="note"]')?.textContent).toContain('okunamadı'));
    expect(tedGerekce()!.required).toBe(false);
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    taslagiBirak(TALEP.id);
    ucuncu.kapat();
  });

  it('eski sipariş adımı adresi (?bolum=order) sayfa değiştirmeden pencereyi açar', async () => {
    const { kapat } = await bagla();
    merkezAc({ talep: TALEP.id, bolum: 'order' });
    await vi.waitFor(() => expect(SIPARIS_PENCERESI.talepId).toBe(TALEP.id));
    expect(V.page).toBe('orders');
    kapat();
  });
  it('adresle açılışta veri henüz gelmemişse pencere veri gelince açılır, eski sayfaya düşmez', async () => {
    // Sayfa adresle ilk açılıyor: açılış verisi henüz yok.
    const { kapat } = await bagla([], () => { S.ready = false; merkezAc({ talep: TALEP.id, bolum: 'order' }); });
    await vi.waitFor(() => expect(SIPARIS_PENCERESI.talepId).toBe(TALEP.id));
    expect(V.page).toBe('orders');
    kapat();
  });

  it('5260: en az miktarı olan kalemin tutarı en az miktarla hesaplanır, notta yazar', async () => {
    const teklif = TALEP.teklifler[0]!;
    const talep: Talep = { ...TALEP, teklifler: [{ ...teklif, avansYuzdesi: '0', fiyatlar: [{ kalemId: K1, birimFiyat: '10', enAzMiktar: '15' }, { kalemId: K2, birimFiyat: '5' }] }] };
    const { kapat } = await bagla([], undefined, talep);
    siparisVerAc(TALEP.id);
    // 15 x 10 + 4 x 5 + 40 nakliye = 210; KDV %20 = 42; genel 252 (10 adetle 192 olurdu).
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('252,00'));
    expect(pencere()!.textContent).toContain('en az 15 adet');
    taslagiBirak(TALEP.id);
    kapat();
  });
  it('5580: kayıtlı adres belgeye ve teslim yerine seçilir, sipariş metniyle gider; 200 karakterden uzun adres teslim yerinde yoktur', async () => {
    firmaKarti = { firma: { ...ADRES, adres: 'ORN Merkez Cad. 1', ilce: 'ORN İlçe', il: 'ORN İl', postaKodu: '34000' }, adresler: [
      { ...ADRES, tur: 'fatura', ad: 'Muhasebe', adres: 'ORN Fatura Sok. 2', il: 'ORN İl' }, { ...ADRES, tur: 'teslim', ad: 'Uzun', adres: 'u'.repeat(201) }, { ...ADRES, tur: 'sube', ad: 'Yazısız' }] };
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    const secim = (ad: string) => [...pencere()!.querySelectorAll('select')].find((x) => x.labels?.[0]?.textContent?.startsWith(ad));
    await vi.waitFor(() => expect(secim('Belgedeki adresi')).toBeTruthy());
    expect([...secim('Belgedeki adresi')!.options].map((x) => x.textContent)).toEqual(['Yazılmasın', 'Merkez: ORN Merkez Cad. 1, 34000 ORN İlçe / ORN İl', 'Fatura · Muhasebe: ORN Fatura Sok. 2, ORN İl', `Teslim · Uzun: ${'u'.repeat(201)}`]);
    expect([...secim('Teslim yerini tedarikçi adresinden doldur')!.options]).toHaveLength(3);
    reactYaz(secim('Belgedeki adresi')!, 'ORN Fatura Sok. 2, ORN İl');
    reactYaz(secim('Teslim yerini tedarikçi adresinden doldur')!, 'ORN Merkez Cad. 1, 34000 ORN İlçe / ORN İl');
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    expect((gonderilen[0] as { siparisler: unknown[] }).siparisler).toEqual([expect.objectContaining({ tedarikciAdresi: 'ORN Fatura Sok. 2, ORN İl', teslimYeri: 'ORN Merkez Cad. 1, 34000 ORN İlçe / ORN İl' })]);
    kapat();
  });
  it('5580: firma kartı okunamazsa seçim çizilmez, sipariş bugünkü gibi verilir', async () => {
    const { kapat } = await bagla();
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Teslimat'));
    await bekle();
    expect(pencere()!.textContent).not.toContain('Belgedeki adresi');
    expect(pencere()!.textContent).not.toContain('Teslim yerini tedarikçi adresinden doldur');
    taslagiBirak(TALEP.id);
    kapat();
  });
  it('5590 B6: satır iskontosu genel iskontodan ayrı, fiyatın altında yazar; iskontosu olmayan satırda yazmaz', async () => {
    const teklif = TALEP.teklifler[0]!;
    const talep: Talep = { ...TALEP, teklifler: [{ ...teklif, iskontoYuzdesi: '5', fiyatlar: [{ kalemId: K1, birimFiyat: '10', iskontoYuzdesi: '10' }, { kalemId: K2, birimFiyat: '5' }] }] };
    const { kapat } = await bagla([], undefined, talep);
    siparisVerAc(TALEP.id);
    const notlar = () => [...(pencere()?.querySelectorAll('.sa-sv-not') ?? [])].map((x) => x.textContent?.trim());
    await vi.waitFor(() => expect(notlar()).toEqual(['USD · %10 satır isk. · %5 isk.', 'USD · %5 isk.']));
    // 10 x 10 = 100, %10 ve %5 iskontoyla 85,50.
    expect(pencere()!.textContent).toContain('85,50');
    taslagiBirak(TALEP.id);
    kapat();
  });
  it('5260: Siparişi düzenle penceresinde yalnız kademeli kalemin fiyat kutusu kilitlidir', async () => {
    const talep: Talep = { ...TALEP, durum: 'siparis_verildi', teklifler: [{ ...TALEP.teklifler[0]!, iskontoYuzdesi: '5', fiyatlar: [
      { kalemId: K1, birimFiyat: '10', basamaklar: [{ esik: '5', birimFiyat: '8' }] }, { kalemId: K2, birimFiyat: '5', iskontoYuzdesi: '10' }] }],
    karar: { ...TALEP.karar!, siparisler: [{ teklifId: QA, no: 'SP-ORN-5260', siparisNo: '', siparisTarihi: '2026-12-07', beklenenTeslim: '2026-12-20', vadeBaslangici: 'teslim', teslimDurumu: 'bekleniyor', kalite: null, logo: null,
      satirlar: [{ id: 61, kalemId: K1, miktar: '10', birim: 'adet', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null },
        { id: 62, kalemId: K2, miktar: '4', birim: 'kg', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null }] }] } };
    const { kapat } = await bagla([], undefined, talep);
    siparisDuzenleAc(talep.id, QA);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('SP-ORN-5260'));
    const kutular = [...pencere()!.querySelectorAll<HTMLInputElement>('input[aria-label$=" birim fiyat"]')];
    expect(kutular.map((x) => x.disabled)).toEqual([true, false]);
    // 5263: satır tutarı teklifin %5 iskontosuyla: 10 x 8 = 80 -> 76; 4 x 5 = 20, satırın %10'uyla 17,10 (5590 B6: satır iskontosu yazar).
    const satirlar = kutular.map((x) => x.closest('tr, li, [role="row"]')?.textContent ?? '');
    expect(satirlar[0]).toContain('76,00');
    expect(satirlar[1]).toContain('17,10');
    expect([satirlar[0]!.includes('satır isk.'), satirlar[1]!.includes('%10 satır isk.')]).toEqual([false, true]);
    kapat();
  });
  it('Siparişi düzenle aynı düzende üstte pencere: miktar değişir, gerekçesiz kaydetmez, gerekçeyle siparis-degistir gönderir', async () => {
    const VERILMIS: Talep = { ...TALEP, durum: 'siparis_verildi', karar: { ...TALEP.karar!, siparisler: [{ teklifId: QA, no: 'SP-ORN-4467', siparisNo: '', siparisTarihi: '2026-12-07',
      beklenenTeslim: '2026-12-20', vadeBaslangici: 'teslim', teslimDurumu: 'bekleniyor', kalite: null, logo: null,
      satirlar: [{ id: 61, kalemId: K1, miktar: '10', birim: 'adet', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null },
        { id: 62, kalemId: K2, miktar: '4', birim: 'kg', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null }] }] } };
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen, undefined, VERILMIS);
    siparisDuzenleAc(VERILMIS.id, QA);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Siparişi düzenle · SP-ORN-4467'));
    reactYaz(pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 miktar"]')!, '8');
    bas(dugmesi(pencere()!, 'Kaydet')!);
    await vi.waitFor(() => expect(pencere()?.querySelector('[role="alert"]')?.textContent).toContain('Gerekçe zorunlu.'));
    expect(gonderilen).toHaveLength(0);
    reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sd-gerekce"]') as unknown as HTMLInputElement, 'ORN tedarikçi eksik verecek');
    bas(dugmesi(pencere()!, 'Kaydet')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    const g = gonderilen[0] as { teklifId: string; satirlar: { kalemId: string; miktar: string }[]; gerekce: string };
    expect(g.teklifId).toBe(QA);
    expect(g.satirlar[0]).toEqual(expect.objectContaining({ kalemId: K1, miktar: '8' }));
    expect(g.gerekce).toBe('ORN tedarikçi eksik verecek');
    kapat();
  });
  it('onaylanmamış kararda ve onayda bekleyen sipariş önerisinde pencere açılmaz; adresle açılışta veri gelince talep sayfasına düşer', async () => {
    const ONAYSIZ: Talep = { ...TALEP, onaylar: [] };
    expect(siparisVerilecekMi({ ...ONAYSIZ } as never)).toBe(false);
    const { kapat } = await bagla([], () => { S.ready = false; merkezAc({ talep: ONAYSIZ.id, bolum: 'order' }); }, ONAYSIZ);
    expect(siparisVerilecekMi(S.requests[ONAYSIZ.id]!)).toBe(false);
    await vi.waitFor(() => expect([V.page, V.id]).toEqual(['request', ONAYSIZ.id]));
    expect(SIPARIS_PENCERESI.talepId).toBeNull();
    kapat();
    V.page = 'orders';
    const BEKLEYEN: Talep = { ...TALEP, siparisOnerisi: { tur: 'siparis-ver', onayliTutar: '5440', yeniTutar: '6000', yeniFirmalar: [], gerekce: 'ORN', onerenKisiId: 7, onerenAdi: 'ORN Alıcı', zaman: '2026-12-07T08:00:00.000Z', govde: null, degisiklik: null, butceAsimi: null } };
    const ikinci = await bagla([], () => { S.ready = false; merkezAc({ talep: BEKLEYEN.id, bolum: 'order' }); }, BEKLEYEN);
    expect(siparisVerilecekMi(S.requests[BEKLEYEN.id]!)).toBe(false);
    await vi.waitFor(() => expect(V.page).toBe('request'));
    expect(SIPARIS_PENCERESI.talepId).toBeNull();
    ikinci.kapat();
  });

  it('onaya giden siparişte gerekçesiz istek gitmez; hata varken istek gitmez; vade başlangıcı gövdeye geçer', async () => {
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    // Hata (boş miktar) varken istek gitmez.
    const miktar = () => pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 miktarı"]')!;
    reactYaz(miktar(), '');
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(pencere()?.querySelector('[role="alert"]')).not.toBeNull());
    await bekle();
    expect(gonderilen).toHaveLength(0);
    // Fiyat artınca onaylı tutar aşılır: düğme Onaya gönder, gerekçesiz istek gitmez.
    reactYaz(miktar(), '10');
    reactYaz(pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 birim fiyatı (USD)"]')!, '20');
    await vi.waitFor(() => expect(dugmesi(pencere()!, 'Onaya gönder')).toBeTruthy());
    bas(dugmesi(pencere()!, 'Onaya gönder')!);
    await bekle();
    expect(gonderilen).toHaveLength(0);
    reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sv-gerekce"]') as unknown as HTMLInputElement, 'ORN fiyat arttı');
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLSelectElement;
    reactYaz(alan('Vade başlangıcı') as unknown as HTMLInputElement, 'siparis');
    bas(dugmesi(pencere()!, 'Onaya gönder')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    const g = gonderilen[0] as { gerekce: string; siparisler: { vadeBaslangici: string }[] };
    expect([g.gerekce, g.siparisler[0]!.vadeBaslangici]).toEqual(['ORN fiyat arttı', 'siparis']);
    taslagiBirak(TALEP.id);
    kapat();
  });

  it('4947: bütçeyi aşan siparişte sunucu gerekçe isteyince alan açılır, girilenler durur; gerekçeyle yeniden gider', async () => {
    const gonderilen: unknown[] = [];
    butceyiAsar = true;
    const { kapat } = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    expect(pencere()!.querySelector('[name="sv-gerekce"]')).toBeNull();
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(pencere()?.querySelector('[name="sv-gerekce"]')).not.toBeNull());
    expect(pencere()!.textContent).toContain('Onaylı bütçeyi aşıyor; Genel Müdür onaylar.');
    await vi.waitFor(() => expect(dugmesi(pencere()!, 'Onaya gönder')).toBeTruthy());
    reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sv-gerekce"]') as unknown as HTMLInputElement, 'ORN acil');
    bas(dugmesi(pencere()!, 'Onaya gönder')!);
    await vi.waitFor(() => expect(gonderilen.map((g) => (g as { gerekce: string }).gerekce)).toEqual(['', 'ORN acil']));
    butceyiAsar = false;
    taslagiBirak(TALEP.id);
    kapat();
  });

  it('4947: sunucu gerekçe isteyince odak gerekçe alanındadır; bekleyen işler alan çizilmeden önce çalışsa da', async () => {
    butceyiAsar = true;
    const { kapat } = await bagla();
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    // Yavaş makinedeki sıra: süresiz bekletilen iş, React yeni alanı çizmeden çalışır.
    const gercek = globalThis.setTimeout;
    const sira = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((is: () => void, ms?: number) => { if (ms) return gercek(is, ms); is(); return 0; }) as unknown as typeof setTimeout);
    try {
      bas(dugmesi(pencere()!, 'Siparişi ver')!);
      await vi.waitFor(() => expect(pencere()?.querySelector('[name="sv-gerekce"]')).not.toBeNull());
      await vi.waitFor(() => expect(document.activeElement?.getAttribute('name')).toBe('sv-gerekce'));
      // Boş gerekçeyle yeniden basılınca da odak alana döner.
      dugmesi(pencere()!, 'Vazgeç')!.focus();
      bas(dugmesi(pencere()!, 'Onaya gönder')!);
      await vi.waitFor(() => expect(document.activeElement?.getAttribute('name')).toBe('sv-gerekce'));
    } finally {
      sira.mockRestore();
      butceyiAsar = false;
      taslagiBirak(TALEP.id);
      kapat();
    }
  });

  it('Siparişi düzenle: değişiklik yoksa kapanmaz; üst bilgi kaydedilir; sunucu reddinde pencere açık kalır; miktar artışı Onaya gönder; Logo irsaliyeli sipariş kilitli', async () => {
    const siparis = (ek: Record<string, unknown> = {}): Talep => ({ ...TALEP, durum: 'siparis_verildi', karar: { ...TALEP.karar!, siparisler: [{ teklifId: QA, no: 'SP-ORN-4467', siparisNo: '', siparisTarihi: '2026-12-07',
      beklenenTeslim: '2026-12-20', vadeBaslangici: 'teslim', teslimDurumu: 'bekleniyor', kalite: null, logo: null,
      satirlar: [{ id: 61, kalemId: K1, miktar: '10', birim: 'adet', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null },
        { id: 62, kalemId: K2, miktar: '4', birim: 'kg', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null }], ...ek }] } });
    const gonderilen: unknown[] = [];
    const ilk = await bagla(gonderilen, undefined, siparis());
    siparisDuzenleAc(TALEP.id, QA);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Siparişi düzenle · SP-ORN-4467'));
    bas(dugmesi(pencere()!, 'Kaydet')!);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Değişiklik yok.'));
    expect(SIPARIS_PENCERESI.duzenle).not.toBeNull();
    // Miktar artışı onaya gider: düğme Onaya gönder.
    const miktar = () => pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 miktar"]')!;
    reactYaz(miktar(), '12');
    await vi.waitFor(() => expect(dugmesi(pencere()!, 'Onaya gönder')).toBeTruthy());
    reactYaz(miktar(), '10');
    // Sunucu reddederse pencere açık kalır, girilen kaybolmaz.
    degistirReddi = true;
    reactYaz(miktar(), '8');
    reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sd-gerekce"]') as unknown as HTMLInputElement, 'ORN eksik');
    bas(dugmesi(pencere()!, 'Kaydet')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    await bekle();
    expect(SIPARIS_PENCERESI.duzenle).not.toBeNull();
    expect(miktar().value).toBe('8');
    degistirReddi = false;
    reactYaz(miktar(), '10');
    // Üst bilgi (tedarikçi sipariş no) satır değişmeden kaydedilir ve pencere kapanır.
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement;
    reactYaz(alan('Tedarikçi sipariş no'), 'ORN-DIS-77');
    bas(dugmesi(pencere()!, 'Kaydet')!);
    await vi.waitFor(() => expect(SIPARIS_PENCERESI.duzenle).toBeNull());
    await vi.waitFor(() => expect(kayitlar.length).toBeGreaterThan(0));
    expect(JSON.stringify(kayitlar.at(-1))).toContain('ORN-DIS-77');
    expect(gonderilen).toHaveLength(1);
    ilk.kapat();
    // Logo'da irsaliyeli sipariş: miktar, fiyat ve termin kilitli.
    const irs = siparis({ logo: { durum: 'gonderildi', kayitNo: 'ORN-L1', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null, kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null },
      satirlar: [{ id: 61, kalemId: K1, miktar: '10', birim: 'adet', teslimAlinan: '4', sonTeslimTarihi: '2026-12-10', fazlaTeslim: null }] });
    const ikinci = await bagla([], undefined, irs);
    siparisDuzenleAc(TALEP.id, QA);
    await vi.waitFor(() => expect(pencere()?.textContent).toContain("Logo'da irsaliyeli"));
    expect([miktar().disabled, pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 birim fiyat"]')!.disabled,
      pencere()!.querySelector<HTMLInputElement>('[aria-label="ORN-RULMAN-6204 termin"]')!.disabled]).toEqual([true, true, true]);
    ikinci.kapat();
  });
  it('D3: KDV seçenekleri sipariş tarihiyle sorulur; seçilen oran siparis-ver gövdesine gider', async () => {
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement;
    reactYaz(alan('Sipariş tarihi'), '2026-12-20');
    await vi.waitFor(() => expect(kdvSorgulari.some((y) => y.includes('tarih=2026-12-20'))).toBe(true));
    const kdv = alan('KDV');
    await vi.waitFor(() => expect(kdv.disabled).toBe(false));
    reactYaz(kdv, '10');
    bas(dugmesi(pencere()!, 'Siparişi ver')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    const g = gonderilen[0] as { siparisler: { kdvOrani: string | null; siparisTarihi: string }[] };
    expect([g.siparisler[0]!.kdvOrani, g.siparisler[0]!.siparisTarihi]).toEqual(['10', '2026-12-20']);
    taslagiBirak(TALEP.id);
    kapat();
  });

  it('D6 U3: nakliye dahil teklifte girilen nakliye "dahil değil" gider, tahmini tutara girer ve onaylı tutarı aşınca Onaya gönder olur', async () => {
    const dahil: Talep = { ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, nakliye: '0', nakliyeDahil: true }] };
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen, undefined, dahil);
    siparisVerAc(dahil.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    expect(dugmesi(pencere()!, 'Onaya gönder')).toBeFalsy();
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement;
    reactYaz(alan('Nakliye (USD)'), '500');
    await vi.waitFor(() => expect(dugmesi(pencere()!, 'Onaya gönder')).toBeTruthy());
    // 10 x 10 + 4 x 5 = 120 USD; nakliye 500 eklenince tahmini tutar 620 USD olur ve onaylı (120) aşılır.
    expect(pencere()!.querySelector('.sa-sv-onay')?.textContent).toContain('Onaya gider');
    reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sv-gerekce"]') as unknown as HTMLInputElement, 'ORN nakliye ayrı');
    bas(dugmesi(pencere()!, 'Onaya gönder')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    const g = gonderilen[0] as { siparisler: { kosul: { nakliye: string; nakliyeDahil: boolean } }[] };
    expect([g.siparisler[0]!.kosul.nakliye, g.siparisler[0]!.kosul.nakliyeDahil]).toEqual(['500', false]);
    taslagiBirak(dahil.id);
    kapat();
  });

  it('D6: girilen teklif koşulu gövdede tam koşul olarak gider (girilmeyen alan tekliften); vade değişimi gerekçe ister', async () => {
    const gonderilen: unknown[] = [];
    const { kapat } = await bagla(gonderilen);
    siparisVerAc(TALEP.id);
    await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement;
    reactYaz(alan('İskonto (%)'), '10');
    reactYaz(alan('Vade (gün)'), '90');
    await vi.waitFor(() => expect(dugmesi(pencere()!, 'Onaya gönder')).toBeTruthy());
    bas(dugmesi(pencere()!, 'Onaya gönder')!);
    await bekle();
    expect(gonderilen).toHaveLength(0);
    reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sv-gerekce"]') as unknown as HTMLInputElement, 'ORN uzun vade');
    bas(dugmesi(pencere()!, 'Onaya gönder')!);
    await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
    const g = gonderilen[0] as { siparisler: { kosul: unknown }[] };
    expect(g.siparisler[0]!.kosul).toEqual({ avansYuzdesi: '30', vadeGun: 90, iskontoYuzdesi: '10', nakliye: '40', nakliyeDahil: false, teslimSekli: 'DAP' });
    taslagiBirak(TALEP.id);
    kapat();
  });

  describe('4801: teslim yöntemi teslim şeklini değiştirir', () => {
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement;
    const ac = async (talep: Talep = TALEP, gonderilen: unknown[] = []) => {
      const { kapat } = await bagla(gonderilen, undefined, talep);
      siparisVerAc(talep.id);
      await vi.waitFor(() => expect(pencere()?.querySelector('.sa-sv-toplam')?.textContent).toContain('KDV %20'));
      acikKapatmalar.push(() => { taslagiBirak(talep.id); });
      return kapat;
    };
    const EXW = 'Tedarikçi deposundan teslim (EXW)';

    it('Biz alacağız seçilince şekil depodan teslim olur, geri seçilince tekliftekine döner; siparişe yeni şekil gider', async () => {
      const gonderilen: unknown[] = [];
      const bitir = await ac(TALEP, gonderilen);
      expect(alan('Teslim şekli').value).toBe('DAP');
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe(EXW));
      reactYaz(alan('Teslim yöntemi'), 'firma_getirir');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe('DAP'));
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe(EXW));
      // Sürümü kullanıcının kendi seçimi artırdı: "talep değişti" uyarısı çizilmez.
      expect(pencere()!.textContent).not.toContain('talep değişti');
      bas(dugmesi(pencere()!, 'Siparişi ver')!);
      await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
      expect((gonderilen[0] as { siparisler: { kosul: { teslimSekli: string } }[] }).siparisler[0]!.kosul.teslimSekli).toBe(EXW);
      bitir();
    });

    it('elle yazılan şekil yöntem değişince silinmez, öteki girilenler ve uyarı durumu korunur; silinip yöntem değişirse yönteme göre dolar', async () => {
      const bitir = await ac();
      reactYaz(alan('Teslim şekli'), 'ORN rampada teslim');
      reactYaz(alan('İskonto (%)'), '10');
      await vi.waitFor(() => expect(pencere()!.textContent).toContain('Elle yazıldı; yöntem değişince değişmez.'));
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim yöntemi').value).toBe('biz_alacagiz'));
      await bekle();
      expect([alan('Teslim şekli').value, alan('İskonto (%)').value]).toEqual(['ORN rampada teslim', '10']);
      expect(pencere()!.textContent).not.toContain('talep değişti');
      reactYaz(alan('Teslim şekli'), '');
      reactYaz(alan('Teslim yöntemi'), 'firma_getirir');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe('DAP'));
      expect(alan('İskonto (%)').value).toBe('10');
      bitir();
    });

    it('5416: fason siparişinde alan yalnız dönüşü sorar; seçim yine kaydedilir', async () => {
      const bitir = await ac({ ...TALEP, kalemBaglari: [{ kalemId: K1, uygulanan: null, fason: { isEmriId: 91, uretimEmriId: 90, emirNo: 'UE-ORN-5416', opNo: 20, adim: 'ORN kaplama', firmaId: 3, firmaAdi: 'ORN Tedarik' } }] });
      expect(alan('Teslim yöntemi')).toBeUndefined();
      reactYaz(alan('Dönüşte malı kim getirecek?'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Dönüşte malı kim getirecek?').value).toBe('biz_alacagiz'));
      bitir();
    });

    it('sunucu yöntemi reddederse şekil değişmez', async () => {
      yontemReddi = true;
      const bitir = await ac();
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await bekle();
      expect([alan('Teslim yöntemi').value, alan('Teslim şekli').value]).toEqual(['firma_getirir', 'DAP']);
      bitir();
    });

    it('yöntemi önceden seçilmiş talepte pencere yönteme uyan şekille açılır', async () => {
      const bitir = await ac({ ...TALEP, teslimYontemi: 'biz_alacagiz' });
      expect(alan('Teslim şekli').value).toBe(EXW);
      bitir();
    });
  });

  describe('4811: verilmiş siparişte teslim yöntemi teslim şeklini değiştirir', () => {
    const EXW = 'Tedarikçi deposundan teslim (EXW)';
    const alan = (etiket: string) => [...pencere()!.querySelectorAll('label')].find((l) => l.textContent?.replace(' *', '') === etiket)?.control as HTMLInputElement;
    const verilmis = (teslimSekli = 'DAP', logo: unknown = null): Talep => ({ ...TALEP, durum: 'siparis_verildi', teklifler: [{ ...TALEP.teklifler[0]!, teslimSekli }],
      karar: { ...TALEP.karar!, siparisler: [{ teklifId: QA, no: 'SP-ORN-4811', siparisNo: '', siparisTarihi: '2026-12-07', beklenenTeslim: '2026-12-20', vadeBaslangici: 'teslim',
        teslimDurumu: 'bekleniyor', kalite: null, logo: logo as null, satirlar: [{ id: 61, kalemId: K1, miktar: '10', birim: 'adet', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null },
          { id: 62, kalemId: K2, miktar: '4', birim: 'kg', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null }] }] } });
    const ac = async (talep: Talep, gonderilen: unknown[] = []) => {
      const { kapat } = await bagla(gonderilen, undefined, talep);
      siparisDuzenleAc(talep.id, QA);
      await vi.waitFor(() => expect(pencere()?.textContent).toContain('Siparişi düzenle · SP-ORN-4811'));
      return kapat;
    };
    const gerekce = (m: string) => { reactYaz(pencere()!.querySelector<HTMLTextAreaElement>('[name="sd-gerekce"]') as unknown as HTMLInputElement, m); };
    const kaydet = () => { bas(dugmesi(pencere()!, 'Kaydet')!); };

    it('şekil yönteme göre dolar, girilenler silinmez, Kaydet\'e kadar hiçbir şey yazılmaz; ikisi tek kayıtta gider', async () => {
      const gonderilen: unknown[] = [];
      const kapat = await ac(verilmis(), gonderilen);
      expect(alan('Teslim şekli').value).toBe('DAP');
      reactYaz(alan('Sipariş notu'), 'ORN not');
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe(EXW));
      await bekle();
      expect([alan('Sipariş notu').value, yontemIstekleri.length, gonderilen.length]).toEqual(['ORN not', 0, 0]);
      reactYaz(alan('Teslim yöntemi'), 'firma_getirir');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe('DAP'));
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim şekli').value).toBe(EXW));
      kaydet();
      await vi.waitFor(() => expect(pencere()?.textContent).toContain('Gerekçe zorunlu.'));
      expect([yontemIstekleri.length, gonderilen.length]).toEqual([0, 0]);
      gerekce('ORN biz alacağız');
      kaydet();
      await vi.waitFor(() => expect(SIPARIS_PENCERESI.duzenle).toBeNull());
      expect((gonderilen[0] as { baslik: unknown }).baslik).toMatchObject({ teslimSekli: EXW, teslimYontemi: 'biz_alacagiz', tedarikciNotu: 'ORN not' });
      expect([gonderilen.length, yontemIstekleri.length]).toEqual([1, 0]);
      kapat();
    });

    it('onay isteyen değişiklikle yöntem ayrıca yazılmaz, şekille aynı kayıtta gider; değişmeyen yöntem gönderilmez', async () => {
      const gonderilen: unknown[] = [];
      const kapat = await ac(verilmis(), gonderilen);
      reactYaz(pencere()!.querySelector<HTMLInputElement>('#sd-m-0')!, '12');
      gerekce('ORN artış');
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(pencere()!.textContent).toContain('onaya gider'));
      bas(dugmesi(pencere()!, 'Onaya gönder')!);
      await vi.waitFor(() => expect(SIPARIS_PENCERESI.duzenle).toBeNull());
      expect((gonderilen[0] as { baslik: unknown }).baslik).toMatchObject({ teslimSekli: EXW, teslimYontemi: 'biz_alacagiz' });
      expect(yontemIstekleri).toHaveLength(0);
      kapat();
      const kapat2 = await ac(verilmis(), gonderilen);
      gerekce('ORN not');
      reactYaz(alan('Sipariş notu'), 'ORN not');
      kaydet();
      await vi.waitFor(() => expect(gonderilen).toHaveLength(2));
      expect((gonderilen[1] as { baslik: object }).baslik).not.toHaveProperty('teslimYontemi');
      kapat2();
    });

    it('elle yazılmış şekil korunur; yalnız yöntem değişirse gerekçe istenmez', async () => {
      const gonderilen: unknown[] = [];
      const kapat = await ac(verilmis('ORN rampada teslim'), gonderilen);
      expect(pencere()!.textContent).toContain('Elle yazıldı; yöntem değişince değişmez.');
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim yöntemi').value).toBe('biz_alacagiz'));
      expect(alan('Teslim şekli').value).toBe('ORN rampada teslim');
      kaydet();
      await vi.waitFor(() => expect(SIPARIS_PENCERESI.duzenle).toBeNull());
      expect([yontemIstekleri.length, gonderilen.length]).toEqual([1, 0]);
      kapat();
    });

    it('sunucu değişikliği reddederse yöntem yazılmaz, pencere girilenlerle açık kalır', async () => {
      degistirReddi = true;
      const gonderilen: unknown[] = [];
      const kapat = await ac(verilmis(), gonderilen);
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      gerekce('ORN');
      kaydet();
      await vi.waitFor(() => expect(gonderilen).toHaveLength(1));
      await bekle();
      expect(yontemIstekleri).toHaveLength(0);
      expect([alan('Teslim yöntemi').value, alan('Teslim şekli').value]).toEqual(['biz_alacagiz', EXW]);
      kapat();
    });

    it("Logo'dan alınan siparişte şekil kilitlidir ve yöntemi izlemez; yöntem yine değişir", async () => {
      const kapat = await ac(verilmis('DAP', { durum: 'gonderildi', kayitNo: 'ORN-L1', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null,
        kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, logodanAlindi: true }));
      expect(alan('Teslim şekli').disabled).toBe(true);
      reactYaz(alan('Teslim yöntemi'), 'biz_alacagiz');
      await vi.waitFor(() => expect(alan('Teslim yöntemi').value).toBe('biz_alacagiz'));
      expect(alan('Teslim şekli').value).toBe('DAP');
      kaydet();
      await vi.waitFor(() => expect(yontemIstekleri).toHaveLength(1));
      kapat();
    });
  });
});
