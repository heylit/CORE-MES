import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AcilisCevabi, SiparisTakibiCevabi, Talep } from '#paylasilan/sozlesme/satin-alma.ts';
import type { SiparisIrsaliyeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { SiparisLogoOzetiCevabi } from '#paylasilan/sozlesme/logo.ts';
// Uygulamadaki yükleme sırası: store önce (store ile taşıyıcı birbirini döngüsel ithal eder).
import './store.ts';
import { ekranliBagla, talebiAc, talepYuklendi, sekme } from './test-ekrani.ts';
import { takibiUnut } from './takip.ts';

const K1 = '00000000-0000-4000-8000-000000000011';
const K2 = '00000000-0000-4000-8000-000000000012';
const QA = '00000000-0000-4000-8000-0000000000a1';
// Firma, kalem ve belge adları uydurmadır.
const TALEP: Talep = {
  id: '00000000-0000-4000-8000-000000000001', no: 'ST-2026-001', baslik: 'Deneme çubuk alımı', birim: null, talepEdenKisiId: 5, talepEdenAdi: 'Deneme Kişi', teslimYontemi: null, uretimEmriId: null, uretimEmriNo: null,
  acanKisiId: 5, oncelik: 'normal', ihtiyacTarihi: null, notlar: '', durum: 'siparis_verildi', iptalNedeni: '', agirliklar: null,
  kalemler: [{ id: K1, katalogId: null, ad: 'Deneme çubuk', ozellik: '', miktar: '10', birim: 'kg', kategori: '' }],
  teklifIstekleri: [],
  teklifler: [{ id: QA, firmaId: 3, tedarikciAdi: 'Deneme Tedarik', teklifTarihi: '2026-10-05', gecerlilik: null, paraBirimi: 'TRY', kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null,
    teknikUygun: true, notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: [{ kalemId: K1, birimFiyat: '100' }] }],
  karar: {
    mod: 'tek', teklifId: QA, bolunme: [], gerekce: '', kararVerenKisiId: 7, kararVerenAdi: 'Deneme Alıcı', kararTarihi: '2026-10-06', ogrenilenler: '', sabitKurlar: [],
    siparisler: [{ teklifId: QA, no: 'SP-2026-001', siparisNo: '', siparisTarihi: '2026-10-07', beklenenTeslim: null, vadeBaslangici: 'teslim', teslimDurumu: 'bekleniyor', kalite: null, logo: null,
      satirlar: [{ id: 41, kalemId: K1, miktar: '10', birim: 'kg', teslimAlinan: null, sonTeslimTarihi: null, fazlaTeslim: null }] }],
  },
  onaylar: [{ id: '00000000-0000-4000-8000-0000000000d1', zaman: '2026-10-06T10:00:00.000Z', kisiId: 9, kisiAdi: 'Deneme Müdür', sonuc: 'onay', dortGozsuz: false, notlar: '' }],
  hareketler: [], senaryolar: [], surum: 3, olusturma: '2026-10-01T08:00:00.000Z', guncelleme: '2026-10-07T08:00:00.000Z',
};
const ACILIS: AcilisCevabi = {
  kullanici: { id: 7, ad: 'Deneme Alıcı' }, talepler: [TALEP], tedarikciler: [], firmaKartlari: [], katalog: [],
  ayarlar: {
    sirket: '', agirliklar: { maliyet: 60, termin: 20, tedarikci: 10, garanti: 10 }, gecerlilikGun: 15, enAzTeklif: 1, fiyatUyariYuzdesi: '10', kurTarihi: null,
    kurlar: [{ paraBirimi: 'TRY', kur: null, aylikFaizYuzdesi: '3' }], kategoriler: [], birimler: [], onayLimitleri: [], dortGoz: true, surum: 1,
  },
};
const json = (govde: unknown, durum = 200) => new Response(JSON.stringify(govde), { status: durum, headers: { 'content-type': 'application/json' } });

afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = ''; });
// 4467 D4b: talep sayfası sadeleşti; siparişe gidiş siparişin sayfasını açar. Takip orada sekmelerdedir: mal kabul ve irsaliye, fatura ve ödeme.
const spSekme = (kok: HTMLElement, ad: string) => [...kok.querySelectorAll<HTMLElement>('[role="tab"]')].find((x) => x.textContent?.includes(ad)) ?? null;
const bolum = (kok: HTMLElement) => kok.querySelector<HTMLElement>('[data-sp-bolum]');
async function sekmeyeGec(kok: HTMLElement, ad: string, anahtar: string): Promise<HTMLElement> {
  await vi.waitFor(() => expect(spSekme(kok, ad)).not.toBeNull());
  spSekme(kok, ad)!.click();
  await vi.waitFor(() => expect(bolum(kok)?.dataset.spBolum).toBe(anahtar));
  return bolum(kok)!;
}
const planTablosu = (kok: HTMLElement) => [...(bolum(kok)?.querySelectorAll('tbody') ?? [])].find((t) => t.closest('table')?.querySelector('th')?.textContent === 'Ödeme') ?? null;

