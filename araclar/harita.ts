import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ucEnvanteri, yetkiMetni } from '#cekirdek/uc.ts';
import type { UcOzeti } from '#cekirdek/uc.ts';
import { modulBasinaUclar } from '#cekirdek/uygulama.ts';
import { KABLOLAMA, etkiKos, kablolamaOku } from './etki.ts';
import type { KablolamaBagi } from './etki.ts';
import { dinamikSqlGocleri, disariImzalari, ekranCagrilari, sutunMetni, tabloSutunlari } from './harita-ayrinti.ts';
import type { EkranCagrilari, Imzalar, TabloSutunlari } from './harita-ayrinti.ts';
import { KATMANLAR, dosyalariTopla, modulIthalleri, modulKenarlari } from './sinir-denetimi.ts';
import { altKlasorler, dosyaAdlari, gocAdindakiModul, sahiplikTopla, sirali, tsAyir } from './tablo-sahipligi.ts';
import type { BelirsizTablo, GocOzeti, ModulTablosu } from './tablo-sahipligi.ts';
import type { Katmanlar, KaynakDosya } from './sinir-denetimi.ts';

export interface ModulHaritasi {
  ad: string;
  sunucu: boolean;
  istemci: boolean;
  rota: boolean;
  sozlesme: boolean;
  uclar: UcOzeti[];
  islemler: string[];
  tablolar: ModulTablosu[];
  gocler: GocOzeti[];
  disaAciklar: string[];
  bagimli: string[];
  testteBagimli: string[];
  bagimlilar: string[];
  testteBagimlilar: string[];
  disKullananlar: string[];
}

export interface Harita {
  moduller: ModulHaritasi[];
  sahipsizGocler: GocOzeti[];
  belirsizTablolar: BelirsizTablo[];
  // Uygulanış sırası: koşucu dosya adına göre sıralar.
  gocSirasi: string[];
  sayfaIslemleri: string[];
  // Yaşayan bütün tabloların sütunları; kaynak göç DDL'i.
  sutunlar: TabloSutunlari[];
  // Tablo komutunu dizgeden kurabilen göçler; varsa sütun listesi eksik olabilir.
  dinamikSqlGocleri: string[];
}

// Yalnız tek modül kipinde üretilir: derleyiciyi yüklemek tam haritayı yavaşlatır.
export interface ModulAyrintisi {
  imzalar: Imzalar;
  cagrilar: EkranCagrilari;
  // Kablolama dosyası yoksa null: bölüm basılmaz.
  baglar: KablolamaBagi[] | null;
}

export type { BelirsizTablo, GocOzeti, ModulTablosu };

const KOK = fileURLToPath(new URL('../', import.meta.url));

// Tip dışa açımı `(tip)` ile işaretlenir: çalışma anında yoktur, ithal eden `import type` yazar.
function disaAciklar(icerik: string): string[] {
  const { kod, dizgeler: kaynaklar } = tsAyir(icerik);
  const sonuc: string[] = [];
  for (const e of kod.matchAll(/\bexport\s+(type\s+)?\{([^}]*)\}/g)) {
    for (const parca of (e[2] ?? '').split(',').map((p) => p.trim()).filter((p) => p !== '')) {
      const tip = e[1] !== undefined || parca.startsWith('type ');
      const ad = parca.replace(/^type\s+/, '').split(/\s+as\s+/).pop() ?? '';
      sonuc.push(tip ? `${ad} (tip)` : ad);
    }
  }
  for (const e of kod.matchAll(/\bexport\s+(?:declare\s+)?(?:async\s+)?(const|let|var|function\*?|class|enum|type|interface)\s+(\w+)/g)) {
    sonuc.push(e[1] === 'type' || e[1] === 'interface' ? `${e[2] ?? ''} (tip)` : (e[2] ?? ''));
  }
  for (const e of kod.matchAll(/\bexport\s+\*\s+(?:as\s+(\w+)\s+)?from\s+"(\d+)"/g)) {
    sonuc.push(e[1] ?? `* (${kaynaklar[Number(e[2])] ?? ''})`);
  }
  if (/\bexport\s+default\b/.test(kod)) sonuc.push('default');
  return sirali(sonuc);
}

const dizgeler = (deger: unknown): string[] =>
  Array.isArray(deger) ? deger.filter((o): o is string => typeof o === 'string') : [];

