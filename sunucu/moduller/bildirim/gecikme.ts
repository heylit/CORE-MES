import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama, eskiSurum, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import {
  GECIKME_KAPANIS_NEDENLERI, type GecikmeAksiyonEkleGovdesi, type GecikmeAksiyonYapildiGovdesi, type GecikmeKapanisNedeni, type GecikmeKaydiCevabi,
  type GecikmeNedenYazGovdesi, type GecikmeSorgusu,
} from '#paylasilan/sozlesme/bildirim-gecikme.ts';
import { KADEME_KAYNAK_ANAHTARLARI, KADEME_KAYNAKLARI, type KademeKaynagi } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { gecikmeNedeniMi, type GecikmeNedeni } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import { kisiAdlari, kisilerinIslemleri } from '../kisiler/disari.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { gecikmeNedenHatasi, gecikmeOnerisi, gecikmeyiGorebilir, hedefGecti } from './gecikme-kurallar.ts';
import { kaynagiOkuyabilir, kayitKademeGecmisi } from './kademe.ts';
import * as sg from './sorgular/gecikme/sorgular.ts';

// 4319: gecikme tablosu servisi. Görünürlük Açık takipler ve Gecikenlerim ile aynıdır (gecikme-kurallar.ts); satırı göremeyen 403 alır,
// kaydın var olup olmadığını öğrenmez.

const YONETICI: Islem = 'bildirim.kademe-yonet';
const kapanisNedeni = (n: string | null): GecikmeKapanisNedeni | null =>
  n !== null && (GECIKME_KAPANIS_NEDENLERI as readonly string[]).includes(n) ? (n as GecikmeKapanisNedeni) : null;

// Aksiyon sorumlusu olabilenler: etkin, girişli ve satırı görebilen kişiler (Risk g1: yoksa başlık ve metin yetkisize açılırdı).
async function sorumluOlabilenler(db: Db, kaynak: KademeKaynagi, takip: sg.TakipBilgisi | null): Promise<number[]> {
  const okumaIslemleri = KADEME_KAYNAKLARI[kaynak].okumaIslemleri as readonly Islem[];
  return [...await kisilerinIslemleri(db)]
    .filter(([id, islemler]) => gecikmeyiGorebilir({ yonetici: islemler.includes(YONETICI), kaynagiOkur: okumaIslemleri.some((i) => islemler.includes(i)), kisiId: id, takip }))
    .map(([id]) => id);
}

export async function gecikmeKaydi(db: Db, kullanici: Kullanici, s: GecikmeSorgusu, simdi: Date = new Date()): Promise<GecikmeKaydiCevabi> {
  const takip = await sg.takip(db, s.kaynak, s.kayit);
  const gorebilir = gecikmeyiGorebilir({ yonetici: kullanici.islemler.includes(YONETICI), kaynagiOkur: kaynagiOkuyabilir(kullanici, s.kaynak), kisiId: kullanici.id, takip });
  if (!gorebilir) throw yetkiYok();
  const g = await sg.gecikme(db, s.kaynak, s.kayit);
  if (takip === null && g === null) throw bulunamadi();
  const aksiyonlar = g === null ? [] : await sg.aksiyonlar(db, s.kaynak, s.kayit);
  const kimdeIdleri = takip === null ? [] : [...new Set([...takip.yapanlar, ...(takip.kademe >= 4 ? takip.ustler : [])])];

  const sorumluIdleri = await sorumluOlabilenler(db, s.kaynak, takip);
  const bugun = tesisGunu(simdi);
  const adlar = await kisiAdlari(db, [...kimdeIdleri, ...sorumluIdleri, ...aksiyonlar.flatMap((a) => [a.sorumlu_id, a.yazan_id]), ...(g?.degistiren_id == null ? [] : [g.degistiren_id])]);
  const ad = (id: number | null): string | null => (id === null ? null : adlar.get(id) ?? null);

  return {
    kaynak: s.kaynak, kayit: s.kayit,
    no: takip?.no ?? g?.no ?? '', baslik: takip?.baslik ?? g?.baslik ?? '', sonGun: takip === null ? g?.son_gun ?? null : takip.son_gun,
    kademe: takip?.kademe ?? null, gecikmeGun: takip?.gecikme_gun ?? null, kimde: kimdeIdleri.flatMap((id) => adlar.get(id) ?? []),
    acik: takip !== null,
    kokNeden: g?.kok_neden != null && gecikmeNedeniMi(g.kok_neden) ? g.kok_neden : null,
    oneri: gecikmeOnerisi(s.kaynak),
    aciklama: g?.aciklama ?? '', surum: g?.surum ?? null, degistiren: ad(g?.degistiren_id ?? null), degisti: g?.degisti ?? null,
    acildi: g?.acildi ?? null, kapandi: g?.kapandi ?? null, kapanisNedeni: kapanisNedeni(g?.kapanis_nedeni ?? null),
    aksiyonlar: aksiyonlar.map((a) => ({
      id: a.id, metin: a.metin, sorumluId: a.sorumlu_id, sorumlu: ad(a.sorumlu_id), hedef: a.hedef, yapildi: a.yapildi, hedefGecti: hedefGecti(a.hedef, a.yapildi, bugun),
      yazan: ad(a.yazan_id), yazildi: a.yazildi, surum: a.surum,
    })),
    defter: (await kayitKademeGecmisi(db, s.kaynak, s.kayit)).map((d) => ({ kademe: d.kademe, an: d.an, bildirildi: d.bildirildi, aliciSayisi: d.aliciSayisi })),
    sorumlular: sorumluIdleri.flatMap((id) => { const a = adlar.get(id); return a === undefined ? [] : [{ id, ad: a }]; }).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')),
    // Satırı gören, iş açıkken yazar (neden, açıklama, aksiyon, yapıldı).
    yazabilir: takip !== null,
  };
}

