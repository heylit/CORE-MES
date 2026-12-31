// Refakat partisi ve onaylı kapanış maddeleri.
import type { KapanisMaddeBilgisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KaliteDurumu, TeslimDurumu } from '#paylasilan/sozlesme/stok.ts';
import { bindenMetin } from './ortak.ts';

// ---- Refakat partisi (kart #123): emir + depodan verilen lot -------------------------------------------------------------
// Kartın okunur adı emir no ve sıradır (UE-000120-P2); emir no bilinmezse kimlik yazılır, uydurulmaz.
export const refakatEtiketi = (emirNo: string | null, uretimEmriId: number, sira: number): string => `${emirNo ?? `Emir #${uretimEmriId}`}-P${sira}`;
// Kart yalnız depoya mal kabulle girmiş lotla açılır; üretim partisi (emrin çıktısı) kaynak olmaz.
// Tek kart (614 1a): refakat kartı okutulunca tek ana eylem. Okutana kartla yolda gelen teslim varsa önce o alınır; kartın malzemesi
// okutanın kapsamındaki bir istasyonda duruyorsa iş açılır (iş başka istasyondaysa terminal söyler); yoksa malzeme teslim edilir.
// 3744: o istasyondaki adım başlamışsa iş yeniden açılmaz, işe gidilir; başlatma düğmesi başlamış adımda çıkmaz.
export type RefakatAnaEylemi = 'teslim-al' | 'isi-ac' | 'ise-git' | 'teslim-et';
export function refakatAnaEylemi(k: {
  gelenSayisi: number; kartAcik: boolean; satirIstasyonlari: readonly (number | null)[]; kapsamdakiIstasyonlar: ReadonlySet<number>; baslamisIstasyonlar: ReadonlySet<number>;
}): RefakatAnaEylemi {
  if (k.gelenSayisi > 0) return 'teslim-al';
  const buradakiler = k.satirIstasyonlari.filter((i): i is number => i !== null && k.kapsamdakiIstasyonlar.has(i));
  if (!k.kartAcik || buradakiler.length === 0) return 'teslim-et';
  return buradakiler.some((i) => k.baslamisIstasyonlar.has(i)) ? 'ise-git' : 'isi-ac';
}

// 4704: kart okutma ekranının adımı. Etiketin kendi adımı (kapsamdaysa) önce gelir; sonra istasyon grupları sırayla denenir (kartla yolda
// gelen, okutanın açık işi, atandığı, kartın parçasının durduğu, sınırlı kapsam) ve emrin adımı olan ilk grup kullanılır. Grupta çalışan adım; yoksa
// başlatılabilir adımların hepsi (sistem seçmez); yoksa bitmemiş ilk, o da yoksa sonuncu. Sınırsız kapsam (depocu, yönetici) tek başına
// istasyon sayılmaz: her emir "benim" olurdu ve depodaki kart sepet yerine iş ekranı açardı.
export function kartHedefAdimlari(k: {
  adimlar: readonly { isEmriId: number; istasyon: { id: number } | null; durum: string; baslatilabilir: boolean }[];
  etiketAdimi: number | null; kapsam: ReadonlySet<number>; sinirsiz: boolean;
  gelenIstasyonlari: readonly (number | null)[]; acikIstasyon: number | null; atananlar: readonly number[]; parcaIstasyonlari: readonly (number | null)[];
}): number[] {
  const kapsamda = k.adimlar.filter((a) => a.istasyon !== null && k.kapsam.has(a.istasyon.id));
  if (k.etiketAdimi !== null && kapsamda.some((a) => a.isEmriId === k.etiketAdimi)) return [k.etiketAdimi];
  for (const grup of [k.gelenIstasyonlari, [k.acikIstasyon], k.atananlar, k.parcaIstasyonlari, k.sinirsiz ? [] : [...k.kapsam]]) {
    const adimlar = kapsamda.filter((a) => grup.includes(a.istasyon!.id));
    if (adimlar.length === 0) continue;
    const calisan = adimlar.find((a) => a.durum === 'calisiyor');
    if (calisan !== undefined) return [calisan.isEmriId];
    const baslar = adimlar.filter((a) => a.baslatilabilir);
    if (baslar.length > 0) return baslar.map((a) => a.isEmriId);
    return [(adimlar.find((a) => a.durum !== 'tamam') ?? adimlar.at(-1)!).isEmriId];
  }
  return [];
}