async function ithalEt(dosya: string): Promise<Record<string, unknown>> {
  return (await import(pathToFileURL(dosya).href)) as Record<string, unknown>;
}

interface Bagimlilik {
  bagimli: Set<string>;
  testteBagimli: Set<string>;
  bagimlilar: Set<string>;
  testteBagimlilar: Set<string>;
  disKullananlar: Set<string>;
}

// A, B'nin dosyasını ithal ediyorsa A bağımlıdır; B'nin "ona bağımlı" listesine A girer.
async function bagimliliklariTopla(kok: string): Promise<Map<string, Bagimlilik>> {
  const sonuc = new Map<string, Bagimlilik>();
  const al = (modul: string): Bagimlilik => {
    const var_ = sonuc.get(modul) ?? {
      bagimli: new Set(), testteBagimli: new Set(), bagimlilar: new Set(), testteBagimlilar: new Set(), disKullananlar: new Set(),
    };
    sonuc.set(modul, var_);
    return var_;
  };
  const dosyalar: KaynakDosya[] = [];
  for (const klasor of ['sunucu', 'araclar']) {
    if (!existsSync(join(kok, klasor))) continue;
    for (const dosya of await dosyalariTopla(kok, klasor)) dosyalar.push({ dosya, icerik: await readFile(join(kok, dosya), 'utf8') });
  }
  // Kenarlar sınır aracının döngü denetimiyle aynı kaynaktan okunur.
  for (const kenar of modulKenarlari(dosyalar)) {
    (kenar.test ? al(kenar.kaynak).testteBagimli : al(kenar.kaynak).bagimli).add(kenar.hedef);
    (kenar.test ? al(kenar.hedef).testteBagimlilar : al(kenar.hedef).bagimlilar).add(kenar.kaynak);
  }
  for (const ithal of modulIthalleri(dosyalar)) {
    if (ithal.kaynak === null && !ithal.test && ithal.hedef.taraf === 'sunucu') al(ithal.hedef.ad).disKullananlar.add(ithal.dosya);
  }
  return sonuc;
}

