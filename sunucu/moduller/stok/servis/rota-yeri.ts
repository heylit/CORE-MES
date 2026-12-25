import type { Db } from '#cekirdek/db.ts';
import { ADIM_YERI_TURLERI, isEmriYerleri } from '../../rota/disari.ts';
import { adimKokleri, emirAdimlari, type EmirAdimi, kabulEdilenKaliteAdimlari, usttenGelenOnculler } from '../../uretim-emirleri/disari.ts';
import * as sorgular from '../sorgular.ts';
import { akisAraAlanlari } from '../sorgular/uretim-akisi/sorgular.ts';

// 4248 R (D7c), 4338: adımın rota yerleri, emrin rota kopyasından (rota_is_emri_yeri). Rotada seçilen yer her zaman geçer.
// - Giriş: adımın giriş yeri; yoksa tek öncülü (fason değilse) parçayı bıraktığı yerden verir: öncülün çıkış yeri, yoksa istasyonu.
//   İlk adım, dal başı, birleşen adım (birden çok öncül), fason ya da istasyonsuz öncülde adımın kendi istasyonu.
// - Nereye: adımın çıkış yeri; yoksa sonraki adım fasonsa firma (sonrakiFasonIsEmriId), sonraki adımın giriş yeri seçiliyse o, yoksa
//   adımın kendi istasyonu (parça istasyonda kalır, sonraki adım oradan alır). Son adımda çıkış yeri yoksa yok.
// - Tüketim adayları (STK-UA6 genişlemesi): adımın giriş yeri ve öncüllerin çıkış yeri, yalnız istasyon ve ara alan türünde (depo türü
//   rota yeri yalnız varsayılandır, tüketimde aday değil; Risk g). Çıkış yeri seçilmemiş öncülün istasyonu ayrı listededir: orada
//   yalnız emrin partisi alınır (4338 Risk r1; aynı istasyondaki başka emrin partisiz parçası bu emre düşülmez).
//   Kolun ilk adımı ve tekrar adımı başka adımın işini sürdürür (4728): parça o adımın öncüllerinde de aranır; ustEmirler parçayı
//   bırakan üst emirlerdir, onların partisi ve bıraktığı miktar da bu adımın girdisidir.
//   oncekiAdimlar: parçayı bu adıma bırakan adımlar; istasyonunda, parçanın onun istasyonunda arandığını söyler. O adım parçanın hâlini
//   değiştirmediyse parça ondan öncekinin yerindedir (4743, tasinanEkKonumlari).
// - Rota içi hedefler: çıkış yeri seçiliyse yalnız o (4248 R); değilse Nereye ve sonraki (fason olmayan) adımın girişi ya da istasyonu.
// Kopya okunurken konum bugün kullanımda ve türü izinli değilse yok sayılır, bugünkü kurala düşülür (Risk j).
export interface AdimRotaYeri {
  girisKonumId: number | null;
  nereyeKonumId: number | null;
  sonrakiFasonIsEmriId: number | null;
  tuketimKonumlari: number[];
  oncekiIstasyonKonumlari: number[];
  rotaIciHedefler: number[];
  ustEmirler: number[];
  oncekiAdimlar: { isEmriId: number; uretimEmriId: number; istasyonunda: boolean }[];
}
const TUKETIM_TURLERI: readonly string[] = ['istasyon', 'ara_alan'];

// Adımın öncülleri aynı emirde aranır (Risk r3: başka emirdeki adım öncül sayılmaz; kolun üst emirdeki kökü adimKokleri'nden gelir). Listesiz (eski) adımda öncül bir önceki sıradır.
// gecilmeyen: parçanın geçmediği adımlar (kabul edilmiş hatalı kaydın kalite adımı) ve yerine geçen hatalı adım; parça onun yerindedir.
function oncullerBul(sirali: readonly EmirAdimi[], i: number, gecilmeyen: ReadonlyMap<number, number>): EmirAdimi[] {
  return [...new Set(dogrudanOnculler(sirali, i).map((p) => sirali.find((x) => x.isEmriId === gecilmeyen.get(p.isEmriId)) ?? p))];
}
function dogrudanOnculler(sirali: readonly EmirAdimi[], i: number): EmirAdimi[] {
  const a = sirali[i]!;
  if (a.onculIsEmriIdleri === null) {
    const p = sirali[i - 1];
    return p?.uretimEmriId === a.uretimEmriId ? [p] : [];
  }
  return a.onculIsEmriIdleri.flatMap((id) => sirali.find((x) => x.isEmriId === id && x.uretimEmriId === a.uretimEmriId) ?? []);
}

