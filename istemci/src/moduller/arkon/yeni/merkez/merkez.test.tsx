import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { TASINAN_ADRESLER, tasinanAdres } from '../../rotalar.tsx';
import { sekmeliGorunur } from '../ArkonYeni.tsx';
import { sayfaGorunur } from '../cekirdek/yetki.ts';
import { VARSAYILAN_YETKILER } from '../cekirdek/sabitler.ts';
import type { Role } from '../cekirdek/tipler.ts';
import { SEKMEDEKI_SAYFA, SEKMELI_SAYFALAR, sayfaAdresi, sekmeAcikMi } from '../sayfalar.ts';
import { ornekCevap, ornekIs } from '../takip/test-ortak.ts';
import { arkonAc, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';
import { depoModulu } from '../veri/depo.ts';
import { HAZIRLIK_BOLUMLERI, RAPOR_BOLUMLERI, URETIM_BOLUMLERI } from './Merkezler.tsx';

// 4487: Üretim Hazırlık dört sayfa; eski sayfalar Hazırlık, Üretim ve Raporlar'ın sekmesi. Sekme eski menü maddesinin TMI işlem
// kapısıyla ve kendi Arkon sayfa yetkisiyle açılır; eski adresler sekmeye yönlenir, sorgu korunur.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); window.localStorage.clear(); });

const gorur = (rol: Role) => (s: string) => sayfaGorunur(s, { role: rol }, VARSAYILAN_YETKILER);
const acikSekmeler = (sayfa: string, rol: Role, islemler: readonly string[]) =>
  (SEKMELI_SAYFALAR[sayfa] ?? []).filter((s) => sekmeAcikMi(s, islemler, gorur(rol)));
const adres = () => screen.getByTestId('adres').textContent;
const sorgu = () => screen.getByTestId('adres-sorgu').textContent;
const bolum = async (ad: string) => screen.findByRole('region', { name: ad }, { timeout: 10000 });
const sekmesi = async (b: HTMLElement) => (await waitFor(() => { const m = b.querySelector('[data-bolum]'); expect(m).not.toBeNull(); return m!; }, { timeout: 10000 })).getAttribute('data-bolum');

describe('Eski adresler (T2)', () => {
  it('her eski sayfa adresi yeni sekmesine gider; adresteki sorgu ve işaret korunur', () => {
    expect(tasinanAdres('/arkon/pano', '', '')).toBe('/arkon/uretim?bolum=pano');
    expect(tasinanAdres('/arkon/planlama', '', '')).toBe('/arkon/uretim?bolum=kuyruk');
    expect(tasinanAdres('/kuyruk', '', '')).toBe('/arkon/uretim?bolum=kuyruk');
    expect(tasinanAdres('/arkon/bakim', '', '')).toBe('/arkon/uretim?bolum=bakim');
    expect(tasinanAdres('/arkon/kalite', '', '')).toBe('/arkon/hazirlik?bolum=kalite');
    expect(tasinanAdres('/arkon/tmi-yansimalari', '', '')).toBe('/arkon/raporlar?bolum=aktarim');
    // Bildirimdeki Üretim Anomalisi adresi günü taşır (anomali-zaman-akis.test.ts).
    expect(tasinanAdres('/arkon/anomali', '?gun=2026-11-09', '#x')).toBe('/arkon/uretim?gun=2026-11-09&bolum=sapmalar#x');
    expect(tasinanAdres('/arkon/hazirlik', '?emir=5', '')).toBeNull();
  });

  it('sayfa içi bağlantı eski sayfayı doğrudan sekmesinin adresiyle açar; iki tablo aynı yeri gösterir', () => {
    for (const [sayfa, yer] of Object.entries(SEKMEDEKI_SAYFA)) {
      expect(sayfaAdresi(sayfa)).toBe(yer);
      expect(TASINAN_ADRESLER[`/arkon/${sayfa}`]).toBe(yer);
    }
    expect(sayfaAdresi('hazirlik', 'P-1')).toBe('/arkon/hazirlik/P-1');
  });

  it('yer imindeki Üretim Anomalisi adresi Üretim > Sapmalar\'ı günüyle açar', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/anomali?gun=2026-11-09');
    expect(await sekmesi(await bolum('Üretim'))).toBe('sapmalar');
    expect(adres()).toBe('/arkon/uretim');
    expect(sorgu()).toBe('?gun=2026-11-09&bolum=sapmalar');
  }, 20000);
});