// Liste elle tutulmaz: uçlar çekirdeğin keşfinden, işlemler modülün işlem dosyasından, gerisi diskten okunur.
export async function haritaTopla(kok: string = KOK): Promise<Harita> {
  const sunucuKlasoru = join(kok, 'sunucu/moduller');
  const istemciKlasoru = join(kok, 'istemci/src/moduller');
  const sunucuAdlari = await altKlasorler(sunucuKlasoru);
  const istemciAdlari = await altKlasorler(istemciKlasoru);
  const tsAdlari = async (klasor: string): Promise<string[]> =>
    (await dosyaAdlari(join(kok, klasor), '.ts')).map((ad) => ad.replace(/\.ts$/, ''));
  const sozlesmeler = await tsAdlari('paylasilan/sozlesme');
  const islemDosyalari = await tsAdlari('paylasilan/islemler');

  const uclar = new Map((await modulBasinaUclar(sunucuKlasoru)).map((m) => [m.modul, ucEnvanteri(m.uclar)]));
  const { gocler, sahip, belirsiz, canli } = await sahiplikTopla(kok, sunucuAdlari);
  const tabloModulu = (tablo: string): string | null => sahip.get(tablo)?.modul ?? null;
  const bagimlilik = await bagimliliklariTopla(kok);

  const moduller: ModulHaritasi[] = [];
  for (const ad of sirali([...sunucuAdlari, ...istemciAdlari, ...sozlesmeler, ...islemDosyalari])) {
    const disari = join(sunucuKlasoru, ad, 'disari.ts');
    const islemDosyasi = join(kok, 'paylasilan/islemler', `${ad}.ts`);
    const bag = bagimlilik.get(ad);
    const haric = (kume: Set<string> | undefined, asil: Set<string> | undefined): string[] =>
      sirali(kume ?? []).filter((m) => !(asil?.has(m) ?? false));
    moduller.push({
      ad,
      sunucu: sunucuAdlari.includes(ad),
      istemci: istemciAdlari.includes(ad),
      // Araç istemci kodunu çalıştıramaz; uygulamanın keşfettiği dosyanın varlığına bakar.
      rota: existsSync(join(istemciKlasoru, ad, 'rotalar.tsx')),
      sozlesme: sozlesmeler.includes(ad),
      uclar: uclar.get(ad) ?? [],
      islemler: islemDosyalari.includes(ad) ? Object.values(await ithalEt(islemDosyasi)).flatMap(dizgeler) : [],
      tablolar: [...sahip.values()].filter((t) => t.modul === ad && canli.has(t.ad))
        .map(({ ad: tablo, kaynak }) => ({ ad: tablo, kaynak })).sort((a, b) => a.ad.localeCompare(b.ad)),
      gocler: gocler
        .map((g) => ({
          ad: g.ad,
          kurar: g.kurar.filter((t) => tabloModulu(t) === ad),
          degistirir: g.degistirir.filter((t) => tabloModulu(t) === ad),
          siler: g.siler.filter((t) => tabloModulu(t) === ad),
          adlandirir: g.adlandirir.filter((a) => tabloModulu(a.yeni) === ad || tabloModulu(a.eski) === ad),
        }))
        .filter((g) => g.kurar.length + g.degistirir.length + g.siler.length + g.adlandirir.length > 0
          || gocAdindakiModul(g.ad, sunucuAdlari) === ad),
      disaAciklar: existsSync(disari) ? disaAciklar(await readFile(disari, 'utf8')) : [],
      bagimli: sirali(bag?.bagimli ?? []),
      testteBagimli: haric(bag?.testteBagimli, bag?.bagimli),
      bagimlilar: sirali(bag?.bagimlilar ?? []),
      testteBagimlilar: haric(bag?.testteBagimlilar, bag?.bagimlilar),
      disKullananlar: sirali(bag?.disKullananlar ?? []),
    });
  }

  const sayfaDosyasi = join(kok, 'paylasilan/sayfalar.ts');
  return {
    moduller,
    sahipsizGocler: gocler.filter((g) => !moduller.some((m) => m.gocler.some((mg) => mg.ad === g.ad)))
      .map(({ ad, kurar, degistirir, siler, adlandirir }) => ({ ad, kurar, degistirir, siler, adlandirir })),
    belirsizTablolar: belirsiz,
    gocSirasi: gocler.map((g) => g.ad),
    sayfaIslemleri: existsSync(sayfaDosyasi) ? dizgeler((await ithalEt(sayfaDosyasi)).SAYFA_ISLEMLERI) : [],
    sutunlar: tabloSutunlari(gocler),
    dinamikSqlGocleri: dinamikSqlGocleri(gocler),
  };
}

export async function modulAyrintisi(harita: Harita, modul: string, kok: string = KOK): Promise<ModulAyrintisi> {
  const uclar = harita.moduller.flatMap((m) => m.uclar.map((u) => ({ modul: m.ad, yontem: u.yontem, yol: u.yol })));
  const baglar = existsSync(join(kok, KABLOLAMA))
    ? (await kablolamaOku(kok)).filter((b) => b.kanca.modul === modul || b.karsilik.modul === modul)
    : null;
  return { imzalar: await disariImzalari(kok, modul), cagrilar: await ekranCagrilari(kok, modul, uclar), baglar };
}

const girinti = (satirlar: string[], bosluk: string): string[] => satirlar.map((s) => `${bosluk}${s}`.trimEnd());

function sutunlar(satirlar: string[][]): string[] {
  const en = (sira: number): number => Math.max(0, ...satirlar.map((s) => (s[sira] ?? '').length));
  return satirlar.map((s) => s.map((hucre, sira) => hucre.padEnd(en(sira))).join('  ').trimEnd());
}

const bolum = (baslik: string, satirlar: string[]): string[] =>
  [`  ${baslik} (${satirlar.length})`, ...girinti(satirlar.length > 0 ? satirlar : ['yok'], '    ')];

const tekSatir = (baslik: string, ogeler: string[], ekler: Array<[string, string[]]> = []): string =>
  [`  ${baslik} (${ogeler.length}): ${ogeler.length > 0 ? ogeler.join(', ') : 'yok'}`,
    ...ekler.filter(([, liste]) => liste.length > 0).map(([ad, liste]) => `${ad}: ${liste.join(', ')}`)].join('; ');

function gocSatirlari(gocler: readonly GocOzeti[]): string[] {
  return sutunlar(gocler.map((g) => [g.ad, [
    ...(g.kurar.length > 0 ? [`kurar: ${g.kurar.join(', ')}`] : []),
    ...(g.degistirir.length > 0 ? [`değiştirir: ${g.degistirir.join(', ')}`] : []),
    ...(g.siler.length > 0 ? [`siler: ${g.siler.join(', ')}`] : []),
    ...(g.adlandirir.length > 0 ? [`adlandırır: ${g.adlandirir.map((a) => `${a.eski} -> ${a.yeni}`).join(', ')}`] : []),
  ].join('; ')]));
}

