import type { Sablon, SablonAdimDegeri } from '#paylasilan/sozlesme/rota.ts';
import type { KatalogAlani, KatalogAlanlari } from './AdimOzeti.tsx';
import { adimDali, cevrimToplami, fasonaCevir, fasonMu, hazirlikBolumu, hazirlikYaz, kolaEkle, sirali, sureSayisi, yeniAdim, yenidenNumarala, type Adim, type Bagimlilik, type Malzeme, type Operasyon } from './kurallar.ts';

// 3273 a (D): hazır rota şablonu seçimi. Öneri sırası: ürün adında öneri sözcüğü geçen önce, sonra çok kullanılan, sonra varsayılan.
// Karşılaştırma büyük-küçük harf ve Türkçe harf farkına bakmaz: atölyede "MIL" ve "Mil" aynı yazılır. Kullanımdan kalkan şablon önerilmez.

export type RotaSablonu = Sablon;

// Şablon adımının kendi değerleri (5089); null alan katalogdan gelir. Alan yalnız rota okuyana döner.
export type SablonDegeri = SablonAdimDegeri;
type SablonAdimi = Sablon['adimlar'][number];
export const sablonDegeri = (x: SablonAdimi): SablonDegeri | null => x.deger ?? null;
const BAG: Readonly<Record<NonNullable<SablonDegeri['bagimlilik']>, Bagimlilik>> = { bekleyen: 'bagimli', akisli: 'ortulu', bagimsiz: 'bagimsiz' };
const SUNUCU_BAGI: Readonly<Record<Bagimlilik, SablonDegeri['bagimlilik']>> = { bagimli: null, ortulu: 'akisli', bagimsiz: 'bagimsiz' };

export interface SablonKaynaklari { acik: AcikKaynaklar; makineIstasyonu: (makineId: string) => string | null }
export interface SablondanAdim { adim: Adim; katalogdan: KatalogAlanlari; notlar: string[] }

// Şablon adımı rota adımına çevrilir (sunucunun taslak açmasıyla aynı): yazılı değer şablondan, boş olan katalogdan gelir. Kullanımdan
// kalkmış istasyon ya da makine boş gelir ve katalogdan dolmaz, kullanımdan kalkmış firma firmasız fasondur.
export function sablonAdimindan(x: SablonAdimi, op: Operasyon, id: string, { acik, makineIstasyonu }: SablonKaynaklari): SablondanAdim {
  const v = sablonDegeri(x);
  let a: Adim = { ...yeniAdim(op, id), name: x.ad };
  if (v === null) return { adim: a, katalogdan: new Set<KatalogAlani>(['istasyon', 'hazirlik', 'islem']), notlar: [] };
  const kimlik = (n: number | null): string | null => (n === null ? null : String(n));
  const makine = kimlik(v.makineId);
  const yazili = v.istasyonId !== null || makine !== null;
  a = {
    ...a, ...(yazili ? { stationId: makine === null ? kimlik(v.istasyonId) : makineIstasyonu(makine), machineId: makine } : {}),
    dep: v.bagimlilik === null ? 'bagimli' : BAG[v.bagimlilik], depQty: v.devirAdedi ?? 1, rejectPct: v.firePayiYuzde ?? 0, beklemeDk: v.beklemeDk, cevrimdeParca: v.cevrimdeParca ?? 1,
  };
  if (v.fason) {
    const { adim, notlar } = kapaliyiCikar({ ...fasonaCevir(a, kimlik(v.fasonFirmaId), op, true), terminGun: v.terminGun, setup: null, proc: null, cycle: null }, acik);
    return { adim, katalogdan: new Set(), notlar };
  }
  const notlar: string[] = [];
  if (yazili && kapaliyiCikar(a, acik).notlar.length > 0) {
    a = { ...a, stationId: null, machineId: null };
    notlar.push(makine === null ? 'istasyon kapalı, boş gelir' : 'makine kapalı, boş gelir');
  }
  const hazirlikVar = v.hazirlikDk !== null || v.ayarDk !== null;
  if (hazirlikVar) a = hazirlikYaz(a, { hazirlik: v.hazirlikDk, ayarli: v.ayarDk !== null, ayarDk: v.ayarDk });
  if (v.islemSuresiDk !== null) a = { ...a, proc: v.islemSuresiDk, chg: v.degisimSuresiDk, cycle: cevrimToplami(v.islemSuresiDk, v.degisimSuresiDk) };
  return { adim: a, notlar, katalogdan: new Set<KatalogAlani>([
    ...(yazili ? [] : ['istasyon' as const]), ...(hazirlikVar ? [] : ['hazirlik' as const]), ...(v.islemSuresiDk === null ? ['islem' as const] : []),
  ]) };
}

