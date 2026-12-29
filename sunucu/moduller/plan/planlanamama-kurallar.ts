import type { PlanlanamamaNedeni } from '#paylasilan/sozlesme/plan.ts';

// 2780: yerleşmeyen işin tek ve somut nedeni. Metin tek cümledir, tek kaynak ya da istasyon adı taşır; "ya da" ile birden çok olasılık
// yazılmaz. Ölçülemeyen neden "bilinmiyor"dur, tahmin yazılmaz. Planlanabilirlik sayfası (2779) aynı kodları okur.
export interface PlanlanamamaHedefi { tur: 'istasyon' | 'makine' | 'kisi' | 'is-merkezi'; id: number; ad: string }
// onculAnahtari: motorun beklediği öncül (motorun iş anahtarı); başka emrin adımı da olabilir.
// anilan: metinde hedeften başka adı ya da sayısı geçen kaynaklar; biri kullanıcıya kapalıysa neden yazılmaz.
export interface YerlesmemeNedeni { kod: PlanlanamamaNedeni; metin: string; hedef: PlanlanamamaHedefi | null; anilan?: readonly PlanlanamamaHedefi[]; onculAnahtari?: string }

const anarak = (n: YerlesmemeNedeni, anilan: readonly PlanlanamamaHedefi[]): YerlesmemeNedeni => ({ ...n, anilan });
export const yerlesmemeNedeni = (kod: PlanlanamamaNedeni, metin: string, hedef: PlanlanamamaHedefi | null = null): YerlesmemeNedeni => ({ kod, metin, hedef });

// Kimliği tam sayı olmayan kaynak (motorun fasoncu ya da kişi tezgâhı) hedef olmaz.
export function hedef(tur: PlanlanamamaHedefi['tur'], id: unknown, ad: string | null | undefined): PlanlanamamaHedefi | null {
  const n = Number(id);
  return Number.isInteger(n) && n > 0 ? { tur, id: n, ad: ad ?? String(n) } : null;
}

// 3050 a: bekletme durum değil işarettir; bekleyen emrin yeri olan adımı yerinde kalır, yeri olmayanı motor yerleştirmez.
export const EMIR_BEKLEMEDE = yerlesmemeNedeni('emir-beklemede', 'Emir beklemede; bekletme kaldırılınca motor yerleştirir.');
// 4730: hedefi 0 olan adımın işleyeceği parça yoktur; hazırlık süresi yazılı olsa da makineyi tutmaz, plana yazılmaz, ötekileri durdurmadan
// yerleşmemiş kalır. Hedef sağlam yazıldıkça her okumada yeniden hesaplanır: adım kendiliğinden plana döner.
export const hedefsizMi = (i: { durum: string; adet: number; adimAdedi?: number }): boolean => i.durum === 'planli' && (i.adimAdedi ?? i.adet) === 0;
export const hedefYok = (sifirlayanOp: number | null | undefined) => yerlesmemeNedeni('hedef-yok', sifirlayanOp == null
  ? 'Adımın işleyeceği parça yok (hedef 0); parça gelince plana girer.'
  : `Önceki adım (OP ${String(sifirlayanOp)}) sağlam parça vermeden bitti, işlenecek parça yok (hedef 0); sağlam yazılınca plana girer.`);
export const NEDEN_OLCULEMEDI = yerlesmemeNedeni('bilinmiyor', 'Sunucu motoru yerleştiremedi; nedeni ölçülemedi.');
export const sureBos = (istasyon: PlanlanamamaHedefi | null) =>
  yerlesmemeNedeni('sure-bos', `Adımın ${istasyon === null ? '' : `${istasyon.ad} istasyonundaki `}işlem süresi girilmemiş.`, istasyon);
