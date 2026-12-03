import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, dogrulama, yetkiYok } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import { surumluGuncelle } from '#cekirdek/surum.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import {
  katmanDuzenlerMi, katmanOgesiSemasi, type KatmanAcGovdesi, type KatmanlarCevabi, type KatmanOgesi,
} from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { cizimOkurMu } from '../kurallar.ts';
import { revizyon } from '../sorgular.ts';
import { kaynakliKatmanlar } from './kaynak.ts';
import { KATMAN_ILETILERI, acabildigiBolumler, disaVerirMi, katmanAcmaReddi, katmanKonurMu, ogelerReddi } from './kurallar.ts';
import * as s from './sorgular.ts';

// 4184: kök revizyonun katmanları. Görmek çizimi görmektir (uç yetkisi); yazmak katmanın bölümünün işlemidir ve kişi çizimi de
// görmelidir. Kayıttan okunan öğe sözleşme şemasından geçer; bozuk öğe listeyi düşürmez, atlanır.
const KATMAN_KISITLARI = { belge_merkezi_katman_ad_tekil: { ileti: KATMAN_ILETILERI.adTekil, alan: 'ad' } } as const;

async function koku(db: Db, belgeId: number, revizyonId: number) {
  const r = await revizyon(db, belgeId, revizyonId);
  if (r === null) throw bulunamadi('Revizyon bulunamadı.');
  return r;
}

const ogeleriOku = (ham: unknown): KatmanOgesi[] =>
  (Array.isArray(ham) ? ham : []).flatMap((o) => {
    const okunan = katmanOgesiSemasi.safeParse(o);
    return okunan.success ? [okunan.data] : [];
  });

export async function katmanlar(db: Db, k: Kullanici, belgeId: number, revizyonId: number): Promise<KatmanlarCevabi> {
  const r = await koku(db, belgeId, revizyonId);
  const satirlar = await s.katmanlar(db, belgeId, revizyonId);
  const adlar = await kisiAdlari(db, satirlar.map((x) => x.acanKisiId));
  return {
    katmanlar: satirlar.map((x) => ({
      id: x.id, revizyonId: x.revizyonId, ad: x.ad, bolum: x.bolum, tur: x.tur, ogeler: ogeleriOku(x.ogeler),
      acan: { id: x.acanKisiId, ad: adlar.get(x.acanKisiId) ?? '' }, acildi: x.acildi, guncellendi: x.guncellendi, surum: x.surum,
      duzenler: katmanDuzenlerMi(k.islemler, x.bolum),
    })),
    // Kaynaklı katman da yalnız yayına girmiş PDF revizyonundadır (taslak silinebilir, 3B ayrı dilim).
    kaynakli: katmanKonurMu(r.durum) && r.dosyaTuru === 'pdf' ? await kaynakliKatmanlar(db, { belgeId, revizyonId, ozet: r.ozet }) : [],
    izinler: { acar: acabildigiBolumler(k.islemler, r), disaVerir: disaVerirMi(k.islemler) },
  };
}

function cizimiGorur(k: Kullanici): void {
  if (!cizimOkurMu(k.islemler)) throw yetkiYok('Çizimi görme yetkiniz yok.');
}

export async function katmanAc(db: Db, k: Kullanici, belgeId: number, revizyonId: number, g: KatmanAcGovdesi & { ogeler: KatmanOgesi[] }): Promise<KatmanlarCevabi> {
  cizimiGorur(k);
  const r = await koku(db, belgeId, revizyonId);
  const red = katmanAcmaReddi(k.islemler, r, g.bolum, g.tur);
  if (red === KATMAN_ILETILERI.bolumYetkisi) throw yetkiYok(red);
  if (red !== null) throw dogrulama(red, red === KATMAN_ILETILERI.ortuBolum ? 'tur' : 'revizyonId');
  const ogeRed = ogelerReddi(g.tur, g.ogeler);
  if (ogeRed !== null) throw dogrulama(ogeRed, 'ogeler');
  await kisitKorumali(KATMAN_KISITLARI, () => s.katmanEkle(db, { belgeId, revizyonId, ad: g.ad, bolum: g.bolum, tur: g.tur, ogeler: g.ogeler, kisiId: k.id }));
  return katmanlar(db, k, belgeId, revizyonId);
}

async function duzenlenecek(db: Db, k: Kullanici, belgeId: number, katmanId: number): Promise<s.KatmanSatiri> {
  cizimiGorur(k);
  const x = await s.katman(db, belgeId, katmanId);
  if (x === null) throw bulunamadi(KATMAN_ILETILERI.yok);
  if (!katmanDuzenlerMi(k.islemler, x.bolum)) throw yetkiYok(KATMAN_ILETILERI.bolumYetkisi);
  return x;
}

export async function katmanDegistir(
  db: Db, k: Kullanici, belgeId: number, katmanId: number, g: { ad: string; ogeler: KatmanOgesi[]; surum: number },
): Promise<KatmanlarCevabi> {
  const x = await duzenlenecek(db, k, belgeId, katmanId);
  const ogeRed = ogelerReddi(x.tur, g.ogeler);
  if (ogeRed !== null) throw dogrulama(ogeRed, 'ogeler');
  await kisitKorumali(KATMAN_KISITLARI, () => surumluGuncelle({
    guncelle: () => s.katmanDegistir(db, belgeId, katmanId, g.surum, { ad: g.ad, ogeler: g.ogeler, kisiId: k.id }),
    varMi: async () => (await s.katman(db, belgeId, katmanId)) !== null,
    bulunamadiIletisi: KATMAN_ILETILERI.yok,
  }));
  return katmanlar(db, k, belgeId, x.revizyonId);
}

export async function katmanKaldir(db: Db, k: Kullanici, belgeId: number, katmanId: number, surum: number): Promise<KatmanlarCevabi> {
  const x = await duzenlenecek(db, k, belgeId, katmanId);
  await surumluGuncelle({
    guncelle: () => s.katmanKaldir(db, belgeId, katmanId, surum, k.id),
    varMi: async () => (await s.katman(db, belgeId, katmanId)) !== null,
    bulunamadiIletisi: KATMAN_ILETILERI.yok,
  });
  return katmanlar(db, k, belgeId, x.revizyonId);
}
