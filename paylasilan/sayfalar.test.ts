import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { islemMi, veriIslemiMi } from './islemler.ts';
import { SAYFA_GRUPLARI, aramaUcuGecerliMi, ikinciMenulerinHatalari, sayfalariSirala } from './sayfa-tanimi.ts';
import type { IkinciMenuTanimi, SayfaTanimi } from './sayfa-tanimi.ts';
import { KAPALI_MODULLER, kapaliModulYoluMu } from './kapali-moduller.ts';
import { IKINCI_MENULER, SAYFALAR, SAYFA_ISLEMLERI, SAYFA_YOLLARI, TUM_IKINCI_MENULER, TUM_SAYFALAR } from './sayfalar.ts';

const KLASOR = fileURLToPath(new URL('./sayfalar/', import.meta.url));

// Sistem Merkezi'nin adresi değişti, yetkisi aynı kaldı: verilmiş roller yeniden kurulmasın.
const ISLEM_ADI_FARKLI: Readonly<Record<string, string>> = { '/sistem': 'sayfa.guvenlik' };

test('her sayfanın yolu ve işlemi bir kez geçer; işlem sayfa.<yol>, grup bilinen gruplardan, başlık ve simge doludur', () => {
  assert.equal(SAYFALAR.length > 0, true);
  assert.equal(new Set(SAYFA_YOLLARI).size, SAYFA_YOLLARI.length);
  assert.equal(new Set(SAYFA_ISLEMLERI).size, SAYFA_ISLEMLERI.length);
  const gruplar: readonly string[] = SAYFA_GRUPLARI;
  for (const s of SAYFALAR) {
    assert.match(s.yol, /^\/[a-z][a-z0-9-]*$/);
    assert.equal(s.islem, ISLEM_ADI_FARKLI[s.yol] ?? `sayfa.${s.yol.slice(1)}`);
    assert.equal(gruplar.includes(s.grup), true, s.yol);
    assert.notEqual(s.baslik.trim(), '', s.yol);
    assert.notEqual(s.simge.trim(), '', s.yol);
    const { aramaUcu } = s as Pick<SayfaTanimi, 'aramaUcu'>;
    if (aramaUcu !== undefined) assert.equal(aramaUcuGecerliMi(aramaUcu), true, `arama ucu yol biçiminde değil: ${s.yol}`);
    const { aramaIslemi } = s as Pick<SayfaTanimi, 'aramaIslemi'>;
    if (aramaIslemi !== undefined) {
      assert.notEqual(aramaUcu, undefined, `arama işlemi arama ucu olmadan verilmiş: ${s.yol}`);
      assert.equal(veriIslemiMi(aramaIslemi), true, `arama işlemi kayıtlı veri işlemi değil: ${s.yol}`);
    }
  }
  assert.deepEqual(SAYFA_YOLLARI, SAYFALAR.map((s) => s.yol));
  assert.deepEqual(SAYFA_ISLEMLERI, TUM_SAYFALAR.map((s) => s.islem));
});

test('modül dosyasındaki her sayfa listededir; iki dosya aynı yolu veremez', async () => {
  const dosyalar = (await readdir(KLASOR)).filter((ad) => ad.endsWith('.ts')).sort();
  assert.equal(dosyalar.length > 0, true);
  const bulunan: SayfaTanimi[] = [];
  for (const dosya of dosyalar) {
    const disari = (await import(pathToFileURL(`${KLASOR}${dosya}`).href)) as Record<string, unknown>;
    const sayfalar = Object.values(disari).filter((d): d is readonly SayfaTanimi[] => Array.isArray(d)).flat();
    assert.equal(sayfalar.length > 0, true, dosya);
    for (const s of sayfalar) assert.equal(Number.isFinite(s.sira), true, `${dosya}: ${s.yol}`);
    bulunan.push(...sayfalar);
  }
  assert.equal(new Set(bulunan.map((s) => s.yol)).size, bulunan.length);
  assert.deepEqual(sayfalariSirala(bulunan), TUM_SAYFALAR);
});

