// Eşlik tablosu (4253): "bu dosya değişirse şu test de koşar". Her satır, CI'da tekrar tekrar kırmızı çıkan ama yerel denemenin
// (--vt) hiç koşmadığı bir testi değişen dosyaya bağlar. Kural metin olarak yazarın okumasına bırakılmaz; araç koşar (3262 a).
// `kod` DEVIR hata kaydındaki kalıp kodudur (araclar/hata-kaliplari.json "kapi"): aynı kırmızı tekrar ederse yeni satır buraya eklenir.

import type { TestAdimi } from './teslim-vt.ts';

export interface EslikSatiri {
  kod: string;
  // Satırın neden var olduğu: hangi kırmızı, kaç işte (yeni satır yazanın gerekçesi; adım adında görünmez).
  neden: string;
  yol: RegExp;
  // Verilirse dosya içeriği de uymalıdır (ör. göçlerin yalnız RESTRICT anahtar ekleyeni).
  icerik?: RegExp;
  // Koşulan dosya; komut satırında ayrıca adı geçer, olmayan hedef plana sessizce girmesin diye test edilir.
  hedef: string;
  argv: readonly string[];
  // PostgreSQL ister: kısa yola (yalnız istemci) düşen yamada küme açılmaz; böyle satırın yolu kısa yola giremez.
  vt: boolean;
  // Tablo testinin kullandığı örnek yol ve içerik; satır tetiklenir.
  ornek: { yol: string; icerik?: string };
}

