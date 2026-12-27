import type { Db } from '#cekirdek/db.ts';
import type { ArkonKayitTuru } from '#paylasilan/sozlesme/arkon.ts';
import { operatorHazirlikListesi } from '#paylasilan/operator-hazirligi.ts';
import { yayindakiOzetler } from '../belge-merkezi/disari.ts';
import { makineGetir } from '../istasyonlar/disari.ts';
import { kisiAdlari } from '../kisiler/disari.ts';
import { canliPaylar } from '../plan/disari.ts';
import { elleOnayliMaddeler } from '../uretim-emirleri/disari.ts';
import { acilanPaketler, emirCizimDurumu, isEmriYayinda, paketMerkezDosyalari, periyodikBakimPlanlari, terminaldeMi } from './kurallar.ts';
import type { EmirCizimDurumu, PeriyodikBakimPlani } from './kurallar.ts';
import * as sorgular from './sorgular.ts';
import type { IsEmriPaketDurumu } from './sorgular.ts';

export type { EmirCizimDurumu, PeriyodikBakimPlani } from './kurallar.ts';
// 4248 E1: adımın ilk parça isteği (terminal sayımıyla aynı kural); Üretim akışı elle girişi kablolama.ts ile alır.
export { adimIlkParcaIstegi } from './servis.ts';
// 4901: karar bekleyen adımın kapıları; Kalite Merkezi ilk parça kararını buna göre verir (kablolama).
export { adimKapilari, yenidenIlkParcaAnlari } from './servis.ts';
// 4877: hangi açık numunenin ilk parçaya ait olduğunu yalnız terminal isteği bilir. Yetki denetlemez.
export { acikNumuneIstekleri } from './sorgular.ts';
// 4248 G4: Üretim akışının terminal satırları (CORE'a yazılamayan kayıtlar); kapsam ve gizli türler TMI yansımaları listesiyle aynı.
// Yetkiyi (arkon.yansima-oku) çağıranın ucu denetler.
export { uretimAkisiYansimalari, type UretimAkisiYansimasi } from './servis.ts';
// 4479 D3: arşive alınan emrin terminal sonuç belgeleri kapanır (emir iptal olayı).
export { adimYenidenAcildiSonucunuAc, emirIptalSonuclariniKapat, isEmirleriPaketIletisiGonder, sayilmisAyrildiSayimdanDus } from './servis.ts';

// Arkon terminal olayı: `istasyonKodu` Arkon'un `machine` alanıdır ve TMI istasyon kodudur (makine kodu değil); kod çözülemediyse
// `istasyonId` boştur. Yetki ve veri kapsamı çağıran ucun işidir: bu okuma kişiye göre süzmez.
export interface ArkonSonOlay {
  id: number;
  tur: Exclude<ArkonKayitTuru, 'audit'>;
  zaman: Date;
  istasyonKodu: string | null;
  istasyonId: number | null;
  emirNo: string | null;
  kisiId: number;
}

const EN_COK = 200;

// En yeni önce. Yoklayan, son gördüğü `id`'yi `sonraId` olarak verir; `sonra` olayın kendi zamanına göre süzer.
export async function sonOlaylar(
  db: Db, g: { sonra?: Date | null; sonraId?: number | null; sinir?: number } = {},
): Promise<ArkonSonOlay[]> {
  const sinir = Math.min(EN_COK, Math.max(1, Math.trunc(g.sinir ?? 50)));
  const satirlar = await sorgular.sonOlaylar(db, g.sonra ?? null, g.sonraId ?? null, sinir);
  return satirlar.map((s) => ({
    id: s.id, tur: s.tur as ArkonSonOlay['tur'], zaman: s.zaman, istasyonKodu: s.istasyon_kodu, istasyonId: s.istasyon_id, emirNo: s.emir_no, kisiId: s.kisi_id,
  }));
}

