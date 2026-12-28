import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, dugmesi, ekranliBagla, firmaIslemi, testOturumuYaz } from './test-ekrani.ts';
import { merkezAc } from './bagla.ts';
import type { BelgeEpostasiAcilisi } from './belge-epostasi-kopru.ts';

// 4425 E6: teklif istenmiş tedarikçinin e-posta işlemi köprü kuruluyken (satın almayı yazan, belge e-postası açık) belge e-postası
// penceresini o talep ve firmayla açar. İşlem karşılaştırmada tedarikçinin menüsündedir; köprü yokken e-posta taslağını açar.
const ted = (firmaId: number, ad: string) => ({
  firmaId, ad, vergiNo: null, yetkili: null, telefon: null, eposta: 'orn@ornek.invalid', sehir: null, firmaAktif: true, firmaSurum: null,
  durum: 'aktif', kaliteDurumu: null, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z',
}) as unknown as AcilisCevabi['tedarikciler'][number];
const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000000501', no: 'ST-2026-021', baslik: 'ORN- e-posta', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN- Kişi', teslimYontemi: null,
  uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'teklif_isteniyor', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: '00000000-0000-4000-8000-0000000005c1', katalogId: null, ad: 'ORN- Kalem', ozellik: '', miktar: '2', birim: 'adet', kategori: '' }],
  teklifIstekleri: [{ firmaId: 41, gonderim: '2026-11-18', sonTarih: '2026-11-21' }], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1,
  olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
} as unknown as Talep;
const ACILIS = {
  kullanici: { id: 7, ad: 'ORN- Alıcı' }, talepler: [TALEP], tedarikciler: [ted(41, 'ORN- Tedarik A')], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 3, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
} as unknown as AcilisCevabi;

afterEach(() => { vi.unstubAllGlobals(); testOturumuYaz(null); document.body.innerHTML = ''; });

describe('4425 E6 teklif toplamada belge e-postası', () => {
  it.each([[false], [true]])('köprü kurulu: %s; işlem köprüyle pencereyi talep ve firmayla açar, köprüsüz taslağı açar', async (kurulu) => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(ACILIS), { status: 200, headers: { 'content-type': 'application/json' } })));
    Element.prototype.scrollIntoView = () => undefined;
    window.scrollTo = () => undefined;
    testOturumuYaz(YAZAN_OTURUM);
    const acilanlar: BelgeEpostasiAcilisi[] = [];
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, {
      rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, ...(kurulu ? { belgeEpostasi: (a: BelgeEpostasiAcilisi) => { acilanlar.push(a); } } : {}),
    });
    merkezAc({ talep: TALEP.id, bolum: 'rfq' });
    await vi.waitFor(() => expect(dugmesi(kok, 'ORN- Tedarik A işlemleri')).not.toBeNull());
    firmaIslemi(kok, 'ORN- Tedarik A', 'Teklif isteme e-postası');
    if (!kurulu) {
      expect(acilanlar).toEqual([]);
      await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Alıcı: orn@ornek.invalid'));
    } else {
      expect(acilanlar).toEqual([{ tur: 'teklif-talebi', talepId: TALEP.id, firmaId: 41, firma: 'ORN- Tedarik A' }]);
    }
    kapat();
  });
});
