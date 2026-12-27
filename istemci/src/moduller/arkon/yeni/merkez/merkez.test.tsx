import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { YENI_EKRAN_ISLEMI } from '../../../../ortak/rota/yeni-ekran.tsx';
import { TASINAN_ADRESLER, tasinanAdres } from '../../rotalar.tsx';
import { sayfaAcilabilir, sekmeliGorunur } from '../ArkonYeni.tsx';
import { sayfaGorunur } from '../cekirdek/yetki.ts';
import { VARSAYILAN_YETKILER } from '../cekirdek/sabitler.ts';
import type { Role } from '../cekirdek/tipler.ts';
import { SEKMEDEKI_SAYFA, SEKMELI_SAYFALAR, sayfaAdresi, sekmeAcikMi, sekmeMaddeleri } from '../sayfalar.ts';
import { ornekCevap, ornekIs } from '../takip/test-ortak.ts';
import { arkonAc, sunucuKur, YONETICI, type Deneme } from '../test-ortak.tsx';
import { RAPOR_BOLUMLERI, URETIM_BOLUMLERI } from './Merkezler.tsx';

// 4487, 4714: eski sayfalar Üretim ve Raporlar'ın sekmesidir; iş paketinin sayfası menüde yoktur. Sekme eski menü maddesinin TMI işlem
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
    expect(tasinanAdres('/arkon/pano', '', '')).toBe('/arkon/uretim?bolum=tablo');
    expect(tasinanAdres('/arkon/pano', '?tv=1', '#x')).toBe('/arkon/uretim?tv=1&bolum=tablo#x');
    expect(tasinanAdres('/kuyruk', '?emir=5', '')).toBe('/arkon/uretim?emir=5&bolum=kuyruk');
    expect(tasinanAdres('/arkon/planlama', '', '')).toBe('/arkon/uretim?bolum=kuyruk');
    expect(tasinanAdres('/kuyruk', '', '')).toBe('/arkon/uretim?bolum=kuyruk');
    expect(tasinanAdres('/arkon/bakim', '', '')).toBe('/arkon/uretim?bolum=tablo&satirlar=makine&sutunlar=bakim');
    // 4713, 4714: Kalite onayı ve Hazırlık listesi kalktı; adresleri Tablo'nun Hazırlık sütunlarına gider.
    expect(tasinanAdres('/arkon/kalite', '', '')).toBe('/arkon/uretim?bolum=tablo&sutunlar=hazirlik');
    expect(tasinanAdres('/arkon/kalite', '?emir=5', '#x')).toBe('/arkon/uretim?emir=5&bolum=tablo&sutunlar=hazirlik#x');
    expect(tasinanAdres('/arkon/tmi-yansimalari', '', '')).toBe('/arkon/raporlar?bolum=aktarim');
    // Bildirimdeki Üretim Anomalisi adresi günü taşır (anomali-zaman-akis.test.ts).
    expect(tasinanAdres('/arkon/anomali', '?gun=2026-11-09', '#x')).toBe('/arkon/raporlar?gun=2026-11-09&bolum=sapmalar#x');
    expect(tasinanAdres('/arkon/hazirlik', '?emir=5', '')).toBeNull();
  });

  it('sayfa içi bağlantı eski sayfayı doğrudan sekmesinin adresiyle açar; iki tablo aynı yeri gösterir', () => {
    for (const [sayfa, yer] of Object.entries(SEKMEDEKI_SAYFA)) {
      expect(sayfaAdresi(sayfa)).toBe(yer);
      // Hazırlık adresini iş paketinin sayfası taşır; yalın hâlini sayfa yönlendirir.
      if (sayfa !== 'hazirlik') expect(TASINAN_ADRESLER[`/arkon/${sayfa}`]).toBe(yer);
    }
    expect(sayfaAdresi('hazirlik', 'P-1')).toBe('/arkon/hazirlik/P-1');
  });

  it('yer imindeki Üretim Anomalisi adresi Raporlar > Sapmalar\'ı günüyle açar', async () => {
    sunucuKur(YONETICI);
    arkonAc('/arkon/anomali?gun=2026-11-09');
    expect(await sekmesi(await bolum('Raporlar'))).toBe('sapmalar');
    expect(adres()).toBe('/arkon/raporlar');
    expect(sorgu()).toBe('?gun=2026-11-09&bolum=sapmalar');
  }, 20000);
});