export const istasyonPasif = (istasyon: PlanlanamamaHedefi) => yerlesmemeNedeni('istasyon-pasif', `${istasyon.ad} istasyonu pasif.`, istasyon);
export const makineYok = (istasyon: PlanlanamamaHedefi) => yerlesmemeNedeni('makine-yok', `${istasyon.ad} istasyonunda aktif makine yok.`, istasyon);
export const yetkinKisiYok = (istasyon: PlanlanamamaHedefi) =>
  yerlesmemeNedeni('yetkin-kisi-yok', `${istasyon.ad} insanlı istasyonunda yetkin kişi tanımlı değil.`, istasyon);
// 4869, 4880: önceki adım sürüyor ama bitişi bilinmiyor (kaynağının vardiyası, süresi ya da kaynağı eksik); ardıl bekler.
export type SurenEksigi = 'makine' | 'kisi' | 'sure' | 'kaynak';
const SUREN_EKSIGI: Record<SurenEksigi, string> = {
  makine: 'vardiyası tanımsız tezgâhta', kisi: 'vardiyası seçilmemiş kişide', sure: 'işlem süresi girilmeden', kaynak: 'tezgâhı ya da kişisi seçilmeden',
};
export const surenOncul = (adim: string, eksik: SurenEksigi = 'makine') =>
  yerlesmemeNedeni('oncul', `Önceki adım (${adim}) ${SUREN_EKSIGI[eksik]} sürüyor; bitişi bilinmediği için bekliyor.`);
export const YETKI_DISI = yerlesmemeNedeni('yetki-disi', 'Adımın kaynakları görebildiğiniz kaynaklar dışında.');
// 686 a: kaynağı seçilmemiş ek adım; cümle eksik olanı söyler.
export const ekAdimSuresiz = yerlesmemeNedeni('ek-adaysiz', 'Ek adımın işlem süresi girilmemiş.');
export const ekAdimTezgahsiz = yerlesmemeNedeni('ek-adaysiz', 'Ek adımın operasyonuna bağlı, kullanımda olan tezgâh yok; kaynak seçin.');
export const ekAdimKaynaksiz = yerlesmemeNedeni('ek-adaysiz', 'Ek adımın kaynağı seçilmedi; kaynak seçin.');
export const PLANDA_YERSIZ = yerlesmemeNedeni('bilinmiyor', 'Kokpit planında yeri yok.');
export const PLANDAN_CIKTI = yerlesmemeNedeni('bilinmiyor', 'Plandan çıkarıldı.');
export const IS_EMRI_YOK = yerlesmemeNedeni('is-emri-yok', 'Emirde planlanacak iş emri yok.');
// Herkesin okuduğu kayda (plan defteri) kaynak, kişi ve iş merkezi adı yazılmaz: okuyanın yetkisi yazandan dar olabilir.
const ADSIZ: Partial<Record<PlanlanamamaNedeni, string>> = {
  'sure-bos': 'Adımın işlem süresi girilmemiş.', 'istasyon-pasif': 'Adımın istasyonu pasif.', 'makine-yok': 'Adımın istasyonunda aktif makine yok.',
  'makine-pasif': 'Adımın makinesi kullanımda değil.', 'kisi-pasif': 'Adımın kişisi kullanımda değil.', 'yetkin-kisi-yok': 'Adımın istasyonunda yetkin kişi tanımlı değil.',
  'kisi-vardiyasiz': 'Adımın yetkin kişisinin vardiyası çalışmaya yetmiyor.', 'takvim-yok': 'Adımın tezgâhının vardiyası yetmiyor.', 'is-merkezi-kapali': 'Adımın iş merkezinde açık vardiya yok.',
  ufuk: 'Adımın tezgâhlarında ufukta yer yok.',
};
export const adsizNeden = (n: YerlesmemeNedeni): string => (n.hedef === null && (n.anilan ?? []).length === 0 ? n.metin : ADSIZ[n.kod] ?? 'Adımın kaynağı uygun değil.');
export const istasyonYok = yerlesmemeNedeni('istasyon-yok', 'Adıma istasyon ya da kaynak atanmamış.');
export const kaynakPasif = (k: PlanlanamamaHedefi) => (k.tur === 'makine'
  ? yerlesmemeNedeni('makine-pasif', `${k.ad} makinesi kullanımda değil.`, k) : yerlesmemeNedeni('kisi-pasif', `${k.ad} kullanımda değil.`, k));