const SUTUN_ACIKLAMASI = '? boş olabilir, PK birincil anahtar, FK->tablo yabancı anahtar, kimlik ve türetilen değeri veritabanı üretir';

// Okunamayan tanım satırda görünür: eksik liste tam listeymiş gibi okunmasın.
function sutunSatirlari(adlar: readonly string[], sutunlar: readonly TabloSutunlari[]): string[] {
  return adlar.map((ad) => {
    const tablo = sutunlar.find((t) => t.ad === ad);
    if (!tablo) return `${ad}: çözülemedi (göçlerde tanımı bulunamadı)`;
    const liste = tablo.sutunlar.length > 0 ? tablo.sutunlar.map(sutunMetni).join(', ') : 'sütun okunamadı';
    return `${ad}: ${liste}${tablo.cozulemeyen.length > 0 ? `; çözülemedi (liste eksik ya da eski olabilir): ${tablo.cozulemeyen.join(' | ')}` : ''}`;
  });
}

function cagriSatirlari(cagrilar: EkranCagrilari): string[] {
  return sutunlar(cagrilar.cagrilar.map((c) => [
      c.yontem,
      c.yol,
      c.dosyalar.join(', '),
      c.durum === 'tam' ? c.moduller.join(', ') : c.durum === 'aday' ? `aday: ${c.adaylar.join(', ')}` : 'eşleşen uç yok',
    ]));
}

// Çözülemeyen sayıya katılmaz, başlıkta ayrı yazılır: "9 uç" ile "7 uç, 2 bilinmiyor" aynı şey değildir.
function sayili(baslik: string, cozulen: string[], cozulemeyen: string[], dolayli: string[] = []): string[] {
  const hepsi = [...cozulen, ...cozulemeyen, ...dolayli];
  return [
    `  ${baslik} (${cozulen.length}${cozulemeyen.length > 0 ? `; çözülemedi ${cozulemeyen.length}` : ''}${dolayli.length > 0 ? `; dolaylı ${dolayli.length}` : ''})`,
    ...girinti(hepsi.length > 0 ? hepsi : ['yok'], '    '),
  ];
}

const dinamikSatiri = (harita: Harita): string[] =>
  (harita.dinamikSqlGocleri.length > 0 ? [`    dinamik SQL, sütunlar eksik olabilir: ${harita.dinamikSqlGocleri.join(', ')}`] : []);

function ayrintiMetni(m: ModulHaritasi, harita: Harita, ayrinti: ModulAyrintisi): string[] {
  const satirlar: string[] = [];
  if (m.sunucu) {
    satirlar.push(
      `  Sütunlar (${m.tablolar.length}) [${SUTUN_ACIKLAMASI}]`,
      ...girinti(m.tablolar.length > 0 ? sutunSatirlari(m.tablolar.map((t) => t.ad), harita.sutunlar) : ['yok'], '    '),
      ...dinamikSatiri(harita),
      ...sayili('Dışa açık imzalar', ayrinti.imzalar.imzalar, ayrinti.imzalar.cozulemeyen.map((ad) => `çözülemedi  ${ad}`)),
    );
    // İthal grafiğinde görünmeyen ters yönlü bağlar (ADR 0006): olayı ya da çözücüyü tutan ve ona işlev veren modül.
    if (ayrinti.baglar !== null) {
      satirlar.push(...sayili('Olay ve çözücü bağları', ayrinti.baglar.map((b) =>
        `${b.kanca.modul}.${b.kanca.ad} <- ${b.karsilik.modul}.${b.karsilik.ad}  '${b.ad}' (${b.dosya ?? KABLOLAMA}:${String(b.satir)})`), []));
    }
  }
  if (m.istemci) {
    // "Doğrudan": ortak veri dosyası ya da başka modülün ekranı üzerinden giden çağrı sayılmaz, ithal yolu anılır.
    satirlar.push(...sayili(
      'Ekranın doğrudan çağırdığı uçlar',
      cagriSatirlari(ayrinti.cagrilar),
      ayrinti.cagrilar.cozulemeyen.map((c) => `çözülemedi  ${c}`),
      ayrinti.cagrilar.dolayli.map((yol) => `dolaylı: ${yol}`),
    ));
  }
  return satirlar;
}