// 4404 D4 (A2): okutulan malzeme etiketi (TS). Yoldaki teslimi alan istasyon tek dokunuşla alır; gönderen kendi etiketinde, kapsamı dışındaki
// kişi başka istasyona yoldakinde yalnız bilgi görür. Kapanmış etiket eskidir (R1): onunla teslim alınmaz, parçanın şimdiki yeri gösterilir.
// 4475 D4 (kart a, 4): ortak malzeme etiketi refakat kartı gibi işi odaklar ve açar, başlatmaz (2928 a). Alınmış etiket, okutanın kapsamındaki
// alan istasyonda ve parça oradan ilerlememişse (sonraki teslim yok): adım başlamadıysa "İşi aç", çalışıyorsa "İşe git"; değilse eskidir.
export type TeslimOkutEylemi = 'teslim-al' | 'isi-ac' | 'ise-git' | 'gonderdin' | 'yolda' | 'bekliyor' | 'kapandi';
// 4666: adıma bağlanmamış alınmış teslimin parçası ilerlemediyse etiket eski değildir: parça bırakıldığı yerde rotadaki sıradaki adımını
// bekler (siradakiVar); hiçbir adımın işi açılmaz.
export function teslimOkutEylemi(t: {
  durum: TeslimDurumu; gonderenBenim: boolean; alabilir: boolean; burada?: boolean; adimDurumu?: string | null; sonrakiVar?: boolean; siradakiVar?: boolean;
}): TeslimOkutEylemi {
  if (t.durum === 'teslim' && t.burada === true && t.sonrakiVar !== true) {
    if (t.adimDurumu === 'bekliyor') return 'isi-ac';
    if (t.adimDurumu === 'calisiyor') return 'ise-git';
  }
  if (t.durum === 'teslim' && t.sonrakiVar !== true && t.adimDurumu == null && t.siradakiVar === true) return 'bekliyor';
  if (t.durum !== 'yolda') return 'kapandi';
  if (t.alabilir) return 'teslim-al';
  return t.gonderenBenim ? 'gonderdin' : 'yolda';
}

// 4475 D4: okutulan etiketin alan adımı yalnız kayıttaki adımdır (D1). 4666: kayıtta adım yoksa yeniden tahmin edilmez; teslim anında
// kural (teslimAdimiBul) adım bulmadıysa parça hiçbir adımın girdisi değildir.
export function teslimHedefAdimi<A extends { isEmriId: number }>(adimlar: readonly A[], isEmriId: number | null): A | null {
  return isEmriId === null ? null : adimlar.find((a) => a.isEmriId === isEmriId) ?? null;
}