test('diziliş: önce grup sırası, sonra sayfanın sırası, eşitlikte yol; verilen sıra sonucu değiştirmez', () => {
  const [ilkGrup, ikinciGrup] = SAYFA_GRUPLARI;
  const sayfa = (ad: string, grup: SayfaTanimi['grup'], sira: number): SayfaTanimi =>
    ({ yol: `/${ad}`, islem: `sayfa.${ad}`, baslik: ad, simge: 'list', grup, sira });
  const tanimlar = [sayfa('d', ikinciGrup, 5), sayfa('c', ilkGrup, 20), sayfa('b', ilkGrup, 10), sayfa('a', ilkGrup, 20)];
  const beklenen = ['/b', '/a', '/c', '/d'];
  assert.deepEqual(sayfalariSirala(tanimlar).map((s) => s.yol), beklenen);
  assert.deepEqual(sayfalariSirala([...tanimlar].reverse()).map((s) => s.yol), beklenen);
  assert.equal(sayfalariSirala(tanimlar).some((s) => 'sira' in s), false);
});

test('Satın Alma grubu menüde Stok ile Kalite arasındadır; tek sayfadır, bölümleri ikinci menüdedir', () => {
  const gruplar = [...new Set(SAYFALAR.map((s) => s.grup))];
  const yer = gruplar.indexOf('Satın Alma');
  assert.deepEqual([gruplar[yer - 1], gruplar[yer + 1]], ['Stok', 'Kalite']);
  assert.deepEqual(
    SAYFALAR.filter((s) => s.grup === 'Satın Alma').map((s) => s.yol),
    ['/satin-alma'],
  );
});

// 195 a, 658 b: Planlama plan modülünün sayfasıdır; maddeleri planlama sayfalarını görme işlemini ister (yönetici, müdür ve planlama;
// 663 a). Maliyet ve kâr gösteren bölümler birim maliyet okumasını ister (planlama rolü maliyet görmez, 200 a). Reçete ve Rota'da
// planlama maddesi kalmaz.
test('Planlama ikinci menüsünde maddeler plan.planlama-oku, maliyet bölümleri finans.maliyet-oku ister; Reçete ve Rota yalnız kendi sayfasını', () => {
  const menu: IkinciMenuTanimi | undefined = IKINCI_MENULER.find((m) => m.kok === '/plan');
  assert.ok(menu);
  const maddeler = menu.gruplar.flatMap((g) => g.maddeler);
  assert.deepEqual(maddeler.map((m) => m.anahtar),
    ['kokpit', 'siparisler', 'malzeme', 'kapasite', 'urun-kapasitesi', 'ayarlar']);
  assert.ok(maddeler.every((m) => m.islem === 'plan.planlama-oku'));
  const bolumler = maddeler.flatMap((m) => m.bolumler ?? []);
  assert.deepEqual(bolumler.filter((b) => b.islem !== undefined).map((b) => [b.anahtar, b.islem]),
    ['siparis-maliyeti', 'ayar-maliyet', 'ayar-plan-maliyeti', 'ayar-gider'].map((a) => [a, 'finans.maliyet-oku']));
  assert.ok(maddeler.every((m) => m.veya === undefined && (m.yol === '/plan' || m.yol === `/plan/${m.anahtar}`)));
  const rr = IKINCI_MENULER.find((m) => m.kok === '/recete-rota');
  assert.ok(rr);
  // 4101-2: kapanış onayları Üretim Emirleri'ndedir; Reçete ve Rota maddelerinin hepsi sayfa işlemiyle görünür.
  assert.ok(rr.gruplar.flatMap((g) => g.maddeler).every((m) => m.islem === 'sayfa.recete-rota'));
});

test('İK ikinci menüsünde PDKS aktar maddesi yalnız nizamiye.pdks-aktar (341 a), Vardiyalar ve tatiller vardiya.tanim-yaz ister (2452-1 a); öteki maddeler ik.oku', () => {
  const menu: IkinciMenuTanimi | undefined = IKINCI_MENULER.find((m) => m.kok === '/ik');
  assert.ok(menu);
  const maddeler = menu.gruplar.flatMap((g) => g.maddeler);
  assert.deepEqual(maddeler.filter((m) => m.islem === 'nizamiye.pdks-aktar').map((m) => m.yol), ['/ik/pdks']);
  assert.deepEqual(maddeler.filter((m) => m.islem === 'vardiya.tanim-yaz').map((m) => m.yol), ['/ik/vardiya']);
  assert.ok(maddeler.filter((m) => m.yol !== '/ik/pdks' && m.yol !== '/ik/vardiya').every((m) => m.islem === 'ik.oku'));
});