const KAYNAK_METNI: Record<ModulTablosu['kaynak'], string> = {
  'sorgu': 'sorgular.ts yazıyor',
  'goc-adi': 'göç adından',
  'goc-yazan': 'yazan göçlerin adından',
};

function modulMetni(m: ModulHaritasi): string[] {
  const parcalar = [
    `sunucu ${m.sunucu ? 'var' : 'yok'}`,
    `istemci ${m.istemci ? `var (rota ${m.rota ? 'var' : 'yok'})` : 'yok'}`,
    `sözleşme ${m.sozlesme ? `paylasilan/sozlesme/${m.ad}.ts` : 'yok'}`,
  ];
  const satirlar = [m.ad, `  ${parcalar.join(', ')}`];
  if (m.sunucu) {
    satirlar.push(...bolum('Uçlar', sutunlar(m.uclar.map((u) => [u.yontem, u.yol, yetkiMetni(u.yetki), u.txDisi ? 'txDisi' : '', u.denetim ? `denetim:${u.denetim}` : '']))));
  }
  if (m.sunucu || m.islemler.length > 0) satirlar.push(tekSatir('İşlemler', m.islemler));
  if (!m.sunucu) return satirlar;
  satirlar.push(
    ...bolum('Tablolar', sutunlar(m.tablolar.map((t) => [t.ad, KAYNAK_METNI[t.kaynak]]))),
    ...bolum('Göçler', gocSatirlari(m.gocler)),
    tekSatir('Dışa açtıkları', m.disaAciklar),
    tekSatir('Bağımlı olduğu', m.bagimli, [['testte', m.testteBagimli]]),
    tekSatir('Ona bağımlı', m.bagimlilar, [['testte', m.testteBagimlilar], ['modül dışı', m.disKullananlar]]),
  );
  return satirlar;
}

function ortakMetni(harita: Harita): string[] {
  const belirsiz = sutunlar(harita.belirsizTablolar.map((t) => [
    t.ad,
    'belirsiz',
    t.goc,
    [...(t.yazanlar.length > 0 ? [`yazan: ${t.yazanlar.join(', ')}`] : []),
      ...(t.okuyanlar.length > 0 ? [`okuyan: ${t.okuyanlar.join(', ')}`] : [])].join('; '),
  ]));
  return [
    'Modüle ait olmayanlar',
    ...bolum('Göçler', gocSatirlari(harita.sahipsizGocler)),
    ...bolum('Sahibi belirsiz tablolar', belirsiz),
    tekSatir('Göç sırası', harita.gocSirasi),
    tekSatir('Sayfa işlemleri', harita.sayfaIslemleri),
    ...bolum('Sahibi belirsiz tabloların sütunları', sutunSatirlari(harita.belirsizTablolar.map((t) => t.ad), harita.sutunlar)),
    ...dinamikSatiri(harita),
    '  Sütunlar, dışa açık imzalar ve ekranın çağırdığı uçlar: npm run harita -- --modul <modul_adi>',
  ];
}

// Uç satırı: yöntem, yol, işlem (ya da acik / oturum), transaction dışı (txDisi), tam olmayan denetim kipi.
// Ayrıntı verilirse (tek modül kipi) modül bölümünün sonuna sütunlar, imzalar ve ekranın çağırdığı uçlar eklenir.
export function haritaMetni(harita: Harita, modul: string | null = null, ayrinti: ModulAyrintisi | null = null): string {
  const secilen = harita.moduller.filter((m) => modul === null || m.ad === modul);
  const bolumler = secilen.map((m) => [...modulMetni(m), ...(ayrinti !== null && modul !== null ? ayrintiMetni(m, harita, ayrinti) : [])]);
  if (modul === null) bolumler.push(ortakMetni(harita));
  return bolumler.map((b) => b.join('\n')).join('\n\n');
}

// Kat sütunu sunucu/istemci katıdır (ADR 0006, KATMANLAR); o tarafta tabloda olmayan modül '-' alır.
function katSutunu(ad: string, katmanlar: Katmanlar): string {
  const kat = (taraf: keyof Katmanlar): string => {
    const sira = katmanlar[taraf].findIndex((liste) => liste.includes(ad));
    return sira < 0 ? '-' : String(sira);
  };
  return `kat ${kat('sunucu')}/${kat('istemci')}`;
}

