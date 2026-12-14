import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import '../merkez/store.ts';
import { V } from '../merkez/store.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { YAZAN_OTURUM, ekranliBagla, talebiAc, talepYuklendi, testOturumuYaz } from '../merkez/test-ekrani.ts';

const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000000431', no: 'ORN-ST-2026-431', baslik: 'ORN-Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'ORN-Deneme Kişi',
  teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '',
  agirliklar: null, kalemler: [{ id: '00000000-0000-4000-8000-0000000004c1', katalogId: null, ad: 'ORN-Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [{ firmaId: 41, gonderim: '2026-10-12', sonTarih: '2026-10-15' }], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
};
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'ORN-Deneme Alıcı' }, talepler: [TALEP], tedarikciler: [{
    firmaId: 41, ad: 'ORN-Deneme Tedarikçi', vergiNo: null, yetkili: null, telefon: null, eposta: null, sehir: null, firmaAktif: true, firmaSurum: null,
    durum: 'aktif', kaliteDurumu: null, puan: null, notlar: '', kategoriler: [], degerlendirmeler: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z',
  } as unknown as AcilisCevabi['tedarikciler'][number]], katalog: [], firmaKartlari: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const json = (govde: unknown) => new Response(JSON.stringify(govde), { status: 200, headers: { 'content-type': 'application/json' } });

afterEach(() => { testOturumuYaz(null); window.history.replaceState(null, '', '/'); vi.unstubAllGlobals(); document.body.innerHTML = ''; V.status = 'open'; V.tab = null; });



// 4467 D4b (kullanıcı 05:10Z "adım adım olan bu eski tasarımdı bunu kaldır", S1 a): talep sayfası sadedir. Başlıkta talep adı, tek satır
// kısa bilgi, tek ana düğme ve işlemler menüsü; gövdede kalemler ve geçmiş. Teklif toplamaya menüden elle gidilir. Yazma yetkisi
// olmayan yalnız gezinir.
const OKUYAN_OTURUM = { id: 8, ad: 'ORN-Deneme Okuyan', islemler: ['satin-alma.oku'] } as unknown as Kullanici;
async function ac(oturum: Kullanici, yazar: boolean) {
  vi.stubGlobal('fetch', vi.fn(async (adres: string) => (String(adres).includes('/cizimler') ? json({ cizimler: [], kaldirilanlar: [] }) : json(ACILIS))));
  testOturumuYaz(oturum);
  V.status = 'all';
  const kok = document.createElement('div');
  document.body.append(kok);
  const gidilen: string[] = [];
  const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', yazar, git: (a) => { gidilen.push(a); } });
  await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
  talebiAc(TALEP.id);
  await vi.waitFor(() => expect(kok.querySelector('.sa-sade-talep')).not.toBeNull());
  return { kok, kapat, gidilen };
}
const diger = (kok: HTMLElement) => kok.querySelector<HTMLButtonElement>(`button[aria-label="${TALEP.baslik}: diğer işlemler"]`);
const birincil = (kok: HTMLElement) => kok.querySelector('.tc-sbaslik .tc-dugme-birincil')?.textContent?.trim() ?? null;
const menu = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
const oge = (ad: string) => menu().find((x) => x.textContent?.includes(ad));

describe('sade talep sayfası (ekran)', () => {
  it('yazan: başlıkta kısa bilgi ve menü; gövdede kalemler ve geçmiş, adım ve bölüm yok; Teklifleri aç teklif toplamaya gider', async () => {
    const { kok, kapat, gidilen } = await ac(YAZAN_OTURUM, true);
    expect(kok.querySelector('.tc-sbaslik-ad')?.textContent).toBe(TALEP.baslik);
    expect(kok.querySelector('.sa-tek-bilgi .sa-tek-no')?.textContent).toBe(TALEP.no);
    expect(kok.querySelector('ol[aria-label="Talebin adımları"], .sa-ekran-simdi, [data-tek-bolum]')).toBeNull();
    expect(kok.querySelector('.sa-sade-talep')?.textContent).toContain('ORN-Deneme kalem');
    expect(kok.querySelector('[data-sa-gecmis] h2')?.textContent).toBe('Geçmiş');

    diger(kok)!.click();
    await vi.waitFor(() => expect(oge('Çizimler')).toBeTruthy());
    const adlar = menu().map((x) => x.textContent?.trim() ?? '');
    // Sıra: yazma işlemleri, Çizimler, Teklifleri aç, adım düğmeleri; tehlikeli işlemler en sonda. Geçmiş menüde değil, sayfada.
    expect(adlar.slice(0, 4)).toEqual(['Talebi düzenle', 'Teklif iste', 'Çizimler', 'Teklifleri aç']);
    expect(adlar.at(-1)).toBe('Talebi iptal et');
    // Teklif bekleyen talepte sıradaki iş (Teklifleri gir) başlığın ana düğmesi; gezinme düğmesi (Hatırlat) menüde.
    expect(birincil(kok)).toBe('Teklifleri gir');
    expect(adlar).toContain('Hatırlat');
    expect(adlar).not.toContain('Geçmiş');
    oge('Teklifleri aç')!.click();
    await vi.waitFor(() => expect(gidilen.some((a) => a.startsWith(`/satin-alma/teklifler?talep=${TALEP.id}&bolum=quotes`))).toBe(true));
    kapat();
  });

  it('yalnız okuyan: yazma işlemleri ve Kalemleri düzenle yok; Çizimler ve Teklifleri aç kalır', async () => {
    const { kok, kapat } = await ac(OKUYAN_OTURUM, false);
    expect(kok.querySelector('[data-act="edit-request"]')).toBeNull();
    diger(kok)!.click();
    await vi.waitFor(() => expect(oge('Çizimler')).toBeTruthy());
    const adlar = menu().map((x) => x.textContent?.trim() ?? '');
    expect(adlar).toContain('Teklifleri aç');
    for (const ad of ['Talebi düzenle', 'Teklif iste', 'Talebi iptal et', 'Talebi sil', 'Teklifleri gir']) expect(adlar).not.toContain(ad);
    // Adım düğmelerinden yalnız gezinme kalır: yazma işi (Teklifleri gir) ana düğme de değildir, gezinme (Hatırlat) menüdedir.
    expect(birincil(kok)).toBeNull();
    expect(adlar).toContain('Hatırlat');
    oge('Çizimler')!.click();
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"][aria-labelledby]')?.textContent).toContain(`${TALEP.no} çizimleri`));
    kapat();
  });
});
