import type { Db } from '#cekirdek/db.ts';
import { adimArdillari } from './kurallar.ts';
import * as s from './sorgular.ts';
import { sayilmisAdimlar } from './sorgular/elle-hareket/sorgular.ts';

// 5007: stok, sayılmış parçanın teslimini sayım düşmeden geri almaz; yazısı işi, operasyonu ve sayımın nerede düşeceğini söyler.
// terminal: operasyon sürüyor. akis: Üretim akışındaki Düzelt (elle-hareket.ts). kalite, smartes, gecmis: Düzelt'in açmadığı sayımlar.
export interface SayimDusmeYolu {
  emirNo: string; opNo: number; yer: 'terminal' | 'akis' | 'kalite' | 'smartes' | 'gecmis'; kapanisKilitli: boolean;
  // Sayılmış son operasyondan bu operasyona: sonraki operasyon girenden fazlasını işlemiş kalmasın diye bu sırayla düşer.
  dusurulecekOplar: number[];
}

// Parçayı sayan operasyon: istasyonda sayılmış, parçanın çıktığı operasyondan sonraki ilk operasyon. Emirler verilen sırayla denenir.
export async function sayimDusmeYolu(db: Db, emirler: readonly number[], yer: { istasyonId: number | null; oncekiOpNo: (emirId: number) => Promise<number | null> }): Promise<SayimDusmeYolu | null> {
  if (emirler.length === 0) return null;
  const sayilmis = await sayilmisAdimlar(db, emirler);
  const adimlar = await s.isEmirleriGetir(db, [...new Set(sayilmis.map((x) => x.uretimEmriId))]);
  for (const emirId of emirler) {
    const sayilan = new Map(sayilmis.filter((x) => x.uretimEmriId === emirId).map((x) => [x.isEmriId, x]));
    if (sayilan.size === 0) continue;
    const kendi = adimlar.filter((a) => a.uretimEmriId === emirId).sort((a, b) => a.sira - b.sira);
    const emir = await s.ustEmirBul(db, emirId);
    if (emir === null) continue;
    const kapanisKilitli = (await s.kapanisBul(db, emirId))?.durum === 'tamam';
    const oncekiOpNo = await yer.oncekiOpNo(emirId);
    const oncekiSira = kendi.find((a) => a.opNo === oncekiOpNo)?.sira ?? 0;
    const adaylar = kendi.filter((a) => a.sira > oncekiSira && sayilan.get(a.id)?.kaliteAdimi === false);
    const adim = adaylar.find((a) => a.istasyonId === yer.istasyonId) ?? adaylar[0];
    if (adim === undefined) {
      const kalite = kendi.find((a) => sayilan.get(a.id)?.kaliteAdimi === true);
      if (kalite !== undefined) return { emirNo: emir.emirNo, opNo: kalite.opNo, yer: 'kalite', kapanisKilitli, dusurulecekOplar: [] };
      continue;
    }
    const satir = sayilan.get(adim.id)!;
    const sonrakiler = adimArdillari(kendi, adim.id).flatMap((id) => { const a = kendi.find((x) => x.id === id); return a !== undefined && sayilan.has(id) ? [a] : []; });
    const dusurulecekOplar = [...sonrakiler.sort((a, b) => b.sira - a.sira), adim].map((a) => a.opNo);
    const acilan = satir.adet > satir.smartes + satir.gecmis;
    const suruyor = emir.durum === 'basladi' && adim.durum === 'calisiyor' && sonrakiler.length === 0;
    return {
      emirNo: emir.emirNo, opNo: adim.opNo, kapanisKilitli, dusurulecekOplar,
      yer: !acilan ? (satir.smartes > 0 ? 'smartes' : 'gecmis') : suruyor && !kapanisKilitli ? 'terminal' : 'akis',
    };
  }
  return null;
}
