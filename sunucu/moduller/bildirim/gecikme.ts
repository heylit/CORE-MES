import type { Db } from '#cekirdek/db.ts';
import { bulunamadi, yetkiYok } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { GECIKME_KAPANIS_NEDENLERI, type GecikmeKapanisNedeni, type GecikmeKaydiCevabi, type GecikmeSorgusu } from '#paylasilan/sozlesme/bildirim-gecikme.ts';
import { KADEME_KAYNAKLARI } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { gecikmeNedeniMi } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import { kisiAdlari, kisilerinIslemleri } from '../kisiler/disari.ts';
import { gecikmeOnerisi, gecikmeyiGorebilir } from './gecikme-kurallar.ts';
import { kaynagiOkuyabilir, kayitKademeGecmisi } from './kademe.ts';
import * as sg from './sorgular/gecikme/sorgular.ts';

// 4319: gecikme tablosu servisi. Görünürlük Açık takipler ve Gecikenlerim ile aynıdır (gecikme-kurallar.ts); satırı göremeyen 403 alır,
// kaydın var olup olmadığını öğrenmez.

const YONETICI: Islem = 'bildirim.kademe-yonet';
const kapanisNedeni = (n: string | null): GecikmeKapanisNedeni | null =>
  n !== null && (GECIKME_KAPANIS_NEDENLERI as readonly string[]).includes(n) ? (n as GecikmeKapanisNedeni) : null;

export async function gecikmeKaydi(db: Db, kullanici: Kullanici, s: GecikmeSorgusu): Promise<GecikmeKaydiCevabi> {
  const takip = await sg.takip(db, s.kaynak, s.kayit);
  const gorebilir = gecikmeyiGorebilir({ yonetici: kullanici.islemler.includes(YONETICI), kaynagiOkur: kaynagiOkuyabilir(kullanici, s.kaynak), kisiId: kullanici.id, takip });
  if (!gorebilir) throw yetkiYok();
  const g = await sg.gecikme(db, s.kaynak, s.kayit);
  if (takip === null && g === null) throw bulunamadi();
  const aksiyonlar = g === null ? [] : await sg.aksiyonlar(db, s.kaynak, s.kayit);
  const kimdeIdleri = takip === null ? [] : [...new Set([...takip.yapanlar, ...(takip.kademe >= 4 ? takip.ustler : [])])];

  // Aksiyon sorumlusu seçenekleri: etkin, girişli ve satırı görebilen kişiler (Risk g1).
  const okumaIslemleri = KADEME_KAYNAKLARI[s.kaynak].okumaIslemleri as readonly Islem[];
  const sorumluIdleri = [...await kisilerinIslemleri(db)]
    .filter(([id, islemler]) => gecikmeyiGorebilir({ yonetici: islemler.includes(YONETICI), kaynagiOkur: okumaIslemleri.some((i) => islemler.includes(i)), kisiId: id, takip }))
    .map(([id]) => id);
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
      id: a.id, metin: a.metin, sorumluId: a.sorumlu_id, sorumlu: ad(a.sorumlu_id), hedef: a.hedef, yapildi: a.yapildi, yazan: ad(a.yazan_id), yazildi: a.yazildi, surum: a.surum,
    })),
    defter: (await kayitKademeGecmisi(db, s.kaynak, s.kayit)).map((d) => ({ kademe: d.kademe, an: d.an, bildirildi: d.bildirildi, aliciSayisi: d.aliciSayisi })),
    sorumlular: sorumluIdleri.flatMap((id) => { const a = adlar.get(id); return a === undefined ? [] : [{ id, ad: a }]; }).sort((a, b) => a.ad.localeCompare(b.ad, 'tr')),
    // Yazma uçları sonraki dilimde; yazabilen satırı gören ve iş açık olandır.
    yazabilir: takip !== null,
  };
}