// Üretim Hazırlık'ın istasyon sırası (kart 527), sıra numarasıyla: terminal bu sıradaki işi önce, sırasız işi canlı plan sırasıyla gösterir
// (`istasyonPaketleri`). Saat "sıradaki iş"i bununla terminalin sırasını izler (3a). Satır işin bugünkü istasyonunda geçerlidir; işin
// istasyonunu çağıran denetler (paket okumasındaki kural). Tablo açık işler kadardır, süzme burada. Yetki çağıran ucun işidir.
export interface HazirlikSirasi { isEmriId: number; parcaNo: number; sira: number }
export async function istasyonHazirlikSirasi(db: Db, istasyonId: number): Promise<HazirlikSirasi[]> {
  return (await sorgular.kuyrukSiralari(db))
    .filter((k) => k.istasyonId === istasyonId)
    .sort((a, b) => a.sira - b.sira)
    .map(({ isEmriId, parcaNo, sira }) => ({ isEmriId, parcaNo, sira }));
}

// 2227: iş emri paketinin yayını, hazırlık maddesi olarak (toplu); kural kayıt kapısıyla aynı (2189-1 a, kurallar.ts `isEmriYayinda`).
// İstenen her iş emri haritada olur. Yetki çağıran ucun işidir.
export async function isEmriYayinDurumlari(db: Db, isEmriIdler: readonly number[]): Promise<Map<number, { durum: 'yok' | 'tamam'; secildi: true }>> {
  const tekil = [...new Set(isEmriIdler)];
  const satirlar = tekil.length === 0 ? [] : await sorgular.isEmriPaketDurumlari(db, tekil);
  return new Map(tekil.map((id) => {
    return [id, { durum: isEmriYayinda(satirlar.filter((r) => r.is_emri_id === id)) ? 'tamam' : 'yok', secildi: true }];
  }));
}

// 5363: iş terminalde mi; hazırlık maddesinden ve şablondan bağımsızdır, terminalin başlatma kapısıyla aynı kararı verir. İstenen her iş emri
// haritada olur. Yetki çağıran ucun işidir.
export async function isEmriTerminalHalleri(db: Db, isEmriIdler: readonly number[]): Promise<Map<number, boolean>> {
  const tekil = [...new Set(isEmriIdler)];
  if (tekil.length === 0) return new Map();
  const butun = new Map<number, IsEmriPaketDurumu>();
  const paylar = new Map(tekil.map((id) => [id, new Map<number, IsEmriPaketDurumu>()]));
  for (const p of await sorgular.isEmriPaketDurumlari(db, tekil)) {
    if (p.parcaNo === null) butun.set(p.is_emri_id, p);
    else paylar.get(p.is_emri_id)!.set(p.parcaNo, p);
  }
  const bolmeler = await canliPaylar(db, tekil);
  const onaylar = await elleOnayliMaddeler(db, tekil);
  return new Map(tekil.map((id) => [id, terminaldeMi(
    acilanPaketler(butun.get(id) ?? null, paylar.get(id)!, (bolmeler.get(id) ?? []).map((p) => p.no)), onaylar.get(id)?.has('yayin') === true,
  )]));
}

// Denetim #34: emrin hazırlık paketlerindeki merkez çizimlerinin durumu (toplu). İstenen her emir haritada olur; paketi ya da merkez çizimi
// olmayan 'yok'. Yetki çağıran ucun işidir.
export async function emirCizimDurumlari(db: Db, emirIdler: readonly number[]): Promise<Map<number, EmirCizimDurumu>> {
  const tekil = [...new Set(emirIdler)];
  const paketler = new Map<number, { dosyalar: ReturnType<typeof paketMerkezDosyalari>; degisti: string }[]>(tekil.map((id) => [id, []]));
  for (const p of tekil.length === 0 ? [] : await sorgular.emirPaketleri(db, tekil)) {
    paketler.get(p.emir_id)?.push({ dosyalar: paketMerkezDosyalari(p.govde), degisti: p.degisti });
  }
  const yayinda = await yayindakiOzetler(db, [...paketler.values()].flat().flatMap((p) => p.dosyalar.map((d) => d.belgeId)));
  return new Map(tekil.map((id) => [id, emirCizimDurumu(paketler.get(id) ?? [], yayinda)]));
}

// 2319 (S10): periyodik bakım planları plan girdisine (plan ADR 0006 gereği Arkon'u okumaz; bağ sunucu/kablolama.ts'te). Yetki çağıranın işidir.
export async function periyodikBakimlar(db: Db): Promise<PeriyodikBakimPlani[]> {
  return periyodikBakimPlanlari(await sorgular.periyodikBakimBelgeleri(db));
}