export const isMerkeziKapali = (merkez: PlanlanamamaHedefi) => yerlesmemeNedeni('is-merkezi-kapali', `${merkez.ad} iş merkezinde açık vardiya yok.`, merkez);
export const tezgahTakvimsiz = (makineler: readonly PlanlanamamaHedefi[]) => anarak(yerlesmemeNedeni('takvim-yok', makineler.length === 1
  ? `${makineler[0]!.ad} tezgâhının vardiyası tanımsız.` : `Aday tezgâhların hiçbirinin vardiyası tanımlı değil (${makineler.map((m) => m.ad).join(', ')}).`, makineler[0]!), makineler);
// Tek kişide düzeltme kişinin kendisinde, birden çok kişide istasyonun kişilerindedir.
export const kisiVardiyasiz = (kisi: PlanlanamamaHedefi) => yerlesmemeNedeni('kisi-vardiyasiz', `${kisi.ad} kişisinin vardiyası seçilmedi.`, kisi);
export const istasyonKisiVardiyasiz = (istasyon: PlanlanamamaHedefi, kisiler: readonly PlanlanamamaHedefi[]) => anarak(kisiler.length === 1
  ? yerlesmemeNedeni('kisi-vardiyasiz', `${istasyon.ad} istasyonundaki yetkin kişinin vardiyası seçilmedi.`, kisiler[0]!)
  : yerlesmemeNedeni('kisi-vardiyasiz', `${istasyon.ad} istasyonundaki yetkin ${String(kisiler.length)} kişinin hiçbirinin vardiyası seçilmedi.`, istasyon), [istasyon, ...kisiler]);
export const kisiMerkezdeKapali = (merkez: PlanlanamamaHedefi, istasyon: PlanlanamamaHedefi | null, kisiler: readonly PlanlanamamaHedefi[]) => anarak(kisiler.length === 1 || istasyon === null
  ? yerlesmemeNedeni('kisi-vardiyasiz', `${kisiler[0]!.ad} için seçilen vardiya ${merkez.ad} iş merkezinde açık değil.`, kisiler[0]!)
  : yerlesmemeNedeni('kisi-vardiyasiz', `${istasyon.ad} istasyonundaki yetkin ${String(kisiler.length)} kişinin hiçbiri ${merkez.ad} iş merkezinin açık vardiyalarında değil.`, istasyon), [merkez, ...kisiler]);
// B-2482-33: adımda insanlı istasyonun makinesi seçili; motor o makineye istasyonun vardiyalı yetkin kişisini ister. Düzeltme kişidedir
// (vardiya ya da yetkinlik); makine adı iletide kalır ki kullanıcı adımı tanısın.
export const insanliMakine = (makine: PlanlanamamaHedefi, istasyon: PlanlanamamaHedefi, yetkinVar: boolean) => anarak(yetkinVar
  ? yerlesmemeNedeni('kisi-vardiyasiz', `${makine.ad} makinesi insanlı ${istasyon.ad} istasyonunda; istasyondaki yetkin kişilerin hiçbirinin vardiyası seçilmemiş.`, istasyon)
  : yerlesmemeNedeni('yetkin-kisi-yok', `${makine.ad} makinesi insanlı ${istasyon.ad} istasyonunda; istasyonda yetkin kişi tanımlı değil.`, istasyon), [makine]);

