import { randomUUID } from 'node:crypto';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { lotAkisiOku } from '../ayar.ts';
import { cikanPaylar } from '../lot-akisi.ts';
import { girisKontroluKabul } from '../ortak-adimlar.ts';
import { senaryo } from '../senaryo.ts';
import { alan, arkonKaydi, gunEkle, haftayiKur, kartAc, kod, liste, rotaAdimi, rotaTaslagiAc, sayi, yetkinlikBirlesimi } from './uretim.ts';
import type { SenaryoBaglami } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

// Canlıda yaşanmış dört stok hatasının (4748, 4756, 4757, 4758), hurda ile rework'ün ve geri almanın uçlardan yürüyen hâli. Senaryo yalnız işi yapar; stoğun doğru yerde
// ve doğru emirde durduğunu gün sonunda denetçi söyler (K1, K6, K7). Denetçinin sınavı da budur: hatalı sürümde kırmızı vermelidir.
const PLANLAMA: Hesap = 'ornek.planlama';
const MUDUR: Hesap = 'ornek.mudur';
const KALITE: Hesap = 'ornek.kalite';
const OPERATOR: Hesap = 'ornek.operator1';
const DEPO: Hesap = 'ornek.depo';
const SATINALMA: Hesap = 'ornek.satinalma';

// Parça başına hammadde 2,5: adet ile stok miktarı karışırsa fark görünür.
const PARCA_BASI = 2.5;
const OPERASYONLAR = [[10, 'TRN', 'Tornalama'], [20, 'FRZ', 'Frezeleme'], [30, 'FRZ', 'Son işlem']] as const;

class Durdu extends Error {}
// Düşen adımı çatı zaten yazdı; akış sessizce durur.
function gerek<T>(c: T | null | false): T {
  if (c === null || c === false) throw new Durdu();
  return c;
}

interface Istasyon { id: number; kod: string; makineId: number }
interface Hazirlik { mamul: number; hammadde: number; rota: number; istasyonlar: Istasyon[] }
interface Emir { id: number; surum: number; isEmirleri: { id: number; opNo: number; tur: string }[]; parti: number }

async function istasyonAc(b: SenaryoBaglami, isMerkeziId: number, ad: string): Promise<Istasyon> {
  const i = gerek(await b.bekle(MUDUR, `${ad}: istasyon aç`, 'POST', '/api/istasyonlar', 200, { kod: kod(b, 'ist'), ad: kod(b, 'yer'), isMerkeziId, tip: 'talasli', uretimAlani: true }));
  const m = gerek(await b.bekle(MUDUR, `${ad}: tezgâh aç`, 'POST', '/api/makineler', 200, { kod: kod(b, 'mak'), ad: kod(b, 'tezgah'), istasyonId: sayi(i, 'id') }));
  return { id: sayi(i, 'id'), kod: String(alan(i, 'kod')), makineId: sayi(m, 'id') };
}

// Akış temiz bitince tezgâhları ertesi güne kalır; her gün yenisi açılsa plan hesabı gerçek atölyede olmayan biçimde ağırlaşır. Yarıda
// kalan akışın tezgâhında açık iş kalabilir: o kopya ertesi gün yenisini açar.
const BOSTA = new WeakMap<object, Map<number, Istasyon[]>>();
const bostakiler = (b: SenaryoBaglami): Map<number, Istasyon[]> => {
  const m = BOSTA.get(b.rol) ?? new Map<number, Istasyon[]>();
  BOSTA.set(b.rol, m);
  return m;
};

