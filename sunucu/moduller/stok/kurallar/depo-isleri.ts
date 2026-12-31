// Depo işleri listesi.
import { tarihMetni } from '#paylasilan/etiket-kodu.ts';
import { fazlaMiktari } from '#paylasilan/fazla-miktari.ts';
import { FASON_SIPARISI_YOK } from '#paylasilan/sozlesme/emir-durumu.ts';
import {
  type AcikSiparisSatiri,
  type DefterFarki,
  type DepoSevkSatiri,
  IS_TURLERI,
  type IsEylemiAnahtari,
  type IsKutusuCevabi,
  type IsSatiri,
  type IsTuru,
  type IslerCevabi,
  type KaliteDurumu,
  type KonumTuru,
  type MalzemeIstegi,
  type SayimFarki as SayimFarkiSatiri,
  type Teslim,
  type ToplamaOzeti,
} from '#paylasilan/sozlesme/stok.ts';
import type { FazlaOzeti } from '#paylasilan/sozlesme/fazla.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { sadeMiktar } from '../kabul-asimi-kurallar.ts';
import { parcaSayisi } from './adim-plani.ts';
import { binde, bindenMetin } from './ortak.ts';
import { kismiMetni } from './yardimci.ts';

// ---- Depo işleri (4470) ----------------------------------------------------------------------------------------
// İşler tablosu var olan iş listelerini tek satır biçiminde toplar. Her kaynak yalnız bugünkü okuma ucunun yetkisini taşıyana
// gelir (KURGU 6b); eylem yalnız eylem ucunun işlemini taşıyana gider. Satırda fiyat ve tutar yoktur.
export const bosIsler = (): IslerCevabi => ({
  satirlar: [], sayilar: Object.fromEntries(IS_TURLERI.map((t) => [t, 0])) as IslerCevabi['sayilar'], okunamayanlar: [],
});
export const IS_KAYNAKLARI = ['siparis', 'sevk', 'emirsiz-donus', 'urun-sevki', 'fasona', 'parca', 'rafa', 'istek', 'toplama', 'teslim', 'sayim', 'sayim-farki', 'defter', 'kapali-eksi', 'pano', 'fazla'] as const;
export type IsKaynagi = (typeof IS_KAYNAKLARI)[number];
// Kaynağın okuma işlemi; null: /stok/isler'in kendi okuma yetkisi yeter (kaynak ucu da OKUMA ister).
export const IS_KAYNAK_OKUMASI: Record<IsKaynagi, readonly string[] | null> = {
  siparis: ['stok.giris', 'plan.planlama-oku'],
  sevk: ['stok.cikis', 'stok.giris'],
  'emirsiz-donus': ['stok.cikis', 'stok.giris'],
  'urun-sevki': null,
  fasona: null,
  parca: null,
  rafa: null,
  istek: null,
  toplama: null,
  teslim: ['stok.istek'],
  sayim: null,
  'sayim-farki': ['stok.sayim-onayla', 'stok.sayim'],
  defter: ['stok.eksi-onayla'],
  'kapali-eksi': null,
  pano: null,
  // Satır sipariş no'sunu ve tedarikçiyi gösterir; onları zaten görene gelir.
  fazla: ['stok.giris', 'plan.planlama-oku', 'satin-alma.oku'],
};
// Kaynak okunamazsa "okunamadı" diye gösterilecek türler.
export const IS_KAYNAK_TURLERI: Record<IsKaynagi, readonly IsTuru[]> = {
  siparis: ['mal_kabul', 'fason'], sevk: ['sevk'], 'emirsiz-donus': ['fason'], 'urun-sevki': ['sevk'], fasona: ['fason'], parca: ['transfer'], rafa: ['mal_kabul'], istek: ['istek'], toplama: ['transfer'], teslim: ['teslim'], sayim: ['sayim'],
  'sayim-farki': ['sayim'], defter: ['uyari'], 'kapali-eksi': ['uyari'], pano: ['fason', 'uyari'], fazla: ['fazla'],
};
export const isKaynagiOkunurMu = (k: IsKaynagi, islemler: readonly string[]): boolean => {
  const gerek = IS_KAYNAK_OKUMASI[k];
  return gerek === null || gerek.some((i) => islemler.includes(i));
};
// Eylemin yazma işlemi (bugünkü uçların yetkisi); null: yalnız açar, yazmaz. Fason dönüşünü dar yetki de kabul eder (4394).
export function isEylemiIslemleri(tur: IsTuru, eylem: IsEylemiAnahtari): readonly string[] | null {
  if (eylem === 'kabul-et') return tur === 'fason' ? ['stok.giris', 'stok.fason-donus'] : ['stok.giris'];
  if (eylem === 'sevk-et' || eylem === 'fason-hurda') return ['stok.cikis'];
  if (eylem === 'transfer-et' || eylem === 'teslim-et' || eylem === 'rafa-yerlestir' || eylem === 'uretime-ver') return ['stok.transfer'];
  if (eylem === 'say') return ['stok.sayim'];
  // 5416: gönderim stok.cikis, yalnız bırakma stok.transfer ile yapılır; pencere kişinin yapabildiğini gösterir.
  if (eylem === 'fasona-gonder' || eylem === 'sevkiyata-birak') return ['stok.transfer', 'stok.cikis'];
  if (eylem === 'malzeme-hazirla' || eylem === 'parca-hazirla' || eylem === 'alana-al' || eylem === 'fason-teslim-al' || eylem === 'ise-gonder') return ['stok.transfer'];
  return null;
}
// 4638 D3 (Risk 2): "Malzeme hazırla" istek açar ve hazırlar; iki yetki birlikte gerekir (uç ikisini ayrı denetler).
const EYLEMIN_EK_ISLEMI: Partial<Record<IsEylemiAnahtari, string>> = { 'malzeme-hazirla': 'stok.istek', 'parca-hazirla': 'stok.istek', 'uretime-ver': 'stok.istek', 'alana-al': 'stok.istek', 'ise-gonder': 'stok.istek' };
export function isEylemiYetkisiVarMi(tur: IsTuru, eylem: IsEylemiAnahtari, islemler: readonly string[]): boolean {
  const g = isEylemiIslemleri(tur, eylem);
  const ek = EYLEMIN_EK_ISLEMI[eylem];
  return (g === null || g.some((i) => islemler.includes(i))) && (ek === undefined || islemler.includes(ek));
}
export function isEylemleriniSuz(s: IsSatiri, islemler: readonly string[]): IsSatiri {
  // 4731: emirsiz dönüş olağan mal kabuldür; dar fason dönüşü yetkisi (4394) yalnız emrin fason işini kabul eder.
  const tur = s.emirsizDonus === true ? 'mal_kabul' : s.tur;
  const eylemler = s.eylemler.filter((e) => isEylemiYetkisiVarMi(tur, e.anahtar, islemler));
  const pasifler = s.pasifEylemler?.filter((e) => isEylemiYetkisiVarMi(tur, e.anahtar, islemler)) ?? [];
  // 4699: bırakma anahtarı yalnız düğmesiyle birlikte gider.
  const { pasifEylemler: _pasif, ...satir } = s;
  return { ...satir, eylemler, ...(pasifler.length === 0 ? {} : { pasifEylemler: pasifler }), ...(s.birak == null || eylemler.some((e) => e.anahtar === 'fasona-gonder' || e.anahtar === 'sevkiyata-birak') ? {} : { birak: null }) };
}