// 5525: adımın kendi nedeni, önceki adımdan ve plandaki yerden bağımsız. Değerler ölçülmüş gelir; motor yerleşimi, taslak, canlı plan ve
// planlanamayan listesi aynı sonucu yazar. Seçenek: adımın yapılabileceği yer (ilki ana yeri, ötekiler rotadaki alternatifler).
export interface NedenKaynagi {
  hedef: PlanlanamamaHedefi; aktif: boolean; gorunur: boolean;
  // Makinenin vardiya takvimi var; kişide sayılmaz.
  takvimVar: boolean;
  // Kişinin bugünkü ya da ileri bir düzende vardiyası var; o vardiya seçeneğin iş merkezinde açık.
  vardiyali: boolean; merkezdeAcik: boolean;
}
export interface NedenSecenegi {
  istasyon: PlanlanamamaHedefi | null; istasyonAktif: boolean; insanli: boolean;
  merkez: { hedef: PlanlanamamaHedefi; acik: boolean } | null;
  // İstasyonun iş merkezi kullanıcının görebildikleri içinde.
  gorunur: boolean; sureVar: boolean;
  // Adımda adıyla seçilmiş makine ya da kişi.
  secili: NedenKaynagi | null;
  // İstasyonun makineleri, insanlı istasyonda yetkin kişileri.
  kaynaklar: readonly NedenKaynagi[];
}
// Sıra planlanabilirlik yuvalarınındır (süre, kaynak, takvim, kişi): kişi birini düzeltince sonraki eksiği görür.
function secenekNedeni(s: NedenSecenegi, uygun: (k: NedenKaynagi) => boolean = () => true): YerlesmemeNedeni | null {
  if (!s.sureVar) return sureBos(s.istasyon);
  if (s.secili === null && s.istasyon === null) return istasyonYok;
  if (s.istasyon !== null && !s.istasyonAktif) return istasyonPasif(s.istasyon);
  if (s.secili !== null && !s.secili.aktif) return kaynakPasif(s.secili.hedef);
  const insanliMakinesi = s.insanli && s.secili?.hedef.tur === 'makine' ? s.secili.hedef : null;
  const kaynaklar = (s.secili !== null && insanliMakinesi === null ? [s.secili] : s.kaynaklar).filter((k) => k.aktif && uygun(k));
  const kisili = s.secili?.hedef.tur === 'kisi' || s.insanli;
  if (kaynaklar.length === 0) {
    const ist = s.istasyon!;
    return insanliMakinesi !== null ? insanliMakine(insanliMakinesi, ist, false) : s.insanli ? yetkinKisiYok(ist) : makineYok(ist);
  }
  if (s.merkez !== null && !s.merkez.acik) return isMerkeziKapali(s.merkez.hedef);
  const hedefler = kaynaklar.map((k) => k.hedef);
  if (!kisili) return kaynaklar.some((k) => k.takvimVar) ? null : tezgahTakvimsiz(hedefler);
  if (!kaynaklar.some((k) => k.vardiyali)) {
    if (s.secili?.hedef.tur === 'kisi') return kisiVardiyasiz(s.secili.hedef);
    return insanliMakinesi !== null ? insanliMakine(insanliMakinesi, s.istasyon!, true) : istasyonKisiVardiyasiz(s.istasyon!, hedefler);
  }
  return s.merkez === null || kaynaklar.some((k) => k.merkezdeAcik) ? null : kisiMerkezdeKapali(s.merkez.hedef, s.istasyon, hedefler);
}
// Kısıtlı kullanıcının göremediği kaynak ne adıyla ne sayısıyla yazılır. Adım yalnız görünmeyen bir kaynakta yapılabiliyorsa neden yetkidir;
// görünen bir kaynağı da varsa motor işi görür, neden yerleşimdendir.
export function adimKendiNedeni(secenekler: readonly NedenSecenegi[]): YerlesmemeNedeni | null {
  const gorunen = (s: NedenSecenegi) => s.gorunur && s.secili?.gorunur !== false;
  if (secenekler.some((s) => gorunen(s) && secenekNedeni(s, (k) => k.gorunur) === null)) return null;
  if (secenekler.some((s) => secenekNedeni(s) === null)) {
    const motorda = secenekler.some((s) => s.sureVar && gorunen(s) && (s.secili !== null ? [s.secili] : s.kaynaklar).some((k) => k.aktif && k.gorunur));
    return motorda ? null : YETKI_DISI;
  }
  const ana = secenekler[0];
  if (ana === undefined) return istasyonYok;
  const n = secenekNedeni(ana);
  const kisiSayar = n?.kod === 'kisi-vardiyasiz' && ana.secili?.hedef.tur !== 'kisi';
  return !gorunen(ana) || (kisiSayar && ana.kaynaklar.some((k) => k.aktif && !k.gorunur)) ? YETKI_DISI : n;
}

