import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, bas, dugmesi, ekranliBagla, talebiAc, talepYuklendi, sekme, testOturumuYaz } from './test-ekrani.ts';
import { S, V } from './store.ts';
import { quoteModal } from './ui.ts';

const talep: Talep = {
  id: '00000000-0000-4000-8000-000000000101', no: 'ST-2026-001', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000000c1', katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
};
const acilis: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [talep], tedarikciler: [], katalog: [],
  firmaKartlari: [{ id: 41, ad: 'Örnek Kartlı Firma' }, { id: 42, ad: 'Örnek Kartlı İkinci' }],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; V.status = 'open'; });

async function ac(durum: Talep['durum']): Promise<{ kok: HTMLElement; kapat: () => void }> {
  const veri: AcilisCevabi = { ...acilis, talepler: [{ ...talep, durum }] };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(veri), { status: 200, headers: { 'content-type': 'application/json' } })));
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  // Varsayılan "Açık" sekmesi sipariş verilmiş talebi göstermez; satır önceki testin belleğine değil bu testin verisine dayansın.
  V.status = 'all';
  testOturumuYaz(YAZAN_OTURUM);
  const kok = document.createElement('div');
  document.body.append(kok);
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
  await vi.waitFor(() => expect(talepYuklendi(talep.id)).toBe(true));
  talebiAc(talep.id);
  await vi.waitFor(() => expect(sekme(kok, 'quotes')).not.toBeNull());
  sekme(kok, 'quotes')!.click();
  return { kok, kapat };
}
const grubu = (secici: HTMLSelectElement | null) => {
  const grup = secici!.querySelector<HTMLOptGroupElement>('optgroup')!;
  return { etiket: grup.label, secenekler: [...grup.querySelectorAll('option')].map((o) => [o.value, o.textContent]), kayitsiz: secici!.querySelector('option[value="__new"]') !== null };
};
const BEKLENEN = { etiket: 'Firma kartlarından', secenekler: [['41', 'Örnek Kartlı Firma'], ['42', 'Örnek Kartlı İkinci']], kayitsiz: true };

describe('teklif ekranında firma kartlarından tedarikçi seçimi', () => {
  it('Tedarikçi ekle penceresinde, kayıtlı tedarikçi yokken firma kartları ayrı grupta gelir; kayıtsız (adla) seçenek yok (4442 varsayım 3)', async () => {
    const { kok, kapat } = await ac('degerlendirme');
    await vi.waitFor(() => expect(dugmesi(kok, 'Tedarikçi ekle')).not.toBeNull());
    bas(dugmesi(kok, 'Tedarikçi ekle')!);
    const pencere = () => document.querySelector<HTMLElement>('[role="dialog"]');
    await vi.waitFor(() => expect(pencere()?.textContent).toContain('Firma kartlarından'));
    const grup = [...pencere()!.querySelectorAll('h4')].find((h) => h.textContent === 'Firma kartlarından')!;
    const kutular = [...grup.nextElementSibling!.querySelectorAll('label')].map((l) => l.textContent);
    expect({ etiket: grup.textContent, secenekler: kutular, kayitsiz: /adla|kayıtsız/i.test(pencere()!.textContent ?? '') })
      .toEqual({ etiket: BEKLENEN.etiket, secenekler: BEKLENEN.secenekler.map((x) => x[1]), kayitsiz: false });
    kapat();
  });

  it('tek teklif formunun tedarikçi seçicisinde de aynı gruplu liste gelir', async () => {
    const { kapat } = await ac('siparis_verildi');
    // 4442: tek teklif formu tablonun firma satırından açılır; teklifsiz sipariş verilmiş talepte form doğrudan açılır.
    await vi.waitFor(() => expect(S.requests[talep.id]).toBeDefined());
    quoteModal(S.requests[talep.id]!);
    expect(grubu(document.querySelector('#q-sup'))).toEqual(BEKLENEN);
    // 4418 D8: formun üstü ortak form ızgarasında; tedarikçi yarım, tarih, para birimi ve iskonto kısa hücre, kur yarım ve sonda (yalnız dövizde görünür; TL'de boşluğu satır ortasında kalmasın).
    const hucre = (id: string) => document.querySelector(`#${id}`)?.closest('.tc-fhucre')?.className;
    expect(document.querySelector('#qform > .tc-fizgara-kap > .tc-fizgara')).not.toBeNull();
    expect(['q-sup', 'q-newsup', 'q-date', 'q-valid', 'q-cur', 'q-disc', 'q-fx'].map(hucre)).toEqual([
      'tc-fhucre tc-fhucre-yarim', 'tc-fhucre tc-fhucre-yarim', 'tc-fhucre tc-fhucre-kisa', 'tc-fhucre tc-fhucre-kisa', 'tc-fhucre tc-fhucre-kisa', 'tc-fhucre tc-fhucre-kisa', 'tc-fhucre tc-fhucre-yarim',
    ]);
    expect([...document.querySelectorAll('#qform .tc-fizgara > .tc-fhucre')].at(-1)?.id).toBe('q-fx-wrap');
    kapat();
  });
});
