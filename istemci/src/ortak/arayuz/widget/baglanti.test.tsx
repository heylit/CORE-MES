import { cleanup, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { KOMUT_YAZMALARI, PANO_OKUMALARI } from '#paylasilan/pano-okumalari.ts';
import { ROL_GORUNUMLERI, widgetGorunumleri } from '#paylasilan/rol-gorunumleri.ts';
import { IKINCI_MENULER, SAYFALAR } from '#paylasilan/sayfalar.ts';
import { anaSayfaKaynaklari, rolKaynaklari } from '../../rota/ana-sayfa.ts';
import { gorunenKomutlar, komutlar } from '../../rota/komutlar.ts';
import { miniPanolar } from '../../rota/mini-pano.ts';
import { DIKKAT, EN_COK_TUS, acikWidgetlar, bilinenWidgetlar, hazirWidgetlar, masaustuKalemleri, masaustuWidgetlari, tusSecenekleri } from './dizilim.ts';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const islemliler = komutlar.filter((k) => k.kisa !== undefined);
const kaynak = new Map(anaSayfaKaynaklari.map((k) => [k.anahtar, k]));
const acik = (rol: string, islemler: readonly string[] = ISLEMLER) => {
  const roller = widgetGorunumleri([rol]);
  const isler = new Set(roller.flatMap((r) => r.kaynaklar ?? []));
  const widgetlar = acikWidgetlar({ kaynaklar: anaSayfaKaynaklari, isler: rolKaynaklari(anaSayfaKaynaklari, isler), panolar: miniPanolar, islemler });
  const gorunen = gorunenKomutlar(komutlar, { sayfalar: SAYFALAR, menuler: IKINCI_MENULER, islemler });
  return {
    adlar: hazirWidgetlar(roller, widgetlar).map((a) => widgetlar.find((w) => w.anahtar === a)?.ad),
    tuslar: tusSecenekleri(roller, gorunen).slice(0, EN_COK_TUS).map((k) => k.kisa),
  };
};

describe('rollerin hazır dizilimi (T1, P1)', () => {
  it.each([
    ['vardiya_sorumlusu', ['Makineler', 'Bugün dikkat', 'Üretim durumu', 'Tesis OEE', 'Duruş nedenleri'], ['Makineye ver', 'Hazırlık', 'Fazla mesai', 'Planlı duruş']],
    ['planlama_proje', ['Bugün dikkat', 'Planlama işleri', 'Hafta doluluğu', 'Terminler', 'Makineler'], ['Yeni emir', 'Plan sırası', 'Siparişler', 'Eksik malzeme']],
    ['kalite', ['Bugün dikkat', 'Karar bekleyen', 'Açık uygunsuzluk', 'Hurda oranı'], ['Hatalı karar', 'Giriş kontrol', 'Uygunsuz parça', 'Emir kontrolü']],
    ['depo', ['Bugün dikkat', 'Malzeme isteği', 'Mal kabul', 'Kritik stok', 'Stok hareketi'], ['Mal kabul', 'İstek hazırla', 'Malzeme taşı', 'Sayım']],
    ['satin_alma', ['Bugün dikkat', 'Satın alma işleri', 'Tedarik akışı', 'Kritik stok', 'Stok hareketi'], ['Talep aç', 'Sipariş ver', 'Geciken teslim', 'Teklifler']],
    ['operator', ['Çalışan işlerim'], []],
    ['satis', ['Bugün dikkat', 'Terminler', 'Bu ay sipariş'], ['Yeni sipariş', 'Yeni teklif', 'Sipariş onayı', 'Revizyonlar']],
    ['mudur', ['Makineler', 'Bugün sağlam', 'Tesis OEE', 'Terminler', 'Bugün dikkat'], ['Talep onayı', 'Sipariş onayı', 'Üretim', 'Plan sırası']],
  ])('%s', (rol, widgetlar, tuslar) => {
    expect(acik(rol)).toEqual({ adlar: widgetlar, tuslar });
  });
  it('yönetici müdürün diziliminden başlar', () => { expect(acik('yonetici')).toEqual(acik('mudur')); });
  it('yetkisi olmayan tuşun yerine rolün sıradaki tuşu gelir', () => {
    expect(acik('satis', ISLEMLER.filter((i) => i !== 'siparisler.onayla')).tuslar).toEqual(['Yeni sipariş', 'Yeni teklif', 'Revizyonlar', 'Yeni müşteri']);
  });
  it('yalnız okuyana kayıt açan tuş çizilmez (K3)', () => {
    const okuyan = ISLEMLER.filter((i) => i.startsWith('sayfa.') || i.endsWith('.oku') || i === 'arkon.amir');
    expect(acik('satin_alma', okuyan).tuslar).toEqual(['Geciken teslim', 'Teklifler', 'Fason işler']);
    expect(acik('vardiya_sorumlusu', okuyan).tuslar).toEqual(['Hazırlık']);
  });
  it('listelerdeki her anahtar programda vardır; tuşun sayısı var olan bir iş kaynağından gelir', () => {
    const widgetlar = bilinenWidgetlar(anaSayfaKaynaklari, miniPanolar);
    const tuslar = new Set(islemliler.map((k) => k.anahtar));
    for (const [rol, g] of Object.entries(ROL_GORUNUMLERI)) {
      expect((g.widgetlar ?? []).filter((a) => !widgetlar.has(a)), rol).toEqual([]);
      expect((g.tuslar ?? []).filter((a) => !tuslar.has(a)), rol).toEqual([]);
    }
    expect(komutlar.filter((k) => k.sayac !== undefined && kaynak.get(k.sayac.kaynak)?.tur !== 'is').map((k) => k.anahtar)).toEqual([]);
  });
});

// Tablo ile kaynak ayrışırsa sunucudaki pano-okuma.test.ts yanlış yetkiyi ölçerdi.
describe('okuma tablosu kaynağın kendisiyle aynıdır (K3)', () => {
  const okunan = async (Ekran: ComponentType): Promise<string[]> => {
    const yollar = new Set<string>();
    vi.stubGlobal('fetch', (adres: string) => { yollar.add(`GET ${adres.replace('/api', '').split('?')[0] ?? ''}`); return new Promise(() => undefined); });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><Ekran /></MemoryRouter></QueryClientProvider>);
    await vi.waitFor(() => { expect(yollar.size).toBeGreaterThan(0); });
    cleanup();
    return [...yollar].sort();
  };
  // Panonun yalnız işlemi olana yaptığı ikinci okuma: ayrı satırdır.
  const EK_OKUMALAR = ['mini-stok-sevk', 'mini-planlama-emir'];
  const goren = (k: { islem?: string; veya?: readonly string[] }) => [...new Set([k.islem, ...(k.veya ?? [])])].sort();
  const paneldekiler = anaSayfaKaynaklari.filter((k) => k.kisisel !== true && (k.tur === 'is' || k.widget !== undefined));

  it('panele girebilen her kaynak tablodadır', () => {
    expect(Object.keys(PANO_OKUMALARI).filter((a) => !a.startsWith('mini-')).sort()).toEqual(paneldekiler.map((k) => k.anahtar).sort());
    expect(Object.keys(PANO_OKUMALARI).filter((a) => a.startsWith('mini-') && !EK_OKUMALAR.includes(a)).sort()).toEqual(miniPanolar.map((p) => `mini-${p.anahtar}`).sort());
  });
  it.each(paneldekiler.map((k) => [k.anahtar, k] as const))('%s', async (anahtar, k) => {
    const satir = PANO_OKUMALARI[anahtar];
    expect(goren(k)).toEqual([...new Set(satir?.goren)].sort());
    expect(k.gerek ?? []).toEqual(satir?.gerek ?? []);
    expect(await okunan(k.kaynak)).toEqual([...(satir?.uclar ?? [])].sort());
  });
  it.each(miniPanolar.map((p) => [`mini-${p.anahtar}`, p] as const))('%s', async (anahtar, p) => {
    const satir = PANO_OKUMALARI[anahtar];
    expect(goren(p)).toEqual([...new Set(satir?.goren)].sort());
    expect((await okunan(p.ekran)).filter((y) => y !== 'GET /oturum')).toEqual(satir?.uclar);
  });
  it('kaydeden ucun işlemini isteyen tuşlar tabloyla aynıdır', () => {
    for (const [anahtar, satir] of Object.entries(KOMUT_YAZMALARI)) expect(goren(komutlar.find((k) => k.anahtar === anahtar) ?? {}), anahtar).toEqual([...satir.goren].sort());
  });
});

