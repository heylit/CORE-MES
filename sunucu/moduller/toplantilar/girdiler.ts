import { kayitNoktasi, type Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { SABLON_TANIMLARI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import type { GirdiBlogu, GirdiBloguVerisi, ToplantiSablonu } from '#paylasilan/sozlesme/toplantilar.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { istasyonOeeleri } from '../oee/disari.ts';
import { istasyonDurusSureleri } from '../uretim-emirleri/disari.ts';
import { adet, blokGorurMu, gorenKisi, oeeTonu, okunamayanBlok, oncekiGun, sureMetni, yetkisizBlok, yuzde, type OncekiSatir } from './kurallar.ts';
import * as s from './sorgular.ts';

// 3842 a: şablonun sistemden girdileri. Her blok kaynak modülün disari.ts'inden okunur; okuyanın kaynak işlemi yoksa blok "yetkisiz"
// döner ve kaynağa hiç gidilmez (TOP-14). Veri yoksa değer null; sıfır uydurulmaz.
const OEE_SATIR_EN_COK = 6;
const DURUS_SATIR_EN_COK = 5;

type IstasyonOeesi = Awaited<ReturnType<typeof istasyonOeeleri>>[number];
interface Baglam { db: Db; k: Kullanici; toplantiId: number; sablon: ToplantiSablonu; baslangic: string; gun: string; oee: () => Promise<IstasyonOeesi[]> }

function uretimBlogu(liste: readonly IstasyonOeesi[]): GirdiBloguVerisi {
  if (liste.length === 0) return { kod: 'uretim', durum: 'tamam', ozet: null, ton: 'notr', satirlar: [{ etiket: 'Sayım yok', deger: null, ton: 'notr' }] };
  const saglam = liste.reduce((t, x) => t + x.saglam, 0);
  const hurda = liste.reduce((t, x) => t + x.hurda + x.red, 0);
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

async function durusBlogu(b: Baglam, liste: readonly IstasyonOeesi[]): Promise<GirdiBloguVerisi> {
  const bas = new Date(tesisGunBasi(b.gun)).toISOString();
  const son = new Date(tesisGunBasi(b.gun) + 24 * 3_600_000).toISOString();
  const sureler = await istasyonDurusSureleri(b.db, liste.map((x) => x.id), bas, son);
  const adlar = new Map(liste.map((x) => [x.id, `${x.kod} · ${x.ad}`]));
  const sirali = [...sureler.entries()].filter(([, sn]) => sn > 0).sort((a, c) => c[1] - a[1]).slice(0, DURUS_SATIR_EN_COK);
  if (sirali.length === 0) return { kod: 'durus', durum: 'tamam', ozet: null, ton: 'iyi', satirlar: [{ etiket: 'Duruş kaydı yok', deger: null, ton: 'notr' }] };
  return {
    kod: 'durus', durum: 'tamam', ozet: sureMetni(sirali[0]![1]), ton: 'uyari',
    satirlar: sirali.map(([id, sn]) => ({ etiket: adlar.get(id) ?? `#${String(id)}`, deger: sureMetni(sn), ton: 'notr' })),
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

async function blokOku(b: Baglam, kod: GirdiBlogu, korumali: boolean): Promise<GirdiBloguVerisi> {
  if (!blokGorurMu(kod, b.k.islemler)) return yetkisizBlok(kod);
  switch (kod) {
    case 'uretim': return uretimBlogu(await b.oee());
    case 'oee': return oeeBlogu(await b.oee());
    case 'durus': return durusBlogu(b, await b.oee());
    case 'kalite': return kaliteBlogu(b);
    case 'onceki-aksiyonlar': return oncekiBlogu(b, korumali);
  }
}

// Canlı okuma (GET, okuma transaction'ı): kaynak hatası isteği düşürür. Kapanışta (korumali) her blok kendi kayıt noktasında okunur:
// okunamayan blok "okunamadi" diye saklanır, kapanış yine olur.
export async function girdileriOku(
  db: Db, k: Kullanici, t: { id: number; sablon: ToplantiSablonu; baslangic: string }, korumali: boolean,
): Promise<{ gun: string; bloklar: GirdiBloguVerisi[] }> {
  const gun = oncekiGun(tesisGunu(Date.parse(t.baslangic)));
  let oeeOnbellek: Promise<IstasyonOeesi[]> | null = null;
  const b: Baglam = {
    db, k, toplantiId: t.id, sablon: t.sablon, baslangic: t.baslangic, gun,
    oee: () => (oeeOnbellek ??= istasyonOeeleri(db, k, { baslangic: gun, bitis: gun })),
  };
  const bloklar: GirdiBloguVerisi[] = [];
  for (const kod of SABLON_TANIMLARI[t.sablon].girdiler) {
    if (!korumali) { bloklar.push(await blokOku(b, kod, false)); continue; }
    try {
      const r = await kayitNoktasi(db, () => blokOku(b, kod, true));
      if (!r.tamam) oeeOnbellek = null;
      bloklar.push(r.tamam ? r.deger : okunamayanBlok(kod));
    } catch {
      // Kayıt noktasına dönüldü; transaction kullanılır durumda.
      oeeOnbellek = null;
      bloklar.push(okunamayanBlok(kod));
    }
  }
  return { gun, bloklar };
}
