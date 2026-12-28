import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, acikPencere, alan, bas, dugmesi, ekranliBagla, firmaIslemi, hucreyiAc, karsilastirma, reactYaz, talebiAc, talepYuklendi, sekme, testOturumuYaz } from './test-ekrani.ts';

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
  await vi.waitFor(() => expect(karsilastirma(kok)).not.toBeNull());
  return { kok, kapat };
}
const FIRMA = 'Örnek Kartlı Firma';
const kaydet = async () => { bas(dugmesi(acikPencere()!, 'Kaydet')!); await new Promise((bitti) => { setTimeout(bitti, 0); }); };

describe('teklif girişinde sınır dışı değer (TMI A5)', () => {
  it('kalem formu: eksi fiyat ve 100\'ü aşan iskonto sunucuya gitmez; form açık kalır, yazılanlar durur, hatalı kutu işaretlenir', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    hucreyiAc(kok, 'Deneme kalem', FIRMA);
    reactYaz(alan(acikPencere()!, 'Birim fiyat')!, '-5');
    await kaydet();
    const fiyat = alan(acikPencere()!, 'Birim fiyat')!;
    expect([fiyat.value, fiyat.getAttribute('aria-invalid')]).toEqual(['-5', 'true']);
    reactYaz(fiyat, '12');
    reactYaz(alan(acikPencere()!, 'İskonto %')!, '150');
    await kaydet();
    expect(istekler.filter((y) => y !== 'GET')).toEqual([]);
    expect(acikPencere()!.textContent).toContain('İskonto 100’ü aşamaz.');
    expect([alan(acikPencere()!, 'Birim fiyat')!.value, alan(acikPencere()!, 'İskonto %')!.value]).toEqual(['12', '150']);
    kapat();
  });
  it('teklif koşulları: 100\'ü aşan genel iskonto sunucuya gitmez; pencere açık kalır, neden yazar', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    firmaIslemi(kok, FIRMA, 'Teklif gir');
    reactYaz(alan(acikPencere()!, 'Deneme kalem')!, '12');
    reactYaz(alan(acikPencere()!, 'Genel iskonto %')!, '150');
    await kaydet();
    expect(istekler.filter((y) => y !== 'GET')).toEqual([]);
    expect(acikPencere()!.textContent).toContain('Yüzde 0 ile 100 arasında olur.');
    expect([alan(acikPencere()!, 'Deneme kalem')!.value, alan(acikPencere()!, 'Genel iskonto %')!.value]).toEqual(['12', '150']);
    kapat();
  });
});
