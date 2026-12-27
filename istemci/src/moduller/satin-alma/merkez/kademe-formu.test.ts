import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { YAZAN_OTURUM, ekranliBagla, talebiAc, talepYuklendi, sekme, testOturumuYaz } from './test-ekrani.ts';
import { S, V } from './store.ts';
import { TEKLIF_KILIDI } from './teklif-kilidi.ts';
import type { PurchaseRequest } from './tipler.ts';
import { quoteModal } from './ui.ts';

const K1 = '00000000-0000-4000-8000-0000000000c1';
const Q1 = '00000000-0000-4000-8000-0000000000d1';
const talep: Talep = {
  id: '00000000-0000-4000-8000-000000000181', no: 'ST-2026-181', baslik: 'Deneme talep', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null, acanKisiId: 5,
  oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'degerlendirme', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'Deneme kalem', ozellik: '', miktar: '10', birim: 'adet', kategori: '' }],
  teklifIstekleri: [], teklifler: [], karar: null, onaylar: [], hareketler: [], senaryolar: [], surum: 1, olusturma: '2026-10-12T08:00:00.000Z', guncelleme: '2026-10-12T08:00:00.000Z',
};
const kademeliTeklif: Talep['teklifler'][number] = {
  id: Q1, firmaId: 41, tedarikciAdi: 'Örnek Kartlı Firma', teklifTarihi: '2026-10-12', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0', nakliye: '0', digerMasraf: '0',
  teslimSekli: '', nakliyeDahil: true, terminGun: null, vadeGun: 0, avansYuzdesi: '0', garantiAy: null, teknikUygun: true, notlar: '', ilkToplam: '80', revizyon: 0,
  fiyatlar: [{ kalemId: K1, birimFiyat: '10', basamaklar: [{ esik: '10', birimFiyat: '8' }, { esik: '50', birimFiyat: '6.5' }] }],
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

const yazilanlar: Talep[] = [];
const bildirimler: string[] = [];
const bildirim = { bildir: (_ton: string, mesaj: string) => { bildirimler.push(mesaj); return bildirimler.length; }, kaldir: () => {} };
let sira = 0;
// 4442: kademeli fiyat tek teklif formunda girilir (eski toplu tablo kalktı); form teklif tablosunun firma satırından açılır.
async function ac(teklifler: Talep['teklifler']): Promise<{ kok: HTMLElement; t: Talep }> {
  const t: Talep = { ...talep, id: `00000000-0000-4000-8000-00000000018${++sira}`, teklifler, teklifIstekleri: [{ firmaId: 41, gonderim: '2026-10-12' }, { firmaId: 42, gonderim: '2026-10-12' }] as Talep['teklifIstekleri'] };
  const veri: AcilisCevabi = { ...acilis, talepler: [t] };
  yazilanlar.length = 0;
  bildirimler.length = 0;
  vi.stubGlobal('fetch', vi.fn(async (_adres: string, i?: RequestInit) => {
    if ((i?.method ?? 'GET') !== 'GET') { const g = JSON.parse(String(i!.body)) as Talep; yazilanlar.push(g); return new Response(JSON.stringify({ ...t, ...g, surum: 2 }), { status: 200, headers: { 'content-type': 'application/json' } }); }
    return new Response(JSON.stringify(veri), { status: 200, headers: { 'content-type': 'application/json' } });
  }));
  Element.prototype.scrollIntoView = () => {};
  window.scrollTo = () => {};
  testOturumuYaz(YAZAN_OTURUM);
  const kok = document.createElement('div');
  document.body.append(kok);
  ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {}, bildirim });
  await vi.waitFor(() => expect(talepYuklendi(t.id)).toBe(true));
  talebiAc(t.id);
  await vi.waitFor(() => expect(sekme(kok, 'quotes')).not.toBeNull());
  sekme(kok, 'quotes')!.click();
  return { kok, t };
}
async function formAc(teklifler: Talep['teklifler']): Promise<void> {
  const { t } = await ac(teklifler);
  const r = S.requests[t.id]!;
  quoteModal(r, r.quotes[0] ?? null, r.quotes[0] ? undefined : '41');
  await vi.waitFor(() => expect(document.querySelector('#qform')).not.toBeNull());
}
const yaz = (secici: string, deger: string) => {
  const i = document.querySelector<HTMLInputElement>(secici)!;
  i.value = deger;
  i.dispatchEvent(new Event('input', { bubbles: true }));
};
const bas = (secici: string) => { document.querySelector<HTMLElement>(secici)!.click(); };
const bekle = () => new Promise((bitti) => { setTimeout(bitti, 0); });
const kaydet = async () => { bas('[data-act="save-quote"]'); await bekle(); };
const satirTutari = () => document.querySelector(`[data-line="${K1}"]`)!.textContent ?? '';
const basamaklar = () => [...document.querySelectorAll<HTMLInputElement>('#qform [data-tmin], #qform [data-tprice]')].map((i) => i.value);