// Motorun 'zaman' nedeni (aday tezgâh var, ufukta yer yok) aday tezgâhların ölçüsüyle ayrılır. Ölçüler motorun kendi derlemesindendir.
export interface ZamanAdayi {
  makine: PlanlanamamaHedefi | null;
  // Ufuk içinde tezgâhın işleme açık saati (vardiya takvimi, tatil ve kapalı gün düşülmüş).
  acikSaat: number;
  // İşin bu tezgâhta ayar ve işleme süresi, saat.
  sureSaat: number;
  // Tezgâhın işçi kısıtı ufkun hiçbir diliminde karşılanmıyor (yetkin kişi, grup personeli ya da ayarcı).
  personelYok: boolean;
  // İşleme süresi ve ufukta tezgâhın açık saatlerinde yetkin kişinin aralıksız bulunduğu en uzun süre, saat (5188). Kişi istemeyen tezgâhta null.
  kisi?: { gerekSaat: number; enUzunSaat: number } | null;
  // Hazırlık ayarcı isterse: hazırlığın süresi ve ufukta tezgâhın hazırlık dilimlerinde ayarcının kesintisiz bulunduğu en uzun süre, saat.
  ayarci?: { gerekSaat: number; enUzunSaat: number } | null;
  // Hazırlığın süresi ve ufukta tezgâhın kesintisiz bloklarının (vardiyaların molalar içindeki birleşimi) en uzun çalışma süresi, saat.
  blok?: { gerekSaat: number; enUzunSaat: number } | null;
}
// takvimSinirda: ölçünün takvimi motorun en çok büyüdüğü yerde (iki yıl). buyumeKesildi: sığmayan iş kaldı ama çözüm süre sınırı yüzünden
// takvimi büyütmedi.
export function zamanNedeni(g: { ufukGun: number; malzemeHazirSaat: number | null; adaylar: readonly ZamanAdayi[]; takvimSinirda?: boolean; buyumeKesildi?: boolean }): YerlesmemeNedeni {
  // 3501 a: takvim sığmayan iş için iki yıla kadar uzar (motor TAKVIM_ENCOK). O sınırda ölçülen neden ayardaki ufku değil iki yılı söyler:
  // kişinin bildiği "planlama ufku" ayardaki gündür, iletide başka bir gün sayısı aynı adla çıkmasın.
  const sinirda = g.takvimSinirda === true;
  // Takvim büyüseydi iş yerleşebilirdi: neden hesap süresidir, kişi onu ufuk ayarında aramasın (ufku büyütmek hesabı daha da uzatır).
  const kesik = g.buyumeKesildi === true ? ' Hesap süresi yetmediği için plan iki yıla kadar uzatılamadı; bu iş daha ileri bir tarihe yerleşebilirdi. Yöneticinize bildirin.' : '';
  const ufuk = sinirda ? 'önümüzdeki iki yılda' : `planlama ufkunda (${String(g.ufukGun)} gün)`;
  if (g.malzemeHazirSaat !== null && g.malzemeHazirSaat >= g.ufukGun * 24) return yerlesmemeNedeni('malzeme', `Malzemesi ${ufuk} karşılanmıyor.${kesik}`);
  const l = g.adaylar;
  if (l.length === 0) return NEDEN_OLCULEMEDI;
  const ad = (a: ZamanAdayi) => a.makine?.ad ?? 'aday tezgâh';
  const hepsiyle = (n: YerlesmemeNedeni, adlar: readonly ZamanAdayi[]): YerlesmemeNedeni =>
    (adlar.length > 1 ? { ...n, anilan: adlar.flatMap((a) => (a.makine === null ? [] : [a.makine])) } : n);
  const ilk = l[0]!;
  if (l.every((a) => !(a.acikSaat > 0))) {
    return hepsiyle(yerlesmemeNedeni('takvim-yok', l.length === 1 ? `${ad(ilk)} tezgâhının ${ufuk} vardiyası yok.` : `Aday tezgâhların hiçbirinin ${ufuk} vardiyası yok (${l.map(ad).join(', ')}).`, ilk.makine), l);
  }
  const vardiyali = l.filter((a) => a.acikSaat > 0);
  if (vardiyali.every((a) => a.personelYok)) {
    const p = vardiyali[0]!;
    return yerlesmemeNedeni('kisi-vardiyasiz', `${ad(p)} tezgâhı için ${ufuk} vardiyada çalışacak yetkin kişi yok.`, p.makine);
  }
  const saat = (x: number) => (Math.round(x * 10) / 10).toLocaleString('tr-TR');
  const kisiSigmaz = (a: ZamanAdayi) => a.personelYok || (a.kisi != null && a.kisi.gerekSaat > a.kisi.enUzunSaat + 1e-9);
  if (vardiyali.every(kisiSigmaz)) {
    const p = vardiyali.filter((a) => !a.personelYok).reduce((x, y) => (y.kisi!.enUzunSaat > x.kisi!.enUzunSaat ? y : x));
    return yerlesmemeNedeni('kisi-vardiyasiz', `${ad(p)} tezgâhında işleme (${saat(p.kisi!.gerekSaat)} sa) yetkin kişinin aralıksız bulunduğu süreden (${saat(p.kisi!.enUzunSaat)} sa) uzun; tezgâhın kişisiz kalan vardiyalarına kişi atayın.`, p.makine);
  }
  const personelli = vardiyali.filter((a) => !kisiSigmaz(a));
  // 600 dakikanın üstünde saat de yazılır ki uzun hazırlık bir bakışta okunsun.
  const dk = (x: number) => { const d = Math.round(x * 60); return d > 600 ? `${d.toLocaleString('tr-TR')} dk, ${(Math.round(x * 10) / 10).toLocaleString('tr-TR')} sa` : `${d.toLocaleString('tr-TR')} dk`; };
  const blokSigmaz = (a: ZamanAdayi) => a.blok != null && a.blok.gerekSaat > a.blok.enUzunSaat + 1e-9;
  if (personelli.every(blokSigmaz)) {
    const p = personelli.reduce((x, y) => (y.blok!.enUzunSaat > x.blok!.enUzunSaat ? y : x));
    return yerlesmemeNedeni('takvim-yok', `${ad(p)} tezgâhında hazırlık (${dk(p.blok!.gerekSaat)}) tezgâhın kesintisiz çalıştığı süreden (${dk(p.blok!.enUzunSaat)}) uzun; hazırlık bölünmez. Hazırlık süresini kontrol edin ya da tezgâhın vardiyasını uzatın.`, p.makine);
  }
  const ayarSigmaz = (a: ZamanAdayi) => blokSigmaz(a) || (a.ayarci != null && a.ayarci.gerekSaat > a.ayarci.enUzunSaat + 1e-9);
  if (personelli.every(ayarSigmaz)) {
    const ayarcili = personelli.filter((a) => !blokSigmaz(a));
    const p = ayarcili.reduce((x, y) => (y.ayarci!.enUzunSaat > x.ayarci!.enUzunSaat ? y : x));
    const z = p.ayarci!;
    return yerlesmemeNedeni('kisi-vardiyasiz', z.enUzunSaat > 0
      ? `${ad(p)} tezgâhında hazırlık (${dk(z.gerekSaat)}) ayarcının kesintisiz bulunduğu süreden (${dk(z.enUzunSaat)}) uzun; hazırlık süresini kontrol edin ya da tezgâhın ayarcısız vardiyalarına ayarcı atayın.`
      : `${ad(p)} tezgâhının vardiyalarında ${ufuk} ayarcı yok.`, p.makine);
  }
  const uygun = personelli.filter((a) => !ayarSigmaz(a));
  if (uygun.every((a) => a.sureSaat > a.acikSaat)) {
    const p = uygun.reduce((x, y) => (y.acikSaat > x.acikSaat ? y : x));
    return yerlesmemeNedeni('ufuk', sinirda
      ? `İşin süresi (${saat(p.sureSaat)} sa), ${ad(p)} tezgâhının önümüzdeki iki yıldaki açık süresinden (${saat(p.acikSaat)} sa) uzun. Tezgâhın çalışma takvimini kontrol edin.`
      : `İşin süresi (${saat(p.sureSaat)} sa) ${ad(p)} tezgâhının ${ufuk} açık süresinden (${saat(p.acikSaat)} sa) uzun.${kesik}`, p.makine);
  }
  const p = uygun[0]!;
  return hepsiyle(yerlesmemeNedeni('ufuk', (uygun.length === 1 ? `${ad(p)} tezgâhı ${ufuk} dolu.` : `Aday tezgâhlar ${ufuk} dolu (${uygun.map(ad).join(', ')}).`) + kesik, p.makine), uygun);
}

