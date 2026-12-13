import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, bas, digerAyrintilariAc, dugmesi, girisDugmesi, ekranliBagla, etiketli, reactYaz, talebiAc, talepYuklendi, sekme, testOturumuYaz } from './test-ekrani.ts';
import { terminGunu, terminTarihi } from './calc.ts';
import { addDays, todayStr } from './util.ts';
import { S } from './store.ts';
import { quoteModal } from './ui.ts';

const talep: Talep = {
  id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000c1', katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [{ firmaId: 41, gonderim: '2026-11-18', sonTarih: '2026-11-21' }, { firmaId: 42, gonderim: '2026-11-18', sonTarih: '2026-11-21' }], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
};
const acilis: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [talep], tedarikciler: [], katalog: [],
  firmaKartlari: [{ id: 41, ad: 'Örnek Kartlı Firma' }, { id: 42, ad: 'Örnek Kartlı İkinci' }],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; });

const istekler: string[] = [];
const bildirimler: string[] = [];
const bildirim = { bildir: (_ton: string, mesaj: string) => { bildirimler.push(mesaj); return bildirimler.length; }, kaldir: () => {} };
// Teklif tablosunun taslağı talep kimliğiyle modülde kalır (kaydedilmemiş sütunlar korunur); her test kendi talebini açar ki önceki
// testin girdiği termin sonraki testin tablosuna düşmesin.
let sira = 0;
async function ac(durum: Talep['durum'], teklifler: Talep['teklifler'] = []): Promise<{ kok: HTMLElement; kapat: () => void; id: string }> {
  sira += 1;
  const id = `00000000-0000-4000-8000-${String(0x100 + sira).padStart(12, '0')}`;
  const veri: AcilisCevabi = { ...acilis, talepler: [{ ...talep, id, durum, teklifler }] };
  istekler.length = 0;
  bildirimler.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (_adres: string, i?: RequestInit) => {
    istekler.push(i?.method ?? 'GET');
    return new Response(JSON.stringify(veri), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  testOturumuYaz(YAZAN_OTURUM);
  const kok = document.createElement('div');
  document.body.append(kok);
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, bildirim });
  await vi.waitFor(() => expect(talepYuklendi(id)).toBe(true));
  talebiAc(id);
  await vi.waitFor(() => expect(sekme(kok, 'quotes')).not.toBeNull());
  sekme(kok, 'quotes')!.click();
  return { kok, kapat, id };
}

const yaz = (i: HTMLInputElement, v: string): void => { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); };
// 4442: teklif tablosu talep sayfasının Teklif adımındaki ortak tablonun giriş kipidir; sütun tedarikçidir (41, 42).
const F1 = 'Örnek Kartlı Firma', F2 = 'Örnek Kartlı İkinci';
// 4451: giriş tedarikçinin kendi düğmesiyle, yalnız onun sütununda açılır; teklif tarihi "Diğer ayrıntılar" altındadır.
async function girisAc(kok: HTMLElement, firma = F1): Promise<void> {
  await vi.waitFor(() => expect(girisDugmesi(kok, firma)).not.toBeNull());
  bas(girisDugmesi(kok, firma)!);
  await vi.waitFor(() => expect(etiketli(kok, `${firma}: Teslim tarihi`)).not.toBeNull());
  digerAyrintilariAc(kok);
  await vi.waitFor(() => expect(etiketli(kok, `${firma}: Teklif tarihi`)).not.toBeNull());
}
const kutu = (kok: HTMLElement, firma: string, alan: string) => etiketli(kok, `${firma}: ${alan}`)!;

describe('termin gün ve tarih hesabı', () => {
  it('takvim günüyle sayılır, ay sonunu geçer; boş tarih ya da boş gün boş kalır', () => {
    expect(terminTarihi('2026-11-20', 15)).toBe('2026-12-05');
    expect(terminGunu('2026-11-20', '2026-12-05')).toBe(15);
    expect(terminGunu('2026-11-20', '2026-11-18')).toBe(-2);
    expect(terminTarihi('2026-11-20', null)).toBe('');
    expect(terminGunu('2026-11-20', '')).toBeNull();
  });
});