type IsSiparisi = Pick<AcikSiparisSatiri, 'id' | 'siparisNo' | 'tedarikciAdi' | 'kalemAdi' | 'kalanMiktar' | 'birim' | 'beklenenTeslim' | 'isEmriId' | 'emirNo'> & { talepNo?: string; uretimEmriId?: number | null };
// Beklenen teslim günü geçtiyse gecikmiştir; gün tesis gününe göre karşılaştırılır (bugun: YYYY-AA-GG).
export function siparisIsi(a: IsSiparisi, bugun: string, uyari: string | null = null): IsSatiri {
  const fason = a.isEmriId !== null && a.isEmriId !== undefined;
  const gecikti = a.beklenenTeslim !== null && a.beklenenTeslim < bugun;
  return {
    anahtar: `siparis:${a.id}`, tur: fason ? 'fason' : 'mal_kabul', no: a.siparisNo, ozet: fason ? `Fason dönüşü${a.emirNo ? ` · ${a.emirNo}` : ''}` : 'Siparişin malı gelecek',
    malzeme: a.kalemAdi, miktar: a.kalanMiktar, birim: a.birim, nereden: a.tedarikciAdi, nereye: 'Depo',
    // 4638 D4: emir için açılmış siparişte talebi de yazar (emrin tedariki depo işinde izlenir).
    aciklama: `${a.uretimEmriId != null && a.talepNo ? `Talep ${a.talepNo} · ` : ''}${a.beklenenTeslim === null ? 'Teslim tarihi yazılmamış.' : `Beklenen teslim ${a.beklenenTeslim}.`}${uyari === null ? '' : ` ${uyari}.`}`,
    durum: gecikti ? 'Gecikti' : 'Bekliyor', ton: gecikti ? 'hata' : 'bilgi', zaman: null,
    eylemler: [{ anahtar: 'kabul-et', kayitId: a.id }],
    etiket: null,
  };
}
// 4827: siparişten fazla gelen (ya da fason dönüşünde fazlası bildirilen) kalem. Miktar fazlanın kendisidir; istenen ve gelen açıklamada.
export function fazlaIsi(f: { anahtar: string; no: string; malzeme: string | null; firmaAd: string | null; ozet: FazlaOzeti; kisiAd: string | null; zaman: string }): IsSatiri {
  const o = f.ozet;
  const yaz = (x: string): string => x.replace('.', ',');
  const m = fazlaMiktari(o);
  return {
    anahtar: f.anahtar, tur: 'fazla', no: f.no, ozet: o.fazla !== null ? 'Siparişten fazla geldi' : 'Fason dönüşünde fazla bildirildi', malzeme: f.malzeme,
    miktar: m?.miktar ?? null, birim: m?.birim ?? null, nereden: f.firmaAd, nereye: 'Depo',
    aciklama: [
      ...(o.istenen === null || o.gerceklesen === null ? [] : [`İstenen ${yaz(o.istenen)}, gelen ${yaz(o.gerceklesen)} ${o.birim}.`]),
      ...(o.bildirilen > 0 && o.fazla !== null ? [`${String(o.bildirilen)} adet fason dönüşünde fazla bildirildi, stoğa girmedi.`] : []),
      ...(f.kisiAd === null ? [] : [`Son kayıt: ${f.kisiAd}.`]),
    ].join(' '),
    durum: 'Fazla', ton: 'uyari', zaman: f.zaman, eylemler: [{ anahtar: 'incele', kayitId: null }], etiket: null,
  };
}
// 4746: parçanın durduğu yer. Kullanılamayan kalite (karar bekleyen, red) yanında yazar; yoldaki teslime ayrılan kısım "kaynak › hedef"
// diye ayrı yerdir. Aynı yerin adetleri toplanır; hiç yer bulunamazsa yer uydurulmaz. birAdet: bir parçanın stoktaki miktarı (kg, metre).
export interface ParcaYeri { yer: string; kalite: KaliteDurumu; miktar: string; yolda: string; hedef: string | null; birAdet?: number }
export const YERI_BILINMIYOR = 'Yeri bilinmiyor';
const YER_KALITESI: Partial<Record<KaliteDurumu, string>> = { karar_bekliyor: ' (kalite kararı bekliyor)', red: ' (red)' };
export function parcaYerleri(l: readonly ParcaYeri[]): { yer: string; adet: number }[] {
  return konumlariTopla(l.flatMap((p) => {
    const yolda = binde(p.yolda) < binde(p.miktar) ? binde(p.yolda) : binde(p.miktar);
    const ek = YER_KALITESI[p.kalite] ?? '';
    const adet = (m: bigint): number => parcaSayisi(m, p.birAdet ?? 1);
    return [
      { yer: `${p.yer}${ek}`, adet: adet(binde(p.miktar) - yolda) },
      { yer: `${p.yer} › ${p.hedef ?? 'Yolda'}${ek}`, adet: adet(yolda) },
    ];
  }));
}
export const yerMetni = (l: readonly ParcaYeri[]): string =>
  parcaYerleri(l).map((k) => `${k.yer} ${String(k.adet).replace('.', ',')}`).join(' · ') || YERI_BILINMIYOR;
// Fason adımı parçanın hâlini değiştirmiyorsa dönen ile gidecek aynı görünür. Kabuldeki parça ancak başka yerdekiler gidecek adede
// yetmiyorsa gidecektir; depocu dönmüş parçayı yeniden göndermesin.
export function gidecekYerleri<T extends ParcaYeri & { konumTur: string }>(l: readonly T[], gidecek: number): T[] {
  const disarida = l.filter((p) => p.konumTur !== 'kabul');
  const adet = disarida.reduce((t, p) => t + parcaSayisi(binde(p.miktar), p.birAdet ?? 1), 0);
  return adet + 0.001 >= gidecek ? disarida : [...l];
}
// 5416: satırın neyi, kimden beklediği. Çıkmamış gidişin araç beklemesi sevkiyattan gelir (aracBeklemesi).
export const FIRMASIZ_GITMEZ = 'Gönderilemez: firma seçilmedi. Beklenen: satın alma.';
export const SIPARIS_BEKLIYOR = 'Sipariş yok. Beklenen: satın alma.';
export const ONCE_GONDERILIR = 'Önce gönderilir.';
export const ONCEKI_ADIM_BITINCE = 'Önceki operasyon bitmedi. Beklenen: üretim.';
export const kararBekleyenMetni = (adet: number): string | null => (adet > 0 ? `${String(adet).replace('.', ',')} adet kalite kararı bekliyor. Beklenen: kalite.` : null);
export const nedenAlani = (...nedenler: readonly (string | null | undefined)[]): Pick<IsSatiri, 'neden'> => {
  const metin = nedenler.filter(Boolean).join(' ');
  return metin === '' ? {} : { neden: metin };
};
export const kararBekleyenAdet = (l: readonly ParcaYeri[]): number =>
  Math.round(l.reduce((t, p) => t + (p.kalite === 'karar_bekliyor' ? Number(p.miktar) / (p.birAdet ?? 1) : 0), 0) * 1000) / 1000;
export interface UrunSevkiGirdisi {
  kalemId: number; emirNo: string; malzemeAd: string | null; adet: string | null; firmaAd: string | null; siparisNo: string | null;
  birak: string; bekliyor: string | null;
}
// 4746: biten ürün bırakılmadan önce de depo işidir; aynı satırdan gönderilir (5416).
export function urunSevkiIsi(u: UrunSevkiGirdisi, nereden: string, kararBekleyen = 0): IsSatiri {
  return {
    anahtar: `urun-sevki:${String(u.kalemId)}`, tur: 'sevk', no: u.emirNo, ozet: 'Biten ürün gönderilecek',
    malzeme: u.malzemeAd, miktar: u.adet === null ? null : String(Number(u.adet)), birim: 'adet', nereden, nereye: u.firmaAd,
    aciklama: u.siparisNo === null ? 'Siparişe bağlı değil.' : `Sipariş ${u.siparisNo}.`, ...nedenAlani(kararBekleyenMetni(kararBekleyen)),
    durum: 'Gidecek', ton: 'bilgi', zaman: u.bekliyor,
    eylemler: [{ anahtar: 'sevkiyata-birak', kayitId: null }], birak: u.birak, etiket: null,
  };
}
// nereden: çıkacak parçanın gerçek yeri; emre bağlı olmayan çıkışta (sipariş kalemi, elle iş) yer çıkışta seçilir. alanaAl (5031): fason parçası
// çizili sevkiyat alanında değil.
export function sevkIsi(d: DepoSevkSatiri, nereden = 'Depo', kararBekleyen = 0, alanaAl = false): IsSatiri {
  const cikis = d.is === 'cikis';
  return {
    anahtar: `sevk:${d.kalemId}`, tur: 'sevk', no: d.emirNo ?? `Kalem ${d.kalemId}`, ozet: cikis ? 'Depodan çıkacak' : 'Depoya kabul edilecek',
    malzeme: d.malzemeAd, miktar: d.adet, birim: null, nereden: cikis ? nereden : d.firmaAd, nereye: cikis ? d.firmaAd : 'Depo',
    aciklama: cikis ? 'Çıkış bu satırdan yazılır.' : 'Gelen kalem mal kabul belgesiyle kapanır.', ...nedenAlani(d.neden, kararBekleyenMetni(kararBekleyen)),
    durum: d.erken ? 'Erken' : cikis ? 'Gidecek' : 'Bekliyor', ton: d.erken ? 'uyari' : 'bilgi', zaman: d.tetiklendi,
    eylemler: cikis ? [{ anahtar: 'sevk-et', kayitId: d.kalemId }, ...(alanaAl && d.isEmriId !== null ? [{ anahtar: 'alana-al' as const, kayitId: d.isEmriId }] : [])] : [{ anahtar: 'kabul-et', kayitId: d.siparisSatirId }],
    etiket: null, ...(d.adetSabit === true ? { adetSabit: true } : {}), ...(cikis && d.kaynak === 'urun' ? { urunCikisi: true } : {}),
    ...(cikis && d.kaynak === 'siparis' ? { siparisCikisi: { birim: d.birim ?? null } } : {}), ...(d.emirsizGidis === undefined ? {} : { emirsizGidis: true }),
  };
}
// 4731: üretim emri olmayan fason gönderiminin dönüşü. Gidişi çıkmamış gönderimin satırı görünür, eylemi yoktur.
export interface EmirsizDonusGirdisi {
  kalemId: number; siparisNo: string | null; malzemeAd: string | null; birim: string | null; firmaAd: string | null; adet: string; kalan: string; islem: string;
  donusTarihi: string | null; gonderildi: string | null; acildi: string;
}
export function emirsizDonusIsi(d: EmirsizDonusGirdisi): IsSatiri {
  const birim = d.birim ?? 'adet', kapanan = binde(d.adet) - binde(d.kalan), firmada = d.gonderildi !== null;
  const yaz = (m: bigint): string => bindenMetin(m).replace('.', ',');
  return {
    anahtar: `sevk:${String(d.kalemId)}`, tur: 'fason', no: d.siparisNo ?? `Kalem ${String(d.kalemId)}`, ozet: 'Fasondan dönecek', malzeme: d.malzemeAd, miktar: d.kalan, birim,
    nereden: d.firmaAd, nereye: 'Depo',
    aciklama: [d.islem, kapanan > 0n ? `${yaz(binde(d.adet))} ${birim} gitti, ${yaz(kapanan)} kapandı` : null, d.donusTarihi === null ? null : `dönüş ${d.donusTarihi.split('-').reverse().join('.')}`].filter(Boolean).join(' · '),
    durum: firmada ? 'Fasonda' : 'Önce gönderilir', ton: firmada ? 'bilgi' : 'pasif', zaman: d.gonderildi ?? d.acildi, emirsizDonus: true,
    adetler: { hazir: null, giden: firmada ? Number(d.adet) : 0, donen: Number(bindenMetin(kapanan)), hurda: null, firmada: firmada ? Number(d.kalan) : 0 },
    ...(firmada ? {} : { neden: ONCE_GONDERILIR, pasifEylemler: [{ anahtar: 'kabul-et' as const, neden: ONCE_GONDERILIR }] }),
    eylemler: firmada ? [{ anahtar: 'kabul-et', kayitId: null }, { anahtar: 'fason-hurda', kayitId: d.kalemId }] : [], etiket: null,
  };
}
// 4699: fason siparişi (no, firma, adet); fiyat yoktur.
export interface FasonSiparisi { no: string | null; firma: string | null; miktar: string | null; birim: string | null }
export const fasonSiparisMetni = (l: readonly FasonSiparisi[]): string => (l.length === 0 ? FASON_SIPARISI_YOK
  : l.map((s) => [s.no ?? 'Siparişin nosu yok', s.firma, s.miktar === null ? null : `${s.miktar.replace('.', ',')} ${s.birim ?? 'adet'}`].filter(Boolean).join(' · ')).join('; '));