async function istasyonlariAc(b: SenaryoBaglami): Promise<Istasyon[]> {
  const eski = bostakiler(b).get(b.kopya);
  if (eski !== undefined) {
    bostakiler(b).delete(b.kopya);
    return eski;
  }
  const im = sayi(gerek(await b.bekle(MUDUR, 'iş merkezi aç', 'POST', '/api/is-merkezleri', 200, { kod: kod(b, 'im'), ad: kod(b, 'merkez'), aciklama: null })), 'id');
  gerek(await haftayiKur(b, im));
  const istasyonlar: Istasyon[] = [];
  for (const [, , ad] of OPERASYONLAR) istasyonlar.push(await istasyonAc(b, im, ad));
  const oturum = gerek(await b.bekle(OPERATOR, 'operatör oturumu', 'GET', '/api/oturum', 200));
  gerek(await yetkinlikSirasi(b, sayi(oturum, 'kullanici', 'id'), istasyonlar.map((i) => i.id)));
  return istasyonlar;
}

// Her kopya her gün kendi parçası ve rotasıyla, üç istasyonuyla başlar; önceki senaryonun artığı sayıları bozmaz.
async function hazirla(b: SenaryoBaglami): Promise<Hazirlik> {
  const mamul = gerek(await kartAc(b, 'mamul', OPERASYONLAR.map(([no, k, ad]) => ({ no, kod: k, ad }))));
  const hammadde = gerek(await kartAc(b, 'hammadde'));
  const istasyonlar = await istasyonlariAc(b);

  const tipler = liste(gerek(await b.bekle(PLANLAMA, 'rota seçenekleri', 'GET', '/api/rota/secenekler', 200)), 'operasyonTipleri');
  const tip = (k: string): number => sayi(tipler.find((t) => alan(t, 'kod') === k), 'id');
  const rota = gerek(await rotaTaslagiAc(b, mamul));
  const yol = `/api/rota/revizyonlar/${String(rota)}`;
  const taslak = gerek(await b.bekle(PLANLAMA, 'rota taslağını oku', 'GET', yol, 200));
  const kayit = gerek(await b.bekle(PLANLAMA, 'rotayı kaydet', 'POST', `${yol}/kaydet`, 200, {
    surum: sayi(taslak, 'revizyon', 'surum'), aciklama: kod(b, 'rota'),
    adimlar: OPERASYONLAR.map(([op, k, ad], i) => rotaAdimi(op, tip(k), ad, istasyonlar[i]?.makineId ?? 0, i === 0 ? hammadde : null, PARCA_BASI)),
  }));
  const gonder = gerek(await b.bekle(PLANLAMA, 'rotayı onaya gönder', 'POST', `${yol}/onaya-gonder`, 200, { surum: sayi(kayit, 'surum') }));
  gerek(await b.bekle(MUDUR, 'rotayı onayla, yürürlüğe al', 'POST', `${yol}/onayla`, 200, { surum: sayi(gonder, 'surum'), yururlugeAl: true }));
  return { mamul, hammadde, rota, istasyonlar };
}

// Yetkinlik listesi bütün olarak yazılır; kopyalar aynı anda okuyup yazarsa biri ötekinin istasyonunu siler. Koşu içinde sıraya girer.
const YETKINLIK_SIRASI = new WeakMap<object, Promise<unknown>>();
async function yetkinlikSirasi(b: SenaryoBaglami, kisiId: number, yeniler: readonly number[]): Promise<unknown> {
  const onceki = YETKINLIK_SIRASI.get(b.rol) ?? Promise.resolve();
  const bu = onceki.then(async () => {
    const y = await b.bekle(MUDUR, 'yetkinlikleri oku', 'GET', '/api/kisi-yetkinlikleri', 200);
    return y === null ? null : b.bekle(MUDUR, 'operatöre yetkinlik ver', 'POST', `/api/kisi-yetkinlikleri/${String(kisiId)}/belirle`, 200, { istasyonIdleri: yetkinlikBirlesimi(y, kisiId, yeniler) });
  });
  YETKINLIK_SIRASI.set(b.rol, bu.catch(() => null));
  return bu;
}

