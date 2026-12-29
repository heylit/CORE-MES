import type { Db } from '#cekirdek/db.ts';
import { bildirimGonder, bildirimKapat, epostaDevret } from '../../bildirim/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { siparisSatirlari } from '../../satin-alma/disari.ts';
import { binde } from '../kurallar.ts';
import { gkkBekleyenEpostasi, malKabulEpostasi, type GirenKalem } from '../mal-kabul-epostasi-kurallar.ts';
import * as sorgular from '../sorgular.ts';

// 3596: stoğa giren satırın bildirim künyesi (mal kabul yapıldı, GKK bekliyor); yazım sonunda toplu gönderilir.
// oncekiKabul: reddedilip kabulü kalkmış parçanın yeniden girişi (yeniden-giris.ts).
export interface GirenSatir extends GirenKalem { satirId: number; iade: boolean; sikayetKimligi: string | null; oncekiKabul: string | null }
type Belge = Pick<sorgular.MalKabulHam, 'id' | 'no' | 'kisiId'>;

// 3596: tek malzemeli belgede kod ve ad; çok malzemede "n kalem". Tedarikçi tek ise yazılır (siparişsiz satırda yok).
const tekDeger = <T>(l: readonly T[]): T | null => (new Set(l).size === 1 ? l[0] ?? null : null);
const kalemMetni = (l: readonly GirenSatir[]): string => {
  const tek = tekDeger(l.map((x) => x.kod));
  const x = l[0];
  return tek !== null && x !== undefined ? `${x.ad ?? x.kod}` : `${new Set(l.map((y) => y.kod)).size} kalem`;
};
const gkkKaynagi = (malKabulSatirId: number): string => `mal-kabul-satiri:${malKabulSatirId}`;
const kisiAdi = async (db: Db, kisiId: number): Promise<string | null> => (await kisiAdlari(db, [kisiId])).get(kisiId) ?? null;

export async function malKabulBildir(db: Db, belge: Belge, girenler: readonly GirenSatir[]): Promise<void> {
  if (girenler.length === 0) return;
  const tedarikci = tekDeger(girenler.map((x) => x.tedarikci));
  const gkkVar = girenler.some((x) => x.gkk);
  await bildirimGonder(db, {
    tur: 'stok.mal-kabul-yapildi', kayitNo: belge.no, baslik: `Mal kabul ${belge.no}: ${kalemMetni(girenler)}`.slice(0, 200),
    metin: `${tedarikci === null ? '' : `${tedarikci}. `}${gkkVar ? 'Giriş kontrolü bekleyen kalem var.' : 'Kalemler kabul alanında.'}`,
    yol: `/stok/mal-kabul/${String(belge.id)}`, haric: belge.kisiId, kaynakKimlik: belge.no,
    alanlar: { tedarikci, malzeme_kodu: tekDeger(girenler.map((x) => x.kod)), gkk: gkkVar ? 'var' : 'yok' },
    eposta: { ayrinti: malKabulEpostasi(girenler, await kisiAdi(db, belge.kisiId)) },
  });
}

// Belgenin giriş kontrolü bekleyen lotlarının ayrıntısı; ilk gönderimde ve lot kapandıkça kalanlardan aynı biçimde kurulur.
async function bekleyenAyrintisi(db: Db, belge: Belge, satirIdler: readonly number[]) {
  const satirlar = await sorgular.girisKontroluSatirlari(db, satirIdler);
  const kartlar = await malzemeOzetleri(db, satirlar.map((x) => x.malzemeId));
  const siparisIdleri = satirlar.flatMap((x) => (x.siparisSatirId === null ? [] : [x.siparisSatirId]));
  const siparisler = new Map((siparisIdleri.length === 0 ? [] : await siparisSatirlari(db, siparisIdleri)).map((x) => [x.id, x]));
  return gkkBekleyenEpostasi(satirlar.map((x) => {
    const m = kartlar.get(x.malzemeId);
    const s = x.siparisSatirId === null ? undefined : siparisler.get(x.siparisSatirId);
    return { kod: m?.kod ?? null, ad: m?.ad ?? null, birim: m?.birim ?? null, miktar: x.miktar, lot: x.lotNo, tedarikci: s?.tedarikciAdi ?? null, siparisNo: s?.siparisNo ?? null };
  }), await kisiAdi(db, belge.kisiId));
}