const NODE_TEST = ['node', '--import', './araclar/ortam-yukle-goc.ts', '--import', './araclar/kablolama-yukle.ts', '--test'];
const GOC = /^sunucu\/gocler\/[^/]+\.sql$/;
const UCLAR = /^sunucu\/moduller\/[a-z][a-z0-9-]*\/uclar\.ts$/;
// Uç uclar.ts dışında da tanımlanır; tanım (uc({) içeren her modül dosyası uç taramalarını koşturur.
const UC_TASIYAN = /^sunucu\/moduller\/[a-z][a-z0-9-]*\/(?:[^/]+\/)*[^/]+(?<!\.test)\.ts$/;
const UC_TANIMI = /\buc\(\{/;
const ROL_YAZAN = /\brol_islemi\b|\b(?:INTO|UPDATE|FROM)\s+rol\b/i;
// Kodlu her dosya: sınır denetimi test dosyalarındaki ithali de denetler (kural a-m).
const KOD = /^(?:sunucu|istemci|paylasilan|arkon|ekran-testleri|araclar)\/.+\.(?:ts|tsx|mts|js|mjs)$/;

export const ESLIK_TABLOSU: readonly EslikSatiri[] = [
  {
    kod: 'restrict-listesi',
    neden: 'yeni ON DELETE/UPDATE RESTRICT anahtar kisit-restrict.test.ts listesine girmediğinde yalnız CI kırmızıydı (4217-2, 4206 D3a, 4248 D1)',
    yol: GOC,
    icerik: /\bON\s+(?:DELETE|UPDATE)\s+RESTRICT\b/i,
    hedef: 'sunucu/cekirdek/kisit-restrict.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/kisit-restrict.test.ts'],
    vt: true,
    ornek: { yol: 'sunucu/gocler/20261207000000_ornek.sql', icerik: 'ALTER TABLE a ADD FOREIGN KEY (b_id) REFERENCES b (id) ON DELETE RESTRICT;' },
  },
  {
    kod: 'yetki-matrisi-esligi',
    neden: 'yetki beklentisi, rol göçü ve kurulum/yetki-matrisi.md birlikte değişmediğinde yalnız CI kırmızıydı (4248 E1-2)',
    yol: /^(?:araclar\/yetki-beklentisi(?:\.ts|\/[^/]+\.ts)|kurulum\/yetki-matrisi\.md|paylasilan\/islemler\.ts|sunucu\/moduller\/[a-z][a-z0-9-]*\/uclar\.ts)$/,
    hedef: 'araclar/yetki-matrisi.test.ts',
    argv: [...NODE_TEST, 'araclar/yetki-matrisi.test.ts'],
    vt: true,
    ornek: { yol: 'araclar/yetki-beklentisi/uretim-emirleri.ts' },
  },
  {
    kod: 'yetki-matrisi-esligi',
    neden: 'rol x işlem satırı yazan göç beklenen matrisle aynı olmalı (araclar/yetki-matrisi.test.ts)',
    yol: GOC,
    icerik: ROL_YAZAN,
    hedef: 'araclar/yetki-matrisi.test.ts',
    argv: [...NODE_TEST, 'araclar/yetki-matrisi.test.ts'],
    vt: true,
    ornek: { yol: 'sunucu/gocler/20261207000001_ornek_rol.sql', icerik: 'INSERT INTO rol_islemi (rol_id, islem) VALUES (1, \'ornek.oku\');' },
  },
  {
    kod: 'denetim-kapsami',
    neden: 'yeni uç onaylı denetim kapsamı listesini (kart #212) değiştirdiğinde yalnız CI kırmızıydı (4214-oc)',
    yol: UCLAR,
    hedef: 'sunucu/cekirdek/uygulama.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/uygulama.test.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/stok/uclar.ts' },
  },
  {
    kod: 'denetim-kapsami',
    neden: 'uç uclar.ts dışında da tanımlanır (ör. logo modülünün ek uç dosyaları); tanım içeren her modül dosyası aynı testi koşar',
    yol: UC_TASIYAN,
    icerik: UC_TANIMI,
    hedef: 'sunucu/cekirdek/uygulama.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/uygulama.test.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/logo/ek-uclar.ts', icerik: "export const EK = [uc({ yol: '/ornek', islem: 'logo.oku' })];" },
  },
  {
    kod: 'oturum-uclari',
    neden: 'yeni "oturum" ucu onaylı listeye girmediğinde yalnız paketin testi kırmızıydı (5102, D16)',
    yol: UCLAR,
    hedef: 'sunucu/cekirdek/oturum-uclari.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/oturum-uclari.test.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/stok/uclar.ts' },
  },
  {
    kod: 'oturum-uclari',
    neden: 'uç uclar.ts dışında da tanımlanır; tanım içeren her modül dosyası aynı testi koşar',
    yol: UC_TASIYAN,
    icerik: UC_TANIMI,
    hedef: 'sunucu/cekirdek/oturum-uclari.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/oturum-uclari.test.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/logo/ek-uclar.ts', icerik: "export const EK = [uc({ yol: '/ornek', islem: 'logo.oku' })];" },
  },
  {
    kod: 'tekrar-kapsami',
    neden: 'stok, üretim, sevkiyat ya da finansta tekrar korumasız yeni uç yalnız paketin testinde yakalanıyordu (5102, D16)',
    yol: UCLAR,
    hedef: 'sunucu/cekirdek/tekrar-kapsami.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/tekrar-kapsami.test.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/stok/uclar.ts' },
  },
  {
    kod: 'tekrar-kapsami',
    neden: 'uç uclar.ts dışında da tanımlanır; tanım içeren her modül dosyası aynı testi koşar',
    yol: UC_TASIYAN,
    icerik: UC_TANIMI,
    hedef: 'sunucu/cekirdek/tekrar-kapsami.test.ts',
    argv: [...NODE_TEST, 'sunucu/cekirdek/tekrar-kapsami.test.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/logo/ek-uclar.ts', icerik: "export const EK = [uc({ yol: '/ornek', islem: 'logo.oku' })];" },
  },
  {
    kod: 'imza-yetkileri',
    neden: 'rollerin Onaylar sayfasını görmesi imza yetkileri testinde sayılır; işlem ya da sayfa değişince yalnız paketin testi kırmızıydı (5102, D16)',
    yol: /^paylasilan\/(?:islemler\.ts|sayfalar\.ts|sayfalar\/[^/]+(?<!\.test)\.ts)$/,
    hedef: 'sunucu/moduller/imza-yetkileri/imza-yetkileri.test.ts',
    argv: [...NODE_TEST, 'sunucu/moduller/imza-yetkileri/imza-yetkileri.test.ts'],
    vt: true,
    ornek: { yol: 'paylasilan/islemler.ts' },
  },
  {
    kod: 'imza-yetkileri',
    neden: 'role işlem yazan göç de aynı testi değiştirir',
    yol: GOC,
    icerik: ROL_YAZAN,
    hedef: 'sunucu/moduller/imza-yetkileri/imza-yetkileri.test.ts',
    argv: [...NODE_TEST, 'sunucu/moduller/imza-yetkileri/imza-yetkileri.test.ts'],
    vt: true,
    ornek: { yol: 'sunucu/gocler/20261207000001_ornek_rol.sql', icerik: 'INSERT INTO rol_islemi (rol_id, islem) VALUES (1, \'ornek.oku\');' },
  },
  {
    kod: 'gosterim-sesi',
    neden: 'gösterim cümlesi (modülün izle.ts dosyası) ses dosyasıyla birlikte değişmediğinde yalnız paketin testi kırmızıydı (5102, D16)',
    yol: /^istemci\/src\/(?:ortak\/gosterim\/.+|moduller\/[a-z][a-z0-9-]*\/izle\.ts)$/,
    hedef: 'istemci/src/ortak/gosterim/ses.test.ts',
    argv: ['vitest', 'run', '--config', 'istemci/vite.config.ts', 'src/ortak/gosterim/ses.test.ts'],
    vt: false,
    ornek: { yol: 'istemci/src/moduller/stok/izle.ts' },
  },
  {
    kod: 'plan-menusu',
    neden: 'Planlama menüsü değişince reçete-rota planlama-derle testi kırılıyordu, --vt plan komşusu saymıyordu (4246)',
    yol: /^paylasilan\/sayfalar\/plan\.ts$/,
    hedef: 'istemci/src/moduller/recete-rota/planlama-derle.test.ts',
    argv: ['vitest', 'run', '--config', 'istemci/vite.config.ts', 'src/moduller/recete-rota/planlama-derle.test.ts'],
    vt: false,
    ornek: { yol: 'paylasilan/sayfalar/plan.ts' },
  },
  {
    kod: 'sinir',
    neden: 'test dosyasındaki başka modül ithali ve öteki sınır kuralları yalnız CI denetim işinde yakalanıyordu (4206)',
    yol: KOD,
    hedef: 'araclar/sinir-denetimi.ts',
    argv: ['node', 'araclar/sinir-denetimi.ts'],
    vt: false,
    ornek: { yol: 'sunucu/moduller/stok/stok.test.ts' },
  },
];