describe('Sekme görünürlüğü (T4, T5, T6)', () => {
  it('Üretim: her rol yalnız eski menüde gördüğü sayfanın sekmesini görür', () => {
    expect(acikSekmeler('uretim', 'admin', ['sayfa.arkon', 'arkon.yonetici'])).toEqual(['pano', 'planlama']);
    expect(acikSekmeler('uretim', 'lead', ['sayfa.arkon', 'arkon.amir'])).toEqual(['pano', 'planlama']);
    expect(acikSekmeler('uretim', 'maint', ['sayfa.arkon', 'arkon.bakim'])).toEqual(['pano']);
    expect(acikSekmeler('uretim', 'quality', ['sayfa.arkon', 'arkon.kalite'])).toEqual(['pano']);
    expect(acikSekmeler('uretim', 'prep', ['sayfa.arkon', 'arkon.hazirlik'])).toEqual(['pano', 'planlama']);
    // Kuyruk yetkisiyle gören operatör iş panosunu görür (4705), başka sekme yok (4082).
    expect(acikSekmeler('uretim', 'operator', ['sayfa.kuyruk'])).toEqual(['planlama']);
    expect(acikSekmeler('uretim', 'operator', ['sayfa.arkon', 'arkon.operator'])).toEqual([]);
  });

  it('iş paketi sayfasını yönetici ve hazırlık açar; kalite, amir ve bakım açamaz (K12)', () => {
    const acar = (rol: Role, islemler: string[]) => sayfaAcilabilir('hazirlik', sekmeMaddeleri(), islemler, gorur(rol));
    expect([acar('admin', ['sayfa.arkon', 'arkon.yonetici']), acar('prep', ['sayfa.arkon', 'arkon.hazirlik']), acar('plan', ['sayfa.arkon', 'arkon.planlama'])]).toEqual([true, true, true]);
    expect([acar('quality', ['sayfa.arkon', 'arkon.kalite']), acar('lead', ['sayfa.arkon', 'arkon.amir']), acar('maint', ['sayfa.arkon', 'arkon.bakim'])]).toEqual([false, false, false]);
    // Yalnız sayfa.kuyruk ile gelen kişi (telefon profili) işlemi olsa da açamaz (4082); Arkon sayfa yetkisi alınmış kişi de.
    expect(acar('prep', ['sayfa.kuyruk', 'arkon.hazirlik'])).toBe(false);
    expect(sayfaAcilabilir('hazirlik', sekmeMaddeleri(), ['sayfa.arkon', 'arkon.hazirlik'], (x) => x !== 'hazirlik' && x !== 'hazirlik-isler')).toBe(false);
  });

  it('Raporlar: CORE\'a yazılamayanlar yalnız arkon.yansima-oku ile; sekmesi açık olmayan sayfanın maddesi görünmez', () => {
    expect(acikSekmeler('raporlar', 'lead', ['sayfa.arkon', 'arkon.amir'])).toEqual(['raporlar', 'anomali', 'bakim']);
    expect(acikSekmeler('raporlar', 'lead', ['sayfa.arkon', 'arkon.amir', 'arkon.yansima-oku'])).toEqual(['raporlar', 'anomali', 'bakim', 'aktarim']);
    expect(sekmeliGorunur('raporlar', ['sayfa.arkon', 'arkon.yansima-oku'], gorur('operator'))).toBe(true);
    expect(sekmeliGorunur('raporlar', ['sayfa.arkon', 'arkon.operator'], gorur('operator'))).toBe(false);
    expect(sekmeliGorunur('uretim', ['sayfa.kuyruk'], gorur('operator'))).toBe(true);
    // Sekmeli olmayan sayfa kendi sayfa yetkisiyle.
    expect(sekmeliGorunur('ayarlar', [], gorur('operator'))).toBe(true);
  });

  it('ekrandaki sekme listesi paylaşılan sekme listesiyle aynı sırada', () => {
    // Raporlar'daki Günlük hedef Tablo'nun, İş panosu Sıra'nın kapısı ve sayfa yetkisiyle açılır; listede kendi anahtarları yoktur.
    expect([...new Set(URETIM_BOLUMLERI.map((b) => b.sayfa))]).toEqual(SEKMELI_SAYFALAR['uretim']);
    expect(RAPOR_BOLUMLERI.filter((b) => b.anahtar !== 'hedef').map((b) => b.sayfa)).toEqual(SEKMELI_SAYFALAR['raporlar']);
  });

  // 4714 D4b: hangi kişi hangi sekmeyi görür. İşlem kümeleri rollerin gerçek kümeleridir; son dördü tek işlemi eksik ya da fazla kişidir.
  it.each<[string, Role, Deneme['kullanici']['islemler'], string[]]>([
    ['yönetici', 'admin', ['sayfa.arkon', 'arkon.yonetici', 'sayfa.kuyruk'], ['Canlı', 'Tablo', 'İş panosu', 'Sıra']],
    ['amir', 'lead', ['sayfa.arkon', 'arkon.amir', 'sayfa.kuyruk'], ['Canlı', 'Tablo', 'İş panosu', 'Sıra']],
    ['hazırlık', 'prep', ['sayfa.arkon', 'arkon.hazirlik'], ['Canlı', 'Tablo', 'İş panosu', 'Sıra']],
    ['bakım', 'maint', ['sayfa.arkon', 'arkon.bakim'], ['Canlı', 'Tablo']],
    ['kalite', 'quality', ['sayfa.arkon', 'arkon.kalite'], ['Canlı', 'Tablo']],
    ['operatör, Kuyruk yetkisiyle', 'operator', ['sayfa.kuyruk', 'arkon.operator'], ['İş panosu']],
    ['kalite, Kuyruk yetkisiyle', 'quality', ['sayfa.arkon', 'arkon.kalite', 'sayfa.kuyruk'], ['Canlı', 'Tablo', 'İş panosu']],
    ['bakım, Kuyruk yetkisiyle', 'maint', ['sayfa.arkon', 'arkon.bakim', 'sayfa.kuyruk'], ['Canlı', 'Tablo', 'İş panosu']],
    ['telefondaki amir (sayfa.arkon düşer)', 'lead', ['arkon.amir', 'sayfa.kuyruk'], ['İş panosu']],
  ])('sekme şeridi, %s', async (_ad, rol, islemler, beklenen) => {
    sunucuKur({ rol, kullanici: { id: 14, ad: 'Deneme Kişi', islemler: [...islemler, YENI_EKRAN_ISLEMI] } }, { uclar: { 'GET /arkon/is-takibi': ornekCevap([]) } });
    arkonAc('/arkon/uretim');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe(beklenen[0] === 'Canlı' ? 'canli' : 'is-panosu');
    // Tek sekmesi olana şerit çizilmez.
    expect(within(b).queryAllByRole('tab').map((t) => t.textContent)).toEqual(beklenen.length > 1 ? beklenen : []);
  }, 20000);

  // Raporlar'a taşınan sekmeler Üretim'deki yetkileriyle görünür (4714).
  it.each<[string, Role, Deneme['kullanici']['islemler'], string[]]>([
    ['yönetici', 'admin', ['sayfa.arkon', 'arkon.yonetici'], ['Özet', 'Günlük hedef', 'Sapmalar', 'Makine güvenilirliği']],
    ['amir', 'lead', ['sayfa.arkon', 'arkon.amir'], ['Özet', 'Günlük hedef', 'Sapmalar', 'Makine güvenilirliği']],
    ['hazırlık', 'prep', ['sayfa.arkon', 'arkon.hazirlik'], ['Özet', 'Günlük hedef', 'Sapmalar']],
    ['bakım', 'maint', ['sayfa.arkon', 'arkon.bakim'], ['Özet', 'Günlük hedef', 'Makine güvenilirliği']],
    ['kalite', 'quality', ['sayfa.arkon', 'arkon.kalite'], ['Özet', 'Günlük hedef']],
  ])('Raporlar sekme şeridi, %s', async (_ad, rol, islemler, beklenen) => {
    sunucuKur({ rol, kullanici: { id: 14, ad: 'Deneme Kişi', islemler: [...islemler, YENI_EKRAN_ISLEMI] } });
    arkonAc('/arkon/raporlar');
    const b = await bolum('Raporlar');
    expect(await sekmesi(b)).toBe('raporlar');
    expect(within(b).getAllByRole('tab').map((t) => t.textContent)).toEqual(beklenen);
  }, 20000);

  it.each([
    ['hedef', '/arkon/raporlar', 'Raporlar', 'hedef', '?wc=1&bolum=hedef'],
    ['sapmalar', '/arkon/raporlar', 'Raporlar', 'sapmalar', '?wc=1&bolum=sapmalar'],
    ['bakim', '/arkon/uretim', 'Üretim', 'tablo', '?wc=1&bolum=tablo&satirlar=makine&sutunlar=bakim'],
  ])('Üretim\'den kalkan sekmenin yer imi yeni yerini açar: %s', async (eski, yol, ad, sekme, beklenenSorgu) => {
    sunucuKur(YONETICI);
    arkonAc(`/arkon/uretim?wc=1&bolum=${eski}`);
    expect(await sekmesi(await bolum(ad))).toBe(sekme);
    expect([adres(), sorgu()]).toEqual([yol, beklenenSorgu]);
  }, 20000);

  it('4714: Sıra adresi, Tablo\'yu gören ama Sıra\'yı görmeyen kişide iş panosunu açar', async () => {
    sunucuKur({ rol: 'quality', kullanici: { id: 15, ad: 'Deneme Kişi', islemler: ['sayfa.arkon', 'arkon.kalite', 'sayfa.kuyruk', YENI_EKRAN_ISLEMI] } }, { uclar: { 'GET /arkon/is-takibi': ornekCevap([]) } });
    arkonAc('/arkon/uretim?bolum=kuyruk');
    expect(await sekmesi(await bolum('Üretim'))).toBe('is-panosu');
  }, 20000);

  it('göremediği sekme adresle açılmaz: ilk açık sekmeye düşer, şeritte de yoktur', async () => {
    const BAKIMCI: Deneme = { rol: 'maint', kullanici: { id: 11, ad: 'Deneme Bakim', islemler: ['sayfa.arkon', 'arkon.bakim', YENI_EKRAN_ISLEMI] } };
    sunucuKur(BAKIMCI);
    arkonAc('/arkon/uretim?bolum=sapmalar');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('canli');
    expect(within(b).queryAllByRole('tab').map((t) => t.textContent)).toEqual(['Canlı', 'Tablo']);
    expect(adres()).toBe('/arkon/uretim');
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
    arkonAc('/arkon/raporlar?bolum=guvenilirlik');
    const b = await bolum('Raporlar');
    expect(await sekmesi(b)).toBe('raporlar');
    const serit = await within(b).findByRole('tablist', {}, { timeout: 10000 });
    expect(within(serit).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Özet', 'Günlük hedef', 'Sapmalar']);
  }, 20000);

  // K10, K11, K12: hiçbir rol eski adresten ölü sayfaya ya da yönlendirme döngüsüne düşmez; paketi açamayan kişi paketin adresinden kendi girişine gider.
  it.each<[string, Role, Deneme['kullanici']['islemler'], boolean, string]>([
    ['yönetici', 'admin', ['sayfa.arkon', 'arkon.yonetici'], true, ''],
    ['hazırlık', 'prep', ['sayfa.arkon', 'arkon.hazirlik'], true, '?bolum=tablo&sutunlar=hazirlik'],
    ['planlama', 'plan', ['sayfa.arkon', 'arkon.planlama'], true, ''],
    ['amir', 'lead', ['sayfa.arkon', 'arkon.amir'], false, ''],
    ['bakım', 'maint', ['sayfa.arkon', 'arkon.bakim'], false, ''],
    ['kalite', 'quality', ['sayfa.arkon', 'arkon.kalite'], false, ''],
  ])('%s: eski Hazırlık adresleri Tablo\'ya, giriş Üretim\'e, paket adresi açabilene gider', async (_ad, rol, islemler, paketAcar, giris) => {
    const kisi: Deneme = { rol: rol as Deneme['rol'], kullanici: { id: 12, ad: 'Deneme Kisi', islemler: [...islemler, YENI_EKRAN_ISLEMI] } };
    const dene = async (adresi: string, sonra: () => Promise<void>) => {
      sunucuKur(kisi);
      arkonAc(adresi);
      await sonra();
      cleanup();
      vi.unstubAllGlobals();
      window.localStorage.clear();
    };
    for (const eski of ['/arkon/kalite', '/arkon/hazirlik?bolum=kalite', '/arkon/hazirlik']) {
      // Hazırlığı açamayan kişi oradan kendi girişine, Üretim'in ilk sekmesine düşer.
      await dene(eski, async () => { expect(await sekmesi(await bolum('Üretim'))).toBe(paketAcar || eski === '/arkon/kalite' ? 'tablo' : 'canli'); });
    }
    await dene('/arkon', async () => { await bolum('Üretim'); expect([adres(), sorgu()]).toEqual(['/arkon/uretim', giris]); });
    for (const paket of ['/arkon/hazirlik/ORN-YOK', '/arkon/hazirlik?gonder=5', '/arkon/hazirlik?toplu=km&isler=5']) {
      if (paket.includes('?') && paketAcar) continue;
      await dene(paket, async () => { await bolum(paketAcar ? 'İş paketi' : 'Üretim'); expect(adres()).toBe(paketAcar ? '/arkon/hazirlik/ORN-YOK' : '/arkon/uretim'); });
    }
  }, 60000);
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

describe('Üretim ortak şeridi (T18)', () => {
  it('T18: bağlantı, saat, vardiya ve tesis çipleri sayfada bir kez; sekme değişince aynı şerit kalır, tesis seçimi Tablo ile Sıra arasında ortak', async () => {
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

    await sekmeyeGec(b, /Sıra/, 'kuyruk');
    await within(b).findByRole('group', { name: 'Kuyruk türü' }, { timeout: 10000 });
    expect(b.querySelectorAll('.tc-ay-saat')).toHaveLength(1);
    expect(b.querySelector('.tc-ay-saat')).toBe(saat);
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
    const kuyrukTesis = within(b).getAllByRole('group', { name: 'İş merkezi' });
    expect(kuyrukTesis).toHaveLength(1);
    expect(within(kuyrukTesis[0]!).getByRole('button', { name: 'Montaj' }).getAttribute('aria-pressed')).toBe('true');

  }, 30000);

  it('T18 tek sekme: yalnız İş panosu\'nu gören kişide sekme şeridi yok, ortak şerit (saat, bağlantı) yine bir kez', async () => {
    const KUYRUKCU: Deneme = { rol: 'operator', kullanici: { id: 12, ad: 'Deneme Kuyrukcu', islemler: ['sayfa.kuyruk', YENI_EKRAN_ISLEMI] } };
    sunucuKur(KUYRUKCU, { belgeler: tesisli, uclar: { 'GET /arkon/is-takibi': ornekCevap([ornekIs({ isEmriId: 1 })]) } });
    arkonAc('/arkon/uretim');
    const b = await bolum('Üretim');
    expect(await sekmesi(b)).toBe('is-panosu');
    expect(within(b).queryByRole('tablist')).toBeNull();
    await waitFor(() => { expect(b.querySelectorAll('.tc-ay-saat')).toHaveLength(1); }, { timeout: 10000 });
    expect(b.querySelector('.tc-ay-saat')?.closest('.tc-uh-merkez-saat')).not.toBeNull();
    expect(within(b).getAllByRole('status', { name: /Sunucuya bağlı/ })).toHaveLength(1);
    // Operatörün panosunda iş merkezi çipi yok (4705): kapsamı "İşlerim / İstasyon / Tümü" seçer.
    expect(await within(b).findByRole('button', { name: 'İşlerim 1' }, { timeout: 10000 })).toBeTruthy();
    expect(within(b).queryByRole('group', { name: 'İş merkezi' })).toBeNull();
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
  }, 30000);
});

describe('Raporlar ortak şeridi (T22)', () => {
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
    // Tesis çipleri yalnız tesise göre süzen sekmededir.
    await sekmeyeGec(b, /Günlük hedef/, 'hedef');
    expect(within(b).getAllByRole('group', { name: 'İş merkezi' })).toHaveLength(1);
    await sekmeyeGec(b, /Makine güvenilirliği/, 'guvenilirlik');
    await within(b).findByRole('table', { name: 'Makine güvenilirliği' }, { timeout: 10000 });
    expect(within(b).queryByRole('group', { name: 'İş merkezi' })).toBeNull();
    await sekmeyeGec(b, /CORE'a yazılamayanlar/, 'aktarim');
    expect(b.querySelector('.tc-ay-saat')).toBe(saat);
    expect(b.querySelector('.tc-ay-bant')).toBeNull();
  }, 30000);

  it('4714: eski Hazırlık adresleri Tablo\'yu Hazırlık sütunlarıyla açar; sorgu korunur', async () => {
    for (const eski of ['/arkon/hazirlik', '/arkon/hazirlik?bolum=kalite', '/arkon/kalite', '/arkon/hazirlik?emir=5']) {
      sunucuKur(YONETICI, { belgeler: tesisli });
      arkonAc(eski);
      expect(await sekmesi(await bolum('Üretim'))).toBe('tablo');
      expect(adres()).toBe('/arkon/uretim');
      const q = new URLSearchParams(sorgu());
      expect([q.get('bolum'), q.get('sutunlar'), q.get('emir')]).toEqual(['tablo', 'hazirlik', eski.includes('emir') ? '5' : null]);
      cleanup();
      vi.unstubAllGlobals();
      window.localStorage.clear();
    }
  }, 40000);
});