// Görev lot başınadır, e-posta belge başına tektir (4686): ilk lotun göreviyle bütün bekleyen lotlar yazılır.
export async function gkkBekliyorBildir(db: Db, belge: Belge, girenler: readonly GirenSatir[]): Promise<void> {
  const bekleyen = girenler.filter((y) => y.gkk);
  if (bekleyen.length === 0) return;
  const ayrinti = await bekleyenAyrintisi(db, belge, bekleyen.map((x) => x.satirId));
  for (const [i, x] of bekleyen.entries()) {
    await bildirimGonder(db, {
      tur: 'stok.gkk-bekliyor', kayitNo: belge.no, baslik: `GKK bekliyor${x.iade ? ' (müşteri iadesi)' : ''}: ${x.ad ?? x.kod ?? 'malzeme'}`.slice(0, 200),
      metin: `${x.miktar}${x.birim ? ` ${x.birim}` : ''} karantinada, ${belge.no}${x.tedarikci ? ` (${x.tedarikci})` : ''}.${x.oncekiKabul === null ? '' : ` ${x.oncekiKabul}`}`,
      haric: belge.kisiId, kaynakKimlik: gkkKaynagi(x.satirId), alanlar: { tedarikci: x.tedarikci, malzeme_kodu: x.kod }, eposta: { ayrinti }, epostaYok: i > 0,
    });
  }
}

// Giriş kontrolü lotu bölebilir (kabul ve hatalı birlikte): sonuç tek söz değildir, "Kapandı" ve kontrolü yapan yazılır.
export const gkkGoreviniKapat = async (db: Db, malKabulSatirId: number, kisiId: number, sonuc: 'kapandi' | 'geri-cekildi'): Promise<void> => {
  await bildirimKapat(db, { tur: 'stok.gkk-bekliyor', kaynakKimlik: gkkKaynagi(malKabulSatirId), karar: { sonuc, kisiId } });
};

// Lotun giriş kontrolü verildi: belgede kontrol bekleyen başka lot varsa gitmemiş e-posta (tekrar, üst kademe) ona geçer ve yalnız kalanları yazar, son lotta düşer.
export async function gkkLotuBitti(db: Db, malKabulSatirId: number, kisiId: number): Promise<void> {
  const b = await gkkBelgesi(db, malKabulSatirId);
  const kalan = b === null ? [] : (await sorgular.girisKontroluSatirlari(db, b.satirIdler)).filter((x) => x.id !== malKabulSatirId && binde(x.bekleyen) > 0n).map((x) => x.id);
  if (b !== null && kalan[0] !== undefined) {
    await epostaDevret(db, { tur: 'stok.gkk-bekliyor', grup: b.satirIdler.map(gkkKaynagi), yerine: gkkKaynagi(kalan[0]), ayrinti: await bekleyenAyrintisi(db, b, kalan) });
  }
  await gkkGoreviniKapat(db, malKabulSatirId, kisiId, 'kapandi');
}

// Kontrol satırının mal kabul belgesi ve belgenin bütün kontrol satırları. Belge satırı kilitlenir: aynı belgenin lotlarına eşzamanlı verilen
// kontroller sıralanır, "belgede bekleyen kaldı mı" sorusu tek cevap alır. Kilit sırası her yolda belge, sonra lot.
export async function gkkBelgesi(db: Db, malKabulSatirId: number): Promise<(Belge & { satirIdler: number[] }) | null> {
  const id = await sorgular.satirinMalKabulu(db, malKabulSatirId);
  const belge = id === null ? null : await sorgular.malKabulBul(db, id, true);
  if (belge === null) return null;
  return { id: belge.id, no: belge.no, kisiId: belge.kisiId, satirIdler: (await sorgular.malKabulSatirlari(db, belge.id)).filter((x) => x.gkk).map((x) => x.id) };
}