export const satirUyar = (s: EslikSatiri, f: string, icerikOku: (yol: string) => string | null): boolean =>
  s.yol.test(f) && (!s.icerik || s.icerik.test(icerikOku(f) ?? ''));

// `kapsanan`: planın zaten koştuğu test dosyaları (çekirdek globu, araç testi); aynı dosya ikinci kez koşmaz.
// Aynı hedefe birden çok satır uyarsa tek adım olur, ad ilk uyan satırın kodunu taşır.
export function eslikAdimlari(
  dosyalar: readonly string[],
  varMi: (yol: string) => boolean,
  icerikOku: (yol: string) => string | null,
  kapsanan: (hedef: string) => boolean,
  tablo: readonly EslikSatiri[] = ESLIK_TABLOSU,
): TestAdimi[] {
  const adimlar: TestAdimi[] = [];
  const gorulen = new Set<string>();
  for (const s of tablo) {
    if (gorulen.has(s.hedef) || kapsanan(s.hedef) || !varMi(s.hedef)) continue;
    const f = dosyalar.find((d) => !d.includes('..') && satirUyar(s, d, icerikOku));
    if (f === undefined) continue;
    gorulen.add(s.hedef);
    adimlar.push({ ad: `eşlik ${s.kod}: ${s.hedef} (${f})`, argv: [...s.argv] });
  }
  return adimlar;
}
