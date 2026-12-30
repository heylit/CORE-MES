import type { Db } from '#cekirdek/db.ts';
import { yetkiYok } from '#cekirdek/hata.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { EMIR_TURU_ADLARI } from '#paylasilan/sozlesme/emir-turleri.ts';
import type { EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { bildirimGonder } from '../bildirim/disari.ts';
import { siparisinProjeleri } from '../projeler/disari.ts';
import { adediYaz, adetCozuculeri, bagUyarilari, durumOku } from './adet-degisimi.ts';
import { emirlerinMalzemeIhtiyaci } from './is-emri-servis.ts';
import { adetDegisimIhlali } from './kurallar.ts';
import { adimSaglamlari } from './servis.ts';
import { ACMA_ISLEMLERI } from './siparis-acilisi-kurallar.ts';
import { acilisRotasi, ayarAcik, acilisKararlari, dokunulmamisEmirler, iptalEt, kaleminEmriniAc, uretilebilirMi } from './siparis-acilisi.ts';
import {
  eksikYazisi, fazlaYazisi, takvimFarklari, siparisAdediKarari, siparisAdediNotlari, type AcilmamaNedeni, type AdetEmri, type AdetKarari, type AdetPartisi, type AdetTakvimi,
} from './siparis-adedi-kurallar.ts';
import * as s from './sorgular.ts';
import type { UstEmirSatiri } from './sorgular.ts';

// 4895: onaylı siparişin kaleminde adet değişince bağlı emirler. Çağıran (kablolama) siparişi, sonra siparisEmirleriniKilitle ile emirleri,
// sonra satış satırlarını kilitler; malzemelerin ayırma kilidi burada, tek sıralı kümede alınır. Yetki sipariş onayınındır; bu işlevler
// uçtan ulaşılmaz.
export interface SiparisAdediKalemi {
  satirId: number; sira: number; malzemeNo: number; eski: number; yeni: number; projeId: number | null;
  // Değilse (stoktan, satın alınan) ve emri yoksa hesaba girmez.
  uretilir: boolean;
  partiler: readonly (AdetPartisi & { rotaId: number | null })[];
  takvim: readonly (AdetTakvimi & { termin: string })[];
}
export interface SiparisAdediGirdisi { siparisId: number; siparisNo: string; siparisProjeId: number | null; kalemler: readonly SiparisAdediKalemi[] }
export interface SiparisAdediEmri { no: string | null; tur: EmirTuru; islem: 'buyur' | 'kuculur' | 'iptal' | 'yeni'; eski: number | null; yeni: number; rota: string | null }
export interface SiparisAdediEtkisi {
  // Onayın bağlandığı karar: hangi emir kaç oldu, kaç adet açıkta ya da fazla kaldı. Üretilen adet ve yeni emrin numarası girmez.
  karar: unknown;
  emirler: SiparisAdediEmri[];
  notlar: string[];
}
export interface SiparisAdediHesabi {
  kalemler: ReadonlyMap<number, SiparisAdediEtkisi>;
  // Kalemler yazıldıktan sonra, aynı işlemde çağrılır; satır başına emirlere ne olduğunu döner.
  uygula: (g: { gerekce: string; olayAnahtari: string }) => Promise<Map<number, string[]>>;
}

export const siparisEmirleriniKilitle = async (db: Db, satirIdleri: readonly number[]): Promise<void> => { await s.kalemlerinEmirleriniKilitle(db, satirIdleri); };

export const EMIR_ACMA_YETKISI = 'Bu değişiklik yeni bir üretim emri açar; bunun için üretim emri açma yetkisi gerekir. Yetkili biri kaydetmeli.';

interface Okunan { kalem: SiparisAdediKalemi; emirler: UstEmirSatiri[]; projeId: number | null; karar: AdetKarari; etki: SiparisAdediEtkisi }

export async function siparisAdediHesapla(db: Db, kullanici: Kullanici, g: SiparisAdediGirdisi): Promise<SiparisAdediHesabi> {
  const c = adetCozuculeri();
  const satirIdleri = g.kalemler.map((k) => k.satirId);
  const gelir = await s.satirlarinGelirEmirleri(db, satirIdleri);
  const emirler = await s.ustEmirlerBul(db, gelir.map((x) => x.emirId));
  const ihtiyac = await emirlerinMalzemeIhtiyaci(db, emirler.filter((e) => e.durum !== 'bitti').map((e) => e.id));
  const malzemeler = [...new Set([...g.kalemler.map((k) => k.malzemeNo), ...[...ihtiyac.values()].flatMap((l) => (l ?? []).map((x) => x.malzemeNo))])].sort((a, b) => a - b);
  const engeller = new Map<number, string | null>();
  // Bitmiş emrin adedi hiç değişmez: koşulları okunmaz.
  const takvimler = new Map((await s.emirSiparisBaglari(db, emirler.map((e) => e.id))).map((b) => [b.id, b.siparisTakvimId]));
  for (const e of emirler) {
    const d = e.durum === 'bitti' ? BITMIS : await durumOku(db, e, c, true, malzemeler);
    // Teslim satırına bağlı ek emrin adedi satırla birlikte burada değişir; dağıtımın partisi (üst emri olan) değişmez.
    engeller.set(e.id, adetDegisimIhlali(e.ustEmirId === null ? { ...d, takvimli: false } : d));
  }
  const dokunulmamis = new Set((await dokunulmamisEmirler(db, await s.siparisEmirleriKilitle(db, emirler.map((e) => e.id)))).map((e) => e.id));
  const projeler = await siparisinProjeleri(db, g.siparisId);
  const acar = await ayarAcik(db);
  const telafiler = await s.satirlarinGelirTelafileri(db, satirIdleri);
  const altlar = await s.besleyenAcikEmirler(db, emirler.map((e) => e.id));
  const isEmirleri = await s.isEmirleriGetir(db, emirler.map((e) => e.id));
  const sonAdim = new Map<number, number>();
  for (const i of [...isEmirleri].sort((a, b) => a.sira - b.sira)) sonAdim.set(i.uretimEmriId, i.id);
  const saglam = await adimSaglamlari(db, [...sonAdim.values()]);

  const okunan: Okunan[] = [];
  for (const kalem of g.kalemler) {
    const ait = emirler.filter((e) => e.siparisSatiriId === kalem.satirId);
    if (!kalem.uretilir && ait.length === 0) continue;
    const projeId = kalem.projeId ?? ait.at(-1)?.projeId ?? g.siparisProjeId;
    const acilmaz: AcilmamaNedeni | null = !acar ? 'ayar-kapali' : !(await uretilebilirMi(db, kalem.malzemeNo)) ? 'uretilmez'
      : projeler.some((p) => p.id === projeId && p.durum === 'aktif') ? null : 'proje-kapali';
    const girdi = {
      partiler: kalem.partiler, takvim: kalem.takvim, acilmaz,
      emirler: ait.map((e): AdetEmri => ({
        id: e.id, no: e.emirNo, partiId: e.siparisPartiId, takvimId: takvimler.get(e.id) ?? null, emirTuru: e.emirTuru, adet: e.adet, engel: engeller.get(e.id) ?? null, smartes: e.smartesYonetiyor, dokunulmamis: dokunulmamis.has(e.id),
      })),
    };
    const karar = siparisAdediKarari(girdi);
    const etkiEmirleri: SiparisAdediEmri[] = [];
    const notlar: string[] = [];
    for (const k of karar.emirler) {
      if (k.islem === 'yeni') {
        const rota = await acilisRotasi(db, kalem.malzemeNo, k.emirTuru, kalem.partiler.find((p) => p.partiId === k.partiId)?.rotaId ?? null);
        etkiEmirleri.push({ no: null, tur: k.emirTuru, islem: 'yeni', eski: null, yeni: k.yeni, rota: rota?.revizyonId == null ? null : `${rota.ad} ${rota.harf ?? ''}`.trim() });
        const t = kalem.takvim.find((x) => x.takvimId === k.takvimId);
        if (t !== undefined) notlar.push(`Yeni emir ${String(t.sira)}. teslime bağlanır (${t.termin.split('-').reverse().join('.')}).`);
        continue;
      }
      const e = ait.find((x) => x.id === k.emirId)!;
      etkiEmirleri.push({ no: k.no, tur: e.emirTuru, islem: k.islem, eski: k.eski, yeni: k.yeni, rota: null });
      notlar.push(...(await bagUyarilari(db, e, k.yeni, c)).map((u) => `${k.no}: ${u}`));
    }
    notlar.push(...karar.eksikler.map(eksikYazisi), ...karar.fazlalar.map(fazlaYazisi), ...takvimFarklari(girdi, karar));
    const kapanis = new Map(gelir.filter((x) => x.satirId === kalem.satirId).map((x) => [x.emirId, x.saglam]));
    const bilgi = ait.map((e) => ({
      no: e.emirNo, emirTuru: e.emirTuru, adet: e.adet, bitti: e.durum === 'bitti', saglam: kapanis.get(e.id) ?? null,
      telafi: telafiler.filter((t) => t.kaynakEmirId === e.id).reduce((n, t) => n + Number(t.adet), 0),
    }));
    notlar.push(...siparisAdediNotlari({
      eski: kalem.eski, yeni: kalem.yeni, emirler: bilgi, partiTurleri: kalem.partiler.map((p) => p.emirTuru), turAdi: (t) => EMIR_TURU_ADLARI[t],
      uretilen: ait.reduce((n, e) => n + (e.durum === 'bitti' ? kapanis.get(e.id) ?? 0 : saglam.get(sonAdim.get(e.id) ?? 0) ?? 0), 0),
      altParcalar: altlar.filter((a) => ait.some((e) => e.id === a.besledigiEmirId)),
    }));
    const kararOzeti = {
      emirler: karar.emirler.map((k) => (k.islem === 'yeni' ? ['yeni', k.partiId, k.takvimId, k.yeni] : [k.islem, k.emirId, k.yeni])),
      eksik: karar.eksikler.map((x) => [x.adet, x.neden]), fazla: karar.fazlalar.map((x) => [x.adet, ...x.emirler.map((e) => e.emirId)]),
    };
    okunan.push({ kalem, emirler: ait, projeId, karar, etki: { karar: kararOzeti, emirler: etkiEmirleri, notlar: [...new Set(notlar)] } });
  }
  if (okunan.some((o) => o.karar.emirler.some((k) => k.islem === 'yeni')) && !ACMA_ISLEMLERI.emir.some((i) => islemVarMi(kullanici, i))) throw yetkiYok(EMIR_ACMA_YETKISI);
  return {
    kalemler: new Map(okunan.map((o) => [o.kalem.satirId, o.etki])),
    uygula: (u) => uygula(db, kullanici, g, okunan, u),
  };
}
const BITMIS = { durum: 'bitti', arsiv: false, ustEmirId: null, ustKayit: false, acikAltVar: false, takvimli: false, baslamis: true, terminaldekiOp: null, malzemeCikti: true } as const;

async function uygula(
  db: Db, kullanici: Kullanici, g: SiparisAdediGirdisi, okunan: readonly Okunan[], u: { gerekce: string; olayAnahtari: string },
): Promise<Map<number, string[]>> {
  const neden = `Sipariş ${g.siparisNo} yeni sürüm: ${u.gerekce}`.slice(0, 500).trim();
  const sonuc = new Map<number, string[]>();
  // Yeni emirler en son açılır: alt parçaya kalan stok, değişen ve iptal edilen emirlerin son hâlinden hesaplanır (5666).
  const yazilar = okunan.map(({ karar }) => karar.emirler.map((): string[] => []));
  const yeniler = okunan.flatMap((o, oi) => o.karar.emirler.flatMap((k, ki) => (k.islem === 'yeni' ? [{ o, k, yazi: yazilar[oi]![ki]! }] : [])));
  for (const [oi, { emirler, karar }] of okunan.entries()) {
    for (const [ki, k] of karar.emirler.entries()) {
      if (k.islem === 'yeni') continue;
      const yazi = yazilar[oi]![ki]!;
      if (k.islem === 'iptal') {
        await iptalEt(db, kullanici, k.emirId);
        yazi.push(`${k.no} (${String(k.eski)}) iptal`);
      } else {
        await adediYaz(db, emirler.find((e) => e.id === k.emirId)!, { adet: k.yeni, neden, kisiId: kullanici.id });
        yazi.push(`${k.no} ${String(k.eski)} → ${String(k.yeni)}`);
      }
    }
  }
  const acilacaklar = yeniler.map(({ o, k }) => ({
    kalemId: o.kalem.satirId, kalemSira: o.kalem.sira, partiId: k.partiId, malzemeNo: o.kalem.malzemeNo, emirTuru: k.emirTuru, adet: k.yeni, projeId: o.projeId,
    rotaId: o.kalem.partiler.find((p) => p.partiId === k.partiId)?.rotaId ?? null,
  }));
  // Yerinde büyüyen emrin adımları değişmez; stoktan beklediği alt parça artık yetmiyorsa yazılır (5688).
  const buyuyen = okunan.flatMap((o, oi) => o.karar.emirler.flatMap((k, ki) => (k.islem === 'buyur' ? [{ o, e: o.emirler.find((x) => x.id === k.emirId)!, yazi: yazilar[oi]![ki]! }] : [])));
  const alt = acilacaklar.length + buyuyen.length === 0 ? null : await acilisKararlari(db, acilacaklar, {
    kilitle: true, eskiler: buyuyen.map(({ o, e }) => ({ emirId: e.id, kalemSira: o.kalem.sira })),
  });
  for (const { e, yazi } of buyuyen) yazi.push(...alt?.eskiUyarilari.get(e.id) ?? []);
  for (const [i, { o, k, yazi }] of yeniler.entries()) {
    const uyarilar: string[] = [];
    const { uretimEmriId } = await kaleminEmriniAc(db, kullanici, acilacaklar[i]!, alt!.sonuclar[i]!, o.kalem.sira, uyarilar);
    const t = o.kalem.takvim.find((x) => x.takvimId === k.takvimId);
    if (t !== undefined) await s.takvimBagla(db, uretimEmriId, t.takvimId, t.termin);
    yazi.push(`yeni emir ${(await s.ustEmirBul(db, uretimEmriId))?.emirNo ?? String(uretimEmriId)}: ${String(k.yeni)}`, ...uyarilar);
  }
  for (const [oi, { kalem, karar }] of okunan.entries()) {
    const satirlar = [...yazilar[oi]!.flat(), ...karar.eksikler.map(eksikYazisi), ...karar.fazlalar.map(fazlaYazisi)];
    if (satirlar.length > 0) sonuc.set(kalem.satirId, satirlar);
  }
  // Emre dokunmayan ve fazla bırakmayan değişiklik plancıyı ilgilendirmez.
  if (sonuc.size > 0) await bildirimGonder(db, {
    tur: 'uretim-emirleri.siparis-adedi-degisti', kayitNo: g.siparisNo, baslik: `Sipariş adedi değişti: ${g.siparisNo}`, metin: bildirimMetni(okunan, sonuc),
    yol: '/uretim-emirleri', kaynakKimlik: u.olayAnahtari, haric: kullanici.id,
  });
  return sonuc;
}

const METIN_SINIRI = 900;
function bildirimMetni(okunan: readonly Okunan[], sonuc: ReadonlyMap<number, string[]>): string {
  const metin = okunan.flatMap(({ kalem, etki }) => {
    const satirlar = sonuc.get(kalem.satirId);
    const notlar = etki.notlar.filter((n) => !(satirlar ?? []).includes(n));
    return satirlar === undefined ? [] : [`Kalem ${String(kalem.sira)}, ${String(kalem.eski)} yerine ${String(kalem.yeni)} adet: ${[...satirlar, ...notlar].join(' ')}`];
  }).join('\n');
  return metin.length <= METIN_SINIRI ? metin : `${metin.slice(0, METIN_SINIRI - 1)}…`;
}