test('Stok ikinci menüsünde Raflar maddesi yoktur; raf matrisi depo ve konum ekranlarından açılır', () => {
  const menu = IKINCI_MENULER.find((m) => m.kok === '/stok');
  const yollar = menu?.gruplar.flatMap((g) => g.maddeler.map((m) => m.yol)) ?? [];
  assert.equal(yollar.includes('/stok/depo'), true);
  assert.equal(yollar.some((y) => y.startsWith('/stok/raflar')), false);
});

test('modül dosyasındaki her ikinci menü toplayıcıdadır ve geçerlidir: kök kayıtlı sayfa, yollar kökün altında ve tekil, işlemler kayıtlı', async () => {
  const dosyalar = (await readdir(KLASOR)).filter((ad) => ad.endsWith('.ts')).sort();
  const bulunan: IkinciMenuTanimi[] = [];
  for (const dosya of dosyalar) {
    const disari = (await import(pathToFileURL(`${KLASOR}${dosya}`).href)) as Record<string, unknown>;
    for (const [ad, deger] of Object.entries(disari)) {
      if (Array.isArray(deger)) continue;
      // Sayfa dosyası yalnız sayfa listesi ve ikinci menü verir; başka dışa açılan değer toplayıcıya girmeden kalırdı.
      assert.equal(typeof deger === 'object' && deger !== null && 'gruplar' in deger, true, `${dosya}: ${ad}`);
      bulunan.push(deger as IkinciMenuTanimi);
    }
  }
  const kokSirali = (liste: readonly IkinciMenuTanimi[]) => [...liste].sort((a, b) => (a.kok < b.kok ? -1 : 1));
  assert.deepEqual(kokSirali(TUM_IKINCI_MENULER), kokSirali(bulunan));
  assert.deepEqual(ikinciMenulerinHatalari(TUM_IKINCI_MENULER, { sayfaYollari: TUM_SAYFALAR.map((s) => s.yol), islemMi }), []);
  assert.deepEqual(ikinciMenulerinHatalari(IKINCI_MENULER, { sayfaYollari: SAYFA_YOLLARI, islemMi }), []);
});

test('kapalı modülün sayfası ve ikinci menüsü listede yoktur; sayfa işlemi kalır', () => {
  assert.equal(KAPALI_MODULLER.length > 0, true);
  for (const ad of KAPALI_MODULLER) {
    assert.equal(TUM_SAYFALAR.some((s) => s.yol === `/${ad}`), true, ad);
    assert.equal(SAYFALAR.some((s) => kapaliModulYoluMu(s.yol)), false, ad);
    assert.equal(IKINCI_MENULER.some((m) => kapaliModulYoluMu(m.kok)), false, ad);
    assert.equal(islemMi(`sayfa.${ad}`), true, ad);
  }
  assert.equal(SAYFALAR.length, TUM_SAYFALAR.length - KAPALI_MODULLER.length);
});

test('4292, 5425, 5655: Üretim Emirleri ikinci menüsünde Emirler\'den sonra Üretim girişi, Kayıtlar ve Hazırlık listesi; Hazırlık listesi Adım Durumu yetkisiyle görünür (ayrı sayfa yetkisi yok)', () => {
  const menu = TUM_IKINCI_MENULER.find((m) => m.kok === '/uretim-emirleri');
  const maddeler = menu?.gruplar.flatMap((g) => g.maddeler) ?? [];
  const i = maddeler.findIndex((m) => m.yol === '/uretim-emirleri/hazirlik-listesi');
  assert.deepEqual(maddeler.slice(0, i + 1).map((m) => m.yol), ['/uretim-emirleri', '/uretim-emirleri/giris', '/uretim-emirleri/kayitlar', '/uretim-emirleri/hazirlik-listesi']);
  assert.equal(maddeler[i]?.islem, 'sayfa.adim-durumu');
  assert.equal(SAYFA_YOLLARI.some((y) => y.includes('hazirlik-listesi')), false);
});