// 2779: planlanabilirlik sayfasının adım kontrolleri. Her yuva bir kontroldür ve kodu 2780 listesindendir; ölçülemeyen yuva uydurulmaz,
// 'olculemedi' döner. Kök ilk 'eksik' yuvanın kodudur.
export type KontrolYuvasi = 'rota' | 'sure' | 'kaynak' | 'yetki' | 'takvim' | 'kisi' | 'malzeme' | 'ufuk' | 'oncul';
export type KontrolOlcusu = { durum: 'tamam' } | { durum: 'olculemedi' } | { durum: 'eksik'; neden: YerlesmemeNedeni };
export interface AdimKontrolu { kod: PlanlanamamaNedeni; durum: 'tamam' | 'eksik' | 'olculemedi'; metin: string; hedef: PlanlanamamaHedefi | null; yaklasik: boolean }
const YUVALAR: Record<KontrolYuvasi, { kod: PlanlanamamaNedeni; tamam: string; kapsar: readonly PlanlanamamaNedeni[] }> = {
  rota: { kod: 'rotada-yok', tamam: 'Adım emrin rotasında.', kapsar: ['rotada-yok'] },
  sure: { kod: 'sure-bos', tamam: 'İşlem süresi girilmiş.', kapsar: ['sure-bos'] },
  kaynak: {
    kod: 'makine-yok', tamam: 'Adımın aktif makinesi ya da yetkin kişisi var.',
    kapsar: ['istasyon-yok', 'istasyon-pasif', 'makine-yok', 'makine-pasif', 'kisi-pasif', 'yetkin-kisi-yok', 'insanli-makine', 'ek-adaysiz'],
  },
  yetki: { kod: 'yetki-disi', tamam: 'Adımın kaynakları görebildiğiniz kaynaklar içinde.', kapsar: ['yetki-disi'] },
  takvim: { kod: 'takvim-yok', tamam: 'Tezgâhın vardiyası var.', kapsar: ['takvim-yok', 'is-merkezi-kapali'] },
  kisi: { kod: 'kisi-vardiyasiz', tamam: 'Vardiyada çalışacak yetkin kişi var.', kapsar: ['kisi-vardiyasiz'] },
  malzeme: { kod: 'malzeme', tamam: 'Malzemesi planlama ufkunda karşılanıyor.', kapsar: ['malzeme'] },
  ufuk: { kod: 'ufuk', tamam: 'Planlama ufkunda yer var.', kapsar: ['ufuk'] },
  oncul: { kod: 'oncul', tamam: 'Önceki adımlar yerleşti.', kapsar: ['oncul', 'bagli-parti'] },
};
export const EMIR_YUVALARI: readonly KontrolYuvasi[] = ['rota', 'sure', 'kaynak', 'yetki', 'takvim', 'kisi', 'malzeme', 'ufuk', 'oncul'];
// Rota sekmesi emre bağlı yuvaları (rota revizyonu, yetki, malzeme, ufuk, öncül) döndürmez.
export const ROTA_YUVALARI: readonly KontrolYuvasi[] = ['sure', 'kaynak', 'takvim', 'kisi'];
const OLCULEMEDI = 'Ölçülmedi; önce üstteki eksik giderilmeli.';
export const yuvasi = (kod: PlanlanamamaNedeni): KontrolYuvasi | null =>
  (Object.keys(YUVALAR) as KontrolYuvasi[]).find((y) => YUVALAR[y].kapsar.includes(kod)) ?? null;