it('iş kaynakları panelde yalnız "Bugün dikkat"ta görünür', () => {
  expect(anaSayfaKaynaklari.filter((k) => k.tur === 'is' && k.widget !== undefined)).toEqual([]);
  expect(bilinenWidgetlar(anaSayfaKaynaklari, miniPanolar).has(DIKKAT)).toBe(true);
});

describe('masaüstüne çıkan kaynaklar (T22)', () => {
  const degeri = (d: string) => [...anaSayfaKaynaklari, ...miniPanolar.map((p) => ({ ...p, anahtar: `mini-${p.anahtar}` }))].filter((k) => k.masaustu === d).map((k) => k.anahtar).sort();
  // Yeni kaynak bu listeye bilerek yazılır: ad, tutar ya da elle yazılmış metin taşımadığına bakılmadan masaüstüne çıkmaz.
  it('liste adıyla bellidir', () => {
    expect(degeri('sade')).toEqual(['istasyonlar-makine-grafik', 'siparisler-onay-is']);
    expect(degeri('evet')).toEqual([
      'arkon-bakim-is', 'arkon-hazirlik-is', 'arkon-kalite-is', 'idari-isler-is', 'istasyonlar-duran-is', 'kalibrasyon-is', 'kalite-merkezi-giris-is', 'kalite-merkezi-hatali-is',
      'kalite-merkezi-ilk-parca-is', 'kalite-merkezi-karar-olcu', 'kalite-merkezi-uygunsuzluk-is', 'kalite-merkezi-uygunsuzluk-olcu', 'kisiler-eksik-is', 'malzemeler-onay-is', 'mini-planlama', 'mini-satin-alma', 'mini-stok', 'mini-uretim', 'mini-uretim-terminali',
      'nizamiye-is', 'oee-olcu', 'plan-doluluk-olcu', 'plan-is', 'rota-onay-is', 'rota-revizyon-is', 'satin-alma-akis-grafik', 'satin-alma-is', 'satin-alma-mal-kabul-is', 'satin-alma-mal-kabul-olcu',
      'satin-alma-onay-is', 'satin-alma-planlama-onayi-is', 'sevkiyat-is', 'siparisler-aylik-olcu', 'siparisler-teklif-is', 'siparisler-termin-grafik', 'siparisler-termin-is', 'stok-dusuk-is', 'stok-eksik-emir-is', 'stok-hareket-olcu',
      'stok-istek-is', 'stok-istek-olcu', 'stok-kritik-olcu', 'stok-sayim-is', 'uretim-emirleri-durus-olcu', 'uretim-emirleri-hurda-grafik', 'uretim-emirleri-kuyrugum-is', 'uretim-emirleri-planlanacak-is',
      'uretim-emirleri-uretim-olcu', 'vardiya-vardiyasiz-is',
    ]);
  });
  it('bildirmeyen kaynak ve kalem çıkmaz; dikkat listesi kaynak kaynak süzülür', () => {
    const yeni = { ...kaynak.get('stok-dusuk-is')!, masaustu: undefined };
    const evet = kaynak.get('plan-is')!;
    const w = { anahtar: DIKKAT, ad: 'Bugün dikkat', simge: 'bolt' as const, yol: '/', genis: true };
    expect(masaustuWidgetlari([{ ...w, kaynaklar: [yeni, evet, kaynak.get('finans-is')!] }]).map((x) => x.kaynaklar)).toEqual([[evet]]);
    expect(masaustuWidgetlari([{ ...w, kaynaklar: [yeni] }])).toEqual([]);
    const kalem = { anahtar: 'a', baslik: 'ORN Firma', ayrinti: 'ORN Kişi', aciliyet: 'bugun' as const, sonTarih: null, yol: '/x', eylem: 'Aç', neden: 'ORN Kişi' };
    expect(masaustuKalemleri({ masaustu: 'sade' }, [kalem])).toEqual([]);
    expect(masaustuKalemleri({ masaustu: 'sade' }, [{ ...kalem, sade: 'ORN-1' }])).toEqual([{ ...kalem, sade: 'ORN-1', baslik: 'ORN-1', ayrinti: null, neden: null }]);
    expect(masaustuKalemleri({}, [kalem])).toEqual([]);
  });
});