// Konu açılışında okunur: tam harita çok büyük. Modül başına bir satır, sonunda son göç; ayrıntı --modul ile alınır.
export function ozetMetni(harita: Harita, katmanlar: Katmanlar = KATMANLAR): string {
  const satirlar = sutunlar(harita.moduller.map((m) => [
    m.ad,
    katSutunu(m.ad, katmanlar),
    `uç ${m.uclar.length}, işlem ${m.islemler.length}, tablo ${m.tablolar.length}, göç ${m.gocler.length}`,
    `bağımlı: ${m.bagimli.length > 0 ? m.bagimli.join(', ') : 'yok'}; ona bağımlı: ${m.bagimlilar.length > 0 ? m.bagimlilar.join(', ') : 'yok'}`,
  ]));
  const son = harita.gocSirasi.at(-1) ?? 'yok';
  return [
    `Modüller (${harita.moduller.length})`,
    ...girinti(satirlar, '  '),
    `Son göç: ${son} (toplam ${harita.gocSirasi.length})`,
    'Ayrıntı: npm run harita -- --modul <modul_adi>; tam harita: npm run harita',
  ].join('\n');
}

// Modül haritasının kısa hâli (3981 a): koddan o an üretilir, dosyada tutulmaz; elle tutulan kopya eskiyordu. Yeni konu
// kodu okumadan önce bunu okur; elle yazılan yalnız "Bilinen tuzaklar"dır (DEVIR durum/modul-haritasi/<modül>.md).
// 1-2 KB hedeflenir: uçlar yol grubuna göre sayılır, uzun listeler kısaltılır ve kalan sayı yazılır.
export const KISA_LISTE = 12;

function kisalt(liste: readonly string[], enCok = KISA_LISTE): string {
  if (liste.length === 0) return 'yok';
  return liste.length > enCok ? `${liste.slice(0, enCok).join(', ')} … +${String(liste.length - enCok)}` : liste.join(', ');
}

// `/stok/konumlar/:id` -> `konumlar`; modülün kök yolu `/stok` -> `(kök)`.
function ucGrubu(yol: string): string {
  const parca = yol.split('/').filter(Boolean)[1];
  return parca === undefined || parca.startsWith(':') ? '(kök)' : parca;
}

export function kisaMetni(m: ModulHaritasi, dosyalar: { sunucu: string[]; istemci: string[] }): string {
  const sayac = new Map<string, number>();
  for (const u of m.uclar) sayac.set(ucGrubu(u.yol), (sayac.get(ucGrubu(u.yol)) ?? 0) + 1);
  const gruplar = [...sayac].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([g, n]) => `${g} ${String(n)}`);
  const okuma = m.uclar.filter((u) => u.yontem === 'GET').length;
  const satirlar = [
    `${m.ad} (koddan üretildi; dosyada tutulmaz)`,
    `  Taraflar: sunucu ${m.sunucu ? 'var' : 'yok'}, istemci ${m.istemci ? 'var' : 'yok'}, sözleşme ${m.sozlesme ? `paylasilan/sozlesme/${m.ad}.ts` : 'yok'}`,
    `  Önemli dosyalar: sunucu/moduller/${m.ad}/ (${String(dosyalar.sunucu.length)}): ${kisalt(dosyalar.sunucu)}`,
    `    istemci/src/moduller/${m.ad}/ (${String(dosyalar.istemci.length)}): ${kisalt(dosyalar.istemci)}`,
    `  Uçlar: ${String(m.uclar.length)} (okuma ${String(okuma)}, komut ${String(m.uclar.length - okuma)}); yol grupları: ${kisalt(gruplar)}`,
    `  İşlemler (${String(m.islemler.length)}): ${kisalt(m.islemler)}`,
    `  Tablolar (${String(m.tablolar.length)}): ${kisalt(m.tablolar.map((t) => t.ad), 20)}`,
    `  Göçler: ${String(m.gocler.length)}; son: ${kisalt(m.gocler.map((g) => g.ad).sort().slice(-3).reverse(), 3)}`,
    `  Ortak bağımlılıklar: bağımlı olduğu ${kisalt(m.bagimli)}; ona bağımlı ${kisalt(m.bagimlilar)}; dışa açtığı ${String(m.disaAciklar.length)} ad`,
    `  Ayrıntı: npm run harita -- --modul ${m.ad}; bilinen tuzaklar: DEVIR durum/modul-haritasi/${m.ad}.md`,
  ];
  return satirlar.join('\n');
}