// Dosyadan gelen adımın şablona yazılacak değerleri; katalogdan dolan alan boş yazılır ve her kullanımda katalogdan gelir.
export function sablonaYazilacak(a: Adim, katalogdan: KatalogAlanlari): SablonDegeri {
  const n = (id: string | null): number | null => (id === null ? null : Number(id));
  const fason = fasonMu(a);
  const h = hazirlikBolumu(a);
  const hazirlik = !fason && !katalogdan.has('hazirlik');
  const islem = !fason && !katalogdan.has('islem');
  return {
    istasyonId: fason || katalogdan.has('istasyon') || a.machineId !== null ? null : n(a.stationId), makineId: fason ? null : n(a.machineId),
    fason, fasonFirmaId: fason ? n(a.fasonId) : null, terminGun: fason ? a.terminGun : null,
    hazirlikDk: hazirlik ? h.hazirlik : null, ayarDk: hazirlik ? h.ayarDk : null, islemSuresiDk: islem ? a.proc : null, degisimSuresiDk: islem ? a.chg : null,
    beklemeDk: a.beklemeDk ?? null, bagimlilik: SUNUCU_BAGI[a.dep], devirAdedi: a.dep === 'ortulu' ? a.depQty ?? 1 : null,
    firePayiYuzde: a.rejectPct > 0 ? a.rejectPct : null, cevrimdeParca: fason || (a.cevrimdeParca ?? 1) === 1 ? null : a.cevrimdeParca ?? null,
  };
}
export const katalogsuz = (op: Operasyon): Operasyon => ({ ...op, stationId: null, setup: null, cycle: null });
export type EklemeKonumu = 'basa' | 'sonra' | 'sona' | 'yerine';
export const KONUM_ADI: Readonly<Record<EklemeKonumu, string>> = {
  basa: 'Başa', sonra: 'Seçili adımdan sonra', sona: 'Sona (ana hat)', yerine: 'Var olan adımların yerine',
};

const ASCII: Readonly<Record<string, string>> = { İ: 'I', I: 'I', Ş: 'S', Ğ: 'G', Ü: 'U', Ö: 'O', Ç: 'C', Â: 'A', Î: 'I', Û: 'U' };
export const sade = (m: string): string => m.toLocaleUpperCase('tr-TR').replace(/[İIŞĞÜÖÇÂÎÛ]/g, (h) => ASCII[h] ?? h).replace(/\s+/g, ' ').trim();

// Ürün adında bir sözcüğün başında geçen ilk öneri sözcüğü; yoksa null ("MİL" "MİLLİ"yi bulur, "EMİLİM"i bulmaz).
export function eslesenSozcuk(s: Pick<RotaSablonu, 'oneriSozcukleri'>, urunAdi: string): string | null {
  const ad = ` ${sade(urunAdi).replace(/[^A-Z0-9]+/g, ' ')} `;
  return s.oneriSozcukleri.find((x) => { const z = sade(x); return z !== '' && ad.includes(` ${z}`); }) ?? null;
}

export interface Oneri { sablon: RotaSablonu; neden: string }
export function onerilenler(sablonlar: readonly RotaSablonu[], urunAdi: string, adet = 2): Oneri[] {
  return sablonlar.filter((s) => s.aktif)
    .map((s) => ({ s, z: eslesenSozcuk(s, urunAdi) }))
    .sort((a, b) => Number(b.z !== null) - Number(a.z !== null) || b.s.kullanim.revizyon - a.s.kullanim.revizyon
      || Number(b.s.varsayilan) - Number(a.s.varsayilan) || a.s.ad.localeCompare(b.s.ad, 'tr'))
    .slice(0, adet)
    .map(({ s, z }) => ({
      sablon: s,
      neden: z !== null ? `adında "${z}" geçiyor` : s.kullanim.revizyon > 0 ? `${String(s.kullanim.revizyon)} rotada kullanıldı` : s.varsayilan ? 'varsayılan şablon' : 'henüz kullanılmadı',
    }));
}