// ---- Onaylı kapanış maddeleri (1074 a): stok, izlenebilirlik ve "stoğa işlendi" maddelerinin durumunu verir -------------------
// İzlenebilirlik: emrin iptal olmayan her refakat kartında lot ve sertifika no dolu. Kartı olmayan emir stoklu malzeme istiyorsa
// eksiktir; reçetesinde stoklu malzeme yoksa madde gerekmez.
export function kapanisIzlenebilirligi(kartlar: readonly { lotNo: string | null; sertifikaNo: string | null }[], stokluIhtiyacVar: boolean): KapanisMaddeBilgisi {
  if (kartlar.length === 0) return stokluIhtiyacVar ? { durum: 'eksik', ayrinti: 'Refakat kartı yok' } : { durum: 'gerekmez', ayrinti: 'Stoklu malzeme yok' };
  const lotsuz = kartlar.filter((k) => k.lotNo === null).length;
  const sertifikasiz = kartlar.filter((k) => k.lotNo !== null && k.sertifikaNo === null).length;
  if (lotsuz === 0 && sertifikasiz === 0) return { durum: 'tamam', ayrinti: `${kartlar.length} refakat kartında lot ve sertifika no dolu` };
  const eksikler = [...(lotsuz > 0 ? [`lot bekleyen kart: ${lotsuz}`] : []), ...(sertifikasiz > 0 ? [`sertifika no yok: ${sertifikasiz}`] : [])];
  return { durum: 'eksik', ayrinti: `${eksikler.join(', ')} (toplam ${kartlar.length} kart)` };
}
// Stoğa işlendi: emrin ürünü sağlam adedi kadar üretim girişiyle girdi, kalan sarf yok (stokta tamamlamanın "zaten tamamlandı"
// hesabı) ve emrin eksiden düştüğü istasyon satırı kapanmış (1214 O-5: teslim edilmeden sayılan parça girişi tamamlar ama istasyonda
// eksi bırakır). Sağlamsız emirde (1079 a) madde gerekmez. Bitmemiş emirde hedef emrin adedidir. Miktarlar binde.
export interface IstasyonEksisi { malzeme: string; konum: string; miktar: bigint; statulu: boolean; karsiliklar: readonly { konum: string; miktar: bigint }[] }
// K-1 a: kalan sarf maddesi yoktur (tüketim fiilidir). K-2 a (1386): istasyonda emre ait artı bakiye kalmışsa madde eksiktir; bakiye depoya
// taşıma ya da fire çıkışıyla (ikisi de fişli) kapatılır. Sağlamsız emirde giriş gerekmez ama istasyonda kalan bakiye yine kapatılır.
// bekleyen: başka işin henüz teslim almadan saydığı kadar; o iş teslim almadan taşınamaz (4975).
export interface IstasyonArtisi { malzeme: string; konum: string; miktar: bigint; statulu: boolean; bekleyen?: { miktar: bigint; isler: readonly string[] } }
const artiNotu = (x: IstasyonArtisi): string => {
  const notlar = [...(x.statulu ? ['statülü'] : []), ...(x.bekleyen === undefined ? [] : [`${bindenMetin(x.bekleyen.miktar)} kadarı ${x.bekleyen.isler.join(', ')} teslim alınca taşınabilir`])];
  return notlar.length === 0 ? '' : ` (${notlar.join('; ')})`;
};
export function kapanisStoguIslendi(g: {
  adet: number; saglamAdet: number | null; girilen: bigint; girmeyen?: number; istasyonEksileri: readonly IstasyonEksisi[]; istasyonArtilari: readonly IstasyonArtisi[];
}): KapanisMaddeBilgisi {
  // 3992: statülü stok taşımaya ve çıkışa kapalıdır (STK-S3); kapatmanın ilk adımı statüyü serbeste çevirmektir, metin bunu söyler.
  const yol = g.istasyonArtilari.some((x) => x.statulu) ? 'statülüyü önce Stok > malzeme ayrıntısında Serbeste çevir ile Serbest\'e çevirin, sonra depoya taşıyın ya da fire çıkışı yapın' : 'depoya taşıyın ya da fire çıkışı yapın';
  const artilar = g.istasyonArtilari.length === 0 ? [] : [`istasyonda kalan: ${g.istasyonArtilari.map((x) => `${x.konum} ${x.malzeme} ${bindenMetin(x.miktar)}${artiNotu(x)}`).join(', ')} (${yol})`];
  if (g.saglamAdet === 0) return artilar.length === 0 ? { durum: 'gerekmez', ayrinti: 'Sağlam parça yok' } : { durum: 'eksik', ayrinti: ['Sağlam parça yok', ...artilar].join('; ') };
  const hedef = BigInt(g.saglamAdet ?? g.adet) * 1000n;
  const girmeyen = g.girmeyen ?? 0;
  const giris = `${bindenMetin(g.girilen)} / ${bindenMetin(hedef)} stoğa girdi${girmeyen === 0 ? '' : `, ${String(girmeyen)} parça devreye alırken girilmedi (zaten kayıtlı ya da sevk edilmiş)`}`;
  if (g.girilen + BigInt(girmeyen) * 1000n >= hedef && g.istasyonEksileri.length === 0 && artilar.length === 0) return { durum: 'tamam', ayrinti: giris };
  const eksi = (x: IstasyonEksisi): string => {
    const yer = x.karsiliklar.length === 0 ? '' : `; aynı statüde ${x.karsiliklar.map((k) => `${k.konum}: ${bindenMetin(k.miktar)}`).join(', ')}`;
    return `${x.konum} ${x.malzeme} ${bindenMetin(x.miktar)}${x.statulu ? ` (statülü${yer})` : ''}`;
  };
  return { durum: 'eksik', ayrinti: [
    giris,
    ...(g.istasyonEksileri.length > 0 ? [`istasyonda eksi: ${g.istasyonEksileri.map(eksi).join(', ')}`] : []),
    ...artilar,
  ].join('; ') };
}

