import type { Db } from '#cekirdek/db.ts';
import type { LogoProjeAynaCevabi, LogoProjeAynaKumesi, LogoProjeAynaSatiri } from '#paylasilan/sozlesme/logo.ts';
import { sistemAyariOku } from '../ayarlar/disari.ts';
import { projeKodHaritasi } from '../projeler/disari.ts';
import { projeKoduCoreBicimi } from './logodan-alma-kurallari.ts';
import { aramaKatla, projeAynaKumesi } from './secim-listeleri/kurallar.ts';
import { SOZLUK_AYARI } from './secim-listeleri/servis.ts';
import * as ss from './secim-listeleri/sorgular.ts';
import * as s from './sorgular.ts';

// 4611: Projeler > "Logo'da eksik". Kaynak, seçim listesi okumasının saatte bir yenilediği Logo proje aynasıdır (Logo'ya istek atılmaz).
// CORE karşılığı: Logo kaydına bağlı proje (giden kutusu), yoksa aynı kodlu proje. Proje sayısı küçüktür (aynada en çok 50 000, sayfa
// sınırı): küme, arama ve sayfa bellekte; CORE projesi başka modülün tablosu olduğundan SQL'de birleştirilmez.
const KUME_SIRASI: Readonly<Record<LogoProjeAynaKumesi, number>> = { eksik: 0, bagla: 1, core: 2, pasif: 3 };

export async function logoProjeAynasi(
  db: Db, q: { ara: string; kume: LogoProjeAynaKumesi | ''; sayfa: number; sayfaBoyu: number },
): Promise<LogoProjeAynaCevabi> {
  const [acik, okuma, logo, gidenler, kodlar] = [
    (await sistemAyariOku(db, SOZLUK_AYARI)) === true, await ss.okumaDurumu(db, 'proje'), await ss.logoProjeleri(db),
    await s.projeGidenleri(db), await projeKodHaritasi(db),
  ];
  const idle = new Map([...kodlar.values()].map((p) => [p.id, p]));
  const bag = new Map(gidenler.map((g) => [g.logoKayitNo, idle.get(g.belgeNo) ?? null]));
  const tum: LogoProjeAynaSatiri[] = logo.map((p) => {
    const bagli = bag.get(String(p.logoKayitNo)) ?? null;
    const ayni = bagli === null ? kodlar.get(projeKoduCoreBicimi(p.kod)) ?? null : null;
    const ozet = (x: { id: number; kod: string; ad: string } | null) => (x === null ? null : { projeId: x.id, kod: x.kod, ad: x.ad });
    return {
      logoKayitNo: p.logoKayitNo, kod: p.kod, ad: p.ad, aktif: p.aktif, logoDegisme: p.logoDegisme,
      kume: projeAynaKumesi({ aktif: p.aktif, bagli: bag.has(String(p.logoKayitNo)), ayniKodlu: ayni !== null }),
      core: ozet(bagli), bagla: ozet(ayni),
    };
  });
  const aranan = aramaKatla(q.ara);
  const uyan = aranan === '' ? tum : tum.filter((r) => aramaKatla([r.kod, r.ad ?? '', r.core?.kod ?? ''].join(' ')).includes(aranan));
  const sayi = (k: LogoProjeAynaKumesi) => uyan.filter((r) => r.kume === k).length;
  const suzulmus = (q.kume === '' ? uyan : uyan.filter((r) => r.kume === q.kume))
    .sort((a, b) => KUME_SIRASI[a.kume] - KUME_SIRASI[b.kume] || a.kod.localeCompare(b.kod, 'tr') || a.logoKayitNo - b.logoKayitNo);
  return {
    acik,
    sonOkuma: okuma === null ? null : okuma.sonOkumaAn.toISOString(),
    satirlar: suzulmus.slice((q.sayfa - 1) * q.sayfaBoyu, q.sayfa * q.sayfaBoyu),
    toplam: suzulmus.length,
    sayfa: q.sayfa,
    sayfaBoyu: q.sayfaBoyu,
    kumeler: [{ deger: '', sayi: uyan.length }, ...(['eksik', 'bagla', 'core', 'pasif'] as const).map((k) => ({ deger: k, sayi: sayi(k) }))],
  };
}