export async function adimRotaYerleri(db: Db, adimlar: readonly { isEmriId: number; uretimEmriId: number }[]): Promise<Map<number, AdimRotaYeri>> {
  if (adimlar.length === 0) return new Map();
  const kokler = await adimKokleri(db, adimlar.map((a) => a.isEmriId));
  const emirler = [...new Set([...adimlar.map((a) => a.uretimEmriId), ...kokler.map((k) => k.kokEmirId)])];
  // 5019: dallı rotada bölünen işin birleşme adımına, üst emirde yapılmış dalın parçası da gelir.
  const okunan = await emirAdimlari(db, emirler);
  const dallilar = new Set(okunan.flatMap((a) => (a.onculIsEmriIdleri === null ? [] : [a.isEmriId])));
  const ustten = await usttenGelenOnculler(db, adimlar.filter((a) => dallilar.has(a.isEmriId)));
  const kabuller = await kabulEdilenKaliteAdimlari(db, emirler);
  const gecilmeyen = new Map(kabuller.map((k) => [k.kaliteIsEmriId, k.hataliIsEmriId]));
  const oteki = [...new Set([...kabuller.map((k) => k.hataliEmirId), ...ustten.map((u) => u.oncul.uretimEmriId)])].filter((id) => !emirler.includes(id));
  const sirali = oteki.length === 0 ? okunan : await emirAdimlari(db, [...emirler, ...oteki]);
  const kopya = new Map((await isEmriYerleri(db, sirali.map((a) => a.isEmriId))).map((y) => [y.isEmriId, y]));
  const konumIdleri = [...new Set([...kopya.values()].flatMap((y) => [y.girisKonumId, y.cikisKonumId]).filter((x): x is number => x !== null))];
  const turu = new Map((await sorgular.teslimUclari(db, konumIdleri)).filter((k) => k.aktif && ADIM_YERI_TURLERI.includes(k.tur)).map((k) => [k.konumId, k.tur]));
  const yer = (id: number | null | undefined): number | null => (id != null && turu.has(id) ? id : null);
  const istasyonlar = [...new Set(sirali.flatMap((a) => (a.istasyonId === null ? [] : [a.istasyonId])))];
  const istKonum = new Map((istasyonlar.length === 0 ? [] : await sorgular.istasyonKonumlari(db, istasyonlar)).map((r) => [r.istasyonId, r.konumId]));
  const istasyonu = (a: { istasyonId: number | null }): number | null => (a.istasyonId === null ? null : istKonum.get(a.istasyonId) ?? null);
  const tuketilir = (x: number | null): x is number => x !== null && TUKETIM_TURLERI.includes(turu.get(x) ?? '');
  const istenen = new Set(adimlar.map((a) => a.isEmriId));
  const sonuc = new Map<number, AdimRotaYeri>();
  sirali.forEach((a, i) => {
    if (!istenen.has(a.isEmriId)) return;
    const b = sirali[i + 1];
    const sonraki = b?.uretimEmriId === a.uretimEmriId ? b : undefined;
    const onculler = oncullerBul(sirali, i, gecilmeyen);
    const kendiKokleri = kokler.filter((k) => k.isEmriId === a.isEmriId);
    const usttenGelen = ustten.filter((u) => u.isEmriId === a.isEmriId).map((u) => u.oncul);
    const kaynaklar = [...new Set([...onculler, ...kendiKokleri.flatMap((k) => oncullerBul(sirali, sirali.findIndex((x) => x.isEmriId === k.kokIsEmriId), gecilmeyen)),
      ...usttenGelen.flatMap((p) => sirali.find((x) => x.isEmriId === p.isEmriId) ?? [])])];
    const tekOncul = onculler.length === 1 && !onculler[0]!.fason ? onculler[0]! : null;
    const giris = yer(kopya.get(a.isEmriId)?.girisKonumId);
    const cikis = yer(kopya.get(a.isEmriId)?.cikisKonumId);
    const kendi = istasyonu(a);
    const oncekiCikis = (p: EmirAdimi): number | null => yer(kopya.get(p.isEmriId)?.cikisKonumId);
    const istasyonunda = (p: EmirAdimi): boolean => giris === null && !p.fason && oncekiCikis(p) === null;
    const sonrakiSecili = sonraki === undefined || sonraki.fason ? null : yer(kopya.get(sonraki.isEmriId)?.girisKonumId);
    const nereye = cikis ?? (sonraki === undefined || sonraki.fason ? null : sonrakiSecili ?? kendi);
    const sonrakiYeri = sonraki === undefined || sonraki.fason ? null : sonrakiSecili ?? istasyonu(sonraki);
    sonuc.set(a.isEmriId, {
      girisKonumId: giris ?? (tekOncul === null ? null : oncekiCikis(tekOncul) ?? istasyonu(tekOncul)) ?? kendi,
      nereyeKonumId: nereye,
      sonrakiFasonIsEmriId: cikis === null && sonraki?.fason === true ? sonraki.isEmriId : null,
      tuketimKonumlari: [...new Set([giris, ...kaynaklar.map(oncekiCikis)].filter(tuketilir))],
      oncekiIstasyonKonumlari: [...new Set(kaynaklar.flatMap((p) => (istasyonunda(p) ? istasyonu(p) ?? [] : [])))].filter((k) => k !== kendi),
      rotaIciHedefler: [...new Set((cikis !== null ? [cikis] : [nereye, sonrakiYeri]).filter((x): x is number => x !== null))],
      ustEmirler: [...new Set([...kendiKokleri.map((k) => k.kokEmirId), ...usttenGelen.map((p) => p.uretimEmriId)])].filter((id) => id !== a.uretimEmriId),
      oncekiAdimlar: kaynaklar.map((p) => ({ isEmriId: p.isEmriId, uretimEmriId: p.uretimEmriId, istasyonunda: istasyonunda(p) })),
    });
  });
  return sonuc;
}
// Önceki adımın parçasının istasyonu dışında bırakıldığı yerler: rotada seçilen yer (istasyon, ara alan) ve akıştan bırakılan ara alan.
export async function birakilanYerler(db: Db, adim: { isEmriId: number; uretimEmriId: number }): Promise<number[]> {
  const rota = (await adimRotaYerleri(db, [adim])).get(adim.isEmriId);
  const araAlanlar: number[] = [];
  for (const id of [adim.uretimEmriId, ...rota?.ustEmirler ?? []]) araAlanlar.push(...await akisAraAlanlari(db, id));
  return [...new Set([...rota?.tuketimKonumlari ?? [], ...araAlanlar])];
}