// Benzer ürün: rotası olan ürünlerden adı en çok ortak sözcük taşıyan (3 harften kısa sözcük sayılmaz). Ortak sözcük yoksa null.
const sozcukler = (ad: string): Set<string> => new Set(sade(ad).split(/[^A-Z0-9]+/).filter((x) => x.length >= 3));
export function benzerUrun(hedef: Malzeme, adaylar: readonly Malzeme[], adimSayisi: (id: string) => number): { urun: Malzeme; ortak: number } | null {
  const h = sozcukler(hedef.name);
  let en: { urun: Malzeme; ortak: number } | null = null;
  for (const m of adaylar) {
    if (m.id === hedef.id || adimSayisi(m.id) === 0) continue;
    const ortak = [...sozcukler(m.name)].filter((x) => h.has(x)).length;
    if (ortak > 0 && (en === null || ortak > en.ortak || (ortak === en.ortak && m.code.localeCompare(en.urun.code, 'tr') < 0))) en = { urun: m, ortak };
  }
  return en;
}

// Adım alınacak ürünler: adı en çok benzeyen önce, sonra kod sırası.
export function urunleriSirala(hedef: Malzeme, adaylar: readonly Malzeme[]): { urun: Malzeme; ortak: number }[] {
  const h = sozcukler(hedef.name);
  return adaylar.map((urun) => ({ urun, ortak: [...sozcukler(urun.name)].filter((x) => h.has(x)).length }))
    .sort((a, b) => b.ortak - a.ortak || a.urun.code.localeCompare(b.urun.code, 'tr'));
}

// 5088: rotaya başlanacak kaynak, şablon ya da rotası olan başka üründür. `oneri` doluysa listenin başında durur ve nedenini taşır.
export type KaynakTuru = 'sablon' | 'urun';
export const KAYNAK_TURU_ADI: Readonly<Record<KaynakTuru, string>> = { sablon: 'Şablonlar', urun: 'Ürün rotaları' };
interface KaynakOrtak { anahtar: string; oneri: string | null; aranan: string }
export type RotaKaynagi = KaynakOrtak & ({ tur: 'sablon'; sablon: RotaSablonu } | { tur: 'urun'; urun: Malzeme });

// Öneri iki şablon ve bir benzer üründür; ötekiler şablonlar (öneri sırasıyla), sonra ürünler (adı benzeyen önce). Kullanımdan kalkan
// şablon ve rotasız ürün listede yoktur.
export function kaynaklariKur(
  hedef: Malzeme, sablonlar: readonly RotaSablonu[], urunler: readonly Malzeme[], adimlari: (id: string) => readonly Adim[], opBul: (id: string) => Operasyon | undefined,
): RotaKaynagi[] {
  const opMetni = (id: string): string => { const op = opBul(id); return op ? `${op.abbr ?? ''} ${op.code} ${op.name}` : ''; };
  const onerilen = new Map(onerilenler(sablonlar, hedef.name).map((x) => [x.sablon.id, x.neden]));
  const benzer = benzerUrun(hedef, urunler, (id) => adimlari(id).length)?.urun.id ?? null;
  const l: RotaKaynagi[] = [
    ...onerilenler(sablonlar, hedef.name, Number.MAX_SAFE_INTEGER).map(({ sablon: s }): RotaKaynagi => ({
      tur: 'sablon', anahtar: `s-${String(s.id)}`, sablon: s, oneri: onerilen.get(s.id) ?? null,
      aranan: sade([s.ad, s.aciklama ?? '', ...s.oneriSozcukleri, ...s.adimlar.flatMap((x) => [x.ad, x.operasyonTipi.kod, x.operasyonTipi.ad, opMetni(String(x.operasyonTipi.id))])].join(' ')),
    })),
    ...urunleriSirala(hedef, urunler.filter((m) => m.id !== hedef.id && adimlari(m.id).length > 0)).map(({ urun }): RotaKaynagi => ({
      tur: 'urun', anahtar: `u-${urun.id}`, urun, oneri: urun.id === benzer ? 'adı en çok benzeyen ürün' : null,
      aranan: sade([urun.code, urun.name, ...adimlari(urun.id).flatMap((a) => [a.name, opMetni(a.opId)])].join(' ')),
    })),
  ];
  return [...l.filter((x) => x.oneri !== null), ...l.filter((x) => x.oneri === null)];
}

