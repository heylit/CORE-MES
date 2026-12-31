import type { Db } from '#cekirdek/db.ts';
import { canliPaylar } from '../plan/disari.ts';
import { elleOnayliMaddeler, gelenParcaAdimlari } from '../uretim-emirleri/disari.ts';
import { lotSunumlari, type LotSunumu } from './lot-adedi.ts';
import { adiminParcalari } from './kontrol-lotlari.ts';
import { acilanPaketler, parcaPaketKimligi, terminaldeMi } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { IsEmriPaketDurumu } from './sorgular.ts';

// İşin terminalde açılan paketleri (bölünmüş işte canlı payları).
async function isEmriAcilanPaketleri(db: Db, tekil: readonly number[]): Promise<Map<number, (IsEmriPaketDurumu | null)[]>> {
  const butun = new Map<number, IsEmriPaketDurumu>();
  const paylar = new Map(tekil.map((id) => [id, new Map<number, IsEmriPaketDurumu>()]));
  for (const p of await sorgular.isEmriPaketDurumlari(db, tekil)) {
    if (p.parcaNo === null) butun.set(p.is_emri_id, p);
    else paylar.get(p.is_emri_id)!.set(p.parcaNo, p);
  }
  const bolmeler = await canliPaylar(db, tekil);
  return new Map(tekil.map((id) => [id, acilanPaketler(butun.get(id) ?? null, paylar.get(id)!, (bolmeler.get(id) ?? []).map((p) => p.no))]));
}

// 5439: emirde aynı operasyon terminale gönderilip başlamışsa sonradan gelen hatalı parçanın adımı yeniden gönderilmeyi beklemez.
async function gonderilmisGelenler(db: Db, tekil: readonly number[]): Promise<Set<number>> {
  const gelenler = await gelenParcaAdimlari(db, tekil);
  if (gelenler.length === 0) return new Set();
  const baslamislar = [...new Set(gelenler.flatMap((g) => g.baslamislar))];
  const paketler = await isEmriAcilanPaketleri(db, baslamislar);
  const onaylar = await elleOnayliMaddeler(db, baslamislar);
  const gonderildi = (id: number): boolean => paketler.get(id)!.some((p) => terminaldeMi([p], onaylar.get(id)?.has('yayin') === true));
  return new Set(gelenler.filter((g) => g.baslamislar.some(gonderildi)).map((g) => g.isEmriId));
}
// Paketi gönderilmeden terminalde açılan işler: yayını elle onaylanan ya da gönderilmiş operasyona sonradan gelen parça.
export async function yayiniOnayliIsler(db: Db, isEmriIdler: readonly number[]): Promise<Set<number>> {
  const tekil = [...new Set(isEmriIdler)];
  if (tekil.length === 0) return new Set();
  const onaylar = await elleOnayliMaddeler(db, tekil);
  const gelenler = await gonderilmisGelenler(db, tekil);
  return new Set(tekil.filter((id) => gelenler.has(id) || onaylar.get(id)?.has('yayin') === true));
}

// 5363: iş terminalde mi; hazırlık maddesinden ve şablondan bağımsızdır, terminalin başlatma kapısıyla aynı kararı verir. İstenen her iş emri
// haritada olur. Yetki çağıran ucun işidir.
export async function isEmriTerminalHalleri(db: Db, isEmriIdler: readonly number[]): Promise<Map<number, boolean>> {
  const tekil = [...new Set(isEmriIdler)];
  if (tekil.length === 0) return new Map();
  const paketler = await isEmriAcilanPaketleri(db, tekil);
  const onaylilar = await yayiniOnayliIsler(db, tekil);
  return new Map(tekil.map((id) => [id, terminaldeMi(paketler.get(id)!, onaylilar.has(id))]));
}

// 5682: Kalite Merkezi'nin emir sayfası için adımın terminale gidip gitmediği ve bölünmüş adımda partileri. Partinin numarası paketinin
// numarasıdır; sayılan, terminalin o paketteki sağlam ve hurdasıdır.
export async function adimTerminalHalleri(db: Db, isEmriIdler: readonly number[]): Promise<Map<number, { terminalde: boolean; partiler: { no: number; adet: number; sayilan: number; makineId: number | null; kisiId: number | null; lot: { sira: number; toplam: number } | null }[]; numuneSurumleri: (number | null)[]; sunumlar: LotSunumu[] }>> {
  const haller = await isEmriTerminalHalleri(db, isEmriIdler);
  const paylar = await adiminParcalari(db, [...haller.keys()]);
  const sayilanlar = await sorgular.paketSayilanlari(db, [...paylar].flatMap(([id, l]) => l.map((p) => parcaPaketKimligi(id, p.no))));
  // Emre özel planla giden paketin numune planı okunurken güncel yazılır, eskimez.
  const numuneler = (await sorgular.yayindakiNumuneSurumleri(db, [...haller.keys()])).filter((n) => !n.emir);
  const sunumlar = await lotSunumlari(db, new Map([...haller.keys()].map((id) => [id, paylar.get(id) ?? []])));
  return new Map([...haller].map(([id, terminalde]) => [id, {
    terminalde, sunumlar: sunumlar.get(id) ?? [], numuneSurumleri: numuneler.filter((n) => n.isEmriId === id).map((n) => n.surum), partiler: (paylar.get(id) ?? []).map((p) => ({ ...p, sayilan: sayilanlar.get(parcaPaketKimligi(id, p.no)) ?? 0 })),
  }]));
}

// 5375: "Terminale gönderildi" hazırlık maddesinin hâli; bölünmüş işte terminalle aynı payları okur. Elle onay burada sayılmaz, hazırlık ekler.
export async function isEmriYayinMaddeleri(db: Db, isEmriIdler: readonly number[]): Promise<Map<number, { durum: 'yok' | 'tamam'; secildi: true }>> {
  const tekil = [...new Set(isEmriIdler)];
  if (tekil.length === 0) return new Map();
  const gelenler = await gonderilmisGelenler(db, tekil);
  return new Map([...await isEmriAcilanPaketleri(db, tekil)].map(([id, p]) => [id, { durum: terminaldeMi(p, gelenler.has(id)) ? 'tamam' : 'yok', secildi: true }]));
}

// 5374: hiçbir paketi terminalde açılmayan işler. Bölünmüş işte bir payı gönderilen iş burada yoktur: operatör o payı başlatır.
export async function hicGonderilmeyenler(db: Db, isEmriIdler: readonly number[]): Promise<Set<number>> {
  const tekil = [...new Set(isEmriIdler)];
  if (tekil.length === 0) return new Set();
  const onaylilar = await yayiniOnayliIsler(db, tekil);
  return new Set([...await isEmriAcilanPaketleri(db, tekil)]
    .filter(([id, paketler]) => !paketler.some((p) => terminaldeMi([p], onaylilar.has(id)))).map(([id]) => id));
}