// --- Yazmalar: satırı gören yazar; iş kapandıysa (takip yok) 409. Takip satırı paylaşımlı, gecikme satırı yazmak için kilitlenir (Risk g5). ---

async function yazmaTakibi(db: Db, kullanici: Kullanici, kaynak: KademeKaynagi, kayit: string): Promise<sg.TakipBilgisi> {
  const takip = await sg.takipKilitle(db, kaynak, kayit);
  const gorebilir = gecikmeyiGorebilir({ yonetici: kullanici.islemler.includes(YONETICI), kaynagiOkur: kaynagiOkuyabilir(kullanici, kaynak), kisiId: kullanici.id, takip });
  // Kapanmış işi yalnız kademe yöneticisi görür; ona "iş kapandı", ötekine kaydın varlığı söylenmez.
  if (!gorebilir) throw yetkiYok();
  if (takip === null) throw cakisma('İş kapandı; gecikme kaydı artık değiştirilemez.');
  return takip;
}

// Satır yoksa (Gecikti'den önce ya da D3 doğumundan önce) ilk yazma açar; sürüm 1'dir.
async function satiriAc(db: Db, kaynak: KademeKaynagi, kayit: string, takip: sg.TakipBilgisi): Promise<number> {
  const mevcut = await sg.kilitle(db, kaynak, kayit);
  if (mevcut !== null) return mevcut.surum;
  await sg.ac(db, kaynak, kayit, takip);
  return (await sg.kilitle(db, kaynak, kayit))?.surum ?? 1;
}

export async function gecikmeNedeniYaz(db: Db, kullanici: Kullanici, g: GecikmeNedenYazGovdesi): Promise<GecikmeKaydiCevabi> {
  const hata = gecikmeNedenHatasi(g.kokNeden, g.aciklama);
  if (hata !== null) throw dogrulama(hata.mesaj, hata.alan);
  const takip = await yazmaTakibi(db, kullanici, g.kaynak, g.kayit);
  const surum = await satiriAc(db, g.kaynak, g.kayit, takip);
  // İstemci satırı yokken null gönderir; o arada başkası açtıysa sürüm tutmaz.
  if ((g.surum ?? 1) !== surum || !(await sg.nedenYaz(db, g.kaynak, g.kayit, g.kokNeden, g.aciklama, surum, kullanici.id))) throw eskiSurum();
  return gecikmeKaydi(db, kullanici, g);
}

export async function gecikmeAksiyonuEkle(db: Db, kullanici: Kullanici, g: GecikmeAksiyonEkleGovdesi): Promise<GecikmeKaydiCevabi> {
  const takip = await yazmaTakibi(db, kullanici, g.kaynak, g.kayit);
  if (!(await sorumluOlabilenler(db, g.kaynak, takip)).includes(g.sorumluId)) throw dogrulama('Sorumlu etkin olmalı ve bu kaydı görebilmeli.', 'sorumluId');
  await satiriAc(db, g.kaynak, g.kayit, takip);
  await sg.aksiyonEkle(db, g.kaynak, g.kayit, g, kullanici.id);
  await sg.surumArtir(db, g.kaynak, g.kayit, kullanici.id);
  return gecikmeKaydi(db, kullanici, g);
}