// Yazılan her sözcük kaynağın adında, kodunda ya da operasyonlarında geçmelidir. Kodu, adı ya da öneri sözcüğü eşleşen, yalnız
// operasyonu eşleşenden önce gelir.
export function kaynaklariSuz(kaynaklar: readonly RotaKaynagi[], aranan: string, tur: KaynakTuru | 'hepsi'): RotaKaynagi[] {
  const sozcukleri = sade(aranan).split(' ').filter((x) => x !== '');
  const uyan = kaynaklar.filter((x) => (tur === 'hepsi' || x.tur === tur) && sozcukleri.every((z) => x.aranan.includes(z)));
  if (sozcukleri.length === 0) return uyan;
  const kendiAdi = (x: RotaKaynagi): boolean => {
    const ad = sade(x.tur === 'sablon' ? [x.sablon.ad, ...x.sablon.oneriSozcukleri].join(' ') : `${x.urun.code} ${x.urun.name}`);
    return sozcukleri.every((z) => ad.includes(z));
  };
  return [...uyan.filter(kendiAdi), ...uyan.filter((x) => !kendiAdi(x))];
}

// Kullanımda olan kaynaklar; null okunamayan listedir (yetki yok ya da kesik), ondaki kaynak olduğu gibi taşınır.
type Kimlikler = ReadonlySet<string> | null;
export interface AcikKaynaklar { istasyon: Kimlikler; makine: Kimlikler; kisi: Kimlikler; firma: Kimlikler; malzeme: Kimlikler; yer: Kimlikler }

// Sunucu yeni adımda kapalı kaynağı reddeder ve bütün rota kaydı durur: kapalı olan adımdan çıkar, adım yine gelir. Notlar ekrana yazılır.
export function kapaliyiCikar(a: Adim, acik: AcikKaynaklar): { adim: Adim; notlar: string[] } {
  const kapali = (k: Kimlikler, id: string | null | undefined): boolean => k !== null && id !== null && id !== undefined && id !== '' && !k.has(id);
  const notlar: string[] = [];
  const y: Adim = { ...a };
  if (kapali(acik.istasyon, a.stationId)) { y.stationId = null; y.machineId = null; notlar.push('istasyon kapalı, boş gelir'); }
  else if (kapali(acik.makine, a.machineId)) { y.machineId = null; notlar.push(a.stationId === null ? 'makine kapalı, istasyon boş gelir' : 'makine kapalı, yalnız istasyon gelir'); }
  if (kapali(acik.kisi, a.kisiId)) { y.kisiId = null; notlar.push('kişi kullanımda değil, boş gelir'); }
  if (kapali(acik.firma, a.fasonId)) { y.fasonId = null; y.fason = true; notlar.push('fason firma kullanımda değil, firmasız gelir'); }
  y.alts = a.alts.filter((id) => !kapali(acik.istasyon, id));
  y.digerAdaylar = a.digerAdaylar.filter((x) => !kapali(x.tur === 'makine' ? acik.makine : acik.kisi, x.id));
  const dusen = a.alts.length - y.alts.length + a.digerAdaylar.length - y.digerAdaylar.length;
  if (dusen > 0) notlar.push(`${String(dusen)} kapalı alternatif gelmez`);
  if (kapali(acik.yer, a.girisYeriId)) y.girisYeriId = null;
  if (kapali(acik.yer, a.cikisYeriId)) y.cikisYeriId = null;
  if (y.girisYeriId !== a.girisYeriId || y.cikisYeriId !== a.cikisYeriId) notlar.push('giriş ya da çıkış yeri kapalı, istasyonun yeri kullanılır');
  y.ins = a.ins.filter((x) => !kapali(acik.malzeme, x.itemId));
  y.outs = a.outs.filter((x) => !kapali(acik.malzeme, x.itemId));
  return { adim: y, notlar };
}

