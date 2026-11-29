import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import { KM_YETERLILIK_OLCUM_SINIRI, type KmYeterlilikCevabi } from '#paylasilan/sozlesme/kalite-merkezi-yeterlilik.ts';
import { sistemAyariOku } from '../../ayarlar/disari.ts';
import * as studyoSorgulari from '../sorgular.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';
import * as sorgular from './sorgular.ts';

export async function resimYeterliligi(db: Db, resimId: number): Promise<KmYeterlilikCevabi> {
  const r = await studyoSorgulari.resim(db, resimId);
  if (r === null || !r.aktif) throw bulunamadi(STUDYO_ILETILER.resimYok);
  const satirlar = await sorgular.resimOlcumleri(db, resimId, KM_YETERLILIK_OLCUM_SINIRI);
  return {
    balonlar: satirlar.map((s) => ({ no: s.no, degerler: s.degerler, emirSayisi: s.emirSayisi, ilk: s.ilk, son: s.son, kirpildi: s.toplam > s.degerler.length })),
    esikler: {
      ppkEnAz: await sistemAyariOku(db, 'kalite-merkezi.yeterlilik-ppk-en-az'),
      enAzOlcum: await sistemAyariOku(db, 'kalite-merkezi.yeterlilik-en-az-olcum'),
    },
  };
}
