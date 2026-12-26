import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { SABLON_TANIMLARI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import type { GirdiBlogu, GirdiBloguVerisi, ToplantiSablonu } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { projeninHazirlikGorevleri } from '../projeler/disari.ts';
import { rfqToplantiOzeti, type RfqToplantiOzeti } from '../siparisler/disari.ts';
import { istasyonOeeleri } from '../oee/disari.ts';
import { acikDuruslar, acikIsEmirleri, istasyonDurusSureleri } from '../uretim-emirleri/disari.ts';
import { gunlerinVardiyaTanimlari } from '../vardiya/disari.ts';
import { IS_SATIR_EN_COK, adet, blokGorurMu, devirGunleri, devredenVardiya, gorenKisi, isEtiketi, isleriAyir, mesajSatiri, oeeTonu, okunamayanBlok, oncekiGun, hazirlikGoruntuBlogu, projeHazirlikBlogu, projesizHazirlikBlogu, rfqBloguMu, rfqDosyaBlogu, rfqGoruntuIsareti, rfqOnTeknikBlogu, rfqOzetBlogu, rfqsizBlok, rfqYokBlok, sureMetni, yetkisizBlok, yuzde, type OncekiSatir } from './kurallar.ts';
import * as s from './sorgular.ts';

// 3842 a: şablonun sistemden girdileri. Her blok kaynak modülün disari.ts'inden okunur; okuyanın kaynak işlemi yoksa blok "yetkisiz"
// döner ve kaynağa hiç gidilmez (TOP-14). Veri yoksa değer null; sıfır uydurulmaz.
const OEE_SATIR_EN_COK = 6;
const DURUS_SATIR_EN_COK = 5;

type IstasyonOeesi = Awaited<ReturnType<typeof istasyonOeeleri>>[number];
interface Baglam { db: Db; k: Kullanici; toplantiId: number; sablon: ToplantiSablonu; baslangic: string; gun: string; projeId: number | null; rfqId: number | null; rfq: () => Promise<RfqToplantiOzeti | null>; oee: () => Promise<IstasyonOeesi[]>; isler: () => ReturnType<typeof acikIsEmirleri> }

export function uretimBlogu(liste: readonly IstasyonOeesi[]): GirdiBloguVerisi {
  if (liste.length === 0) return { kod: 'uretim', durum: 'tamam', ozet: null, ton: 'notr', satirlar: [mesajSatiri('Sayım yok')] };
  const saglam = liste.reduce((t, x) => t + x.sayilan.saglam, 0);
  const hurda = liste.reduce((t, x) => t + x.sayilan.hurda, 0);
  const oran = saglam + hurda === 0 ? null : hurda / (saglam + hurda);
  return {
    kod: 'uretim', durum: 'tamam', ozet: `${adet(saglam)} sağlam`, ton: 'notr',
    satirlar: [
      { etiket: 'Sağlam adet', deger: adet(saglam), ton: 'notr' },
      { etiket: 'Hurda ve red', deger: adet(hurda), ton: hurda > 0 ? 'uyari' : 'notr' },
      { etiket: 'Hurda oranı', deger: oran === null ? null : `%${(oran * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}`, ton: 'notr' },
    ],
  };
}

function oeeBlogu(liste: readonly IstasyonOeesi[]): GirdiBloguVerisi {
  // En düşük OEE önce; OEE'si hesaplanamayan (null) sona.
  const sirali = [...liste].sort((a, b) => (a.oee ?? 2) - (b.oee ?? 2) || a.kod.localeCompare(b.kod, 'tr'));
  const bilinen = liste.filter((x) => x.oee !== null).map((x) => x.oee as number);
  const enDusuk = bilinen.length === 0 ? null : Math.min(...bilinen);
  return {
    kod: 'oee', durum: 'tamam', ozet: enDusuk === null ? null : `en düşük ${yuzde(enDusuk) ?? ''}`, ton: oeeTonu(enDusuk),
    satirlar: sirali.slice(0, OEE_SATIR_EN_COK).map((x) => ({ etiket: `${x.kod} · ${x.ad}`, deger: yuzde(x.oee), ton: oeeTonu(x.oee) })),
  };
}

async function durusSatirlari(
  b: Baglam, kod: 'durus' | 'vardiya-durus', liste: readonly IstasyonOeesi[], basMs: number, sonMs: number, ust: GirdiBloguVerisi['satirlar'],
): Promise<GirdiBloguVerisi> {
  const sureler = await istasyonDurusSureleri(b.db, liste.map((x) => x.id), new Date(basMs).toISOString(), new Date(sonMs).toISOString());
  const adlar = new Map(liste.map((x) => [x.id, `${x.kod} · ${x.ad}`]));
  const sirali = [...sureler.entries()].filter(([, sn]) => sn > 0).sort((a, c) => c[1] - a[1]).slice(0, DURUS_SATIR_EN_COK);
  if (sirali.length === 0) return { kod, durum: 'tamam', ozet: null, ton: 'iyi', satirlar: [...ust, mesajSatiri('Duruş kaydı yok')] };
  return {
    kod, durum: 'tamam', ozet: sureMetni(sirali[0]![1]), ton: 'uyari',
    satirlar: [...ust, ...sirali.map(([id, sn]) => ({ etiket: adlar.get(id) ?? `#${String(id)}`, deger: sureMetni(sn), ton: 'notr' as const }))],
  };
}

const durusBlogu = (b: Baglam, liste: readonly IstasyonOeesi[]): Promise<GirdiBloguVerisi> =>
  durusSatirlari(b, 'durus', liste, tesisGunBasi(b.gun), tesisGunBasi(b.gun) + 24 * 3_600_000, []);

// Devir-teslim (TOP-16): devreden vardiyanın saat aralığındaki duruşlar; ilk satır vardiyanın adı ve saatidir.
async function vardiyaDurusBlogu(b: Baglam): Promise<GirdiBloguVerisi> {
  const baslangic = Date.parse(b.baslangic);
  const tanimlar = await gunlerinVardiyaTanimlari(b.db, devirGunleri(baslangic));
  const v = devredenVardiya((gun) => tanimlar.get(gun) ?? [], baslangic);
  if (v === null) {
    return { kod: 'vardiya-durus', durum: 'tamam', ozet: null, ton: 'notr', satirlar: [mesajSatiri('Devreden vardiya bulunamadı')] };
  }
  const ust = [{ etiket: v.ad, deger: `${v.baslangic}-${v.bitis}`, ton: 'notr' as const }];
  return durusSatirlari(b, 'vardiya-durus', await b.oee(), v.bas, v.son, ust);
}

// Şu an süren duruşlar (3863): istasyon, neden ve ne kadardır durduğu; en uzun duran önce.
async function duranBlogu(b: Baglam, liste: readonly IstasyonOeesi[]): Promise<GirdiBloguVerisi> {
  const adlar = new Map(liste.map((x) => [x.id, `${x.kod} · ${x.ad}`]));
  const acik = await acikDuruslar(b.db, liste.map((x) => x.id));
  if (acik.length === 0) return { kod: 'duran-tezgahlar', durum: 'tamam', ozet: '0', ton: 'iyi', satirlar: [mesajSatiri('Duran tezgah yok')] };
  const simdi = Date.now();
  return {
    kod: 'duran-tezgahlar', durum: 'tamam', ozet: String(acik.length), ton: 'kotu',
    satirlar: acik.slice(0, DURUS_SATIR_EN_COK).map((x) => ({
      etiket: [adlar.get(x.istasyonId) ?? `#${String(x.istasyonId)}`, x.neden].filter((y) => y !== null).join(' · '),
      deger: sureMetni(Math.max(0, (simdi - Date.parse(x.baslangic)) / 1000)), ton: 'notr' as const,
    })),
  };
}

// Yarım kalan ve sıradaki işler (3863, TOP-17): görünür istasyonlardaki açık iş emirleri; değer istasyon kodu.
async function isBlogu(b: Baglam, kod: 'yarim-isler' | 'siradaki-isler', liste: readonly IstasyonOeesi[]): Promise<GirdiBloguVerisi> {
  const kodlar = new Map(liste.map((x) => [x.id, x.kod]));
  const ayrik = isleriAyir(await b.isler(), new Set(kodlar.keys()));
  const secilen = kod === 'yarim-isler' ? ayrik.yarim : ayrik.siradaki;
  if (secilen.length === 0) {
    return { kod, durum: 'tamam', ozet: '0', ton: 'notr', satirlar: [mesajSatiri(kod === 'yarim-isler' ? 'Yarım kalan iş yok' : 'Sırada iş yok')] };
  }
  return {
    kod, durum: 'tamam', ozet: String(secilen.length), ton: kod === 'yarim-isler' ? 'uyari' : 'notr',
    satirlar: secilen.slice(0, IS_SATIR_EN_COK).map((x) => ({ etiket: isEtiketi(x), deger: kodlar.get(x.istasyonId ?? 0) ?? null, ton: 'notr' as const })),
  };
}

// Kalite Merkezi üst kattadır (ADR 0006); açık uygunsuzluk sayısı ters yönde, kablolamada kaydedilen çözücüyle okunur.
export type KaliteOzetiCozucusu = (db: Db) => Promise<{ acikUygunsuzluk: number }>;
let kaliteOzetiCozucusu: KaliteOzetiCozucusu | null = null;
export const kaliteOzetiCozucusuKaydet = (c: KaliteOzetiCozucusu | null): void => { kaliteOzetiCozucusu = c; };

async function kaliteBlogu(b: Baglam): Promise<GirdiBloguVerisi> {
  if (kaliteOzetiCozucusu === null) return okunamayanBlok('kalite');
  const o = await kaliteOzetiCozucusu(b.db);
  return {
    kod: 'kalite', durum: 'tamam', ozet: String(o.acikUygunsuzluk), ton: o.acikUygunsuzluk > 0 ? 'uyari' : 'iyi',
    satirlar: [{ etiket: 'Açık uygunsuzluk', deger: String(o.acikUygunsuzluk), ton: o.acikUygunsuzluk > 0 ? 'uyari' : 'notr' }],
  };
}

// Canlıda okuyanın göremediği toplantının aksiyonu gelmez. Görüntüde satır kaynak toplantısını taşır, okurken yeniden süzülür (servis).
async function oncekiBlogu(b: Baglam, korumali: boolean): Promise<GirdiBloguVerisi> {
  const liste = await s.oncekiAcikAksiyonlar(b.db, b.toplantiId, b.sablon, b.baslangic, gorenKisi(b.k));
  const bugun = tesisGunu(Date.now());
  const adlar = await kisiAdlari(b.db, liste.map((x) => x.sorumluKisiId));
  const geciken = liste.filter((x) => x.sonTarih < bugun).length;
  return {
    kod: 'onceki-aksiyonlar', durum: 'tamam', ozet: String(liste.length), ton: geciken > 0 ? 'kotu' : liste.length > 0 ? 'uyari' : 'iyi',
    satirlar: liste.slice(0, 10).map((x): OncekiSatir => ({
      etiket: `${x.metin} · ${adlar.get(x.sorumluKisiId) ?? ''}`, deger: `${x.sonTarih.slice(8, 10)}.${x.sonTarih.slice(5, 7)}`,
      ton: x.sonTarih < bugun ? 'kotu' : 'notr', ...(korumali ? { kaynakToplantiId: x.toplantiId } : {}),
    })),
  };
}

async function projeHazirlikOku(b: Baglam, korumali: boolean): Promise<GirdiBloguVerisi> {
  if (b.projeId === null) return projesizHazirlikBlogu();
  const gorevler = await projeninHazirlikGorevleri(b.db, b.k, b.projeId);
  const adlar = await kisiAdlari(b.db, gorevler.flatMap((g) => (g.sorumluKisiId === null ? [] : [g.sorumluKisiId])));
  const satirlar = gorevler.map((g) => ({ id: g.id, ad: g.ad, durum: g.durum, planBitis: g.planBitis, sorumlu: g.sorumluKisiId === null ? null : adlar.get(g.sorumluKisiId) ?? null }));
  return (korumali ? hazirlikGoruntuBlogu : projeHazirlikBlogu)(satirlar, tesisGunu(Date.now()));
}

type RfqBlogu = 'rfq-ozet' | 'rfq-dosyalar' | 'rfq-on-teknik';
async function rfqOku(b: Pick<Baglam, 'rfqId' | 'rfq'>, kod: RfqBlogu): Promise<GirdiBloguVerisi> {
  if (b.rfqId === null) return rfqsizBlok(kod);
  const r = await b.rfq();
  if (r === null) return rfqYokBlok(kod);
  if (kod === 'rfq-ozet') return rfqOzetBlogu(r);
  if (kod === 'rfq-dosyalar') return rfqDosyaBlogu(r.belgeler);
  return rfqOnTeknikBlogu(r.onTeknik, r.karar);
}

async function blokOku(b: Baglam, kod: GirdiBlogu, korumali: boolean): Promise<GirdiBloguVerisi> {
  if (!blokGorurMu(kod, b.k.islemler)) return yetkisizBlok(kod);
  switch (kod) {
    case 'uretim': return uretimBlogu(await b.oee());
    case 'oee': return oeeBlogu(await b.oee());
    case 'durus': return durusBlogu(b, await b.oee());
    case 'vardiya-durus': return vardiyaDurusBlogu(b);
    case 'duran-tezgahlar': return duranBlogu(b, await b.oee());
    case 'yarim-isler':
    case 'siradaki-isler': return isBlogu(b, kod, await b.oee());
    case 'kalite': return kaliteBlogu(b);
    case 'onceki-aksiyonlar': return oncekiBlogu(b, korumali);
    case 'proje-hazirlik': return projeHazirlikOku(b, korumali);
    case 'rfq-ozet':
    case 'rfq-dosyalar':
    case 'rfq-on-teknik': return korumali ? rfqGoruntuIsareti(kod) : rfqOku(b, kod);
  }
}

// Canlı okuma (GET, okuma transaction'ı): kaynak hatası isteği düşürür. Kapanışta (korumali) her blok kendi kayıt noktasında okunur:
// okunamayan blok "okunamadi" diye saklanır, kapanış yine olur.
export async function girdileriOku(
  db: Db, k: Kullanici, t: { id: number; sablon: ToplantiSablonu; baslangic: string; projeId: number | null; rfqId: number | null }, korumali: boolean,
): Promise<{ gun: string; bloklar: GirdiBloguVerisi[] }> {
  // Üretim GG dünü, devir-teslim toplantı gününü okur (devreden vardiya gece yarısından önce başlamış olabilir: aralık TOP-16'da).
  const toplantiGunu = tesisGunu(Date.parse(t.baslangic));
  const gun = t.sablon === 'devir-teslim' ? toplantiGunu : oncekiGun(toplantiGunu);
  let oeeOnbellek: Promise<IstasyonOeesi[]> | null = null;
  let islerOnbellek: ReturnType<typeof acikIsEmirleri> | null = null;
  let rfqOnbellek: Promise<RfqToplantiOzeti | null> | null = null;
  const b: Baglam = {
    db, k, toplantiId: t.id, sablon: t.sablon, baslangic: t.baslangic, gun, projeId: t.projeId, rfqId: t.rfqId,
    rfq: () => (rfqOnbellek ??= t.rfqId === null ? Promise.resolve(null) : rfqToplantiOzeti(db, k, t.rfqId)),
    oee: () => (oeeOnbellek ??= istasyonOeeleri(db, k, { baslangic: gun, bitis: gun })),
    isler: () => (islerOnbellek ??= acikIsEmirleri(db)),
  };
  const bloklar: GirdiBloguVerisi[] = [];
  for (const kod of SABLON_TANIMLARI[t.sablon].girdiler) {
    if (!korumali) { bloklar.push(await blokOku(b, kod, false)); continue; }
    try {
      const r = await kayitNoktasi(db, () => blokOku(b, kod, true));
      if (!r.tamam) { oeeOnbellek = null; islerOnbellek = null; }
      bloklar.push(r.tamam ? r.deger : okunamayanBlok(kod));
    } catch {
      // Kayıt noktasına dönüldü; transaction kullanılır durumda.
      oeeOnbellek = null;
      islerOnbellek = null;
      bloklar.push(okunamayanBlok(kod));
    }
  }
  return { gun, bloklar };
}

// TOP-19: kapanmış toplantıda RFQ blokları görüntüden değil, okuyan için canlı okunur (RFQ başkasına kopyalanmaz).
export async function rfqBloklariniCanliOku(db: Db, k: Kullanici, rfqId: number | null, bloklar: readonly GirdiBloguVerisi[]): Promise<GirdiBloguVerisi[]> {
  if (!bloklar.some((x) => rfqBloguMu(x.kod))) return [...bloklar];
  let onbellek: Promise<RfqToplantiOzeti | null> | null = null;
  const b = { rfqId, rfq: () => (onbellek ??= rfqId === null ? Promise.resolve(null) : rfqToplantiOzeti(db, k, rfqId)) };
  const sonuc: GirdiBloguVerisi[] = [];
  for (const x of bloklar) sonuc.push(rfqBloguMu(x.kod) && x.durum === 'tamam' ? await rfqOku(b, x.kod as RfqBlogu) : x);
  return sonuc;
}