// 3784: işin saha ataması (uretim-emirleri başlatma ve devam denetimi, kablolama.ts); atama yoksa null.
export async function sahaAtamasiHedefi(db: Db, isEmriId: number): Promise<{ tur: 'makine' | 'kisi'; id: number; hedef: string; istasyonId: number | null } | { tur: 'plan' } | null> {
  const a = (await sorgular.sahaAtamalari(db, [isEmriId])).find((x) => x.parcaNo === 0);
  if (a === undefined) return (await sorgular.sahaPlanaDondu(db, isEmriId)) ? { tur: 'plan' } : null;
  if (a.tur === 'kisi') return { tur: 'kisi', id: a.id, hedef: (await kisiAdlari(db, [a.id])).get(a.id) ?? `#${a.id}`, istasyonId: null };
  const m = await makineGetir(db, a.id);
  return { tur: 'makine', id: a.id, hedef: m?.kod ?? `#${a.id}`, istasyonId: m?.istasyonId ?? null };
}

// 3784 dilim 2: bölünmüş işin planındaki paylar Hazırlık'ın parça atamalarıyla (kablolama.ts, uretim-emirleri payları); atanan pay planın
// kaynağını plan alanında taşır. Atama yoksa paylar olduğu gibi döner.
type SahaliPay<T> = T & { plan?: { makineId: number | null; kisiId: number | null; hedef: string } };
export async function sahaliPaylar<T extends { no: number; makineId: number | null; kisiId: number | null }>(
  db: Db, adimPaylari: ReadonlyMap<number, readonly T[]>,
): Promise<Map<number, SahaliPay<T>[]>> {
  if (adimPaylari.size === 0) return new Map();
  const atamalar = new Map((await sorgular.sahaAtamalari(db, [...adimPaylari.keys()])).filter((a) => a.parcaNo > 0).map((a) => [`${a.isEmriId}:${a.parcaNo}`, a]));
  const makineler = new Map<number, string>();
  for (const id of new Set([...atamalar.values()].filter((a) => a.tur === 'makine').map((a) => a.id))) makineler.set(id, (await makineGetir(db, id))?.kod ?? `#${id}`);
  const kisiIdleri = [...atamalar.values()].filter((a) => a.tur === 'kisi').map((a) => a.id);
  const kisiler = kisiIdleri.length === 0 ? new Map<number, string>() : await kisiAdlari(db, kisiIdleri);
  return new Map([...adimPaylari].map(([isEmriId, paylar]) => [isEmriId, paylar.map((p): SahaliPay<T> => {
    const a = atamalar.get(`${isEmriId}:${p.no}`);
    if (a === undefined) return p;
    const hedef = (a.tur === 'makine' ? makineler : kisiler).get(a.id) ?? `#${a.id}`;
    return { ...p, makineId: a.tur === 'makine' ? a.id : null, kisiId: a.tur === 'kisi' ? a.id : null, plan: { makineId: p.makineId, kisiId: p.kisiId, hedef } };
  })]));
}

// 4272 (karar 07.12 madde 2): operatör hazırlığının iş başına x/y'si (Planlama Hazırlık Takibi ve Kokpit için; ekrana koymak bağlama
// aşamasıdır). Tür paketin türüdür (cnc, depo...); y türün ya da genel listenin açık madde sayısıdır, x o maddelerden işaretli olanlar.
export async function operatorHazirliklari(db: Db, isler: readonly { isEmriId: number; tur: string | null }[]): Promise<Map<number, { x: number; y: number }>> {
  const maddeler = await sorgular.operatorHazirlikMaddeleri(db);
  const olaylar = await sorgular.operatorHazirlikSonOlaylari(db, isler.map((i) => i.isEmriId));
  return new Map(isler.map((i) => {
    const liste = operatorHazirlikListesi(maddeler, i.tur);
    const isaretli = new Set(olaylar.filter((o) => o.isEmriId === i.isEmriId && o.olay === 'isaretle').map((o) => o.maddeId));
    return [i.isEmriId, { x: liste.filter((m) => isaretli.has(m.id)).length, y: liste.length }];
  }));
}

// 4712: haftalık raporun üretim hedefi (Günlük hedef kaydından); uretim-emirleri'ne kablolamayla bağlanır. Yetkiyi çağıran denetler.
export { haftalikHedef } from './haftalik-hedef.ts';
// 5338: terminal haberi oturum nabzıyla gelir.
export { terminalHaberiYaz } from './terminal-haberi.ts';
