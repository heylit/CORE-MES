import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, bas, digerAyrintilariAc, dugmesi, girisDugmesi, ekranliBagla, etiketli, reactYaz, talebiAc, talepYuklendi, sekme, testOturumuYaz } from './test-ekrani.ts';

const talep: Talep = {
  id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000c1', katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [{ firmaId: 41, gonderim: '2026-10-12', sonTarih: '2026-10-15' }], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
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
async function ac(durum: Talep['durum']): Promise<{ kok: HTMLElement; kapat: () => void }> {
  const veri: AcilisCevabi = { ...acilis, talepler: [{ ...talep, durum }] };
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
  await vi.waitFor(() => expect(talepYuklendi(talep.id)).toBe(true));
  talebiAc(talep.id);
  await vi.waitFor(() => expect(sekme(kok, 'quotes')).not.toBeNull());
  sekme(kok, 'quotes')!.click();
  // 4442: Teklif adımı ortak teklif tablosudur; teklifler tablonun giriş kipinde tek seferde girilir.
  // 4451: giriş tedarikçinin kendi düğmesiyle açılır.
  await vi.waitFor(() => expect(girisDugmesi(kok, 'Örnek Kartlı Firma')).not.toBeNull());
  bas(girisDugmesi(kok, 'Örnek Kartlı Firma')!);
  return { kok, kapat };
}
const FIYAT = 'Deneme kalem: Örnek Kartlı Firma birim fiyat';
const cubuk = (kok: HTMLElement) => kok.querySelector('[aria-label="Teklif girişi"]');

describe('teklif tablosu eksi değer (TMI A5)', () => {
  it('eksi fiyat sunucuya gitmez; tablo açık kalır, girilen değerler durur, hatalı hücre işaretlenir', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    await vi.waitFor(() => expect(etiketli(kok, FIYAT)).not.toBeNull());
    reactYaz(etiketli(kok, FIYAT)!, '-5');
    bas(dugmesi(kok, 'Teklifi kaydet')!);
    await new Promise((bitti) => { setTimeout(bitti, 0); });
    expect(istekler.filter((y) => y !== 'GET')).toEqual([]);
    const ayni = etiketli(kok, FIYAT)!;
    expect([ayni.value, ayni.getAttribute('aria-invalid'), cubuk(kok) !== null]).toEqual(['-5', 'true', true]);
    kapat();
  });
  it('100\'ü aşan iskonto sunucuya gitmez; girilenler durur, ileti çıkar', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    await vi.waitFor(() => expect(etiketli(kok, FIYAT)).not.toBeNull());
    reactYaz(etiketli(kok, FIYAT)!, '12');
    digerAyrintilariAc(kok);
    await vi.waitFor(() => expect(etiketli(kok, 'Örnek Kartlı Firma: İskonto %')).not.toBeNull());
    reactYaz(etiketli(kok, 'Örnek Kartlı Firma: İskonto %')!, '150');
    bas(dugmesi(kok, 'Teklifi kaydet')!);
    await new Promise((bitti) => { setTimeout(bitti, 0); });
    expect(istekler.filter((y) => y !== 'GET')).toEqual([]);
    // İleti kaydet çubuğunda firma adıyla yazar (giriş kipinde bildirim balonu kaydet düğmesini örtmesin diye yok).
    expect(cubuk(kok)?.textContent).toContain('Örnek Kartlı Firma: Yüzde 0 ile 100 arasında olur.');
    expect([etiketli(kok, 'Örnek Kartlı Firma: İskonto %')!.value, etiketli(kok, FIYAT)!.value]).toEqual(['150', '12']);
    kapat();
  });
});