// Başka ürünün adımları yeni adım olur. Ara adım çıktısı kaynak ürünün akışına aittir, taşınmaz; hedef ürün kendi rotasında giren olamaz
// (sunucunun baskaUruneAdimlar kuralı). Bir bölümü ya da dolu rotaya alınınca dal bağı anlamını yitirir: adımlar tek hatta dizilir.
export function urundenAdimlar(
  kaynak: readonly Adim[], idler: ReadonlySet<string> | null, { hedefId, malzeme, dallar, acik, revId }: { hedefId: string; malzeme: boolean; dallar: boolean; acik: AcikKaynaklar; revId: string | null }, kimlik: () => string,
): Adim[] {
  return sirali(kaynak).filter((a) => idler === null || idler.has(a.id)).map((x) => kapaliyiCikar(x, acik).adim).map(({ operasyonId, ...a }) => ({
    ...a, id: kimlik(), opNo: null, ciktiId: null,
    // Kaynağın kaydedilmemiş adımı kendi kaynağını sürdürür.
    ...(a.opNo !== null && revId !== null ? { sartnameKaynagi: { revizyonId: Number(revId), opNo: a.opNo, ...(operasyonId === undefined ? {} : { operasyonId }) } } : {}),
    ins: malzeme ? a.ins.filter((x) => x.itemId !== hedefId) : [], outs: malzeme ? a.outs.filter((x) => x.itemId !== hedefId) : [],
    ...(dallar ? {} : { dal: null, birlesen: [], adetCarpani: null }),
  }));
}

// Katalogda bulunmayan (kullanımdan kalkmış) tip eklenmez, adı döner. `kapali`: kapalı istasyon, makine ya da firması boş gelen adım sayısı.
export function sablonAdimlari(
  s: RotaSablonu, opBul: (id: string) => Operasyon | undefined, kimlik: () => string, kaynaklar: SablonKaynaklari,
): { adimlar: Adim[]; eksik: string[]; kapali: number } {
  let kapali = 0;
  const adimlar: Adim[] = [];
  const eksik: string[] = [];
  for (const x of [...s.adimlar].sort((a, b) => a.sira - b.sira)) {
    const op = opBul(String(x.operasyonTipi.id));
    if (!op) { eksik.push(x.ad); continue; }
    const { adim, notlar } = sablonAdimindan(x, op, kimlik(), kaynaklar);
    if (notlar.length > 0) kapali += 1;
    adimlar.push(adim);
  }
  return { adimlar, eksik, kapali };
}

// Dolu taslağa ekleme: "sona" ana hattın son adımından sonradır (dalın ucuna değil); "sonra" seçili adımın hattında kalır.
export function sablonuYerlestir(var_: readonly Adim[], yeni: readonly Adim[], konum: EklemeKonumu, seciliId: string | null): Adim[] {
  if (konum === 'yerine' || var_.length === 0) return yenidenNumarala(yeni.map((a) => ({ ...a, dal: null })));
  const l = sirali(var_);
  let sonra: string | null;
  if (konum === 'basa') sonra = null;
  else if (konum === 'sonra' && seciliId !== null && l.some((x) => x.id === seciliId)) sonra = seciliId;
  else sonra = l.filter((x) => adimDali(x) === null).at(-1)?.id ?? l.at(-1)?.id ?? null;
  let sonuc = l;
  for (const a of yeni) {
    sonuc = kolaEkle(sonuc, sonra, sonra === null ? { ...a, dal: null } : a);
    sonra = a.id;
  }
  return sonuc;
}

// Ön izlemede adımın süresi: katalog değeri tahminidir (ekran ayrıca "katalogdan, tahmini" yazar); değer yoksa sıfır gösterilmez.
const dk = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
export const sureNotu = (s: RotaSablonu, kapali: number): string => `${s.adimlar.some((x) => sablonDegeri(x) !== null) ? 'şablonda yazılı olmayan süreler' : 'süreler'} katalogdan, tahmini.${kapali > 0 ? ` ${String(kapali)} adımda kapalı istasyon, makine ya da firma boş geldi.` : ''}`;
export function katalogSuresi(op: Operasyon | undefined): string {
  const islem = sureSayisi(op?.cycle ?? null);
  const ayar = sureSayisi(op?.setup ?? null);
  if (islem === null && ayar === null) return 'katalogda süre yok';
  return `ayar ${ayar === null ? 'katalogda yok' : `${dk(ayar)} dk`} · ${islem === null ? 'katalogda yok' : `${dk(islem)} dk/ad`}`;
}