describe('3181: tek teklif formunda kademeli fiyat (4442)', () => {
  it('Kademe ekle satır açar ve eşik kutusuna geçer; tutar geçerli basamaktan hesaplanır, basamak kayda gider', async () => {
    await formAc([]);
    yaz(`[data-price="${K1}"]`, '10');
    expect(satirTutari()).toContain('100');
    bas(`[data-act="add-tier"][data-k="${K1}"]`);
    expect(document.activeElement).toBe(document.querySelector(`[data-tmin="${K1}"][data-ti="0"]`));
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '10');
    yaz(`[data-tprice="${K1}"][data-ti="0"]`, '8');
    // 10 adet "10 ve üstü" basamağına düşer: 10 x 8.
    expect(satirTutari()).toContain('80');
    // Ulaşılmayan basamak tabanı değiştirmez.
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '11');
    expect(satirTutari()).toContain('100');
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '10');
    await kaydet();
    expect(yazilanlar).toHaveLength(1);
    expect(yazilanlar[0]!.teklifler[0]!.fiyatlar).toEqual([expect.objectContaining({ kalemId: K1, birimFiyat: '10', basamaklar: [{ esik: '10', birimFiyat: '8' }] })]);
  });

  it('5259: masrafın iki kutusu; para birimi yanlarında yazar, eski kayıt dokunulmadan boş gider, ayrılınca ikisi de gider', async () => {
    await formAc([{ ...kademeliTeklif, digerMasraf: '170', baskaMasraf: null }]);
    const deger = (s: string) => document.querySelector<HTMLInputElement>(s)!.value;
    const paralar = () => [...document.querySelectorAll('#qform [data-q-para]')].map((x) => x.textContent);
    expect([deger('#q-other'), deger('#q-third'), paralar()]).toEqual(['170', '', ['TRY', 'TRY', 'TRY']]);
    yaz('#q-note', 'ORN not');
    await kaydet();
    expect(yazilanlar.at(-1)!.teklifler[0]).toMatchObject({ digerMasraf: '170', baskaMasraf: null });

    await formAc([{ ...kademeliTeklif, digerMasraf: '170', baskaMasraf: null }]);
    yaz('#q-other', '50'); yaz('#q-third', '120');
    await kaydet();
    expect(yazilanlar.at(-1)!.teklifler[0]).toMatchObject({ digerMasraf: '50', baskaMasraf: '120' });

    await formAc([]);
    yaz(`[data-price="${K1}"]`, '10'); yaz('#q-other', '50');
    await kaydet();
    expect(yazilanlar.at(-1)!.teklifler[0]).toMatchObject({ digerMasraf: '50', baskaMasraf: '0' });

    // Eksi tutar kaydedilmez: form açık kalır, hatalı kutu işaretlenir.
    await formAc([]);
    yaz(`[data-price="${K1}"]`, '10'); yaz('#q-third', '-1');
    await kaydet();
    expect([yazilanlar.length, document.querySelector('#q-third')?.getAttribute('aria-invalid')]).toEqual([0, 'true']);
  });

  it('yarım basamak, sıfır eşik ve tekrar eden eşik kaydedilmez; form açık kalır', async () => {
    await formAc([]);
    yaz(`[data-price="${K1}"]`, '10');
    bas(`[data-act="add-tier"][data-k="${K1}"]`);
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '10');
    await kaydet();
    expect(bildirimler.at(-1)).toMatch(/Her basamağa/);
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '0');
    yaz(`[data-tprice="${K1}"][data-ti="0"]`, '8');
    await kaydet();
    expect(bildirimler.at(-1)).toMatch(/Her basamağa/);
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '10');
    bas(`[data-act="add-tier"][data-k="${K1}"]`);
    yaz(`[data-tmin="${K1}"][data-ti="1"]`, '10');
    yaz(`[data-tprice="${K1}"][data-ti="1"]`, '7');
    await kaydet();
    expect(bildirimler.at(-1)).toMatch(/Aynı eşik/);
    expect(yazilanlar).toEqual([]);
    expect(document.querySelector<HTMLInputElement>(`[data-tprice="${K1}"][data-ti="1"]`)!.value).toBe('7');
  });

  it('5270: form açıkken karar onaylanır ya da talep iptal edilirse kaydedilmez; neden söylenir, form ve yazılanlar kalır', async () => {
    const karar = { mode: 'single', quoteId: Q1, reason: '', by: '', decidedAt: '', approvals: [{ id: 'a1', decision: 'approved', by: 'u', name: 'ORN', at: 1, note: '' }] };
    for (const [ek, ileti] of [[{ status: 'approval', award: karar }, TEKLIF_KILIDI.onayli], [{ status: 'cancelled' }, TEKLIF_KILIDI.iptal]] as const) {
      await formAc([kademeliTeklif]);
      yaz(`[data-price="${K1}"]`, '99');
      const id = V.id!;
      S.requests[id] = { ...S.requests[id]!, ...ek } as PurchaseRequest;
      await kaydet();
      expect([bildirimler.at(-1), yazilanlar.length, document.querySelector<HTMLInputElement>(`[data-price="${K1}"]`)?.value]).toEqual([ileti, 0, '99']);
      document.body.innerHTML = '';
    }
  });

  it('kayıtlı kademeli teklif basamaklarıyla açılır; en çok dört ek basamak; kaldırılan basamak kayıttan silinir', async () => {
    await formAc([kademeliTeklif]);
    expect(basamaklar()).toEqual(['10', '8', '50', '6,5']);
    expect(satirTutari()).toContain('80');
    for (let i = 0; i < 2; i++) bas(`[data-act="add-tier"][data-k="${K1}"]`);
    expect(document.querySelector('[data-act="add-tier"]')).toBeNull();
    for (const ti of [3, 2, 1]) bas(`[data-act="rm-tier"][data-k="${K1}"][data-ti="${ti}"]`);
    await kaydet();
    expect(yazilanlar[0]!.teklifler[0]!.fiyatlar[0]!.basamaklar).toEqual([{ esik: '10', birimFiyat: '8' }]);
  });

  it('bütün basamakları kaldırılan kalem boş listeyle gider (sunucu siler)', async () => {
    await formAc([kademeliTeklif]);
    for (const ti of [1, 0]) bas(`[data-act="rm-tier"][data-k="${K1}"][data-ti="${ti}"]`);
    expect(satirTutari()).toContain('100');
    await kaydet();
    expect(yazilanlar[0]!.teklifler[0]!.fiyatlar[0]!.basamaklar).toEqual([]);
  });

  it('ortadaki basamak kaldırılınca o basamak gider, ötekiler değerleriyle kalır', async () => {
    await formAc([kademeliTeklif]);
    bas(`[data-act="add-tier"][data-k="${K1}"]`);
    yaz(`[data-tmin="${K1}"][data-ti="2"]`, '100');
    yaz(`[data-tprice="${K1}"][data-ti="2"]`, '5');
    bas(`[data-act="rm-tier"][data-k="${K1}"][data-ti="1"]`);
    expect(basamaklar()).toEqual(['10', '8', '100', '5']);
    bas(`[data-act="rm-tier"][data-k="${K1}"][data-ti="0"]`);
    expect(basamaklar()).toEqual(['100', '5']);
    await kaydet();
    expect(yazilanlar[0]!.teklifler[0]!.fiyatlar[0]!.basamaklar).toEqual([{ esik: '100', birimFiyat: '5' }]);
  });

  it('eksi basamak eşiği ya da fiyatı kaydedilmez', async () => {
    await formAc([]);
    yaz(`[data-price="${K1}"]`, '10');
    bas(`[data-act="add-tier"][data-k="${K1}"]`);
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '10');
    yaz(`[data-tprice="${K1}"][data-ti="0"]`, '-8');
    await kaydet();
    expect(yazilanlar).toHaveLength(0);
    yaz(`[data-tprice="${K1}"][data-ti="0"]`, '8');
    yaz(`[data-tmin="${K1}"][data-ti="0"]`, '-10');
    await kaydet();
    expect(yazilanlar).toHaveLength(0);
  });

  it('formda düğme yazılıdır: Kademe ekle; tablodaki düzenle girişinde "Kademe ve alternatif" formu açar', async () => {
    const { kok } = await ac([kademeliTeklif]);
    const duzenle = () => kok.querySelector<HTMLElement>('[aria-label="Örnek Kartlı Firma teklifini düzenle"]');
    await vi.waitFor(() => expect(duzenle()).not.toBeNull());
    duzenle()!.click();
    // 4451: Düzenle tablonun girişini açar; kademe tek teklif formundadır, girişin çubuğundan açılır.
    const kademe = () => [...kok.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === 'Kademe ve alternatif');
    await vi.waitFor(() => expect(kademe()).toBeDefined());
    kademe()!.click();
    await vi.waitFor(() => expect(document.querySelector('[data-act="add-tier"]')).not.toBeNull());
    expect(document.querySelector('[data-act="add-tier"]')!.textContent).toBe('Kademe ekle');
  });

  it('teklif tablosunda en iyi fiyat geçerli basamaktan seçilir', async () => {
    const ikinci: Talep['teklifler'][number] = { ...kademeliTeklif, id: '00000000-0000-4000-8000-0000000000d2', firmaId: 42, tedarikciAdi: 'Örnek Kartlı İkinci', ilkToplam: '90', fiyatlar: [{ kalemId: K1, birimFiyat: '9', basamaklar: [] }] };
    const { kok } = await ac([kademeliTeklif, ikinci]);
    await vi.waitFor(() => expect(kok.querySelectorAll('[data-en-iyi]').length).toBeGreaterThan(0));
    const enIyiler = [...kok.querySelectorAll('[data-en-iyi]')].map((h) => h.textContent ?? '');
    // Talep 10 adet: birinci firmada 10 ve üstü basamağı 8, ikinci firma 9.
    expect(enIyiler.some((m) => m.includes('8,00') && m.includes('10 adet ve üstü basamak'))).toBe(true);
    expect(enIyiler.some((m) => m.includes('9,00'))).toBe(false);
  });
});