export function kontrolleriKur(yuvalar: readonly KontrolYuvasi[], olc: (y: KontrolYuvasi) => KontrolOlcusu, ek: YerlesmemeNedeni | null = null):
{ kok: PlanlanamamaNedeni | null; kontroller: AdimKontrolu[] } {
  const kontroller: AdimKontrolu[] = yuvalar.map((y) => {
    const o = olc(y), yaklasik = y === 'ufuk';
    if (o.durum === 'eksik') return { kod: o.neden.kod, durum: 'eksik', metin: o.neden.metin, hedef: o.neden.hedef, yaklasik };
    return { kod: YUVALAR[y].kod, durum: o.durum, metin: o.durum === 'tamam' ? YUVALAR[y].tamam : OLCULEMEDI, hedef: null, yaklasik };
  });
  if (ek !== null) kontroller.push({ kod: ek.kod, durum: 'eksik', metin: ek.metin, hedef: ek.hedef, yaklasik: false });
  return { kok: kontroller.find((k) => k.durum === 'eksik')?.kod ?? null, kontroller };
}

// Motorun tanısı sırayla ölçer: kaynak (adayNedeni), sonra zaman (malzeme, tezgâh vardiyası, kişi, ufuk). Tanının yuvasından önceki yuva
// yalnız tanı onu geçtiyse 'tamam'dır; öncül, bölünmüş ve elle sıralı işte motor adımın kendi kontrollerine bakmaz.
const TANI_GECTI: Partial<Record<KontrolYuvasi, readonly KontrolYuvasi[]>> = {
  yetki: ['kaynak'], takvim: ['kaynak'], kisi: ['kaynak'], malzeme: ['kaynak'], ufuk: ['kaynak', 'takvim', 'kisi', 'malzeme'],
};
export const ROTADA_YOK = yerlesmemeNedeni('rotada-yok', 'Adım emrin rotasında yok.');
export function emirAdimKontrolleri(n: YerlesmemeNedeni, a: { rotadaVar: boolean; sureVar: boolean; istasyon: PlanlanamamaHedefi | null; istasyonGorunur?: boolean }) {
  const e = yuvasi(n.kod);
  return kontrolleriKur(EMIR_YUVALARI, (y) => {
    if (y === e) return { durum: 'eksik', neden: n };
    if (y === 'rota') return a.rotadaVar ? { durum: 'tamam' } : { durum: 'eksik', neden: ROTADA_YOK };
    // Boş süre istasyonu adıyla söyler; istasyon ya da adımın kaynağı kullanıcıya kapalıysa ne adı ne eksiği yazılır.
    if (y === 'sure' && !a.sureVar && (a.istasyonGorunur === false || n.kod === 'yetki-disi')) return { durum: 'olculemedi' };
    if (y === 'sure') return a.sureVar ? { durum: 'tamam' } : { durum: 'eksik', neden: sureBos(a.istasyon) };
    return e !== null && TANI_GECTI[e]?.includes(y) ? { durum: 'tamam' } : { durum: 'olculemedi' };
  }, e === null ? n : null);
}