// Fason (3982): emrin parçası firmada (yolda ya da fason konumunda) ya da dönüşü karantinada GKK kararı bekliyorsa madde eksiktir.
// Fason adımı olmayan emirde madde Üretim Emirleri'nde gerekmez olur; çözücü yalnız fasonlu emirde çağrılır. Miktar kartın biriminde
// (statülü hammadde kg olabilir), binde; malzeme kodu birlikte yazılır.
export interface FasonParcasi { malzeme: string; birim: string | null; firmada: bigint; kararBekliyor: bigint }
export function kapanisFasonu(parcalar: readonly FasonParcasi[]): KapanisMaddeBilgisi {
  const yaz = (l: readonly FasonParcasi[], al: (p: FasonParcasi) => bigint): string =>
    l.filter((p) => al(p) > 0n).map((p) => `${p.malzeme} ${bindenMetin(al(p))}${p.birim === null ? '' : ` ${p.birim}`}`).join(', ');
  const firmada = yaz(parcalar, (p) => p.firmada);
  const bekleyen = yaz(parcalar, (p) => p.kararBekliyor);
  const eksikler = [...(firmada === '' ? [] : [`firmada: ${firmada}`]), ...(bekleyen === '' ? [] : [`karantinada GKK kararı bekleyen: ${bekleyen}`])];
  return eksikler.length === 0 ? { durum: 'tamam', ayrinti: 'Firmada ve karar bekleyen parça yok' } : { durum: 'eksik', ayrinti: eksikler.join('; ') };
}

// Sayım düşünce geri çevrilen parçanın kalitesi (1214 O-1): parça ileri çevrilirken sayımın kalitesini almış olabilir (138 a); geri
// dönen, ileri çevirmenin kaynak kalitesine döner, en son çevrilen önce. Hareketler eskiden yeniye okunur; kalite, parçanın önceki hâldeki
// kalitesidir. Daha önce dönen, o kaliteden çevrilenlerin en yenisini kapatır: sayı azaltılıp yeniden artırılınca hangi parçanın döndüğü yalnız
// toplamdan bilinmez (5558). Kaydı yetmeyen kısım (eski kayıt) varsayılan kaliteyle döner. Miktarlar binde.
export interface StatuCevirmesi { ileri: boolean; kalite: KaliteDurumu; miktar: bigint }
export function geriCevirmeKaliteleri(hareketler: readonly StatuCevirmesi[], istenen: bigint, varsayilan: KaliteDurumu): { kalite: KaliteDurumu; miktar: bigint }[] {
  const duran: { kalite: KaliteDurumu; miktar: bigint }[] = [];
  const dus = (satirlar: readonly (typeof duran)[number][], miktar: bigint): bigint => satirlar.reduce((kalan, x) => {
    const m = x.miktar < kalan ? x.miktar : kalan;
    x.miktar -= m;
    return kalan - m;
  }, miktar);
  for (const { ileri, kalite, miktar } of hareketler) {
    if (ileri) duran.unshift({ kalite, miktar });
    else dus(duran, dus(duran.filter((x) => x.kalite === kalite), miktar));
  }
  const sonuc: { kalite: KaliteDurumu; miktar: bigint }[] = [];
  let kalan = istenen;
  for (const { kalite, miktar } of [...duran, { kalite: varsayilan, miktar: istenen }]) {
    const al = miktar < kalan ? miktar : kalan, son = sonuc.at(-1);
    if (al <= 0n) continue;
    if (son?.kalite === kalite) son.miktar += al;
    else sonuc.push({ kalite, miktar: al });
    kalan -= al;
  }
  return sonuc;
}
// 5420: istasyonda bir hâle çevrilmiş, hâlâ o hâlde bekleyen parçanın önceki hâli, en son çevrilen önce. Hareketler eskiden yeniye okunur: önceki hâline
// dönen, o hâlden gelen en yeniyi kapatır (alınırken çevrilen ile yerinde çevrilen ayrıdır); kaydı tutmayan dönüş en yeniyi, kalite kararı en eskiyi.
// Uygunsuzluğun kırmızıya aldığı parça kapanışta aynı hâle dönünce yeni çevrilmiş sayılmaz, alınmadan önceki kaydıyla sürer.
export interface CevirmeKaynagi { alinan: boolean; statuId: number | null; kalite: KaliteDurumu; miktar: bigint }
export function bekleyenCevirmeler(hareketler: readonly (CevirmeKaynagi & { ileri: boolean })[], statuId: number | null): CevirmeKaynagi[] {
  type Kayit = CevirmeKaynagi & { kirmizi: bigint };
  const kayitlar: Kayit[] = [];
  const dus = (satirlar: readonly Kayit[], alan: 'miktar' | 'kirmizi', miktar: bigint, nereye?: 'miktar' | 'kirmizi'): bigint => satirlar.reduce((kalan, x) => {
    const m = x[alan] < kalan ? x[alan] : kalan;
    x[alan] -= m;
    if (nereye !== undefined) x[nereye] += m;
    return kalan - m;
  }, miktar);
  for (const { ileri, ...h } of hareketler) {
    const yerinde = !h.alinan && h.statuId === statuId;
    if (ileri && yerinde && h.kalite === 'red') dus(kayitlar, 'kirmizi', h.miktar, 'miktar');
    else if (ileri) kayitlar.unshift({ ...h, kirmizi: 0n });
    else if (yerinde) dus([...kayitlar].reverse(), 'miktar', h.miktar, h.kalite === 'red' ? 'kirmizi' : undefined);
    else {
      const ayni = kayitlar.filter((x) => x.statuId === h.statuId && x.kalite === h.kalite);
      dus(kayitlar, 'miktar', dus([...ayni.filter((x) => x.alinan === h.alinan), ...ayni], 'miktar', h.miktar));
    }
  }
  return kayitlar.filter((x) => x.miktar > 0n).map(({ kirmizi: _kirmizi, ...x }) => x);
}