describe('sipariş takibi ve ödeme planı (kart #1124)', () => {
  // Taban 100, 5 ve üstü 80, 20 ve üstü 60; sipariş miktarı 10. Avans %25, KDV %20: 800 -> 960, avans 240.
  it.each([
    // Sunucunun planıyla aynı kuruş: ara 294.984,82; avans %25 73.746,205 -> 73.746,21, KDV %20 ile 88.495,45; genel 353.981,78.
    { ad: 'avansın yarım kuruşu', mod: 'tek' as const, miktar: '1', fiyat: '294984.82', beklenen: ['88.495,45', '265.486,33'] },
    // Satırlar belge gibi ayrı yuvarlanır: 10 x 7,0303 = 70,30 ve 1 x 17,5324 = 17,53; ara 87,83 (yuvarlanmasa 87,84), genel 105,40.
    { ad: 'satır yuvarlaması belgeyle aynı', mod: 'tek' as const, miktar: '10', fiyat: '7.0303', ikinci: '17.5324', beklenen: ['26,35', '79,05'] },
    { ad: 'karar firmalara bölünmüşken', mod: 'bolunmus' as const, miktar: '10', beklenen: ['240', '720'] },
    { ad: 'tek firmada', mod: 'tek' as const, miktar: '10', beklenen: ['240', '720'] },
    { ad: 'siparişin miktarı sonradan üst kademeye çıkınca', mod: 'tek' as const, miktar: '20', beklenen: ['360', '1.080'] },
  ])('5261: önerilen ödeme planı kademe fiyatından kurulur, $ad', async ({ mod, miktar, fiyat, ikinci, beklenen }: { mod: 'tek' | 'bolunmus'; miktar: string; fiyat?: string; ikinci?: string; beklenen: string[] }) => {
    const talep: Talep = { ...TALEP,
      teklifler: [{ ...TALEP.teklifler[0]!, avansYuzdesi: '25', fiyatlar: [{ kalemId: K1, birimFiyat: fiyat ?? '100', basamaklar: fiyat === undefined ? [{ esik: '5', birimFiyat: '80' }, { esik: '20', birimFiyat: '60' }] : [] }, ...(ikinci === undefined ? [] : [{ kalemId: K2, birimFiyat: ikinci }])] }],
      kalemler: [...TALEP.kalemler, ...(ikinci === undefined ? [] : [{ ...TALEP.kalemler[0]!, id: K2, miktar: '1' }])],
      karar: { ...TALEP.karar!, mod, teklifId: mod === 'tek' ? QA : null, bolunme: mod === 'tek' ? [] : [{ kalemId: K1, teklifId: QA }],
        siparisler: TALEP.karar!.siparisler.map((x) => ({ ...x, satirlar: [...x.satirlar.map((y) => ({ ...y, miktar })), ...(ikinci === undefined ? [] : [{ ...x.satirlar[0]!, id: 42, kalemId: K2, miktar: '1' }])] })) } };
    const takip: SiparisTakibiCevabi = { siparisler: [{ teklifId: QA, satirIdleri: [41], paraBirimi: 'TRY', faturalar: [], kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['20'], odemePlani: [] }] };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = String(adres).replace('/api', '');
      if (yol.endsWith('/siparis-takibi')) return json(takip);
      if (yol.startsWith('/stok/siparis-irsaliyeleri')) return json({ irsaliyeler: [] });
      return json({ ...ACILIS, talepler: [talep] });
    }));
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
    talebiAc(TALEP.id);
    await vi.waitFor(() => expect(sekme(kok, 'order')).not.toBeNull());
    sekme(kok, 'order')!.click();
    await sekmeyeGec(kok, 'Fatura', 'fatura');
    await vi.waitFor(() => { kok.querySelector<HTMLElement>('[data-act="odeme-plani"]')!.click(); expect(document.querySelectorAll('#op-rows tr[data-op-row]')).toHaveLength(2); });
    expect([...document.querySelectorAll<HTMLInputElement>('#op-rows [data-op="tutar"]')].map((x) => x.value)).toEqual(beklenen);
    takibiUnut();
    kapat();
  });

  it('sipariş sekmesinde irsaliye ve fatura satırları ile plan görünür; plan düzenlenip talebin sürümüyle kaydedilir', async () => {
    let takip: SiparisTakibiCevabi = { siparisler: [{ teklifId: QA, satirIdleri: [41], paraBirimi: 'TRY', faturalar: [], kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['0', '1', '10', '20'],
      odemePlani: [{ tur: 'vade', vade: '2026-11-06', yontem: 'banka', tutar: '1000' }] }] };
    const irsaliyeler: SiparisIrsaliyeleriCevabi = { irsaliyeler: [{ siparisSatirId: 41, malKabulId: 3, malKabulNo: 'MK-000003', irsaliyeNo: 'DN-IRS-9', zaman: '2026-10-10T07:00:00.000Z', belgeler: [] }] };
    const istekler: { yontem: string; yol: string; govde: unknown }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (adres: string, i?: RequestInit) => {
      const yol = String(adres).replace('/api', '');
      const yontem = i?.method ?? 'GET';
      const govde = i?.body ? JSON.parse(String(i.body)) as unknown : undefined;
      istekler.push({ yontem, yol, govde });
      if (yol === `/satin-alma-talepleri/${TALEP.id}/siparis-takibi`) return json(takip);
      if (yol === '/stok/siparis-irsaliyeleri?siparisSatirlari=41') return json(irsaliyeler);
      if (yol === `/satin-alma-talepleri/${TALEP.id}/odeme-plani`) {
        const g = govde as { satirlar: SiparisTakibiCevabi['siparisler'][number]['odemePlani'] };
        takip = { siparisler: [{ ...takip.siparisler[0]!, odemePlani: g.satirlar.map((x) => ({ ...x, tutar: String(Number(x.tutar)) })) }] };
        return json(takip);
      }
      return json(ACILIS);
    }));
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
    talebiAc(TALEP.id);
    await vi.waitFor(() => expect(sekme(kok, 'order')).not.toBeNull());
    sekme(kok, 'order')!.click();
    const mk = await sekmeyeGec(kok, 'Mal kabul', 'malkabul');
    await vi.waitFor(() => expect(mk.querySelector('td[data-l="İrsaliye no"]')?.textContent).toBe('DN-IRS-9'));
    expect(mk.querySelector('td[data-l="Mal kabul"]')?.textContent).toBe('MK-000003');
    const fat = await sekmeyeGec(kok, 'Fatura', 'fatura');
    expect(fat.textContent).toContain('Bağlı fatura yok');
    expect(planTablosu(kok)!.textContent).toContain('06.11.2026');

    kok.querySelector<HTMLElement>('[data-act="odeme-plani"]')!.click();
    await vi.waitFor(() => expect(document.querySelectorAll('#op-rows tr[data-op-row]')).toHaveLength(1));
    document.querySelector<HTMLElement>('[data-act="odeme-plani-ekle"]')!.click();
    const satirlar = document.querySelectorAll<HTMLElement>('#op-rows tr[data-op-row]');
    expect(satirlar).toHaveLength(2);
    const alan = (tr: HTMLElement, ad: string) => tr.querySelector<HTMLInputElement | HTMLSelectElement>(`[data-op="${ad}"]`)!;
    alan(satirlar[0]!, 'tur').value = 'avans';
    alan(satirlar[0]!, 'vade').value = '2026-10-07';
    alan(satirlar[0]!, 'tutar').value = '300';
    alan(satirlar[1]!, 'yontem').value = 'cek';
    alan(satirlar[1]!, 'tutar').value = '700';
    document.querySelector<HTMLElement>('[data-act="odeme-plani-kaydet"]')!.click();
    await vi.waitFor(() => expect(planTablosu(kok)?.textContent).toContain('Çek'));
    const yaz = istekler.find((x) => x.yol.endsWith('/odeme-plani'))!;
    expect(yaz.govde).toEqual({ teklifId: QA, surum: 3, satirlar: [
      { tur: 'avans', vade: '2026-10-07', yontem: 'banka', tutar: '300.00' }, { tur: 'vade', vade: '2026-12-06', yontem: 'cek', tutar: '700.00' },
    ] });
    expect(planTablosu(kok)!.textContent).toContain('Avans');

    // 2132-7: KDV oranı değişince plan tekliften o oranla yeniden kurulur; yalnız değişen oran gönderilir.
    kok.querySelector<HTMLElement>('[data-act="odeme-plani"]')!.click();
    await vi.waitFor(() => expect(document.querySelector<HTMLSelectElement>('#op-kdv')).not.toBeNull());
    const kdv = document.querySelector<HTMLSelectElement>('#op-kdv')!;
    expect(kdv.value).toBe('20');
    expect(document.body.textContent).toContain('Finansın genel oranı.');
    const toplam = () => [...document.querySelectorAll<HTMLInputElement>('#op-rows [data-op="tutar"]')].reduce((t, x) => t + Number(x.value.replace(/\./g, '').replace(',', '.')), 0);
    kdv.value = '10';
    kdv.dispatchEvent(new Event('change', { bubbles: true }));
    const on = toplam();
    kdv.value = '20';
    kdv.dispatchEvent(new Event('change', { bubbles: true }));
    expect(on).toBeGreaterThan(0);
    expect(toplam() / on).toBeCloseTo(1.2 / 1.1, 3);
    document.querySelector<HTMLElement>('[data-act="odeme-plani-kaydet"]')!.click();
    await vi.waitFor(() => expect(istekler.filter((x) => x.yol.endsWith('/odeme-plani'))).toHaveLength(2));
    expect((istekler.filter((x) => x.yol.endsWith('/odeme-plani'))[1]!.govde as { kdvOrani?: string }).kdvOrani).toBe('20');
    await vi.waitFor(() => expect(document.querySelector('#op-rows')).toBeNull());
    kapat();
  });

  it('fatura bağlıysa fatura satırı no, tarih ve vadeyle işaretlenir; plan düzenlenmez', async () => {
    const takip: SiparisTakibiCevabi = { siparisler: [{ teklifId: QA, satirIdleri: [41], paraBirimi: 'TRY', odemePlani: [], kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['20'],
      faturalar: [{ belgeNo: 'DN-F7', belgeTarihi: '2026-10-09', vade: '2026-11-09' }] }] };
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = String(adres).replace('/api', '');
      if (yol.endsWith('/siparis-takibi')) return json(takip);
      if (yol.startsWith('/stok/siparis-irsaliyeleri')) return json({ irsaliyeler: [] });
      return json(ACILIS);
    }));
    const kok = document.createElement('div');
    document.body.append(kok);
    const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
    await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
    talebiAc(TALEP.id);
    await vi.waitFor(() => expect(sekme(kok, 'order')).not.toBeNull());
    sekme(kok, 'order')!.click();
    const mk = await sekmeyeGec(kok, 'Mal kabul', 'malkabul');
    await vi.waitFor(() => expect(mk.textContent).toContain('Henüz mal kabul yok'));
    const fat = await sekmeyeGec(kok, 'Fatura', 'fatura');
    expect([...fat.querySelectorAll('[data-sa-sp-fatura] td')].map((x) => x.textContent)).toEqual(['DN-F7', '09.10.2026', '09.11.2026']);
    expect(kok.querySelector('[data-act="odeme-plani"]')).toBeNull();
    kapat();
  });

  it('3766: peşin teklifin teslimdeki ödemesi "Vadeli" yazmaz; teklifte yöntem yoksa varsayılan havale bunu söyler', async () => {
    const pesin: Talep = { ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, vadeGun: 0 }] };
    const yontemli: Talep = { ...TALEP, teklifler: [{ ...TALEP.teklifler[0]!, odemeYontemi: 'cek' }] };
    const plan = (yontem: 'banka' | 'cek'): SiparisTakibiCevabi => ({ siparisler: [{ teklifId: QA, satirIdleri: [41], paraBirimi: 'TRY', faturalar: [], kdvOrani: '20', kdvElle: false,
      kdvSecenekleri: ['20'], odemePlani: [{ tur: 'vade', vade: '2026-12-03', yontem, tutar: '1200' }] }] });
    const tablo = async (talep: Talep, yontem: 'banka' | 'cek'): Promise<string> => {
      vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
        const yol = String(adres).replace('/api', '');
        if (yol.endsWith('/siparis-takibi')) return json(plan(yontem));
        if (yol.startsWith('/stok/siparis-irsaliyeleri')) return json({ irsaliyeler: [] });
        return json({ ...ACILIS, talepler: [talep] });
      }));
      takibiUnut();
      const kok = document.createElement('div');
      document.body.append(kok);
      const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
      await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
      talebiAc(TALEP.id);
      await vi.waitFor(() => expect(sekme(kok, 'order')).not.toBeNull());
      sekme(kok, 'order')!.click();
      await sekmeyeGec(kok, 'Fatura', 'fatura');
      await vi.waitFor(() => expect(planTablosu(kok)).not.toBeNull());
      const metin = planTablosu(kok)!.textContent ?? '';
      kapat();
      document.body.innerHTML = '';
      return metin;
    };
    const p = await tablo(pesin, 'banka');
    expect(p).toContain('Peşin (teslimde)');
    expect(p).not.toContain('Vadeli');
    expect(p).toContain('Banka havalesi (teklifte belirtilmedi)');
    const v = await tablo(yontemli, 'cek');
    expect(v).toContain('Vadeli');
    expect(v).toContain('Çek');
    expect(v).not.toContain('belirtilmedi');
  });

  it("3384 a: Logo'ya gitmiş siparişte Logo irsaliye ve fatura satırları ile kalem karşılaştırması; okuma kapalıysa tek satır", async () => {
    const LOGO = { durum: 'gonderildi', kayitNo: '501', hata: null, iptalDurumu: null, iptalHata: null, guncellemeDurumu: null, guncellemeHata: null,
      kapatmaDurumu: null, kapatmaHata: null, bekletmeIstegi: null, bekletmeDurumu: null, bekletmeHata: null, logodanAlindi: false };
    const karar = TALEP.karar!;
    // Öteki testler aynı talebi sürüm 3 ile açar; ayrı sürüm takibin yeniden okunmasını sağlar.
    const talep: Talep = { ...TALEP, surum: 4, karar: { ...karar, siparisler: karar.siparisler.map((x) => ({ ...x, logo: LOGO as never })) } };
    const acik: SiparisLogoOzetiCevabi = {
      okuma: { irsaliye: true, fatura: true, sonOkuma: null },
      siparisler: [{
        siparisNo: 'SP-2026-001', logoda: true, irsaliyeliKalem: 1, farkliKalem: 1, faturalar: ['ORN-F-1'], iptalFaturalar: ['ORN-F-9'], grupFisi: null,
        irsaliyeler: [{ firma: 1, donem: 1, kayitNo: 77, fisNo: 'ORN-IRS-1', belgeNo: 'ORN-B-1', tarih: '2026-10-10', iade: false }],
        kalemler: [{ siparisSatiriId: 41, kalemAdi: 'Deneme çubuk', siparisMiktari: '10', birim: 'kg', coreMiktari: '10', logoMiktari: '8', logoBirimi: 'kg', durum: 'fark', fark: '-2' }],
      }],
    };
    let logo: SiparisLogoOzetiCevabi = acik;
    vi.stubGlobal('fetch', vi.fn(async (adres: string) => {
      const yol = String(adres).replace('/api', '');
      if (yol === `/satin-alma-talepleri/${TALEP.id}/siparis-takibi`) {
        return json({ siparisler: [{ teklifId: QA, satirIdleri: [41], paraBirimi: 'TRY', faturalar: [], kdvOrani: '20', kdvElle: false, kdvSecenekleri: ['20'], odemePlani: [] }] } satisfies SiparisTakibiCevabi);
      }
      if (yol.startsWith('/stok/siparis-irsaliyeleri')) return json({ irsaliyeler: [] } satisfies SiparisIrsaliyeleriCevabi);
      if (yol === '/logo/satin-alma-siparisleri/ozet?nolar=SP-2026-001') return json(logo);
      return json({ ...ACILIS, talepler: [talep] });
    }));
    // Takip talep ve sürüm başına önbellekte durur (öteki testler aynı talebi açar); her açılış yeniden okusun.
    const ac = async () => {
      takibiUnut();
      const kok = document.createElement('div');
      document.body.append(kok);
      const kapat = ekranliBagla(kok, { rol: 'buyer', sayfa: 'requests', yol: '/satin-alma/talepler', git: () => {} });
      await vi.waitFor(() => expect(talepYuklendi(TALEP.id)).toBe(true));
      talebiAc(TALEP.id);
      await vi.waitFor(() => expect(sekme(kok, 'order')).not.toBeNull());
      sekme(kok, 'order')!.click();
      await sekmeyeGec(kok, 'Mal kabul', 'malkabul');
      await vi.waitFor(() => expect(kok.querySelectorAll('[data-sa-logo-takip]').length).toBeGreaterThan(0));
      return { kok, kapat };
    };

    const { kok, kapat } = await ac();
    const [irs, fat, fazla] = [...kok.querySelectorAll<HTMLElement>('[data-sa-logo-takip]')];
    expect(irs!.dataset.saTakip).toBe('fark');
    expect(irs!.textContent).toContain('Logo: irsaliye girildi, 1 kalemde fark');
    expect(irs!.querySelector('a')?.getAttribute('href')).toBe('/logo-irsaliyeleri');
    expect(fat!.textContent).toContain('Logo: fatura var');
    expect(fat!.textContent).toContain('ORN-F-1');
    // 3472 b: iptal fatura ayrı satır açmaz; fatura satırının küçük metninde, numara üstü çizili ve "İptal" rozetiyle.
    expect(fazla).toBeUndefined();
    const iptal = fat!.querySelector<HTMLElement>('[data-sa-logo-iptal-fatura]')!;
    expect(iptal.textContent).toContain('İptal edilen: Logo faturası ORN-F-9');
    expect(iptal.querySelector('del')?.textContent).toBe('ORN-F-9');
    expect(iptal.querySelector('.st.cancelled')?.textContent).toBe('İptal');
    const tablo = kok.querySelector<HTMLDetailsElement>('[data-sa-logo-kalemleri]')!;
    expect(tablo.open).toBe(true);
    expect(tablo.querySelector('tr[data-sa-logo-kalem="fark"]')!.textContent).toContain("Logo'da 2 kg az");
    // Fiyat ve tutar Logo'dan okunmaz; karşılaştırma yalnız miktardır.
    expect(tablo.textContent).not.toContain('₺');
    kapat();
    document.body.innerHTML = '';

    logo = { okuma: { irsaliye: false, fatura: false, sonOkuma: null }, siparisler: [] };
    const ikinci = await ac();
    const satirlar = [...ikinci.kok.querySelectorAll<HTMLElement>('[data-sa-logo-takip]')];
    expect(satirlar).toHaveLength(1);
    expect(satirlar[0]!.textContent).toContain('Logo okuması kapalı');
    expect(ikinci.kok.querySelector('[data-sa-logo-kalemleri]')).toBeNull();
    ikinci.kapat();
  });
});