export async function gecikmeAksiyonuIsaretle(db: Db, kullanici: Kullanici, id: number, g: GecikmeAksiyonYapildiGovdesi): Promise<GecikmeKaydiCevabi> {
  const a = await sg.aksiyonKilitle(db, id);
  if (a === null || !Object.hasOwn(KADEME_KAYNAKLARI, a.kaynak)) throw bulunamadi('Aksiyon bulunamadı.');
  const kaynak = a.kaynak as KademeKaynagi;
  await yazmaTakibi(db, kullanici, kaynak, a.kayit);
  if (!(await sg.aksiyonYapildi(db, id, g.yapildi, g.surum))) throw eskiSurum();
  await sg.surumArtir(db, kaynak, a.kayit, kullanici.id);
  return gecikmeKaydi(db, kullanici, { kaynak, kayit: a.kayit });
}

// --- Başka modüle özet (4318 haftalık rapor, 4324 OTD; disari.ts) ---

export interface GecikmeOzetiSatiri {
  kaynak: KademeKaynagi; kayit: string; kaynakAdi: string; grup: string; no: string; baslik: string; yol: string | null; sonGun: string | null;
  gecikmeGun: number | null; kokNeden: GecikmeNedeni | null; acildi: string; kapandi: string | null; kapanisNedeni: GecikmeKapanisNedeni | null;
}
export interface GecikmeOzeti {
  toplam: number;
  nedensiz: number;
  gruplar: { grup: string; sayi: number; nedensiz: number }[];
  // En eski son günden başlayarak en çok `enCok` satır.
  satirlar: GecikmeOzetiSatiri[];
}
export interface GecikmeOzetiSecenekleri {
  // Bu anda açık olan gecikmeler (geçmiş hafta için haftanın sonu); verilmezse şimdi.
  an?: Date;
  enCok?: number;
  kaynak?: KademeKaynagi;
  kayitlar?: readonly string[];
}

// Sayılar da satırlar da yalnız okuyanın kaynağını okuyabildiği gecikmelerdendir (Risk g2, 4318 n1); başka modül kendi süzgecini kurmaz.
// Gecikme günü ve yol takip sürerken takipten gelir (bugünkü değer), takip düşmüşse null.
export async function gecikmeOzeti(db: Db, kullanici: Kullanici, s: GecikmeOzetiSecenekleri = {}): Promise<GecikmeOzeti> {
  const kaynaklar = (s.kaynak === undefined ? KADEME_KAYNAK_ANAHTARLARI : [s.kaynak]).filter((k) => kaynagiOkuyabilir(kullanici, k));
  const kayitlar = await sg.anindaAcik(db, kaynaklar, s.an ?? new Date(), s.kayitlar ?? null);
  const satirlar = kayitlar.map((r): GecikmeOzetiSatiri => {
    const kaynak = r.kaynak as KademeKaynagi;
    return {
      kaynak, kayit: r.kayit, kaynakAdi: KADEME_KAYNAKLARI[kaynak].ad, grup: KADEME_KAYNAKLARI[kaynak].grup, no: r.no, baslik: r.baslik, yol: r.yol,
      sonGun: r.son_gun, gecikmeGun: r.gecikme_gun, kokNeden: r.kok_neden !== null && gecikmeNedeniMi(r.kok_neden) ? r.kok_neden : null,
      acildi: r.acildi, kapandi: r.kapandi, kapanisNedeni: kapanisNedeni(r.kapanis_nedeni),
    };
  });
  const gruplar = new Map<string, { grup: string; sayi: number; nedensiz: number }>();
  for (const r of satirlar) {
    const g = gruplar.get(r.grup) ?? { grup: r.grup, sayi: 0, nedensiz: 0 };
    g.sayi += 1;
    if (r.kokNeden === null) g.nedensiz += 1;
    gruplar.set(r.grup, g);
  }
  return {
    toplam: satirlar.length,
    nedensiz: satirlar.filter((r) => r.kokNeden === null).length,
    gruplar: [...gruplar.values()].sort((a, b) => b.sayi - a.sayi || a.grup.localeCompare(b.grup, 'tr')),
    satirlar: satirlar.slice(0, s.enCok ?? 10),
  };
}