async function emirOku(b: SenaryoBaglami, id: number, parti: number): Promise<Emir> {
  const e = gerek(await b.bekle(PLANLAMA, 'emri oku', 'GET', `/api/adimli-emirler/${String(id)}`, 200));
  const isEmirleri = liste(e, 'emir', 'isEmirleri').map((x) => ({ id: sayi(x, 'id'), opNo: sayi(x, 'opNo'), tur: String(alan(x, 'tur')) })).sort((x, y) => x.opNo - y.opNo);
  return { id, surum: sayi(e, 'emir', 'surum'), isEmirleri, parti };
}

async function hazirligiYayinla(b: SenaryoBaglami, e: Emir): Promise<void> {
  const paketler = liste(gerek(await b.bekle(PLANLAMA, 'Hazırlık paketlerini oku', 'GET', '/api/arkon/belgeler/pkgs', 200)), 'belgeler');
  for (const i of e.isEmirleri) {
    const pkgId = `tmi-ie-${String(i.id)}`;
    const govde = alan(paketler.find((x) => alan(x, 'kimlik') === pkgId), 'govde');
    if (typeof govde !== 'object' || govde === null || alan(govde, 'status') === 'published') continue;
    gerek(await b.bekle(PLANLAMA, "Hazırlık'ta yayınla", 'POST', `/api/arkon/belgeler/pkgs/${pkgId}/yaz`, 200, { taban: null, govde: { ...govde, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' }));
  }
}

// Hammadde kabul edilir ve giriş kontrolünden geçer; serbest kaldığı lot ve konum döner.
async function hammaddeAl(b: SenaryoBaglami, h: Hazirlik, ad: string, adet: number): Promise<{ partiId: number; konumId: number }> {
  const miktar = String(adet * PARCA_BASI);
  const kabul = gerek(await b.bekle(DEPO, `${ad} hammaddesini kabul et`, 'POST', '/api/stok/mal-kabul', 200, {
    tur: 'diger', irsaliyeNo: kod(b, 'irs').slice(0, 30),
    satirlar: [{ malzemeId: h.hammadde, miktar, parti: { tedarikciPartiNo: kod(b, 'tp').slice(0, 30), dokumNo: null, sertifikaNo: null } }],
  }));
  gerek(await girisKontroluKabul(b, kabul));
  const hm = gerek(await b.bekle(DEPO, 'hammadde bakiyesi', 'GET', `/api/stok/malzemeler/${String(h.hammadde)}`, 200));
  // Yeni gelen lot serbest, statüsüz ve istasyon dışında duran son lottur.
  const yeni = liste(hm, 'bakiyeler').filter((x) => alan(x, 'statuId') == null && Number(alan(x, 'miktar')) === adet * PARCA_BASI)
    .sort((x, y) => Number(alan(y, 'partiId')) - Number(alan(x, 'partiId')))[0];
  return { partiId: sayi(yeni, 'partiId'), konumId: sayi(yeni, 'konumId') };
}

// Emir açılır, hammaddesi birinci istasyona taşınır; OP 10 oradan harcar.
async function emirAc(b: SenaryoBaglami, h: Hazirlik, ad: string, adet: number): Promise<Emir> {
  const teslim = gunEkle(tesisGunu(Date.now()), 20);
  const e = gerek(await b.bekle(PLANLAMA, `${ad} emrini aç`, 'POST', `/api/rota/revizyonlar/${String(h.rota)}/emre-kopyala`, 200,
    { adet, teslim, emirTuru: 'stok', projeId: null, stoktanRezerve: false }));
  const { partiId: parti, konumId } = await hammaddeAl(b, h, ad, adet);
  await teslimEt(b, h, { id: sayi(e, 'uretimEmriId'), surum: 0, isEmirleri: [], parti }, `${ad} hammaddesi`, adet, null, { konumId }, h.istasyonlar[0], { gonderen: DEPO });
  const emir = await emirOku(b, sayi(e, 'uretimEmriId'), parti);
  await hazirligiYayinla(b, emir);
  return emir;
}

const ie = (e: Emir, opNo: number): number => {
  const i = e.isEmirleri.find((x) => x.opNo === opNo);
  if (i === undefined) throw new Error(`OP ${String(opNo)} emirde yok`);
  return i.id;
};

async function say(b: SenaryoBaglami, h: Hazirlik, e: Emir, ad: string, opNo: number, adet: number): Promise<void> {
  const machine = h.istasyonlar[OPERASYONLAR.findIndex(([op]) => op === opNo)]?.kod;
  await sayIsEmri(b, e.id, ie(e, opNo), `${ad} OP ${String(opNo)}`, adet, machine);
}
async function sayIsEmri(b: SenaryoBaglami, emirId: number, isEmriId: number, op: string, adet: number, machine: string | undefined): Promise<void> {
  const pkgId = `tmi-ie-${String(isEmriId)}`;
  gerek(await arkonKaydi(b, `${op} başlat`, 'events', { cid: kod(b, 'cid'), pkgId, state: 'running', machine }));
  gerek(await arkonKaydi(b, `${op} ${String(adet)} say`, 'counts', { cid: kod(b, 'cid'), pkgId, kind: 'good', delta: adet, machine }));
  gerek(await b.bekle(KALITE, `${op} ilk parça onayı`, 'POST', `/api/kalite-merkezi/ilk-parca/${String(emirId)}/karar`, 200, { karar: 'onay', gerekce: 'Benzetim: kontrol planı yok', isEmriId }));
  gerek(await arkonKaydi(b, `${op} bitir`, 'events', { cid: kod(b, 'cid'), pkgId, state: 'done', machine }));
}

interface Teslim { id: number; surum: number; miktar: string }
// Üretim lotu akışında işin parçası depodaki lotla değil kendi lotlarıyla durur: istasyondan çıkan her lot ayrı teslimdir.
// Bölünmüş işte kolun payı kolun kendi lotunda ve sepetindedir; ana emirden gönderilen adet kolların payıyla tamamlanır.
async function parcayiGonder(b: SenaryoBaglami, h: Hazirlik, e: Emir, ad: string, adet: number, statuId: number, kaynak: Istasyon | undefined, hedef: Istasyon | undefined, kollar: readonly Emir[] = []): Promise<Teslim[]> {
  const yer = { istasyonId: kaynak?.id };
  if (!lotAkisiOku()) return [await gonder(b, h, e, ad, adet, statuId, yer, hedef, OPERATOR)];
  const cikan: unknown[] = [];
  for (const x of [e, ...kollar]) {
    const s = gerek(await b.bekle(OPERATOR, 'istasyon sepetini oku', 'GET', `/api/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(kaynak?.id)}&uretimEmriId=${String(x.id)}`, 200));
    cikan.push(...liste(s, 'cikan'));
  }
  const teslimler: Teslim[] = [];
  for (const p of cikanPaylar(cikan, adet * PARCA_BASI)) {
    teslimler.push(await gonder(b, h, { ...e, id: p.uretimEmriId ?? e.id, parti: p.partiId ?? e.parti }, ad, p.miktar / PARCA_BASI, p.statuId, yer, hedef, OPERATOR));
  }
  return teslimler;
}
async function gonder(b: SenaryoBaglami, h: Hazirlik, e: Emir, ad: string, adet: number, statuId: number | null, kaynak: object, hedef: Istasyon | undefined, gonderen: Hesap): Promise<Teslim> {
  const miktar = String(adet * PARCA_BASI);
  const t = gerek(await b.bekle(gonderen, `${ad}: teslim et`, 'POST', '/api/stok/teslimler/gonder', 200, {
    malzemeId: h.hammadde, miktar, partiId: e.parti, statuId, kaynak, hedef: { istasyonId: hedef?.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
  }));
  return { id: sayi(t, 'teslim', 'id'), surum: sayi(t, 'teslim', 'surum'), miktar };
}
// Alan, gönderenden ayrı kişidir: 4748'den önceki sürümler de aynı akışı baştan sona yürütebilsin.
const teslimAl = async (b: SenaryoBaglami, ad: string, ...teslimler: Teslim[]): Promise<void> => {
  for (const t of teslimler) gerek(await b.bekle(MUDUR, `${ad}: teslim al`, 'POST', `/api/stok/teslimler/${String(t.id)}/teslim-al`, 200, { surum: t.surum, alinan: t.miktar }));
};
async function teslimEt(b: SenaryoBaglami, h: Hazirlik, e: Emir, ad: string, adet: number, statuId: number | null, kaynak: object, hedef: Istasyon | undefined, s: { gonderen?: Hesap } = {}): Promise<void> {
  await teslimAl(b, ad, await gonder(b, h, e, ad, adet, statuId, kaynak, hedef, s.gonderen ?? OPERATOR));
}

// Çıkan parçanın statüsü emrin o istasyondaki sepetinden okunur; verilmezse OP 10'un istasyonu.
async function cikanStatu(b: SenaryoBaglami, h: Hazirlik, e: Emir, sira = 0): Promise<number> {
  const ist = h.istasyonlar[sira]?.id ?? 0;
  const s = gerek(await b.bekle(OPERATOR, 'istasyon sepetini oku', 'GET', `/api/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${String(ist)}&uretimEmriId=${String(e.id)}`, 200));
  const x = liste(s, 'cikan').find((c) => alan(c, 'malzemeId') === h.hammadde && typeof alan(c, 'statuId') === 'number');
  return sayi(x, 'statuId');
}

// Z4 (4748): A teslim almadan sayar, sonra teslim alır; B kendi parçasını kullanır.
async function teslimAlmadanSay(b: SenaryoBaglami, h: Hazirlik): Promise<void> {
  const [torna, freze] = h.istasyonlar;
  const a = await emirAc(b, h, 'A', 3);
  const c = await emirAc(b, h, 'B', 2);
  await say(b, h, a, 'A', 10, 3);
  await say(b, h, c, 'B', 10, 2);
  const statu = await cikanStatu(b, h, a);
  const yolda = await parcayiGonder(b, h, a, 'A 3 adet', 3, statu, torna, freze);
  await say(b, h, a, 'A', 20, 3);
  await teslimAl(b, 'A 3 adet', ...yolda);
  await teslimAl(b, 'B 2 adet', ...await parcayiGonder(b, h, c, 'B 2 adet', 2, statu, torna, freze));
  await say(b, h, c, 'B', 20, 2);
}

// Z5 (4756): OP 10 sayılmadan 4 adetlik kol ayrılır, OP 30'da birleşir; 10'u birden ana emirden teslim edilir.
async function koluAyir(b: SenaryoBaglami, h: Hazirlik): Promise<void> {
  const [torna, freze] = h.istasyonlar;
  const ana = await emirAc(b, h, 'ana', 10);
  const bol = gerek(await b.bekle(PLANLAMA, 'kol ayır', 'POST', `/api/adimli-emirler/${String(ana.id)}/bol`, 200, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum: ana.surum }));
  const taslak = await emirOku(b, sayi(bol, 'altEmirId'), ana.parti);
  gerek(await b.bekle(PLANLAMA, 'kolun makinesini seç', 'POST', `/api/adimli-emirler/${String(taslak.id)}/adim-kaynagi`, 200, { opNo: 20, kaynak: { tur: 'makine', id: freze?.makineId }, surum: taslak.surum }));
  const kol = await emirOku(b, taslak.id, ana.parti);
  await hazirligiYayinla(b, kol);
  await say(b, h, ana, 'ana', 10, 10);
  await teslimAl(b, 'ana 10 adet', ...await parcayiGonder(b, h, ana, 'ana 10 adet', 10, await cikanStatu(b, h, ana), torna, freze, [kol]));
  await say(b, h, kol, 'kol', 20, 4);
  await say(b, h, ana, 'ana', 20, 6);
}

async function fasonFirma(b: SenaryoBaglami): Promise<number> {
  return sayi(gerek(await b.bekle(SATINALMA, 'fason firma aç', 'POST', '/api/musteri-tedarikci/firmalar/ekle', 200, { ad: kod(b, 'fason'), tur: 'tedarikci', fason: true })), 'firma', 'id');
}

// Z6 (4757): 8 parçanın 3'ü fasona ayrılır ve gönderilir. Gönderince istasyonda 5, firmada 3 parça kalır.
async function birKismiFason(b: SenaryoBaglami, h: Hazirlik): Promise<void> {
  const firmaId = await fasonFirma(b);
  const ana = await emirAc(b, h, 'ana', 8);
  await say(b, h, ana, 'ana', 10, 8);
  const guncel = await emirOku(b, ana.id, ana.parti);
  const k = gerek(await b.bekle(PLANLAMA, 'bir kısmı fasonda', 'POST', `/api/adimli-emirler/${String(ana.id)}/is-emirleri/${String(ie(ana, 20))}/kismi-fason`, 200, { adet: 3, firmaId, terminGun: 5, surum: guncel.surum }));
  const kol = await emirOku(b, sayi(k, 'altEmirId'), ana.parti);
  gerek(await b.bekle(DEPO, 'fasona gönder', 'POST', `/api/adimli-emirler/${String(kol.id)}/is-emirleri/${String(ie(kol, 20))}/fason-gidis`, 200, { adet: 3 }));
}

// Z7 (4758): A'nın 8 parçası istasyonda beklerken B'nin 3 parçası fasona gider; firmaya B'nin lotu gitmelidir.
async function baskaEmrinParcasi(b: SenaryoBaglami, h: Hazirlik): Promise<void> {
  const firmaId = await fasonFirma(b);
  const a = await emirAc(b, h, 'A', 8);
  await say(b, h, a, 'A', 10, 8);
  const c = await emirAc(b, h, 'B', 3);
  await say(b, h, c, 'B', 10, 3);
  const guncel = await emirOku(b, c.id, c.parti);
  gerek(await b.bekle(PLANLAMA, 'B tamamı fasonda', 'POST', `/api/adimli-emirler/${String(c.id)}/uretim-yeri`, 200, { opNo: 20, yer: 'fason', firmaId, terminGun: 5, surum: guncel.surum }));
  gerek(await b.bekle(DEPO, 'B tamamı fasonda: gönder', 'POST', `/api/adimli-emirler/${String(c.id)}/is-emirleri/${String(ie(c, 20))}/fason-gidis`, 200, { adet: 3 }));
}

// Ö2: OP 20'de 7 sağlam, 1 hurda, 2 rework. Rework parçası için hammadde ikinci kez düşmez; OP 30'a 9 parça gelir.
async function hurdaVeRework(b: SenaryoBaglami, h: Hazirlik): Promise<void> {
  const [torna, freze, son] = h.istasyonlar;
  const ana = await emirAc(b, h, 'ana', 10);
  await say(b, h, ana, 'ana', 10, 10);
  await teslimAl(b, 'ana 10 adet', ...await parcayiGonder(b, h, ana, 'ana 10 adet', 10, await cikanStatu(b, h, ana), torna, freze));
  const machine = freze?.kod;
  const pkgId = `tmi-ie-${String(ie(ana, 20))}`;
  gerek(await arkonKaydi(b, 'ana OP 20 başlat', 'events', { cid: kod(b, 'cid'), pkgId, state: 'running', machine }));
  gerek(await arkonKaydi(b, 'ana OP 20 7 say', 'counts', { cid: kod(b, 'cid'), pkgId, kind: 'good', delta: 7, machine }));
  gerek(await b.bekle(KALITE, 'ana OP 20 ilk parça onayı', 'POST', `/api/kalite-merkezi/ilk-parca/${String(ana.id)}/karar`, 200, { karar: 'onay', gerekce: 'Benzetim: kontrol planı yok', isEmriId: ie(ana, 20) }));
  const nedenler = gerek(await b.bekle(OPERATOR, 'hurda nedenlerini oku', 'GET', '/api/hurda-nedenleri', 200));
  const hurdaNedeniKodu = alan(liste(nedenler, 'nedenler').find((n) => alan(n, 'aktif') !== false), 'kod');
  const ayir = async (adet: number): Promise<unknown> => gerek(await b.bekle(OPERATOR, `${String(adet)} hatalı parça ayır`, 'POST', `/api/uretim-emirleri/${String(ana.id)}/hatali`, 200,
    { isEmriId: ie(ana, 20), hurdaNedeniKodu, adet, aciklama: null }));
  const kararVer = async (kayit: unknown, karar: string): Promise<unknown> => gerek(await b.bekle(KALITE, `hatalı kararı: ${karar}`, 'POST', `/api/kalite-merkezi/hatali/${String(sayi(kayit, 'kayitId'))}/karar`, 200,
    { karar, not: null, ncrKimlik: randomUUID(), ciddiyet: 'Minör' }));
  await kararVer(await ayir(1), 'hurda');
  const ikinci = await ayir(2);
  const oneri = alan(await kararVer(ikinci, 'rework'), 'oneri');
  const kolId = sayi(ikinci, 'hedefEmir', 'id');
  const tip = sayi(liste(gerek(await b.bekle(PLANLAMA, 'rota seçenekleri', 'GET', '/api/rota/secenekler', 200)), 'operasyonTipleri').find((t) => alan(t, 'kod') === 'FRZ'), 'id');
  gerek(await b.bekle(PLANLAMA, 'rework önerisini onayla', 'POST', `/api/rework-onerileri/${String(sayi(oneri, 'id'))}/onayla`, 200,
    { surum: sayi(oneri, 'surum'), adim: { ad: 'İz giderme', operasyonTipiId: tip, kaynak: { tur: 'makine', id: freze?.makineId }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null }, sartnameler: [] }));
  const kol = await emirOku(b, kolId, ana.parti);
  const rw = kol.isEmirleri.find((i) => i.tur === 'rework');
  await hazirligiYayinla(b, kol);
  gerek(await arkonKaydi(b, 'ana OP 20 bitir', 'events', { cid: kod(b, 'cid'), pkgId, state: 'done', machine }));
  await sayIsEmri(b, kol.id, rw?.id ?? 0, 'rework', 2, machine);
  await say(b, h, kol, 'tekrar', 20, 2);
  await teslimAl(b, 'ana 9 adet', ...await parcayiGonder(b, h, ana, 'ana 9 adet', 9, await cikanStatu(b, h, ana, 1), freze, son));
  await say(b, h, ana, 'ana', 30, 9);
}

// Bakiyenin geri almada eski hâline dönmesi gereken alanları: yer, lot, statü, kalite, miktar ve ayrılan. Sıra ve zaman karşılaştırılmaz.
const HAL_ALANLARI = { bakiyeler: ['konumId', 'partiId', 'statuId', 'kaliteDurumu', 'miktar'], rezerveler: ['uretimEmriId', 'statuId', 'miktar'] } as const;
async function stokHali(b: SenaryoBaglami, h: Hazirlik, ad: string): Promise<string> {
  const m = gerek(await b.bekle(DEPO, `${ad}: stok hâlini oku`, 'GET', `/api/stok/malzemeler/${String(h.hammadde)}`, 200));
  return Object.entries(HAL_ALANLARI).map(([tablo, alanlar]) => `${tablo} ${liste(m, tablo).map((x) => alanlar.map((a) => String(alan(x, a) ?? '-')).join('/')).sort().join(' ')}`).join('; ');
}
const ayniMi = (b: SenaryoBaglami, ad: string, once: string, sonra: string): Promise<boolean> =>
  b.adim(DEPO, ad, () => Promise.resolve({ beklenen: once, gelen: sonra, ...(once === sonra ? {} : { sonuc: 'dustu' as const }) }));

// T20: elle taşıma geri alınınca stok başladığı hâle döner; terminal sayımının yazdığı hareket (1388 a) elle geri alınmaz ve hiçbir şey değişmez.
async function yapVeGeriAl(b: SenaryoBaglami, h: Hazirlik): Promise<void> {
  const emir = await emirAc(b, h, 'A', 4);
  await say(b, h, emir, 'A', 10, 4);
  const lot = await hammaddeAl(b, h, 'ikinci lot', 2);
  const bakiyeler = liste(gerek(await b.bekle(DEPO, 'birinci lotun yerini oku', 'GET', `/api/stok/malzemeler/${String(h.hammadde)}`, 200)), 'bakiyeler');
  const hareketler = liste(gerek(await b.bekle(DEPO, 'hareketleri oku', 'GET', `/api/stok/hareketler?malzemeId=${String(h.hammadde)}`, 200)), 'satirlar');
  const akisin = hareketler.find((x) => alan(x, 'uretimEmriId') === emir.id && String(alan(x, 'aciklama')).startsWith('Üretim sayımı'));
  const once = await stokHali(b, h, 'taşımadan önce');
  const tasima = gerek(await b.bekle(DEPO, 'ikinci lotu istasyona taşı', 'POST', '/api/stok/tasima', 200,
    { malzemeId: h.hammadde, kaynakKonumId: lot.konumId, partiId: lot.partiId, hedefKonumId: sayi(bakiyeler.find((x) => alan(x, 'konumKod') === `IST-${String(h.istasyonlar[0]?.id)}`), 'konumId'), miktar: '5' }));
  gerek(await b.adim(DEPO, 'taşıma stoğu değiştirdi', async () => {
    const simdi = await stokHali(b, h, 'taşımadan sonra');
    return { beklenen: 'farklı', gelen: simdi === once ? 'aynı' : 'farklı', ...(simdi === once ? { sonuc: 'dustu' as const } : {}) };
  }));
  gerek(await b.bekle(MUDUR, 'taşımayı geri al', 'POST', `/api/stok/hareketler/${String(sayi(tasima, 'hareketIdler', 0))}/geri-al`, 200, {}));
  gerek(await ayniMi(b, 'geri alınca stok başladığı hâle döndü', once, await stokHali(b, h, 'geri aldıktan sonra')));
  gerek(await b.bekle(MUDUR, 'sayımın hareketini elle geri al', 'POST', `/api/stok/hareketler/${String(sayi(akisin, 'id'))}/geri-al`, 409, {}));
  gerek(await ayniMi(b, 'reddedilen geri alma stoğu değiştirmedi', once, await stokHali(b, h, 'retten sonra')));
}

const AKISLAR = [
  { son: 'B OP 20 bitir', kos: teslimAlmadanSay },
  { son: 'ana OP 20 bitir', kos: koluAyir },
  { son: 'fasona gönder', kos: birKismiFason },
  { son: 'B tamamı fasonda: gönder', kos: baskaEmrinParcasi },
  { son: 'ana OP 30 bitir', kos: hurdaVeRework },
  { son: 'reddedilen geri alma stoğu değiştirmedi', kos: yapVeGeriAl },
] as const;

export default senaryo({
  ad: 'bilinen-hatalar',
  roller: [PLANLAMA, MUDUR, KALITE, OPERATOR, DEPO, SATINALMA],
  kopya: AKISLAR.length,
  sonAdim: (kopya) => AKISLAR[kopya - 1]?.son ?? '',
  async kos(b) {
    try {
      const h = await hazirla(b);
      await AKISLAR[b.kopya - 1]?.kos(b, h);
      bostakiler(b).set(b.kopya, h.istasyonlar);
    } catch (hata) {
      if (!(hata instanceof Durdu)) throw hata;
    }
  },
});