const fasonSiparisNo = (l: readonly FasonSiparisi[]): string | null => {
  const nolar = [...new Set(l.flatMap((s) => (s.no === null ? [] : [s.no])))];
  return nolar.length === 0 ? null : nolar.length === 1 ? nolar[0]! : `${nolar[0]!} +${String(nolar.length - 1)}`;
};
const fasonFirmasi = (firma: string | null, l: readonly FasonSiparisi[]): string | null => firma ?? ([...new Set(l.flatMap((s) => (s.firma === null ? [] : [s.firma])))].join(' / ') || null);
export interface FasonGidisGirdisi {
  isEmriId: number; emirNo: string; malzemeAd: string | null; firmaAd: string | null; siparisler: readonly FasonSiparisi[];
  // null: firması seçilmemiş adım.
  firmaId?: number | null;
  gonderilen: number; gidecek: number; cikacak: number; fasonda: number; asama: 'birakilir' | 'depoda' | 'sevkiyatta' | 'firma-yok' | null; birak: string | null;
}
const FASON_GIDIS_DURUMU = {
  birakilir: { durum: 'Gidecek', ton: 'bilgi' }, sevkiyatta: { durum: 'Üretim bekliyor', ton: 'pasif' }, 'firma-yok': { durum: 'Firma seçilmedi', ton: 'uyari' },
} as const;
// 4699: önceki adımın ürettiği sağlamdan gönderilmeyen kadarı "Fasona gidecek" satırıdır; sipariş yoksa da görünür. Depoda son çıkış
// bekleyen kısım sevk listesinin satırıdır, burada ikinci satır olmaz. Hiç parça gitmemiş ve henüz üretilmemiş adımda satır yalnız
// siparişin dönüş satırıyla birleşmek içindir (fasonBekliyor).
// alanDisinda (5031): gidecek parçadan çizili sevkiyat alanında olmayan var; aynı satırdan alana alınır.
export function fasonaIsi(g: FasonGidisGirdisi, nereden: string | null = 'Depo', alanDisinda = false, kararBekleyen = 0): (IsSatiri & FasonEsi) | null {
  const bekliyor = g.gidecek === 0 && g.gonderilen === 0;
  if (!bekliyor && (g.gidecek === 0 || g.asama === null || g.asama === 'depoda')) return null;
  const d = bekliyor ? { durum: 'Üretim bekliyor', ton: 'pasif' as const } : FASON_GIDIS_DURUMU[g.asama as keyof typeof FASON_GIDIS_DURUMU];
  return {
    anahtar: `fasona:${String(g.isEmriId)}`, tur: 'fason', no: fasonSiparisNo(g.siparisler) ?? g.emirNo, ozet: fasonaOzeti(g.fasonda),
    malzeme: g.malzemeAd, miktar: bekliyor ? null : String(g.gidecek), birim: bekliyor ? null : 'adet', nereden, nereye: fasonFirmasi(g.firmaAd, g.siparisler),
    aciklama: fasonSiparisMetni(g.siparisler), durum: d.durum, ton: d.ton, zaman: null,
    ...nedenAlani(
      bekliyor || g.asama === 'sevkiyatta' ? ONCEKI_ADIM_BITINCE : g.asama === 'firma-yok' ? FIRMASIZ_GITMEZ : g.siparisler.length === 0 ? SIPARIS_BEKLIYOR : null,
      kararBekleyenMetni(kararBekleyen),
    ),
    eylemler: [...(g.birak === null ? [] : [{ anahtar: 'fasona-gonder' as const, kayitId: null }]), ...(alanDisinda && !bekliyor ? [{ anahtar: 'alana-al' as const, kayitId: g.isEmriId }] : [])],
    birak: g.birak, etiket: null, isEmriId: g.isEmriId, fasonGidisi: true, fasonda: g.fasonda, ...(g.firmaId === null || g.asama === 'firma-yok' ? { firmasiz: true } : {}), ...(bekliyor ? { fasonBekliyor: true } : {}),
  };
}
export const FIRMASIZ_DONECEK = 'Firma seçilmedi. Dönüşünü üretim girişi tablosundan yazın ya da operasyonun firmasını seçin.';
// 4746: firmada duran parçanın dönüşü siparişe ya da sevkiyat kalemine bağlı olmasa da depo işidir; "Kabul et" mal kabulü o fason işiyle açar.
// Firması seçilmeden giden parçanın dönüşü mal kabulden alınmaz (5382): düğme yerine çaresi yazar.
export function fasondanDonecekIsi(g: Pick<FasonGidisGirdisi, 'isEmriId' | 'emirNo' | 'malzemeAd' | 'firmaAd' | 'firmaId' | 'siparisler' | 'fasonda'>): (IsSatiri & FasonEsi) | null {
  if (g.fasonda <= 0) return null;
  return {
    anahtar: `fasonda:${String(g.isEmriId)}`, tur: 'fason', no: fasonSiparisNo(g.siparisler) ?? g.emirNo, ozet: 'Fasondan dönecek',
    malzeme: g.malzemeAd, miktar: String(g.fasonda), birim: 'adet', nereden: fasonFirmasi(g.firmaAd, g.siparisler), nereye: 'Depo',
    aciklama: fasonSiparisMetni(g.siparisler), ...nedenAlani(g.firmaId === null ? FIRMASIZ_DONECEK : null), durum: 'Fasonda', ton: 'bilgi', zaman: null,
    eylemler: g.firmaId === null ? [] : [{ anahtar: 'kabul-et', kayitId: null }], etiket: null,
    isEmriId: g.isEmriId, fasonDonecek: true, ...(g.firmaId === null ? { firmasiz: true } : {}),
  };
}
const fasonaOzeti = (fasonda: number | undefined): string => (fasonda === undefined || fasonda === 0 ? 'Fasona gidecek' : `Fasona gidecek, ${String(fasonda)} adet fasonda`);
// 4699: depoda son çıkış bekleyen fason gidişi de siparişini ve firmasını taşır; adımın öteki gidişiyle aynı bilgi.
export const fasonSevkIsi = (s: IsSatiri, g: Pick<FasonGidisGirdisi, 'firmaAd' | 'siparisler' | 'fasonda'>): IsSatiri & FasonEsi => ({
  ...s, tur: 'fason', no: fasonSiparisNo(g.siparisler) ?? s.no, ozet: fasonaOzeti(g.fasonda), miktar: s.miktar === null ? null : String(Number(s.miktar)), birim: 'adet',
  nereye: s.nereye ?? fasonFirmasi(g.firmaAd, g.siparisler),
  durum: s.durum === 'Erken' ? s.durum : 'Gidecek', aciklama: fasonSiparisMetni(g.siparisler), fasonda: g.fasonda,
  ...nedenAlani(s.neden, g.siparisler.length === 0 ? SIPARIS_BEKLIYOR : null),
});
// 5588: alım kalemi, beklediği bütün sipariş satırları listedeyken ikinci satır olmaz; biri bile listede yoksa (okunamadı, yetki yok) kalır.
export function siparisiGorunenAlimsiz<T extends { anahtar: string; siparisSatirlari?: readonly number[] }>(satirlar: readonly T[]): T[] {
  const anahtarlar = new Set(satirlar.map((s) => s.anahtar));
  return satirlar.filter((s) => (s.siparisSatirlari ?? []).length === 0 || !s.siparisSatirlari!.every((id) => anahtarlar.has(`siparis:${String(id)}`)));
}
// 4638: fason işin gidişi ve dönüşü (fason sipariş satırı) aynı iş emrindeyse tek satırdır. Yalnız görünüm: satırın eylemi gidişin var
// olan eylemidir; gidiş yapılınca dönüş bugünkü satırıyla kalır. İş emri boş ya da eşi olmayan satır değişmez. Satırın emri ve projesi
// gidişinkidir (ikisi aynı iş emrinin emri). 4699: firmada parça varken aynı satırdan dönüş de kabul edilir; hiç parça gitmemişken
// kabul düğmesi yoktur (fasonda bilinmiyorsa dönüş satırı olduğu gibi kalır).
// 5695: firmasiz, adımın firması seçilmemiş; kabul, birleşmede düşen dönüş düğmesi (firmada parça, bölünen işin partisinde olabilir).
// 4746: fasonDonecek, firmadaki parçanın kendi satırıdır; dönüşü siparişte ya da sevkiyatta satır olarak duruyorsa ikinci satır olmaz.
export interface FasonEsi { isEmriId?: number | null; fasonGidisi?: boolean; fasonda?: number; fasonBekliyor?: boolean; fasonDonecek?: boolean; firmasiz?: boolean; kabul?: IsSatiri['eylemler'][number]; malzemeId?: number | null; gelis?: readonly IsGelisIzi[] }
export function fasonSatirlariniBirlestir<T extends IsSatiri & FasonEsi>(tumu: readonly T[]): T[] {
  // 4699: erken bırakılmış gidiş hiç üretilmemişken de son çıkış listesindedir; adımın "bekliyor" satırı onun yanında ikinci satır olmaz.
  const gidisli = new Set(tumu.flatMap((s) => (s.fasonGidisi === true && s.fasonBekliyor !== true && s.isEmriId != null ? [s.isEmriId] : [])));
  const donuslu = new Set(tumu.flatMap((s) => (s.fasonDonecek !== true && s.isEmriId != null && (s.anahtar.startsWith('siparis:') || s.anahtar.startsWith('sevk:')) && s.fasonGidisi !== true ? [s.isEmriId] : [])));
  const satirlar = tumu.filter((s) => s.isEmriId == null || ((s.fasonBekliyor !== true || !gidisli.has(s.isEmriId)) && (s.fasonDonecek !== true || !donuslu.has(s.isEmriId))));
  // Risk (D1 bakışı): parçalı gidiş ya da bölünmüş dönüşte (iş emrinde birden çok gidiş ya da dönüş) satırlar olduğu gibi kalır;
  // birleşme yalnız tam bir gidiş ve tam bir dönüş olduğunda, ki hiçbir kalemin eylemi kaybolmasın.
  const donusler = new Map<number, T[]>();
  const gidisler = new Map<number, T[]>();
  const ekle = (m: Map<number, T[]>, id: number, s: T): void => { m.set(id, [...m.get(id) ?? [], s]); };
  const donusMu = (s: T): boolean => s.tur === 'fason' && s.anahtar.startsWith('siparis:');
  for (const s of satirlar) {
    if (s.isEmriId == null) continue;
    if (donusMu(s)) ekle(donusler, s.isEmriId, s);
    else if (s.fasonGidisi === true) ekle(gidisler, s.isEmriId, s);
  }
  const tekEs = (id: number | null | undefined): boolean => id != null && donusler.get(id)?.length === 1 && gidisler.get(id)?.length === 1;
  const kabulu = (s: T): Pick<FasonEsi, 'kabul'> => { const e = s.eylemler.find((x) => x.anahtar === 'kabul-et'); return e === undefined ? {} : { kabul: e }; };
  const l: T[] = [];
  for (const s of satirlar) {
    if (!tekEs(s.isEmriId)) {
      if (s.fasonBekliyor === true) continue;
      const gitmedi = donusMu(s) && s.isEmriId != null && gidisler.get(s.isEmriId)?.some((g) => g.fasonda === 0) === true;
      l.push(gitmedi ? { ...s, durum: 'Önce gönderilir', ton: 'pasif', neden: ONCE_GONDERILIR, eylemler: s.eylemler.filter((e) => e.anahtar !== 'kabul-et'), ...kabulu(s) } : s);
      continue;
    }
    if (s.fasonGidisi !== true) continue;
    const d = donusler.get(s.isEmriId!)![0]!;
    const fasonda = s.fasonda ?? 0;
    const donus = `${d.aciklama.charAt(0).toLocaleLowerCase('tr')}${d.aciklama.slice(1)}`;
    l.push({
      ...s, anahtar: `fason:${String(s.isEmriId)}`, tur: 'fason', no: d.no, ozet: fasonda > 0 ? fasonaOzeti(fasonda) : 'Fasona gidecek, dönüşü bu satırdan', malzeme: s.malzeme ?? d.malzeme,
      // 4661 D3: gidişte parçanın adı yoksa satır hizmetin adını taşır, işlenen malzeme altında kalır.
      malzemeId: s.malzemeId ?? d.malzemeId ?? null, gelis: [...s.gelis ?? [], ...d.gelis ?? []], islenen: (s.malzeme === null ? d.islenen : s.islenen) ?? null,
      nereye: d.nereden ?? s.nereye, aciklama: `${fasonda > 0 ? `${String(fasonda)} adet fasonda` : 'Önce gönderilir'}; dönüş ${donus}`,
      durum: s.tur === 'fason' ? s.durum : 'Gidecek', ton: s.ton,
      eylemler: fasonda > 0 ? [...s.eylemler, ...d.eylemler] : s.eylemler, ...kabulu(d),
    });
  }
  return l;
}
// 5415: adımın teslim alınmamış bırakmaları. Alınabilir: haritada çizili sevkiyat alanı var.
// Birleştirmede parca dalı ayırır; bir adet her daldan bir parçadır, adet en çok bırakılan dalınkidir.
export interface AdimBirakmalari {
  birakmalar: readonly { parca: string; konumId: number; yer: string; hedefYeri: string | null; adet: number; ilkAdet: number; alinan: number; eksikNedeni: string | null; kisiAd: string | null; zaman: string }[];
  bosta: readonly { parca: string; adet: number }[]; alinabilir: boolean; firmaVar: boolean;
}
const dalinEnCogu = (l: readonly { parca: string; adet: number }[]): number => Math.max(0, ...[...new Set(l.map((x) => x.parca))].map((p) => l.reduce((t, x) => t + (x.parca === p ? x.adet : 0), 0)));
export const TESLIM_ALINAMAZ = 'Teslim alınamaz: sevkiyat alanı çizili değil, firma seçilmedi';
// Bırakılan parça adımın kendi satırındadır: ikinci satır aynı adedi iki kez saydırırdı. Bırakılmamış parça da aynı satırda okunur.
export function birakilaniYaz(s: IsSatiri, b: AdimBirakmalari, isEmriId: number): IsSatiri {
  const son = b.birakmalar.at(-1);
  if (son === undefined) return s;
  const adet = dalinEnCogu(b.birakmalar), bosta = dalinEnCogu(b.bosta);
  const yeri = (x: AdimBirakmalari['birakmalar'][number]): string => (x.hedefYeri === null ? `Çıkış alanı: ${x.yer}` : `Sevkiyat alanı: ${x.hedefYeri}`);
  const yerler = [...new Set(b.birakmalar.map(yeri))].map((y) => `${y} (${String(dalinEnCogu(b.birakmalar.filter((x) => yeri(x) === y)))})`);
  const alinamaz = !b.alinabilir && !b.firmaVar;
  return {
    ...s, nereden: [...yerler, ...(bosta > 0 ? [`Bırakılmadı (${String(bosta)})`] : [])].join(' · '),
    durum: alinamaz ? 'Teslim alınamaz' : 'Teslim alınacak', ton: 'uyari', zaman: son.zaman, kimden: son.kisiAd,
    eylemler: [...(b.alinabilir ? [{ anahtar: 'fason-teslim-al' as const, kayitId: isEmriId }] : []), ...s.eylemler.filter((e) => e.anahtar !== 'alana-al' || bosta > 0)],
    birakilan: {
      adet, bilgi: [...(alinamaz ? [TESLIM_ALINAMAZ] : []), ...b.birakmalar.filter((x) => x.alinan > 0 || x.eksikNedeni !== null).map((x) => `${String(x.alinan)}/${String(x.ilkAdet)} alındı${x.eksikNedeni === null ? '' : `: ${x.eksikNedeni}`}`)].join(' · ') || null,
      yerler: [...new Set(b.birakmalar.map((x) => x.konumId))].map((konumId) => ({ konumId, adet: dalinEnCogu(b.birakmalar.filter((x) => x.konumId === konumId)) })),
    },
  };
}
// Depo işi olan istek: açık ya da stok yok ve yolda teslimi yok; iş kutusunun "teslim bekleyen istek" sayısıyla aynı koşul.
export const istekDepoIsiMi = (i: Pick<MalzemeIstegi, 'durum' | 'yoldaTeslim' | 'yoldaKismi'>): boolean =>
  (i.durum === 'acik' || i.durum === 'stok_yok') && ((i.yoldaTeslim ?? null) === null || (i.yoldaKismi ?? null) !== null);