// Üretim eksiye yazmaz (kart 3340): adımın girdisi istasyonda yetmiyorsa sayım yazılmaz. İlk adımda eksik olan hammaddedir, sonraki
// adımda önceki adımın parçası (1214 D-1). İstasyondaki girdi başka emre ayrılı olduğu için kullanılamadıysa (rezerve konumdan bağımsızdır)
// bu söylenir (1214 D-7); yoksa teslim istenir. Miktarlar binde.
// 3888 a: girdisiz rotada son adım, emrin GKK kararı bekleyen dönüşü varken sayılmaz; yoksa yeni giriş yazılır ve karar sonrası parça iki kez sayılır.
export function gkkBekleyenDonusEngeli(miktar: bigint): string {
  return `Fasondan dönen ${bindenMetin(miktar)} parça GKK kararı bekliyor; karar verilince son adımı sayın.`;
}

// 5019: üst emirden gelen parçanın stokta bulunmayan kadarı; sayım sürer.
export const mirasEksigiUyarisi = (opNo: number, eksik: string, birim: string | null, kod: string | null): string =>
  `OP ${String(opNo)} parçasının ${eksik}${birim === null ? '' : ` ${birim}`} kadarı${kod === null ? '' : ` (${kod})`} stokta bulunamadı; düşülmedi.`;
export function eksikGirdiEngeli(g: { ilkAdim: boolean; kod: string; eksik: bigint; baskaEmreAyrili: bigint }): string {
  const ne = g.ilkAdim ? 'Hammadde' : 'Önceki adımın parçası';
  const neyi = g.ilkAdim ? 'Hammaddeyi' : 'Parçayı';
  if (g.baskaEmreAyrili > 0n) {
    return `${ne} (${g.kod}) bu istasyonda başka emre ayrılı (${bindenMetin(g.baskaEmreAyrili)}); ${bindenMetin(g.eksik)} eksik. Ayırmayı yetkili kaldırır ya da bu emre ${ne.toLocaleLowerCase('tr')} teslim edilmeli.`;
  }
  return `${ne} (${g.kod}) bu istasyonda yetmiyor; ${bindenMetin(g.eksik)} eksik. ${neyi} bu istasyona teslim ettirin.`;
}
