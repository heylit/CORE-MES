import { afterEach, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import { S, V } from './store.ts';
import { evaluate } from './calc.ts';
import { secimFormu, taslak } from './karar-matrisi.ts';
import { closeModal } from './ui.ts';
import { YAZAN_OTURUM, ekranliBagla, talepYuklendi, testOturumuYaz } from './test-ekrani.ts';

// Kararı verilmemiş talep: onay formu, seçilen tekliflerin önizlemesidir. Kayıtlar uydurmadır.
const T = '00000000-0000-4000-8000-000000528400', K = '00000000-0000-4000-8000-000000528401', K2 = '00000000-0000-4000-8000-000000528402', Q = '00000000-0000-4000-8000-0000005284a1';
const TALEP: Talep = {
  id: T, no: 'ST-ORN-5284', baslik: 'ORN alımı', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null, teklifIstekleri: [], karar: null, onaylar: [], hareketler: [], senaryolar: [],
  kalemler: [{ id: K, katalogId: null, ad: 'ORN-MIL-20', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }, { id: K2, katalogId: null, ad: 'ORN-PUL-8', ozellik: '', miktar: '5', birim: 'adet', kategori: '' }],
  teklifler: [{ id: Q, firmaId: 3, tedarikciAdi: 'ORN Tedarik', teklifTarihi: '2026-12-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0',
    teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K, birimFiyat: '10' }, { kalemId: K2, birimFiyat: '4' }] }],
  surum: 3, olusturma: '2026-12-01T08:00:00.000Z', guncelleme: '2026-12-06T08:00:00.000Z',
};
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'ORN Alıcı' }, talepler: [TALEP], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const LOGO = 'data:image/png;base64,iVBORw0KGgo=';
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });

let kapat: (() => void) | null = null;
afterEach(() => { kapat?.(); kapat = null; vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; V.page = 'dash'; V.id = null; });

it('5284: onay formu ilk basışta açılır; logo okunamazsa logosuz açılır ve istek yinelenmez, sonraki açılışta yeniden denenir', async () => {
  let logoCevabi = () => json({ kod: 'SUNUCU', mesaj: 'Deneme' }, 500), logoIstegi = 0;
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
    if (adres === '/api/kurum-logosu') { logoIstegi += 1; return logoCevabi(); }
    return adres.startsWith('/api/satin-alma-acilis') ? json(ACILIS) : json({}, 404);
  }));
  window.scrollTo = () => undefined;
  testOturumuYaz(YAZAN_OTURUM);
  const kok = document.createElement('div');
  document.body.append(kok);
  kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
  await vi.waitFor(() => expect(talepYuklendi(T)).toBe(true));
  V.id = T;
  const form = () => document.querySelector<HTMLElement>('#modal-root .doc-onay-formu');
  const ac = async () => { closeModal(); secimFormu(S.requests[T]!); await vi.waitFor(() => expect(form()).not.toBeNull()); return form()!; };

  // Karara girmeyen kalem forma yazılmaz ama kaldığı söylenir.
  taslak(S.requests[T]!, evaluate(S.requests[T]!)).dahil[K2] = false;
  const logosuz = await ac();
  expect(logosuz.textContent).toContain('Kalan 1 kalem bu karara girmiyor');
  expect(logosuz.textContent).toContain('ORN-MIL-20');
  expect(logosuz.querySelector('img')).toBeNull();
  await new Promise((c) => { setTimeout(c, 50); });
  expect(logoIstegi).toBe(1);

  // Logo gelmeden sayfadan çıkılırsa form başka sayfanın üstüne açılmaz.
  closeModal();
  secimFormu(S.requests[T]!);
  V.id = null;
  await new Promise((c) => { setTimeout(c, 50); });
  expect([logoIstegi, form()]).toEqual([2, null]);
  V.id = T;

  logoCevabi = () => json({ logo: LOGO });
  expect((await ac()).querySelector('img')?.getAttribute('src')).toBe(LOGO);
  await ac();
  expect(logoIstegi).toBe(3);
});
