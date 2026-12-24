import type { Db } from '#cekirdek/db.ts';
import { kapsamdaMi, kisininKapsami } from '#cekirdek/kapsam.ts';
import type { Kapsam } from '#cekirdek/kapsam.ts';
import type { IkIzinOnayi } from '#paylasilan/sozlesme/ik.ts';
import { kisininIzinliIsMerkezleri } from '../../istasyonlar/disari.ts';
import { etkinVekaletler, etkinVekiller, kisiAdlari, kisilerinIslemleri, rolSecenekleri, rollerdekiKisiler, vekaletVerenleri } from '../../kisiler/disari.ts';
import { YILLIK_IZIN, kayitIsMerkezi } from '../kurallar.ts';
import type { Govde } from '../kurallar.ts';
import { basamakDurumlari, birlikteIzinliler, onayAkisi, onayEksigi } from './kurallar.ts';
import type { OnayAkisi, OnayDuzeni, OnaySatiri } from './kurallar.ts';
import { onaySatirlari } from './sorgular.ts';

const ONAY_ISLEMI = 'ik.izin-onay';

export async function onayDuzeniOku(db: Db, personeller: readonly Govde[], departmanlar: readonly Govde[]): Promise<OnayDuzeni> {
  const roller = await rolSecenekleri(db);
  const roldekiler = (kod: string): Promise<number[]> => rollerdekiKisiler(db, roller.filter((r) => r.kod === kod).map((r) => r.id));
  const kapsamlar: { kisi: number; kapsam: Kapsam }[] = [];
  for (const kisi of await roldekiler('insan_kaynaklari')) kapsamlar.push({ kisi, kapsam: await kisininKapsami(db, kisi, kisininIzinliIsMerkezleri) });
  const vekaletler: { id: number; verenId: number; vekilId: number }[] = [];
  for (const vekilId of await etkinVekiller(db, ONAY_ISLEMI)) {
    for (const v of await etkinVekaletler(db, vekilId, ONAY_ISLEMI)) vekaletler.push({ id: v.id, verenId: v.verenId, vekilId });
  }
  const merkez = (empId: string): number | null => {
    const p = personeller.find((x) => x['id'] === empId);
    return p === undefined ? null : kayitIsMerkezi('emp', p, () => null);
  };
  return {
    personeller, departmanlar, vekaletler,
    genelMudurYardimcilari: await roldekiler('genel_mudur_yardimcisi'),
    genelMudurler: await roldekiler('genel_mudur'),
    ik: (empId) => kapsamlar.filter((k) => kapsamdaMi(k.kapsam, merkez(empId))).map((k) => k.kisi),
    yetkili: new Set([...await kisilerinIslemleri(db)].filter(([, islemler]) => islemler.includes(ONAY_ISLEMI)).map(([id]) => id)),
  };
}

export interface AkisliIzin { izin: Govde; akis: OnayAkisi; satirlar: readonly OnaySatiri[] }

export async function akislariOku(db: Db, izinler: readonly Govde[], duzen: OnayDuzeni): Promise<Map<string, AkisliIzin>> {
  const satirlar = await onaySatirlari(db, izinler.map((l) => String(l['id'])));
  return new Map(izinler.map((izin) => {
    const s = satirlar.get(String(izin['id'])) ?? [];
    return [String(izin['id']), { izin, satirlar: s, akis: onayAkisi(izin, s, duzen) }];
  }));
}

const bekliyorMu = (l: Govde): boolean => l['durum'] === 'Beklemede';
export const siraKisideMi = (a: AkisliIzin, kisiId: number): boolean => bekliyorMu(a.izin) && a.akis.onaycilar.some((o) => o.kisiId === kisiId);

export interface OnayOkuyani { kisiId: number; ik: boolean; izinler: readonly Govde[]; kalan: (personel: Govde) => number | null }

// Ekrandaki üç basamak. Kalan gün ve çakışan izinler yalnız sırası gelene hesaplanır ve her okumada günceldir.
export async function onayCiktilari(db: Db, akislar: readonly AkisliIzin[], duzen: OnayDuzeni, o: OnayOkuyani): Promise<IkIzinOnayi[]> {
  const gosterilen = akislar.filter((a) => bekliyorMu(a.izin) || a.satirlar.length > 0);
  const veren = await vekaletVerenleri(db, gosterilen.flatMap((a) => [...a.akis.gecerli, ...a.akis.onaycilar].flatMap((s) => (s.vekaletId === null ? [] : [s.vekaletId]))));
  const adlar = await kisiAdlari(db, gosterilen.flatMap((a) => [...a.akis.gecerli, ...a.akis.onaycilar].map((s) => s.kisiId)));
  const adina = (vekaletId: number | null | undefined): string | null => (vekaletId === null || vekaletId === undefined ? null : veren.get(vekaletId)?.verenAdi ?? null);
  return gosterilen.map(({ izin, akis }) => {
    const bekliyor = bekliyorMu(izin);
    const empId = String(izin['empId']);
    const ben = bekliyor ? akis.onaycilar.find((x) => x.kisiId === o.kisiId) : undefined;
    const personel = duzen.personeller.find((p) => p['id'] === empId);
    const son = akis.gecerli.at(-1);
    return {
      izin: String(izin['id']), sirada: bekliyor ? akis.sirada : null, benim: ben !== undefined, adina: adina(ben?.vekaletId),
      onaycilar: bekliyor ? akis.onaycilar.map((x) => adlar.get(x.kisiId) ?? '').filter((ad) => ad !== '') : [],
      beri: son?.zaman ?? null,
      eksik: bekliyor && o.ik ? onayEksigi(empId, akis, duzen) : null,
      kalan: ben !== undefined && personel !== undefined && izin['tur'] === YILLIK_IZIN ? o.kalan(personel) : null,
      cakisan: ben === undefined ? [] : birlikteIzinliler(izin, o.izinler, duzen.personeller),
      basamaklar: basamakDurumlari(akis, bekliyor).map(({ no, durum, satir }) => ({
        no, durum, kisi: satir === null || satir.sonuc === 'gecildi' ? null : adlar.get(satir.kisiId) ?? '', adina: adina(satir?.vekaletId), zaman: satir?.zaman ?? null,
      })),
    };
  });
}