export function istekIsi(i: MalzemeIstegi): IsSatiri {
  const kismi = i.yoldaKismi ?? null;
  const metin = i.aciklama ?? (i.durum === 'stok_yok' ? 'Açılışta stok istenenden azdı.' : 'Hazırlanıp teslim edilecek.');
  return {
    anahtar: `istek:${i.id}`, tur: 'istek', no: i.no, ozet: i.istasyonAd ? `${i.istasyonAd} istiyor` : 'Malzeme istendi',
    malzeme: i.malzemeAd, miktar: kismi?.kalan ?? i.miktar, birim: null, nereden: 'Depo', nereye: i.istasyonAd,
    aciklama: kismi === null ? metin : `${kismiMetni({ yolda: sadeMiktar(kismi.yolda), kalan: sadeMiktar(kismi.kalan) })}. ${metin}`,
    durum: kismi !== null ? 'Kısmen yolda' : i.durum === 'stok_yok' ? 'Stok yok' : 'Açık', ton: i.durum === 'stok_yok' ? 'uyari' : 'bilgi', zaman: i.acilis,
    eylemler: [{ anahtar: 'teslim-et', kayitId: i.id }],
    etiket: null,
  };
}
export function toplamaIsi(t: ToplamaOzeti): IsSatiri {
  return {
    anahtar: `toplama:${t.id}`, tur: 'transfer', no: t.no, ozet: t.ad,
    malzeme: t.malzemeAd === null ? null : t.malzemeSayisi > 1 ? `${t.malzemeAd} +${t.malzemeSayisi - 1} malzeme` : t.malzemeAd,
    miktar: t.istenen, birim: t.birim, nereden: 'Depo', nereye: null,
    aciklama: `${t.toplanan}/${t.adimSayisi} adım toplandı${t.eksikVar ? '; eksik var' : ''}.`, durum: 'Topluyor', ton: t.eksikVar ? 'uyari' : 'bilgi', zaman: t.acilis,
    eylemler: [{ anahtar: 'incele', kayitId: t.id }],
    etiket: null,
  };
}
export function teslimIsi(t: Teslim): IsSatiri {
  return {
    anahtar: `teslim:${t.id}`, tur: 'teslim', no: t.no, ozet: t.gonderenAd ? `${t.gonderenAd} gönderdi` : 'Teslim geldi',
    malzeme: t.malzemeAd, miktar: t.miktar, birim: null, nereden: t.kaynak.ad ?? t.kaynak.kod, nereye: t.hedef.ad ?? t.hedef.kod,
    aciklama: t.aciklama ?? 'Teslim alınınca stok hedefe geçer.', durum: 'Yolda', ton: 'bilgi', zaman: t.gonderim,
    eylemler: [{ anahtar: 'incele', kayitId: t.id }],
    etiket: null,
  };
}
export function sayimIsi(g: { konumId: number; kod: string; sonSayim: string | null }, gun: number): IsSatiri {
  return {
    anahtar: `sayim:${g.konumId}`, tur: 'sayim', no: g.kod, ozet: 'Sayım zamanı geldi', malzeme: null, miktar: null, birim: null, nereden: g.kod, nereye: null,
    aciklama: `Bu yerdeki malı sayın: ${g.sonSayim === null ? 'hiç sayılmadı' : `son sayım ${tarihMetni(tesisGunu(Date.parse(g.sonSayim)))}, ${gun} günden eski`}.`, durum: 'Bekliyor', ton: g.sonSayim === null ? 'uyari' : 'bilgi',
    zaman: g.sonSayim, eylemler: [{ anahtar: 'say', kayitId: g.konumId }],
    etiket: null,
  };
}
export function sayimFarkiIsi(f: SayimFarkiSatiri): IsSatiri {
  return {
    anahtar: `sayim-farki:${f.id}`, tur: 'sayim', no: f.konumKod, ozet: 'Sayım farkı onay bekliyor', malzeme: f.malzemeAd, miktar: f.fark, birim: null,
    nereden: f.konumKod, nereye: null, aciklama: `Sistem ${sadeMiktar(f.sistemMiktar)}, sayılan ${sadeMiktar(f.sayilanMiktar)}${f.sayanAd ? `; ${f.sayanAd} saydı` : ''}.`,
    durum: 'Onay bekliyor', ton: 'uyari', zaman: f.sayimZamani, eylemler: [{ anahtar: 'incele', kayitId: f.id }],
    etiket: f.partiId === null || f.partiEtiketi === null ? null : { partiId: f.partiId, no: f.partiEtiketi.split(' · ')[0] ?? f.partiEtiketi },
  };
}
export function defterIsi(f: DefterFarki, zaman: string): IsSatiri {
  return {
    anahtar: `defter:${f.malzemeId}:${f.konumId}:${f.partiId ?? 0}:${f.statuId ?? 0}:${f.kaliteDurumu}`, tur: 'uyari', no: f.konumKod ?? '-', ozet: 'Defter farkı',
    malzeme: f.malzemeAd, miktar: null, birim: null, nereden: f.konumKod, nereye: null, aciklama: `Bakiye ${sadeMiktar(f.bakiye)}, hareket defteri ${sadeMiktar(f.defter)}.`,
    durum: 'Fark var', ton: 'hata', zaman, eylemler: [{ anahtar: 'incele', kayitId: f.malzemeId }],
    etiket: f.partiId === null || f.lotNo === null ? null : { partiId: f.partiId, no: f.lotNo },
  };
}
// 4592 (kart a, madde 5): kabul alanındaki kullanılabilir lot (serbest ya da şartlı) lot başına "Rafa yerleştir" işidir. GKK bekleyen,
// kalite kararı bekleyen ve red lot satır olmaz (önce kalite). Kısmi kabulde yalnız serbest ya da şartlı bakiye satırı gelir. Nereye
// göz önerisidir (DEP-34); öneri yoksa boş kalır, göz uydurulmaz.
export interface KabuldekiLot {
  bakiyeId: number; partiId: number | null; lotNo: string | null; malzemeAd: string | null; birim: string | null; miktar: string; konumKod: string;
  kaliteDurumu: KaliteDurumu; konumaGelis: string | null; belgeNo: string | null;
  // 4656: depo zeminine ya da depo istasyonuna teslimle gelen lotun teslim no'su; kabul alanındaki lotta null.
  teslimNo?: string | null;
  // 4685: bakiye tipi "depo" olan istasyonun konumunda duruyor.
  depoIstasyonunda?: boolean;
  // 5440: mal kabulden değil bir istasyondan geldi. birakildi: gönderen kendi bıraktı, depo teslim almadı; parça istasyonun yanından alınır.
  gelis?: { istasyonAd: string; birakildi: boolean } | null;
  // 4682: rafa konmadan üretime de verilebilir (uretimeVerilirMi).
  uretimeVerilir?: boolean;
}
export interface RafaGkkOzeti { gkkNo: string | null; kabulMiktar: string | null; hataliMiktar: string | null; karar: 'kabul' | 'sartli_kabul' | 'red' | null }
export const RAFA_ISI_OZETI = 'Rafa yerleştir';
// 4682 b: mal kabulde seçilen hedef raf önerinin önüne geçer; depocu pencerede değiştirebilir.
export function rafaYerlestirIsi(l: KabuldekiLot, gkk: RafaGkkOzeti | null, oneriKod: string | null, hedefKod: string | null = null): IsSatiri {
  const sartli = l.kaliteDurumu === 'sartli';
  const hatali = gkk?.hataliMiktar !== null && gkk?.hataliMiktar !== undefined && binde(gkk.hataliMiktar) > 0n ? `, ${sadeMiktar(gkk.hataliMiktar)} hatalı` : '';
  const kontrol = l.teslimNo != null ? `${l.teslimNo} ile depoya teslim edildi.` : l.depoIstasyonunda === true ? 'Depo istasyonunda duruyor.' : gkk === null ? (l.gelis ? `${l.gelis.istasyonAd} istasyonundan geldi.` : 'GKK kaydı yok.')
    : `${gkk.gkkNo ?? 'GKK'}: ${gkk.kabulMiktar === null ? 'kabul' : `${sadeMiktar(gkk.kabulMiktar)} kabul`}${hatali}${gkk.karar === 'sartli_kabul' ? ' (şartlı kabul)' : ''}.`;
  return {
    anahtar: `rafa:${l.bakiyeId}`, tur: 'mal_kabul', no: l.lotNo ?? l.belgeNo ?? `Bakiye ${l.bakiyeId}`, ozet: RAFA_ISI_OZETI,
    malzeme: l.malzemeAd, miktar: l.miktar, birim: l.birim, nereden: gkk === null && l.gelis?.birakildi === true ? l.gelis.istasyonAd : l.konumKod, nereye: hedefKod ?? oneriKod,
    aciklama: `${kontrol}${sartli ? ' Şartlı lot rafta da şartlı kalır.' : ''}${hedefKod !== null ? ' Hedef raf mal kabulde seçildi.' : oneriKod === null ? ' Göz önerisi yok; gözü seçin.' : ''}`,
    durum: sartli ? 'Şartlı' : 'Rafa yerleşecek', ton: sartli ? 'uyari' : 'bilgi', zaman: l.konumaGelis,
    eylemler: [{ anahtar: 'rafa-yerlestir', kayitId: l.bakiyeId }, ...(l.uretimeVerilir === true ? [{ anahtar: 'uretime-ver' as const, kayitId: l.bakiyeId }] : [])],
    // 4600: kabuldeki lotun etiketi (kabulde basılmamışsa ya da yıprandıysa buradan yeniden basılır).
    etiket: l.partiId === null || l.lotNo === null ? null : { partiId: l.partiId, no: l.lotNo },
  };
}
// Rafa yerleştirmenin hedefi depoda kalıcı yerdir; kabul, fason, istasyon, yolda, karantina, hurda ve sevkiyat hedef olmaz.
export const RAFA_HEDEF_TURLERI = ['raf_gozu', 'depo_zemini', 'palet', 'oda', 'cam_oda', 'bolge'] as const satisfies readonly KonumTuru[];
export const rafaHedefOlurMu = (tur: KonumTuru): boolean => (RAFA_HEDEF_TURLERI as readonly KonumTuru[]).includes(tur);
export const HEDEF_RAF_YALNIZ_GKK = 'Hedef raf yalnız giriş kalite kontrolüne giden kalemde seçilir; bu kalemde yeri Konum alanından seçin.';
export const RAFA_KABULDE_DEGIL = 'Bu lot artık kabul alanında, depo zemininde ya da depo istasyonunda değil; listeyi yenileyin.';
export const RAFA_KALITE_BEKLIYOR = 'Lot kalite kararı bekliyor (GKK ya da karar); karardan sonra rafa yerleşir.';
export const RAFA_RED = 'Reddedilen lot rafa yerleşmez; iade ya da karantina akışından çıkar.';
export const RAFA_HEDEF_GECERSIZ = 'Hedef depoda kalıcı bir yer olmalı (raf gözü, depo zemini, palet, oda ya da bölge).';
// 4685: deponun kendi istasyonu (tipi "depo") da kaynaktır; üretim istasyonundaki parça rafa buradan yerleşmez, önce depoya teslim edilir.
export function rafaKaynakEngeli(konumTur: KonumTuru, kalite: KaliteDurumu, depoIstasyonu: boolean): string | null {
  // 4656: depo zeminine teslimle gelen malzeme de rafa buradan yerleşir.
  if (konumTur !== 'kabul' && konumTur !== 'depo_zemini' && !(konumTur === 'istasyon' && depoIstasyonu)) return RAFA_KABULDE_DEGIL;
  if (kalite === 'red') return RAFA_RED;
  if (kalite === 'karar_bekliyor') return RAFA_KALITE_BEKLIYOR;
  return null;
}
// 4682 (kullanıcı 22.12): GKK'dan geçen lot rafa konmadan üretime de verilebilir. Teslim penceresi yalnız serbest ve statüsüz stoğu
// verir; bu yüzden şartlı ve statülü lotta yol kapalıdır.
export const uretimeVerilirMi = (konumTur: KonumTuru, kalite: KaliteDurumu, statuId: number | null): boolean => konumTur === 'kabul' && kalite === 'serbest' && statuId === null;
export const URETIME_VERILMEZ = 'Bu lot doğrudan üretime verilemez: kabul alanında, serbest ve statüsüz olmalı. Listeyi yenileyin.';
export interface UretimeVerAdayi {
  emirId: number; oncelik: number; teslim: string | null; istasyonAd: string | null;
  eksik: bigint; ayrilan: bigint;
  // Emrin serbest stoktan kullanabileceği (başka açık emirlere ayrılan düşülmüş), açık isteğinin miktarı ve isteğin yoldaki teslimi.
  hak: bigint; istenen: bigint | null; yoldaTeslimNo: string | null;
}
// Bu lottan verilebilecek ve seçilemiyorsa nedeni. Sıra: verilebilenler önce; aralarında malzemesi ayrılmış emir, sonra öncelik (1 acil),
// termin (boş en sonda), açılış; bekleyen emirlerin rezerve sırasıyla aynı.
export function uretimeVerSirala<T extends UretimeVerAdayi>(adaylar: readonly T[], lotMiktari: bigint): (T & { verilebilecek: bigint; engel: string | null })[] {
  return adaylar.map((a) => {
    const ust = [lotMiktari, a.hak, a.istenen ?? a.eksik, a.eksik].reduce((x, y) => (y < x ? y : x));
    const verilebilecek = ust > 0n ? ust : 0n;
    const engel = a.istasyonAd === null ? 'Adımın istasyonu yok ya da adım fasonda; buradan verilmez.'
      : a.yoldaTeslimNo !== null ? `${a.yoldaTeslimNo} yolda; istasyon alınca kalanı verilir.`
        : verilebilecek === 0n ? 'Stok başka emirlere ayrılmış.' : null;
    return { ...a, verilebilecek, engel };
  }).sort((a, b) => Number(a.engel !== null) - Number(b.engel !== null) || Number(b.ayrilan > 0n) - Number(a.ayrilan > 0n) || a.oncelik - b.oncelik
    || (a.teslim ?? '9999-12-31').localeCompare(b.teslim ?? '9999-12-31') || a.emirId - b.emirId);
}
// Kullanılabilir miktar bakiye eksi yoldaki teslime ayrılandır; fazlası istenirse eksiye düşmez, reddedilir (iki depocu aynı satırda).
export function rafaMiktarEngeli(kullanilabilir: bigint, miktar: bigint): string | null {
  if (miktar <= 0n) return 'Miktar sıfırdan büyük olmalı.';
  if (kullanilabilir <= 0n) return RAFA_KABULDE_DEGIL;
  return miktar > kullanilabilir ? `Bu yerde bu lottan ${bindenMetin(kullanilabilir)} var; fazlası yerleştirilmez.` : null;
}
// 4685 (Risk K1): taşınan miktar kaynaktaki emirlerin netine bölünür (netler en eskiden); pay kalanı aşmaz, eksi net sıfırdır, artan
// emirsizdir. Hareket emri taşımazsa parça rafta sahipsiz kalır ve emrin istasyondaki neti hiç kapanmaz.
export function emirlereBol(miktar: bigint, netler: readonly { uretimEmriId: number; net: bigint }[]): { uretimEmriId: number | null; miktar: bigint }[] {
  const paylar: { uretimEmriId: number | null; miktar: bigint }[] = [];
  let kalan = miktar;
  for (const n of netler) {
    const pay = n.net < kalan ? n.net : kalan;
    if (pay <= 0n) continue;
    paylar.push({ uretimEmriId: n.uretimEmriId, miktar: pay });
    kalan -= pay;
  }
  return kalan > 0n ? [...paylar, { uretimEmriId: null, miktar: kalan }] : paylar;
}
// 4685: Nereden listesinde adım statüsündeki parçanın depodaki yeri görünür ama seçilmez: malzeme isteği statü taşımaz, depo ham malzeme gönderir.
export const DEPODAKI_ADIM_PARCASI = 'Depoda; depocu teslimle gönderir';
// 4746: depoda duran, sıradaki adımını bekleyen emir parçası (fasondan dönen, rafa konan). Depodaki yerler rafın yerleri, kabul alanı,
// karantina ve serbest ara alandır; deponun kendi istasyonu ayrıca verilir.
const PARCANIN_DEPO_YERLERI: readonly KonumTuru[] = [...RAFA_HEDEF_TURLERI, 'kabul', 'karantina', 'ara_alan'];
export const parcaDepodaMi = (konumTur: KonumTuru, depoIstasyonunda: boolean): boolean => PARCANIN_DEPO_YERLERI.includes(konumTur) || (konumTur === 'istasyon' && depoIstasyonunda);
export interface ParcaAdimi {
  isEmriId: number; opNo: number; ad: string; istasyonId: number | null; acik: boolean;
  // Adımın önceki adımdan aldığı parçalar ve bir adet için stoktaki miktarı (birParca).
  girdiler: readonly { malzemeId: number; statuId: number | null; birAdet: number }[];
  // Fason adımda: gidecek ve gidişi yazılıp depodan çıkmamış adet; istasyon adımında null.
  fasonaAyrilan: number | null;
}
export interface DepodakiParca { malzemeId: number; statuId: number | null; kalite: KaliteDurumu; konumTur: KonumTuru; istasyonId: number | null; miktar: bigint; yolda: bigint }
// Emrin depodaki parçalarının sıradaki istasyon adımı ve gönderilebilecek payı. Fasona gidecek parça burada iş olmaz ("Fasona gönder"
// satırıdır). Fason parçanın statüsünü değiştirmediyse dönen ile gidecek aynı görünür: gidecek kadarı ayrılır, artan sıradaki adımındır;
// kabul alanındaki parça dönen sayılır, ayrılan önce öteki yerlerden düşer. Zaten adımın istasyonunda duran parça iş değildir.
export function parcaHedefleri<P extends DepodakiParca, A extends ParcaAdimi>(parcalar: readonly P[], adimlar: readonly A[]): { parca: P; adim: A; birAdet: number; pay: bigint }[] {
  const anahtar = (x: { malzemeId: number; statuId: number | null }): string => `${String(x.malzemeId)}:${String(x.statuId)}`;
  const gruplar = new Map<string, P[]>();
  for (const p of parcalar) {
    if (p.kalite !== 'serbest' && p.kalite !== 'sartli') continue;
    gruplar.set(anahtar(p), [...(gruplar.get(anahtar(p)) ?? []), p]);
  }
  const sonuc: { parca: P; adim: A; birAdet: number; pay: bigint }[] = [];
  for (const [k, l] of gruplar) {
    let ayrilan = 0n;
    let hedef: { adim: A; birAdet: number } | null = null;
    // İstasyonu olmayan adım (fason dönüşünün giriş kalite kontrolü) yalnız ardından aynı parçayı alan istasyon adımı yoksa hedeftir.
    for (const adim of adimlar) {
      const girdi = adim.acik ? adim.girdiler.find((g) => anahtar(g) === k) : undefined;
      if (girdi === undefined) continue;
      if (adim.fasonaAyrilan === null) {
        if (hedef === null || adim.istasyonId !== null) hedef = { adim, birAdet: girdi.birAdet };
        if (adim.istasyonId !== null) break;
        continue;
      }
      hedef = null;
      ayrilan += parcaMiktari(BigInt(Math.max(0, adim.fasonaAyrilan)) * 1000n, girdi.birAdet);
    }
    if (hedef === null) continue;
    for (const parca of [...l].sort((a, b) => Number(a.konumTur === 'kabul') - Number(b.konumTur === 'kabul'))) {
      const serbest = parca.miktar - parca.yolda;
      if (serbest <= 0n) continue;
      const dusen = serbest < ayrilan ? serbest : ayrilan;
      ayrilan -= dusen;
      if (serbest > dusen && !(parca.istasyonId !== null && parca.istasyonId === hedef.adim.istasyonId)) sonuc.push({ parca, ...hedef, pay: serbest - dusen });
    }
  }
  return sonuc;
}
// Kalite kararını bekleyen parçanın karardan sonraki adımı (yalnız gösterim); son adımdan çıkan parçada null.
export function karardanSonrakiAdim<A extends ParcaAdimi>(parca: { malzemeId: number; statuId: number | null }, adimlar: readonly A[]): A | null {
  const uyan = adimlar.filter((a) => a.acik && a.fasonaAyrilan === null && a.girdiler.some((g) => g.malzemeId === parca.malzemeId && g.statuId === parca.statuId));
  return uyan.find((a) => a.istasyonId !== null) ?? uyan[0] ?? null;
}
export interface ParcaIsiGirdisi {
  emirId: number; emirNo: string; bakiyeId: number; malzemeAd: string | null; adet: string; yolda: string | null; yer: string; partiId: number | null; lotNo: string | null;
  kalite: KaliteDurumu; konumaGelis: string | null; opNo: number | null; adimAd: string | null; istasyonAd: string | null;
  // Parça bu yerden rafa da kalkabilir (rafaKaynakEngeli yok): satırda ikinci düğme olur, ayrı "Rafa yerleştir" satırı açılmaz.
  rafaKalkar: boolean;
}
export const PARCA_ISTASYONU_YOK = 'Adımın istasyonu seçilmemiş; planlama istasyonu seçince gönderilir.';
export function parcaIsi(p: ParcaIsiGirdisi): IsSatiri {
  const kararda = p.kalite === 'karar_bekliyor';
  const adim = p.opNo === null ? null : `OP ${String(p.opNo)}${p.adimAd === null ? '' : ` ${p.adimAd}`}`;
  const gider = !kararda && p.istasyonAd !== null;
  return {
    anahtar: `parca:${String(p.bakiyeId)}:${String(p.emirId)}`, tur: 'transfer', no: p.emirNo,
    ozet: kararda ? 'Parça kalite kararı bekliyor' : 'Parça sıradaki adıma verilecek', malzeme: p.malzemeAd, miktar: p.adet, birim: 'adet', nereden: p.yer, nereye: p.istasyonAd,
    aciklama: [
      adim === null ? 'Rotanın son adımı bitti.' : `Sıradaki adım ${adim}.`,
      ...(kararda ? ['Karardan sonra hazırlanır.'] : p.istasyonAd === null ? [PARCA_ISTASYONU_YOK] : []),
      ...(p.yolda === null ? [] : [`${p.yolda.replace('.', ',')} adet yolda.`]),
      ...(p.kalite === 'sartli' ? ['Şartlı parça, istasyonda da şartlı kalır.'] : []),
    ].join(' '),
    durum: kararda ? 'Kararda' : gider ? 'Hazırlanacak' : 'İstasyon bekliyor', ton: gider ? 'bilgi' : 'pasif', zaman: p.konumaGelis,
    eylemler: kararda ? [] : [
      ...(gider ? [{ anahtar: 'parca-hazirla' as const, kayitId: p.bakiyeId }] : []), ...(p.rafaKalkar ? [{ anahtar: 'rafa-yerlestir' as const, kayitId: p.bakiyeId }] : []),
    ],
    etiket: p.partiId === null || p.lotNo === null ? null : { partiId: p.partiId, no: p.lotNo }, lotKalite: p.kalite,
  };
}
export const PARCA_ARTIK_YOK = 'Bu parça artık bu yerde bu emrin sıradaki adımını beklemiyor; listeyi yenileyin.';
export function parcaHazirlaEngeli(aday: { istasyonId: number | null; adet: bigint } | undefined, istenen: bigint): string | null {
  if (aday === undefined) return PARCA_ARTIK_YOK;
  if (aday.istasyonId === null) return PARCA_ISTASYONU_YOK;
  return istenen > aday.adet ? `Emrin burada gönderilebilecek ${bindenMetin(aday.adet)} adedi var; fazlası gönderilmez.` : null;
}
// Adedin (binde) stoktaki miktarı, yukarı yuvarlanır; çıkarılan pay kayan noktalı çarpmanın artığıdır.
const parcaMiktari = (adet: bigint, birAdet: number): bigint => BigInt(Math.ceil(Number(adet) * birAdet - 0.001));
// Emrin payı kaç parça: stoktaki miktar yukarı yuvarlandığı için (kg, metre) en yakın tam adet; bir adetten azsa olduğu gibi.
export function payAdedi(pay: bigint, birAdet: number): bigint {
  const adet = BigInt(Math.round(Number(pay) / birAdet));
  const tam = ((adet + 500n) / 1000n) * 1000n;
  return tam === 0n ? adet : tam;
}
// İstenen adedin stoktaki miktarı; tamamı isteniyorsa payın kendisi (yuvarlama artığı yerde kalmaz), hiçbir durumda payı aşmaz.
// Pay tam parçaysa geride kalanın miktarı aşağı yuvarlanıp fark gider: her gönderme ayrı yuvarlansaydı son parçalara miktar yetmezdi.
export function adedinMiktari(istenen: bigint, aday: { adet: bigint; pay: bigint; birAdet: number }): bigint {
  if (istenen === aday.adet) return aday.pay;
  const tamParca = aday.adet % 1000n === 0n && Math.abs(Number(aday.pay) - Number(aday.adet) * aday.birAdet) <= 1.1;
  const kalan = BigInt(Math.floor(Number(aday.adet - istenen) * aday.birAdet + 0.001));
  const miktar = tamParca && istenen < aday.adet && kalan < aday.pay ? aday.pay - kalan : parcaMiktari(istenen, aday.birAdet);
  return miktar > aday.pay ? aday.pay : miktar;
}
// Aynı yerdeki lotun "Rafa yerleştir" satırı, tamamı düğmeli parça satırlarındaysa düşer (düğmesi o satırlardadır); artan varsa kalır.
export function rafaSatirlariniSadelestir<T extends Pick<IsSatiri, 'anahtar' | 'miktar'> & { parcaMiktari?: bigint }>(l: readonly T[]): T[] {
  const parcada = new Map<string, bigint>();
  for (const s of l) {
    if (s.parcaMiktari === undefined) continue;
    const rafa = `rafa:${s.anahtar.split(':')[1]!}`;
    parcada.set(rafa, (parcada.get(rafa) ?? 0n) + s.parcaMiktari);
  }
  return l.filter((s) => !parcada.has(s.anahtar) || s.miktar === null || parcada.get(s.anahtar)! < binde(s.miktar));
}
// Bugünkü iş kutusunun sayıları: tek tek kaydı başka listede olan uyarılar özet satırı olur (sayı 0 ise satır yok).
export function panoIsleri(k: Pick<IsKutusuCevabi, 'eksiBakiye' | 'kritik' | 'logoFarki' | 'logoHatasi' | 'fasondaEksik'>): IsSatiri[] {
  const ozet = (anahtar: string, tur: IsTuru, sayi: number, ozetMetni: string, aciklama: string, ton: IsSatiri['ton'], eylemler: IsSatiri['eylemler']): IsSatiri[] =>
    sayi > 0 ? [{ anahtar: `pano:${anahtar}`, tur, no: String(sayi), ozet: ozetMetni, malzeme: null, miktar: null, birim: null, nereden: null, nereye: null, aciklama, durum: 'Bekliyor', ton, zaman: null, eylemler, etiket: null }] : [];
  return [
    ...ozet('fasonda-eksik', 'fason', k.fasondaEksik, `${k.fasondaEksik} kapanmış emrin parçası fasonda`, 'Gönderilen, dönen ve hurda tutmuyor.', 'uyari', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('eksi', 'uyari', k.eksiBakiye, `${k.eksiBakiye} malzeme eksi bakiyede`, 'Defterde eksiye düşen bakiye; sayım ya da düzeltme gerekir.', 'hata', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('kritik', 'uyari', k.kritik, `${k.kritik} malzeme kritik seviyede`, 'Stok kritik seviyenin altında.', 'uyari', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('logo-farki', 'uyari', k.logoFarki, `${k.logoFarki} mal kabulde Logo farkı`, 'Logo ile kabul miktarı tutmuyor.', 'uyari', [{ anahtar: 'incele', kayitId: null }]),
    ...ozet('logo-hatasi', 'uyari', k.logoHatasi, `${k.logoHatasi} fiş Logo'ya gidemedi`, 'Logo gönderimi hata verdi.', 'hata', [{ anahtar: 'incele', kayitId: null }]),
  ];
}
// 5812: bitmiş ya da iptal edilmiş işin eksisi, işin kendi satırıyla: hangi iş, ne kadar, nasıl kapanır. tur: 'ham' malzemesi istasyona verilmeden
// sayılmış; 'parca' işlenmiş parça; 'diger' bu yoldan kapanmayan (depoda, firmada ya da işin kendi ürününde). iade: istasyona iş yazılmadan gelmiş
// lotlu malzemeden bu eksiye düşen; issizYolda: istasyona iş yazılmadan gelmekte olan. depo: null okunmadı (menü sayacı yalnız sayar).
export type HamDepoHali = 'var' | 'ayrili' | 'karar' | 'sartli' | 'lotsuz' | 'verilemez' | 'yok';
export interface HamDeposu { hal: HamDepoHali; gonderilir: bigint; ayrildi: boolean; lot: { konumId: number; konumKod: string; partiId: number } | null }
export interface KapaliEksi {
  uretimEmriId: number; emirNo: string; durum: 'bitti' | 'iptal'; malzemeId: number; malzeme: string | null; birim: string | null; konumId: number; yer: string; istasyonId: number | null; statuId: number | null;
  tur: 'ham' | 'parca' | 'diger'; opNo: number | null; eksi: bigint; yolda: bigint; issizYolda: bigint; iade: bigint; depo: HamDeposu | null;
}
// İlki düğmenin altında (neden), ikisi birlikte Açıklama'da yazar.
const DEPO_NEDENI: Record<Exclude<HamDepoHali, 'var'>, readonly [string, string]> = {
  ayrili: ['Depodaki malzeme başka işlere ayrılı.', 'Bu işe gönderilemiyor.'],
  karar: ['Depodaki lot kalite kararı bekliyor.', 'Karar verilince gönderilir.'],
  sartli: ['Depodaki lot şartlı kullanımda.', 'Biten işe yalnız serbest lot gönderilir.'],
  lotsuz: ['Depodaki malzemenin lotu yok.', 'Bu işe gönderilemiyor; sayım ya da düzeltme gerekir.'],
  verilemez: ['Depodaki lot bu işe verilemiyor.', 'Kullanma tarihi geçmiş, başka müşterinin ya da başka iş için hazırlanmış.'],
  yok: ['Depoda bu malzemeden yok.', 'Raf sayılmalı ya da kabul yazılmalı.'],
};
const SAYIM_GEREKIR = 'Sayım ya da düzeltme gerekir.';
export function kapaliEksiIsi(e: KapaliEksi): IsSatiri {
  const isi = e.durum === 'bitti' ? 'Bitmiş işin' : 'İptal edilen işin';
  const yaz = (x: bigint): string => [sadeMiktar(bindenMetin(x)), e.birim].filter(Boolean).join(' ');
  const kalan = e.eksi > e.yolda ? e.eksi - e.yolda : 0n;
  const yolda = e.tur === 'ham' && kalan === 0n;
  const satir = (ozet: string, aciklama: string, ek: Partial<IsSatiri> = {}): IsSatiri => ({
    anahtar: `kapali-eksi:${String(e.uretimEmriId)}:${String(e.malzemeId)}:${String(e.konumId)}:${String(e.statuId ?? 0)}`, tur: 'uyari', no: e.emirNo, ozet, malzeme: e.malzeme,
    miktar: bindenMetin(yolda ? e.eksi : kalan), birim: e.birim, nereden: null, nereye: e.yer, aciklama, durum: yolda ? 'Yolda' : 'Eksi', ton: yolda ? 'bilgi' : 'hata', zaman: null,
    eylemler: [{ anahtar: 'incele', kayitId: e.malzemeId }], etiket: null, ...ek,
  });
  if (e.tur === 'parca') return satir(`${isi} ${e.opNo === null ? '' : `OP ${String(e.opNo)} `}parçası eksi`, 'Parça başka istasyonda duruyorsa bu iş adına gönderilince kapanır; durmuyorsa sayım ya da düzeltme gerekir.', { neden: 'Parçası teslim alınmamış.' });
  if (e.tur === 'diger') return satir(`${isi} eksisi`, SAYIM_GEREKIR, { neden: SAYIM_GEREKIR });
  const ozet = `${isi} malzemesi verilmemiş`;
  if (yolda) return satir(ozet, 'Malzeme yolda; istasyonda alınınca kapanır.', { eylemler: [] });
  const d = e.depo;
  if (d === null) return satir(ozet, '');
  // Önce iade: istasyondaki emirsiz malzemeyi bırakıp ikinci kez göndermek rafı iki kez düşürür, istasyonda sahipsiz malzeme kalır.
  const iade = e.iade < kalan ? e.iade : kalan;
  const gerek = kalan - iade;
  const gider = d.gonderilir < gerek ? d.gonderilir : gerek;
  const gonder = d.hal === 'var' && d.lot !== null && gerek > 0n && e.istasyonId !== null
    ? { nereden: d.lot.konumKod, iseGonder: { ...d.lot, malzemeId: e.malzemeId, uretimEmriId: e.uretimEmriId, istasyonId: e.istasyonId, miktar: bindenMetin(gider) }, eylemler: [{ anahtar: 'ise-gonder' as const, kayitId: e.uretimEmriId }, ...(iade > 0n ? [{ anahtar: 'incele' as const, kayitId: e.malzemeId }] : [])] } : {};
  const eksikKalan = d.hal === 'var' && gider < gerek ? ` Depodan şimdi en çok ${yaz(gider)} gönderilebilir${d.ayrildi ? '; ötesi başka işlere ayrılı' : ''}.` : '';
  const yoldaNotu = e.issizYolda > 0n ? ` İş yazılmadan ${yaz(e.issizYolda)} yolda; bu iş içinse önce onu alıp depoya geri gönderin.` : '';
  if (iade > 0n) {
    return satir(ozet, `İstasyonda iş yazılmadan gelmiş malzeme var. Bu iş için geldiyse önce ${yaz(iade)} malzemeyi depoya geri gönderin, sonra bu iş adına gönderin. Malzeme işlendiyse taşınmaz, yalnız kaydı düzelir.${
      gerek === 0n ? '' : d.hal === 'var' ? ` Kalan ${yaz(gerek)} depodan bu iş adına gönderilir.${eksikKalan}` : ` Kalan ${yaz(gerek)} için: ${DEPO_NEDENI[d.hal].join(' ')}`}${yoldaNotu}`, { ...gonder, neden: `Önce istasyondaki ${yaz(iade)} malzemeyi depoya geri gönderin.` });
  }
  return d.hal === 'var' ? satir(ozet, `Depodan bu iş adına gönderilip alınınca kapanır.${eksikKalan}${yoldaNotu}`, { ...gonder, ...(yoldaNotu === '' ? {} : { neden: `İş yazılmadan ${yaz(e.issizYolda)} yolda.` }) }) : satir(ozet, `${DEPO_NEDENI[d.hal].join(' ')}${yoldaNotu}`, { neden: DEPO_NEDENI[d.hal][0] });
}
// Özet satırında kalan eksiler: satırı bütünüyle kapanmış işlerin eksisiyle açıklanan, kendi satırlarında görünür. Yetmiyorsa ikisinde de durur.
export const ozetteKalanEksiler = (satirlar: readonly { id: number; miktar: string }[], kapanmislarin: ReadonlyMap<number, bigint>): number =>
  satirlar.filter((s) => (kapanmislarin.get(s.id) ?? 0n) < -binde(s.miktar)).length;
// 5136: işi depoya düşüren kaydın yeri. Sipariş satırı, sevk kalemi, fason adım (öncülünün üretimi ya da kendi gidişi), emir (son adımının
// üretimi) ve bakiye (oraya getiren hareket); adı kaynağında bilinen işte adın kendisi.
export type IsGelisIzi = { tur: 'siparis' | 'sevk' | 'fasona' | 'fasonda' | 'emir' | 'bakiye'; id: number; emirId?: number } | { tur: 'ad'; ad: string | null };
export interface IsGelisi { zaman: string | null; kimden: string | null }
// Anı kaynağında belli olan satırın kişisi yalnız o kaynağındır; an bilinmiyorsa an ve kişi aynı kayıttan gelir, iki kayıt karışmaz.
export function gelisSec(zaman: string | null, adaylar: readonly IsGelisi[]): IsGelisi {
  if (zaman !== null) return { zaman, kimden: adaylar[0]?.kimden ?? null };
  return adaylar.find((a) => a.zaman !== null) ?? { zaman: null, kimden: adaylar.find((a) => a.kimden !== null)?.kimden ?? null };
}
// Sayım işi gözün hatırlatma süresi dolduğunda düşer; hiç sayılmamış gözde an yoktur.
export const sayimDustu = (sonSayim: string | null, gun: number): string | null => (sonSayim === null ? null : new Date(Date.parse(sonSayim) + gun * 86_400_000).toISOString());
// Kaynak başına en çok bu kadar satır gösterilir; çip sayısı kaynağın bütün satırlarını sayar.
export const IS_KAYNAK_SINIRI = 200;
// 5136 (kullanıcı): son gelen en üstte; anı olmayan sonda, türlerin sırasıyla.
const sonGelenOnce = (a: IsSatiri, b: IsSatiri): number => (a.zaman === null ? 1 : 0) - (b.zaman === null ? 1 : 0)
  || (a.zaman !== null && b.zaman !== null ? Date.parse(b.zaman) - Date.parse(a.zaman) : 0) || IS_TURLERI.indexOf(a.tur) - IS_TURLERI.indexOf(b.tur);
export function isleriBirlestir(parcalar: readonly { satirlar: readonly IsSatiri[] }[], okunamayanlar: readonly IsTuru[], islemler: readonly string[]): IslerCevabi {
  const sayilar = bosIsler().sayilar;
  const satirlar: IsSatiri[] = [];
  for (const p of parcalar) {
    for (const s of p.satirlar) sayilar[s.tur] += 1;
    // Sınırdan önce sıralanır: sınır aşılırsa düşen, en eski iştir.
    satirlar.push(...[...p.satirlar].sort(sonGelenOnce).slice(0, IS_KAYNAK_SINIRI).map((s) => isEylemleriniSuz(s, islemler)));
  }
  // Fazla satırları bekleyen iş değil düzeltilecek kayıttır: hepsinin altında durur. Ötekilerde son gelen üsttedir; teslim alınmayı
  // bekleyen parça (5415) hepsinden öndedir, alınana kadar sorumlusu operatördür.
  satirlar.sort((a, b) => Number(a.tur === 'fazla') - Number(b.tur === 'fazla') || Number(b.birakilan !== undefined) - Number(a.birakilan !== undefined) || sonGelenOnce(a, b));
  return { satirlar, sayilar, okunamayanlar: IS_TURLERI.filter((t) => okunamayanlar.includes(t)) };
}
// Aynı yerdeki adetler toplanır, ilk görülme sırasıyla; sıfır adet yazılmaz.
export function konumlariTopla(l: readonly { yer: string; adet: number }[]): { yer: string; adet: number }[] {
  const m = new Map<string, number>();
  for (const k of l) m.set(k.yer, (m.get(k.yer) ?? 0) + k.adet);
  return [...m].filter(([, adet]) => adet !== 0).map(([yer, adet]) => ({ yer, adet }));
}
