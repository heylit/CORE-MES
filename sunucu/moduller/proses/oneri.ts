import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { BAKILMAMA_NEDENLERI } from '#paylasilan/sozlesme/proses-kural.ts';
import type { BakilmamaNedeni, OperasyonOnerileriCevabi, OperasyonOnerisi, operasyonOnerileriSorgusu } from '#paylasilan/sozlesme/proses-kural.ts';
import { malzemeOzellikOzeti } from '../geometri/disari.ts';
import { aktifIstasyonlar, operasyonTipleri } from '../istasyonlar/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { kuralEslesmesi, type OneriSekli } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

type Sorgu = ReturnType<typeof operasyonOnerileriSorgusu.parse>;

// Özellikten operasyon önerisi (4406, CAPP K2, madde 4). Metin ve sertifika formdan gelir (kayıtlı ön rota değil: kullanıcı henüz
// kaydetmemiş olabilir). Şekil malzemenin seçili 3B modelinden; kartsız parçada yalnız metin ve sertifika kuralları değerlendirilir.
// Sonuç saklanmaz, hiçbir şey yazılmaz. Pasif kural ve tipi kullanımdan kalkmış kural öneri vermez ve kural sayısına girmez.
export async function operasyonOnerileri(db: Db, s: Sorgu): Promise<OperasyonOnerileriCevabi> {
  let sekil: OneriSekli = { tip: null, ozellik: null, tanima: null, cep: null, serbestYuzeyYuzde: null };
  let sekilDurumu: OperasyonOnerileriCevabi['sekil'] = 'kartsiz';
  if (s.malzemeNo !== undefined) {
    if (!(await malzemeOzetleri(db, [s.malzemeNo])).has(s.malzemeNo)) throw bulunamadi('Malzeme kartı bulunamadı.');
    const g = await malzemeOzellikOzeti(db, s.malzemeNo);
    sekil = { tip: g.tip, ozellik: g.ozellik, tanima: g.tanima, cep: g.cep, serbestYuzeyYuzde: g.serbestYuzeyYuzde };
    sekilDurumu = g.durum;
  }
  const tipler = new Map((await operasyonTipleri(db)).map((t) => [t.id, t]));
  const kurallar = (await sorgular.operasyonKurallari(db)).filter((k) => k.aktif && tipler.has(k.operasyonTipiId));
  // Pasif istasyon varsayılan olarak verilmez (ön rota seçenekleriyle aynı, 4313-8 m3).
  const istasyonlar = new Set((await aktifIstasyonlar(db)).map((i) => i.id));
  const metinler = { hamMalzeme: s.hamMalzeme ?? null, sartnameNotu: s.sartnameNotu ?? null, notlar: s.notlar ?? null };
  const sertifikalar = s.sertifika === undefined ? [] : Array.isArray(s.sertifika) ? s.sertifika : [s.sertifika];
  const bakilmayan = new Map<BakilmamaNedeni, number>();
  const oneriler: OperasyonOnerisi[] = [];
  for (const k of kurallar) {
    const sonuc = kuralEslesmesi({ kosul: k.kosul, esik: k.esik === null ? null : Number(k.esik), deger: k.deger }, sekil, metinler, sertifikalar);
    if (sonuc.tur === 'degerlendirilmedi') bakilmayan.set(sonuc.neden, (bakilmayan.get(sonuc.neden) ?? 0) + 1);
    if (sonuc.tur !== 'tuttu') continue;
    const t = tipler.get(k.operasyonTipiId)!;
    oneriler.push({
      kuralId: k.id, sira: k.sira, tanim: k.tanim ?? t.ad, neden: sonuc.neden,
      operasyonTipi: {
        id: t.id, kod: t.kod, ad: t.ad, grup: t.grup,
        varsayilanIstasyonId: t.varsayilanIstasyonId !== null && istasyonlar.has(t.varsayilanIstasyonId) ? t.varsayilanIstasyonId : null,
      },
    });
  }
  const bakilmayanlar = BAKILMAMA_NEDENLERI.flatMap((neden) => { const sayi = bakilmayan.get(neden); return sayi === undefined ? [] : [{ neden, sayi }]; });
  return {
    sekil: sekilDurumu, kuralSayisi: kurallar.length, degerlendirilmeyen: bakilmayanlar.reduce((t, b) => t + b.sayi, 0), bakilmayanlar, oneriler,
  };
}

