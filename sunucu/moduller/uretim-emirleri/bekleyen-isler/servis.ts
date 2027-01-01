import type { Db } from '#cekirdek/db.ts';
import { islemVarMi } from '#cekirdek/yetki.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import { denemeIsaretliKimlikler } from '../../ayarlar/disari.ts';
import { hurdaNedenleriniListele } from '../../durus-nedenleri/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { satirIadeleri, siparisSatiriOzetleri } from '../../siparisler/disari.ts';
import { isGunuSayaci } from '../bekleme-kademe.ts';
import { REWORK_ADIMI } from '../hatali-parca.ts';
import { bekleyenIsSirasi, telafiBekler, telafiKalani } from '../kurallar.ts';
import { oneriOzetleri } from '../rework-onerisi/ozet.ts';
import { telafiEksikleri } from '../telafi.ts';
import { emirMusteriTerminleri } from '../termin-onerisi.ts';
import * as s from './sorgular.ts';

// Sipariş satırı başına sevk edilmiş adet; sevkiyat bu modülü okuduğu için bağ kablolamada kurulur.
export type SevkEdilenCozucusu = (db: Db, satirIdleri: readonly number[]) => Promise<Map<number, number>>;
let sevkEdilen: SevkEdilenCozucusu | null = null;
export function sevkEdilenCozucusuKaydet(c: SevkEdilenCozucusu | null): void { sevkEdilen = c; }

type Is = Omit<BekleyenIs, 'gecikti' | 'musteriTermini'>;

async function reworkler(db: Db, gizli: ReadonlySet<number>): Promise<Is[]> {
  const satirlar = (await s.bekleyenReworkler(db, REWORK_ADIMI)).filter((h) => !gizli.has(h.emirId));
  if (satirlar.length === 0) return [];
  const oneriler = await oneriOzetleri(db, satirlar.flatMap((h) => (h.oneriId === null ? [] : [h.hataliKaydiId])));
  const adlar = await kisiAdlari(db, [...new Set(satirlar.map((h) => h.kisiId))]);
  const nedenler = new Map((await hurdaNedenleriniListele(db, { yalnizAktif: false })).map((n) => [n.id, n.ad]));
  return satirlar.map((h) => ({
    tur: h.oneriId === null ? 'doldur' : 'oneri', adet: h.adet,
    emir: { id: h.emirId, emirNo: h.emirNo, parcaNo: h.parcaNo, parcaAd: h.parcaAd, adet: h.emirAdedi, bitti: h.bitti },
    rework: {
      hataliKaydiId: h.hataliKaydiId, opNo: h.opNo, opAd: h.opAd, neden: nedenler.get(h.hurdaNedeniId) ?? '', aciklama: h.aciklama, oneri: oneriler.get(h.hataliKaydiId) ?? null,
      oncekiGeriVerme: h.oncekiGeriVerme, hedefEmir: { id: h.hedefEmirId, emirNo: h.hedefEmirNo, surum: h.hedefSurum }, reworkIsEmriId: h.reworkIsEmriId,
    },
    telafi: null, kisi: adlar.get(h.kisiId) ?? null, bekliyor: h.bekliyor,
  }));
}

// Biten emrin eksiği yalnız siparişi onu hâlâ beklerken iştir.
async function siparisiEksikler(db: Db, satirIdleri: readonly number[]): Promise<Set<number>> {
  const tekil = [...new Set(satirIdleri)];
  if (tekil.length === 0) return new Set();
  const cikan = (await sevkEdilen?.(db, tekil)) ?? new Map<number, number>();
  const iadeler = await satirIadeleri(db, tekil);
  return new Set([...(await siparisSatiriOzetleri(db, tekil)).values()].flatMap((k) => (telafiBekler({ siparis: k.siparisDurumu, miktar: Number(k.miktar) + (iadeler.get(k.id)?.ek ?? 0), sevk: cikan.get(k.id) ?? 0 }) ? [k.id] : [])));
}

async function telafiler(db: Db, gizli: ReadonlySet<number>): Promise<Is[]> {
  const adaylar = (await s.telafiAdaylari(db)).filter((a) => !gizli.has(a.id));
  const eksik = await siparisiEksikler(db, adaylar.flatMap((a) => (a.bitti && a.siparisSatiriId !== null ? [a.siparisSatiriId] : [])));
  const kalan = adaylar.filter((a) => !a.bitti || eksik.has(a.siparisSatiriId!));
  const vazgecilen = await s.vazgecilenler(db, kalan.map((a) => a.id));
  const sonKayip = new Map(kalan.map((a) => [a.id, a.sonKayip]));
  return (await telafiEksikleri(db, [...sonKayip.keys()])).flatMap(({ emir: e, hesap: t }): Is[] => {
    const vazgec = vazgecilen.get(e.id) ?? 0;
    const adet = t.engel === null ? telafiKalani(t.onerilen, vazgec) : 0;
    return adet === 0 ? [] : [{
      tur: 'telafi', adet, emir: { id: e.id, emirNo: e.emirNo, parcaNo: e.parcaNo, parcaAd: e.parcaAd, adet: e.adet, bitti: e.durum === 'bitti' }, rework: null,
      telafi: { hurda: t.hurda, red: t.red, onceki: t.onceki, vazgecilen: vazgec }, kisi: null, bekliyor: sonKayip.get(e.id)!,
    }];
  });
}

// Kişi yalnız yapabileceği işi görür: rework adımı doldurma, telafi emri açma ayrı yetkilerdir.
export async function bekleyenIsler(db: Db, kullanici: Kullanici): Promise<BekleyenIs[]> {
  // Deneme işaretli emir listelerde olduğu gibi burada da görünmez.
  const gizli = new Set(await denemeIsaretliKimlikler(db, 'uretim_emri'));
  const isler = [
    ...(islemVarMi(kullanici, 'uretim-emirleri.adim-yaz') ? await reworkler(db, gizli) : []),
    ...(islemVarMi(kullanici, 'uretim-emirleri.emir-ac') ? await telafiler(db, gizli) : []),
  ];
  if (isler.length === 0) return [];
  const { gecen } = await isGunuSayaci(db, isler.map((i) => i.bekliyor));
  const terminler = await emirMusteriTerminleri(db, isler.map((i) => i.emir.id));
  return isler.map((i) => ({ ...i, gecikti: gecen(i.bekliyor) > 1, musteriTermini: terminler.get(i.emir.id) ?? null })).sort(bekleyenIsSirasi);
}