const KULLANIM = 'Kullanım: npm run harita -- [--modul <modul_adi> [--kisa] | --ozet | --etki [<dosya> ...]]';

export type HaritaKipi = { tur: 'tam' } | { tur: 'ozet' } | { tur: 'modul'; modul: string; kisa?: true } | { tur: 'etki'; dosyalar: string[] };

// Yanlış yazılmış bayrak yok sayılırsa tek modül isteyen bütün haritayı alır; araç yalnız bildiğini kabul eder.
export function kipSec(argumanlar: readonly string[]): HaritaKipi {
  if (argumanlar.length === 0) return { tur: 'tam' };
  const [bayrak, modul, ...fazla] = argumanlar;
  // Dosya verilmezse dalın değişikliği alınır.
  if (bayrak === '--etki') {
    const dosyalar = argumanlar.slice(1);
    const bayrakli = dosyalar.find((d) => d.startsWith('-'));
    if (bayrakli !== undefined) throw new Error(`Tanınmayan argüman: ${bayrakli}. ${KULLANIM}`);
    return { tur: 'etki', dosyalar };
  }
  if (bayrak === '--ozet') {
    if (modul !== undefined) throw new Error(`Tanınmayan argüman: ${modul}. ${KULLANIM}`);
    return { tur: 'ozet' };
  }
  if (bayrak !== '--modul') throw new Error(`Tanınmayan argüman: ${bayrak ?? ''}. ${KULLANIM}`);
  const kisa = fazla[0] === '--kisa';
  const kalan = kisa ? fazla.slice(1) : fazla;
  if (kalan.length > 0) throw new Error(`Tanınmayan argüman: ${kalan[0] ?? ''}. ${KULLANIM}`);
  if (!modul || !/^[a-z][a-z0-9-]*$/.test(modul)) throw new Error(KULLANIM);
  return kisa ? { tur: 'modul', modul, kisa: true } : { tur: 'modul', modul };
}

export async function haritaKos(argumanlar: readonly string[], kok: string = KOK): Promise<{ kod: 0 | 1; cikti: string }> {
  let kip: HaritaKipi;
  try {
    kip = kipSec(argumanlar);
  } catch (hata) {
    return { kod: 1, cikti: hata instanceof Error ? hata.message : String(hata) };
  }
  // Etki tam haritayı kurmaz: uç keşfi ve göç ayrıştırması gerekmez.
  if (kip.tur === 'etki') {
    try {
      return { kod: 0, cikti: await etkiKos(kip.dosyalar, kok) };
    } catch (hata) {
      return { kod: 1, cikti: hata instanceof Error ? hata.message : String(hata) };
    }
  }
  const harita = await haritaTopla(kok);
  if (kip.tur === 'ozet') return { kod: 0, cikti: ozetMetni(harita) };
  if (kip.tur === 'tam') return { kod: 0, cikti: haritaMetni(harita) };
  const { modul } = kip;
  if (!harita.moduller.some((m) => m.ad === modul)) {
    return { kod: 1, cikti: `Bilinmeyen modül: ${modul}. Modüller: ${harita.moduller.map((m) => m.ad).join(', ')}. ${KULLANIM}` };
  }
  const secilen = harita.moduller.find((m) => m.ad === modul);
  if (kip.kisa && secilen) {
    const yerel = async (klasor: string): Promise<string[]> => [
      ...(await dosyaAdlari(join(kok, klasor, modul), '.ts')), ...(await dosyaAdlari(join(kok, klasor, modul), '.tsx')),
    ].sort();
    return { kod: 0, cikti: kisaMetni(secilen, { sunucu: await yerel('sunucu/moduller'), istemci: await yerel('istemci/src/moduller') }) };
  }
  return { kod: 0, cikti: haritaMetni(harita, modul, await modulAyrintisi(harita, modul, kok)) };
}

const dogrudanKosuyor = process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (dogrudanKosuyor) {
  const { kod, cikti } = await haritaKos(process.argv.slice(2));
  if (kod === 0) console.log(cikti);
  else console.error(cikti);
  process.exitCode = kod;
}