describe('teklif formunda termin tarihi', () => {
  it('kayıtlı teklif (15 gün, teklif 20.11) form ve tabloda 05.12 ile açılır (tablo durumu talebin ilk açılışında kurulur)', async () => {
    const kayitli: Talep['teklifler'] = [{ id: '00000000-0000-4000-8000-0000000000a1', firmaId: 41, tedarikciAdi: 'Örnek Kartlı Firma', teklifTarihi: '2026-11-20', gecerlilik: null,
      paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 15, vadeGun: 0, avansYuzdesi: '0',
      garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: talep.kalemler[0]!.id, birimFiyat: '100' }] }];
    const { kok, kapat, id } = await ac('degerlendirme', kayitli);
    await vi.waitFor(() => expect(S.requests[id]?.quotes?.length).toBe(1));
    quoteModal(S.requests[id]!, S.requests[id]!.quotes![0]);
    await vi.waitFor(() => expect(document.querySelector('#q-lead-date')).not.toBeNull());
    expect(document.querySelector<HTMLInputElement>('#q-lead-date')!.value).toBe('2026-12-05');
    document.querySelector<HTMLElement>('[data-act="close"]')?.click();
    // Teklif tablosunun giriş kipi kayıtlı teklifi kendi tedarikçisinin sütununda gösterir.
    await girisAc(kok);
    expect(kutu(kok, F1, 'Teslim tarihi').value).toBe('2026-12-05');
    kapat();
  });
  it('tek teklif formu: tarih girilince gün, gün girilince tarih dolar; teklif tarihi değişince gün kalır', async () => {
    const { kapat, id } = await ac('degerlendirme');
    // Teklifsiz talepte tablo açık gelir; tek teklif formu doğrudan açılır.
    quoteModal(S.requests[id]!);
    await vi.waitFor(() => expect(document.querySelector('#q-lead-date')).not.toBeNull());
    const gun = document.querySelector<HTMLInputElement>('#q-lead')!, tarih = document.querySelector<HTMLInputElement>('#q-lead-date')!;
    yaz(document.querySelector<HTMLInputElement>('#q-date')!, '2026-11-20');
    yaz(tarih, '2026-12-05');
    expect(gun.value).toBe('15');
    yaz(gun, '10');
    expect(tarih.value).toBe('2026-11-30');
    yaz(document.querySelector<HTMLInputElement>('#q-date')!, '2026-11-25');
    expect([gun.value, tarih.value]).toEqual(['10', '2026-12-05']);
    yaz(tarih, '');
    expect(gun.value).toBe('');
    kapat();
  });
  it('teklif tablosu: her sütunda tarih ve gün birbirini doldurur, saklanan gündür', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    await girisAc(kok, F2);
    reactYaz(kutu(kok, F2, 'Teklif tarihi'), '2026-11-20');
    reactYaz(kutu(kok, F2, 'Teslim tarihi'), '2026-11-27');
    expect(kutu(kok, F2, 'Teslim süresi (gün)').value).toBe('7');
    expect(etiketli(kok, `${F1}: Teslim süresi (gün)`)).toBeNull();
    reactYaz(kutu(kok, F2, 'Teslim süresi (gün)'), '30');
    expect(kutu(kok, F2, 'Teslim tarihi').value).toBe('2026-12-20');
    kapat();
  });
  it('teklif tarihinden önceki termin tarihi eksi gün verir; kayıt sunucuya gitmez, tarih alanında ileti çıkar', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    await girisAc(kok);
    reactYaz(etiketli(kok, `Deneme kalem: ${F1} birim fiyat`)!, '12');
    reactYaz(kutu(kok, F1, 'Teklif tarihi'), '2026-11-20');
    reactYaz(kutu(kok, F1, 'Teslim tarihi'), '2026-11-18');
    expect(kutu(kok, F1, 'Teslim süresi (gün)').value).toBe('-2');
    bas(dugmesi(kok, 'Teklifi kaydet')!);
    await new Promise((bitti) => { setTimeout(bitti, 0); });
    expect(istekler.filter((y) => y !== 'GET')).toEqual([]);
    expect(kok.querySelector('[aria-label="Teklif girişi"]')?.textContent).toContain(`${F1}: Termin tarihi teklif tarihinden önce olamaz.`);
    expect(kutu(kok, F1, 'Teslim tarihi').getAttribute('aria-invalid')).toBe('true');
    kapat();
  });
  it('teklif tarihi boşsa taban bugündür', async () => {
    const { kapat, id } = await ac('degerlendirme');
    quoteModal(S.requests[id]!);
    await vi.waitFor(() => expect(document.querySelector('#q-lead-date')).not.toBeNull());
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T09:00:00'));
    try {
      yaz(document.querySelector<HTMLInputElement>('#q-date')!, '');
      yaz(document.querySelector<HTMLInputElement>('#q-lead')!, '10');
      expect(document.querySelector<HTMLInputElement>('#q-lead-date')!.value).toBe(addDays(todayStr(), 10));
      expect(document.querySelector<HTMLInputElement>('#q-lead-date')!.value).toBe('2026-12-05');
    } finally { vi.useRealTimers(); }
    kapat();
  });
});