describe('Sekme görünürlüğü (T4, T5, T6)', () => {
  it('Üretim: her rol yalnız eski menüde gördüğü sayfanın sekmesini görür', () => {
    expect(acikSekmeler('uretim', 'admin', ['sayfa.arkon', 'arkon.yonetici'])).toEqual(['pano', 'planlama', 'anomali', 'bakim']);
    expect(acikSekmeler('uretim', 'lead', ['sayfa.arkon', 'arkon.amir'])).toEqual(['pano', 'planlama', 'anomali', 'bakim']);
    expect(acikSekmeler('uretim', 'maint', ['sayfa.arkon', 'arkon.bakim'])).toEqual(['pano', 'bakim']);
    expect(acikSekmeler('uretim', 'quality', ['sayfa.arkon', 'arkon.kalite'])).toEqual(['pano']);
    expect(acikSekmeler('uretim', 'prep', ['sayfa.arkon', 'arkon.hazirlik'])).toEqual(['pano', 'planlama', 'anomali']);
    // Kuyruk yetkisiyle gören operatör iş panosunu görür (4705), başka sekme yok (4082).
    expect(acikSekmeler('uretim', 'operator', ['sayfa.kuyruk'])).toEqual(['planlama']);
    expect(acikSekmeler('uretim', 'operator', ['sayfa.arkon', 'arkon.operator'])).toEqual([]);
  });

  it('Hazırlık: kalite rolü yalnız Kalite onayı sekmesini, hazırlık rolü yalnız İşler\'i görür; amir hiçbirini', () => {
    expect(acikSekmeler('hazirlik', 'admin', ['sayfa.arkon', 'arkon.yonetici'])).toEqual(['hazirlik-isler', 'kalite']);
    expect(acikSekmeler('hazirlik', 'quality', ['sayfa.arkon', 'arkon.kalite'])).toEqual(['kalite']);
    expect(acikSekmeler('hazirlik', 'prep', ['sayfa.arkon', 'arkon.hazirlik'])).toEqual(['hazirlik-isler']);
    expect(acikSekmeler('hazirlik', 'lead', ['sayfa.arkon', 'arkon.amir'])).toEqual([]);
  });

  it('Raporlar: CORE\'a yazılamayanlar yalnız arkon.yansima-oku ile; sekmesi açık olmayan sayfanın maddesi görünmez', () => {
    expect(acikSekmeler('raporlar', 'lead', ['sayfa.arkon', 'arkon.amir'])).toEqual(['raporlar']);
    expect(acikSekmeler('raporlar', 'lead', ['sayfa.arkon', 'arkon.amir', 'arkon.yansima-oku'])).toEqual(['raporlar', 'aktarim']);
    expect(sekmeliGorunur('raporlar', ['sayfa.arkon', 'arkon.yansima-oku'], gorur('operator'))).toBe(true);
    expect(sekmeliGorunur('raporlar', ['sayfa.arkon', 'arkon.operator'], gorur('operator'))).toBe(false);
    expect(sekmeliGorunur('hazirlik', ['sayfa.arkon', 'arkon.amir'], gorur('lead'))).toBe(false);
    expect(sekmeliGorunur('uretim', ['sayfa.kuyruk'], gorur('operator'))).toBe(true);
    // Sekmeli olmayan sayfa kendi sayfa yetkisiyle.
    expect(sekmeliGorunur('ayarlar', [], gorur('operator'))).toBe(true);
  });

  it('ekrandaki sekme listesi paylaşılan sekme listesiyle aynı sırada', () => {
    expect(HAZIRLIK_BOLUMLERI.map((b) => b.sayfa)).toEqual(SEKMELI_SAYFALAR['hazirlik']);
    // Günlük hedef (4640) Pano'nun kapısı ve sayfa yetkisiyle açılır; listede kendi sekmesi yoktur.
    expect([...new Set(URETIM_BOLUMLERI.map((b) => b.sayfa))]).toEqual(SEKMELI_SAYFALAR['uretim']);
    expect(RAPOR_BOLUMLERI.map((b) => b.sayfa)).toEqual(SEKMELI_SAYFALAR['raporlar']);
  });

  it('göremediği sekme adresle açılmaz: ilk açık sekmeye düşer, şeritte de yoktur', async () => {
    const BAKIMCI: Deneme = { rol: 'maint', kullanici: { id: 11, ad: 'Deneme Bakim', islemler: ['sayfa.arkon', 'arkon.bakim', YENI_EKRAN_ISLEMI] } };
    sunucuKur(BAKIMCI);
    arkonAc('/arkon/uretim?bolum=sapmalar');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('pano');
    const serit = await within(b).findByRole('tablist', {}, { timeout: 10000 });
    expect(within(serit).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pano', 'Günlük hedef', 'Bakım']);
  }, 20000);

  // Arkon yetki matrisi Ayarlar'dan değişir: TMI işlemi dursa da sayfa yetkisi kapatılan sekme açılmaz (Test bakışı 4487 D1).
  it('matriste sayfa yetkisi kapatılan sekme çizilmez, adresle de açılmaz; ilk açık sekmeye düşer', async () => {
    expect(sekmeAcikMi('bakim', ['sayfa.arkon', 'arkon.amir'], () => true)).toBe(true);
    expect(sekmeAcikMi('bakim', ['sayfa.arkon', 'arkon.amir'], (x) => x !== 'bakim')).toBe(false);
    const AMIR: Deneme = { rol: 'lead', kullanici: { id: 13, ad: 'Deneme Amir', islemler: ['sayfa.arkon', 'arkon.amir', YENI_EKRAN_ISLEMI] } };
    const lead = (VARSAYILAN_YETKILER['lead'] ?? []).filter((k) => k !== 'page.maint');
    // _known: kayıtlı matris bu yetkiyi bilir; bilmediği yetki varsayılandan eklenirdi (yetkiMatrisi).
    const _known = [...new Set(Object.values(VARSAYILAN_YETKILER).flat())];
    sunucuKur(AMIR, { belgeler: { kv: [{ kimlik: 'perms', surum: 1, govde: { v: { lead, _known } } }] } });
    arkonAc('/arkon/uretim?bolum=bakim');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('pano');
    const serit = await within(b).findByRole('tablist', {}, { timeout: 10000 });
    expect(within(serit).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Pano', 'Günlük hedef', 'Kuyruk', 'Sapmalar']);
  }, 20000);

  it('kalite rolü Hazırlık\'ı yalnız Kalite onayı görünümüyle açar; İşler sekmesi yok', async () => {
    const KALITECI: Deneme = { rol: 'quality', kullanici: { id: 12, ad: 'Deneme Kalite', islemler: ['sayfa.arkon', 'arkon.kalite', YENI_EKRAN_ISLEMI] } };
    sunucuKur(KALITECI);
    arkonAc('/arkon/hazirlik');
    const b = await bolum('Hazırlık');
    expect(await sekmesi(b)).toBe('kalite');
    expect(within(b).queryByRole('tablist')).toBeNull();
  }, 20000);
});

// İki iş merkezli tesis: tesis çipleri ancak iki iş merkezinde çizilir.
const IKI_TESIS = {
  wcs: [{ id: 'W1', name: 'Talaşlı' }, { id: 'W2', name: 'Montaj' }],
  sts: [{ id: 'S1', name: 'Torna', wc: 'W1', t: 'cnc', tmi: 7 }, { id: 'S2', name: 'Kontrol', wc: 'W2', t: 'cnc', tmi: 8 }], mcs: [],
};
const tesisli = { kv: [{ kimlik: 'plant', surum: 1, govde: { v: IKI_TESIS } }, { kimlik: 'shifts', surum: 1, govde: { v: [{ name: 'A', start: '00:00', end: '23:59', breaks: [] }] } }] };
const sekmeyeGec = async (b: HTMLElement, ad: RegExp, anahtar: string) => {
  fireEvent.click(within(b).getByRole('tab', { name: ad }));
  await waitFor(() => { expect(b.querySelector('[data-bolum]')?.getAttribute('data-bolum')).toBe(anahtar); }, { timeout: 10000 });
};

describe('Üretim ortak şeridi (T18, T19)', () => {
  it('T18: bağlantı, saat, vardiya ve tesis çipleri sayfada bir kez; sekme değişince aynı şerit kalır, tesis seçimi Pano ile Kuyruk arasında ortak', async () => {
    sunucuKur(YONETICI, { belgeler: tesisli });
    arkonAc('/arkon/uretim');
    const b = await bolum('Üretim');
    const saat = await waitFor(() => { const x = b.querySelectorAll('.tc-ay-saat'); expect(x).toHaveLength(1); return x[0]!; }, { timeout: 10000 });
    expect(within(b).getAllByRole('status', { name: /Sunucuya bağlı/ })).toHaveLength(1);
    expect(within(b).getAllByRole('button', { name: 'Tema değiştir' })).toHaveLength(1);
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    const tesis = await within(b).findByRole('group', { name: 'İş merkezi' }, { timeout: 10000 });
    expect(within(b).getAllByRole('group', { name: 'İş merkezi' })).toHaveLength(1);
    fireEvent.click(within(tesis).getByRole('button', { name: 'Montaj' }));

    await sekmeyeGec(b, /Kuyruk/, 'kuyruk');
    await within(b).findByRole('group', { name: 'Kuyruk türü' }, { timeout: 10000 });
    expect(b.querySelectorAll('.tc-ay-saat')).toHaveLength(1);
    expect(b.querySelector('.tc-ay-saat')).toBe(saat);
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    const kuyrukTesis = within(b).getAllByRole('group', { name: 'İş merkezi' });
    expect(kuyrukTesis).toHaveLength(1);
    expect(within(kuyrukTesis[0]!).getByRole('button', { name: 'Montaj' }).getAttribute('aria-pressed')).toBe('true');

    // Tesise göre süzmeyen sekmede çip yok; saat yine aynı.
    await sekmeyeGec(b, /Bakım/, 'bakim');
    await within(b).findByRole('group', { name: 'Bakım bölümü' }, { timeout: 10000 });
    expect(within(b).queryByRole('group', { name: 'İş merkezi' })).toBeNull();
    expect(b.querySelector('.tc-ay-saat')).toBe(saat);
  }, 30000);

  // Pano'yu gören Günlük hedef'i de görür (4640); tek sekmeli kişi yalnız Kuyruk yetkisiyle girendir.
  it('T18 tek sekme: yalnız Kuyruk\'u gören kişide sekme şeridi yok, ortak şerit (saat, bağlantı) yine bir kez', async () => {
    const KUYRUKCU: Deneme = { rol: 'operator', kullanici: { id: 12, ad: 'Deneme Kuyrukcu', islemler: ['sayfa.kuyruk', YENI_EKRAN_ISLEMI] } };
    sunucuKur(KUYRUKCU, { belgeler: tesisli, uclar: { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1 })]) } });
    arkonAc('/arkon/uretim');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('kuyruk');
    expect(within(b).queryByRole('tablist')).toBeNull();
    await waitFor(() => { expect(b.querySelectorAll('.tc-ay-saat')).toHaveLength(1); }, { timeout: 10000 });
    expect(b.querySelector('.tc-ay-saat')?.closest('.tc-uh-merkez-saat')).not.toBeNull();
    expect(within(b).getAllByRole('status', { name: /Sunucuya bağlı/ })).toHaveLength(1);
    // Operatörün panosunda iş merkezi çipi yok (4705): kapsamı "İşlerim / İstasyon / Tümü" seçer.
    expect(await within(b).findByRole('button', { name: 'İşlerim 1' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('group', { name: 'İş merkezi' })).toBeNull();
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
  }, 30000);

  it('T18 TV modu: Pano bütün ekranı kaplarken kendi bandını (rozet, saat) ve tesis çiplerini içinde çizer; çıkınca ortak şeride döner', async () => {
    sunucuKur(YONETICI, { belgeler: tesisli });
    arkonAc('/arkon/uretim?bolum=pano');
    const b = await bolum('Üretim');
    fireEvent.click(await within(b).findByRole('button', { name: 'TV modu' }, { timeout: 10000 }));
    const tv = await waitFor(() => { const k = b.querySelector<HTMLElement>('.tc-ay-tv-kap[data-tv]'); expect(k).not.toBeNull(); return k!; });
    const bant = tv.querySelector('.tc-ay-bant');
    expect(bant).not.toBeNull();
    expect(within(bant as HTMLElement).getByRole('heading', { name: 'Fabrika panosu' })).toBeTruthy();
    expect(bant!.querySelector('.tc-ay-saat')).not.toBeNull();
    expect(within(tv).getAllByRole('group', { name: 'İş merkezi' })).toHaveLength(1);
    fireEvent.click(within(tv).getByRole('button', { name: 'TV modundan çık' }));
    await waitFor(() => { expect(b.querySelector('.tc-ay-tv-kap[data-tv]')).toBeNull(); });
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    expect(b.querySelectorAll('.tc-ay-saat')).toHaveLength(1);
    expect(within(b).getAllByRole('group', { name: 'İş merkezi' })).toHaveLength(1);
  }, 30000);

  it('T19: Bakım iç çipleri Arızalar, Periyodik bakım ve Makine güvenilirliği bugünkü içerikle açılır', async () => {
    sunucuKur(YONETICI, { belgeler: tesisli });
    arkonAc('/arkon/uretim?bolum=bakim');
    const b = await bolum('Üretim');
    const cipler = await within(b).findByRole('group', { name: 'Bakım bölümü' }, { timeout: 10000 });
    expect(within(cipler).getAllByRole('button').map((x) => x.textContent)).toEqual(['Arızalar', 'Periyodik bakım', 'Makine güvenilirliği']);
    expect(within(cipler).getByRole('button', { name: 'Arızalar' }).getAttribute('aria-pressed')).toBe('true');
    expect(await within(b).findByRole('button', { name: /Arıza kaydı aç/ }, { timeout: 10000 })).toBeTruthy();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Periyodik bakım' }));
    expect(within(cipler).getByRole('button', { name: 'Periyodik bakım' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(b).queryByRole('button', { name: /Arıza kaydı aç/ })).toBeNull();
    fireEvent.click(within(cipler).getByRole('button', { name: 'Makine güvenilirliği' }));
    expect(within(cipler).getByRole('button', { name: 'Makine güvenilirliği' }).getAttribute('aria-pressed')).toBe('true');
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
  }, 30000);
});

describe('Raporlar ve Hazırlık ortak şeridi (T22)', () => {
  it('T22: Raporlar\'da eski bant yok, saat, bağlantı ve tema sekmelerin yanında bir kez; CORE\'a yazılamayanlar sekmesinde de aynı şerit', async () => {
    sunucuKur(YONETICI, { belgeler: tesisli });
    arkonAc('/arkon/raporlar');
    const b = await bolum('Raporlar');
    expect(await sekmesi(b)).toBe('raporlar');
    const saat = await waitFor(() => { const x = b.querySelectorAll('.tc-ay-saat'); expect(x).toHaveLength(1); return x[0]!; }, { timeout: 10000 });
    expect(saat.closest('.tc-uh-merkez-saat')).not.toBeNull();
    expect(within(b).getAllByRole('button', { name: 'Tema değiştir' })).toHaveLength(1);
    await waitFor(() => { expect(b.querySelector('.tc-ay3-sayfa[data-ortak-serit]')).not.toBeNull(); }, { timeout: 10000 });
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    await sekmeyeGec(b, /CORE'a yazılamayanlar/, 'aktarim');
    expect(b.querySelector('.tc-ay-saat')).toBe(saat);
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
  }, 30000);

  it('T22: Hazırlık > Kalite onayı eski bantsız açılır, saat yok; İşler sekmesi bugünkü gibi (bant ve ortak saat yok)', async () => {
    sunucuKur(YONETICI, { belgeler: tesisli });
    arkonAc('/arkon/hazirlik?bolum=kalite');
    const b = await bolum('Hazırlık');
    expect(await sekmesi(b)).toBe('kalite');
    await waitFor(() => { expect(b.querySelector('.tc-ay3-sayfa[data-ortak-serit]')).not.toBeNull(); }, { timeout: 10000 });
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    expect(b.querySelector('.tc-ay-saat')).toBeNull();
    await sekmeyeGec(b, /İşler/, 'isler');
    await within(b).findByRole('group', { name: 'İş durumu' }, { timeout: 10000 });
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    expect(b.querySelector('.tc-ay-saat')).toBeNull();
  }, 30000);

  it('T22: Hazırlık şeridindeki bağlantı göstergesi bağlıyken yok, kopukken Kalite onayında bir kez; İşler sekmesinde şeritte hiç yok', async () => {
    sunucuKur(YONETICI, { belgeler: tesisli });
    // Sayfa açıldıktan sonra ileti yoklaması 503 alır: depo bağlantıyı kopuk sayar (yoklama 2 sn arayla).
    const asil = globalThis.fetch;
    let kopuk = false;
    vi.stubGlobal('fetch', (a: string, o?: RequestInit) => (kopuk && String(a).includes('/arkon/iletiler')
      ? Promise.resolve(new Response(JSON.stringify({ hata: { kod: 'KAPALI', mesaj: 'Kapalı' } }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
      : asil(a, o)));
    arkonAc('/arkon/hazirlik?bolum=kalite');
    const b = await bolum('Hazırlık');
    expect(await sekmesi(b)).toBe('kalite');
    await waitFor(() => { expect(b.querySelector('.tc-ay3-sayfa[data-ortak-serit]')).not.toBeNull(); }, { timeout: 10000 });
    const gostergeler = () => b.querySelectorAll('.tc-ay-baglanti');
    expect(gostergeler()).toHaveLength(0);
    kopuk = true;
    await waitFor(() => { expect(gostergeler()).toHaveLength(1); }, { timeout: 10000 });
    expect(gostergeler()[0]!.closest('.tc-uh-merkez-saat')).not.toBeNull();
    expect(gostergeler()[0]!.textContent).toContain('Kopuk');
    await sekmeyeGec(b, /İşler/, 'isler');
    await within(b).findByRole('group', { name: 'İş durumu' }, { timeout: 10000 });
    // İşler'in açılış okumaları depoyu yeniden bağlı sayar; gösterge yokluğu ancak depo yeniden kopukken anlamlıdır.
    const depo = await depoModulu();
    await waitFor(() => { expect(depo.status().online).toBe(false); }, { timeout: 20000 });
    expect(b.querySelector('.tc-uh-merkez-saat .tc-ay-baglanti')).toBeNull();
    kopuk = false;
    await sekmeyeGec(b, /Kalite onayı/, 'kalite');
    await waitFor(() => { expect(gostergeler()).toHaveLength(0); }, { timeout: 15000 });
  }, 60000);
});
