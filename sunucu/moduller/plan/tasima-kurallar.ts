// Elle taşımada itme (2790 a, 2790-2 a, 2794): taşınan iş verilen tezgâhta verilen saatte kilitlenir; aynı emrin adımları rotadaki bağ
// türüne göre yeniden yaslanır. Bekleyen bağda ardıl öncül bitince, örtülü bağda ilk devir partisi gelince başlar ve öncülden önce bitmez;
// bağımsız adımın bağı yoktur, kımıldamaz; yalnız taşınan iş onun tezgâhında yerini alırsa kayar (5543). İtilen adım tezgâhtaki en yakın boş yere oturur (2794 2/3 b). Taşınan işin yerini aldığı başka
// emrin işi ise onun hemen arkasına oturur, arkasındakiler sıralarını koruyup gerektiği kadar kayar (5324 a); kayan iş kilitlenmez. Geri
// çekilen öncül şimdiye, donuk bölgeye ya da başlamış adıma çarparsa engelden sonraki ilk uygun yere oturur, taşınan iş onun arkasına kayar
// (3/3 b). Başlamış ve donuk adım kımıldamaz; onu geçersiz kılan ya da ufku aşan taşımanın tamamı yapılmaz (1/3 a). Taşınan işin kendisi
// sürüyorsa çağıran onu sabit vermez: durdurulmuş sayılır, kalanı taşınır (3414-6 a). Taşınan iş elle
// konduğu için donuk bölgede olabilir; sabit sayılması çağıranın kararıdır. Saf: takvim dışarıdan.

import { tekIsKaynagi } from './girdi/kaynaklar-kurallar.ts';

export type BagTuru = 'b' | 'o';
export interface TasimaIsi {
  id: string; job: string; opNo: string; m: string; S: number; C: number; lot1: number;
  // Başlamış, biten ya da donuk bölgedeki iş yerinde kalır.
  sabit: boolean; fas: boolean;
  // Elle kilitli iş başka emrin taşınmasıyla kaymaz (5324 a).
  kilitli?: boolean;
  // Sabitliğin nedeni; ileti ne yapılacağını buna göre söyler. Yoksa genel ileti yazılır.
  neden?: 'basladi' | 'bitti' | 'geride' | 'donuk';
}
// son: işin son partisinin süresi; örtülü bağda ardıl, öncülün bitişinden en az bu kadar sonra biter (motorun kuralı).
export interface TasimaYeri { S: number; C: number; lot1: number; son?: number }
export interface TasimaGirdisi {
  isler: ReadonlyMap<string, TasimaIsi>;
  // İşin öncülleri (aynı emirden) ve bağ türü; bağımsız adımın öncülü yoktur.
  onculler: ReadonlyMap<string, readonly (readonly [string, BagTuru])[]>;
  simdi: number; donuk: number; ufuk: number; tasimaSaat: number;
  // İşin m tezgâhında t'den sonraki ilk çalışma anında başlayan yeri; tezgâh işe uygun değilse null. Ufukta yer yoksa bitiş sonsuzdur.
  // serbest: iş kilitlenmeyecek; yeri motorun kendi dizmesindeki gibi bulunur.
  yer: (id: string, m: string, t: number, serbest?: boolean) => TasimaYeri | null;
  saatMetni: (h: number) => string;
  tezgahAdi: (m: string) => string;
}
export interface TasimaSatiri { isId: string; tezgah: string; S: number; C: number; eskiTezgah: string; eskiS: number; tur: 'tasinan' | 'itilen' | 'cekilen' | 'kayan' }
// bolme: payın taşınması adımın elle bölme kaydını da yazar (3791): kayıt payların adedi ve tezgâhıdır, taşınan payın tezgâhı yenidir.
export interface PayBolmesi { adim: string; kayit: { adet: number; m: string }[] }
// yerler: yeri değişen her iş, kilitlenmeyen fason adım da içinde; aynı komutta ardından gelen taşımanın hesabı buradan sürer (4836).
export type YeniYer = TasimaYeri & { isId: string; tezgah: string };
export type TasimaSonucu = { gecerli: true; ileti: string | null; isler: TasimaSatiri[]; yerler?: YeniYer[]; bolme?: PayBolmesi } | { gecerli: false; ileti: string; isler: [] };

const E = 1e-6;
const ADIM = 0.25;
// Geri çekmenin deneyebileceği yer sayısı; aşılırsa öncül çekilemez sayılır. Hesap sunucunun tek iş parçacığında koşar: uzarsa bütün istekler bekler.
const CEKME_SINIRI = 200_000;
const red = (ileti: string): TasimaSonucu => ({ gecerli: false, ileti, isler: [] });

export function tasimaItmesi(g: TasimaGirdisi, isId: string, m0: string, S0: number): TasimaSonucu {
  const x = g.isler.get(isId);
  if (x === undefined) return red('İş planda bulunamadı; sayfayı yenileyin.');
  const op = (id: string) => `OP ${g.isler.get(id)?.opNo ?? id}`;
  const yeni = new Map<string, TasimaYeri & { m: string; tur: TasimaSatiri['tur'] }>();
  const yeri = (id: string): TasimaYeri & { m: string } => yeni.get(id) ?? g.isler.get(id)!;
  const ardillar = new Map<string, string[]>();
  for (const [id, l] of g.onculler) for (const [p] of l) ardillar.set(p, [...(ardillar.get(p) ?? []), id]);
  const hazir = (p: string, ty: BagTuru) => { const q = yeri(p), f = g.isler.get(p)!.fas; return ty === 'o' && !f ? q.lot1 + g.tasimaSaat : q.C + (f ? 0 : g.tasimaSaat); };
  // Örtülü bağda ilk parti yeter; ama iki iş aynı tezgâhtaysa ardıl, öncül tezgâhı bırakmadan başlayamaz (5543).
  const tezgahiBirakir = (p: string, id: string): number => {
    const q = yeri(p);
    return !g.isler.get(p)!.fas && !g.isler.get(id)!.fas && tekIsKaynagi(q.m) === tekIsKaynagi(yeri(id).m) ? q.C : Number.NEGATIVE_INFINITY;
  };
  // Öncüllerin izin verdiği en erken başlangıç ve (örtülü bağda) en erken bitiş.
  const sinir = (id: string) => {
    let bas = Number.NEGATIVE_INFINITY, bit = Number.NEGATIVE_INFINITY;
    for (const [p, ty] of g.onculler.get(id) ?? []) {
      bas = Math.max(bas, hazir(p, ty), tezgahiBirakir(p, id));
      if (ty === 'o' && !g.isler.get(p)!.fas) bit = Math.max(bit, yeri(p).C + g.tasimaSaat);
    }
    return { bas, bit };
  };
  // Tezgâhta öteki işlerin dolu aralıkları: yeri değişen iş yeni yerinde, öteki eski yerinde sayılır. Kişinin bütün el tezgâhları tek kaynaktır:
  // kişi aynı anda tek iş yapar (4840).
  const dolu = (m: string, haric: string) => [...g.isler.values()].filter((i) => i.id !== haric && !i.fas).map((i) => ({ id: i.id, ...yeri(i.id) }))
    .filter((i) => tekIsKaynagi(i.m) === tekIsKaynagi(m));
  const carpan = (m: string, id: string, y: TasimaYeri, sayma?: ReadonlySet<string>) => dolu(m, id).find((a) => a.S < y.C - E && a.C > y.S + E && sayma?.has(a.id) !== true);
  // t'den sonra tezgâhtaki en yakın boş yer (başka işi itmez; sayma: birazdan kendisi de kayacak işler); örtülü bağda öncülden önce bitmeyecek kadar geç başlar.
  const bosYer = (id: string, m: string, t: number, bitSiniri: number, sayma?: ReadonlySet<string>): TasimaYeri | 'uygunsuz' | 'ufuk' => {
    for (let n = 0; n < 2000; n++) {
      const y = g.yer(id, m, t);
      if (y === null) return 'uygunsuz';
      if (y.C > g.ufuk + E) return 'ufuk';
      if (y.C < bitSiniri - E) { t = Math.max(t + ADIM, y.S + (bitSiniri - y.C)); continue; }
      const c = carpan(m, id, y, sayma);
      if (c === undefined) return y;
      t = Math.max(c.C, t + E);
    }
    return 'ufuk';
  };
  // Yerinden oynamayan adımın nedeni ve ne yapılacağı (3414).
  const sabitNedeni = (id: string): string => {
    const n = g.isler.get(id)?.neden;
    if (n === 'bitti') return `${op(id)} bitmiş; yeri değişmez. Taşıdığınız işi ondan önce bitecek bir saate bırakın.`;
    if (n === 'basladi') return `${op(id)} başlamış; yeri değişmez. Taşıdığınız işi ondan sonraya bırakın.`;
    if (n === 'geride') return `${op(id)} başlamamış ama başlama saati geçmiş; plan onu çalışıyor sayar ve yerinde tutar. Emri Yeniden planla ile şimdiden sonraya dizin ya da Ayarlar'da "Saati geçmiş, başlamamış iş taşınabilsin" seçeneğini açın.`;
    if (n === 'donuk') return `${op(id)} dondurulmuş bölgede; yeri değişmez. Ayarlar'da Dondurulmuş bölge kısaltılırsa taşınır.`;
    return `${op(id)} başlamış ya da donuk bölgede.`;
  };
  const duran = (id: string): boolean => { const i = g.isler.get(id)!; return i.sabit || i.kilitli === true; };
  const duranNedeni = (id: string): string => {
    const i = g.isler.get(id)!;
    if (!i.sabit) return 'elle kilitli';
    return i.neden === 'bitti' ? 'bitmiş' : i.neden === 'geride' ? 'saati geçmiş' : i.neden === 'donuk' ? 'dondurulmuş bölgede' : i.neden === 'basladi' ? 'başlamış' : 'başlamış ya da donuk bölgede';
  };
  const bosRed = (id: string, m: string, r: 'uygunsuz' | 'ufuk') => red(r === 'uygunsuz'
    ? `${op(id)} ${g.tezgahAdi(m)} tezgâhında yerleşemiyor; taşıma yapılmadı.` : `${op(id)} sığmıyor: plan en geç ${g.saatMetni(g.ufuk)} tarihine kadar uzanıyor; taşıma yapılmadı.`);
  // Başka siparişin adımı: OP numarası tek başına taşınan siparişin adımı sanılır, tahtada bulunacağı yerle söylenir.
  const baskaOp = (id: string): string => { const i = g.isler.get(id)!; return `${op(id)}, ${g.tezgahAdi(i.m)}, ${g.saatMetni(i.S)}`; };
  const alt = Math.max(g.simdi, g.donuk);
  // Geri çekilirken bakılan dolu yer: carpan ile aynı soru, tezgâhın işleri bir kez ayrılır.
  const kaynakIsleri = new Map<string, TasimaIsi[]>();
  for (const i of g.isler.values()) if (!i.fas) { const k = tekIsKaynagi(i.m), l = kaynakIsleri.get(k); if (l === undefined) kaynakIsleri.set(k, [i]); else l.push(i); }
  const doluMu = (m: string, id: string, y: TasimaYeri): boolean => {
    const k = tekIsKaynagi(m), carpar = (a: TasimaYeri): boolean => a.S < y.C - E && a.C > y.S + E;
    for (const i of kaynakIsleri.get(k) ?? []) if (i.id !== id && !yeni.has(i.id) && carpar(i)) return true;
    for (const [j, a] of yeni) if (j !== id && !g.isler.get(j)!.fas && tekIsKaynagi(a.m) === k && carpar(a)) return true;
    return false;
  };
  // İşin kendisi ve bütün öncülleri: hangi tezgâhlarda dururlar, aralarında örtülü bağ var mı.
  const soylar = new Map<string, { isler: Set<string>; kaynaklar: Set<string>; ortulu: boolean }>();
  const soy = (id: string) => {
    let y = soylar.get(id);
    if (y === undefined) {
      y = { isler: new Set([id]), kaynaklar: new Set(), ortulu: false };
      for (const i of y.isler) {
        y.kaynaklar.add(tekIsKaynagi(g.isler.get(i)!.m));
        for (const [p, ty] of g.onculler.get(i) ?? []) { y.isler.add(p); y.ortulu ||= ty === 'o'; }
      }
      soylar.set(id, y);
    }
    return y;
  };
  // Çekilen işlerin en geç bitişi: bekleyen bağda sonHazir; örtülü bağda iş sonHazir'dan sonra da sürebilir, en geç o an başlamıştır.
  let deneme = 0;
  const bitisler = new Map<string, number>();
  const enGecBitis = (id: string, ty: BagTuru, sonHazir: number): number => {
    const s = soy(id);
    if (!s.ortulu && ty !== 'o') return sonHazir;
    let c = sonHazir;
    for (const i of s.isler) {
      const q = g.isler.get(i)!; if (q.sabit || q.fas) continue;
      const k = `${i}|${String(sonHazir)}`;
      let b = bitisler.get(k);
      if (b === undefined) { deneme++; b = g.yer(i, q.m, sonHazir)?.C ?? sonHazir; bitisler.set(k, b); }
      c = Math.max(c, b);
    }
    return c;
  };
  // Geri çekmenin sonucunu değiştirebilecek yeni yerler. Çekilenlerin en geç bitişinden sonra başlayan işin nerede durduğu fark etmez,
  // yalnız eski yerini boşalttığı bilinir.
  const cekmeHali = (id: string, ty: BagTuru, sonHazir: number): string => {
    const s = soy(id), son = enGecBitis(id, ty, sonHazir), l: string[] = [];
    for (const [j, a] of yeni) {
      if (!s.isler.has(j) && !s.kaynaklar.has(tekIsKaynagi(a.m)) && !s.kaynaklar.has(tekIsKaynagi(g.isler.get(j)!.m))) continue;
      l.push(s.isler.has(j) || a.S < son ? `${j}@${a.m}:${String(a.S)}:${String(a.C)}:${String(a.lot1)}` : `${j}@${a.m}`);
    }
    return l.join('|');
  };
  // Çekilemeyen öncül, aynı hâlde daha erkene de çekilemez: denenecek yerler öncekilerin içindedir (adım aralığı aynı kalmak şartıyla).
  // Bu tutulmazsa her ardıl denemesi bütün öncülleri baştan dener, süre operasyon sayısıyla katlanır (5535).
  const cekilemeyen = new Map<string, { bas: number; sonHazir: number }>();
  // Geri çekme: öncül, ardılının başlangıcına yetişecek en geç boş yere çekilir; kendi öncülleri de gerekirse çekilir. Yer yoksa null.
  const cek = (id: string, ty: BagTuru, sonHazir: number, derinlik: number): boolean => {
    const i = g.isler.get(id)!;
    if (i.sabit || i.fas || derinlik > 50) return false;
    const hazirOf = (y: TasimaYeri) => (ty === 'o' ? y.lot1 : y.C) + g.tasimaSaat;
    const bas = Math.min(i.S, sonHazir), anahtar = `${id}|${ty}|${String(bas % ADIM)}|${cekmeHali(id, ty, sonHazir)}`, olmaz = cekilemeyen.get(anahtar);
    if (olmaz !== undefined && bas <= olmaz.bas && sonHazir <= olmaz.sonHazir) return false;
    for (let t = bas; t >= alt - E; t -= ADIM) {
      if (++deneme > CEKME_SINIRI) return false;
      const y = g.yer(id, i.m, Math.max(t, alt));
      if (y === null) continue;
      if (hazirOf(y) > sonHazir + E || doluMu(i.m, id, y)) continue;
      // Başarısız denemenin öncüllerde bıraktığı izler de geri alınır.
      const once = new Map(yeni);
      yeni.set(id, { ...y, m: i.m, tur: 'cekilen' });
      if ((g.onculler.get(id) ?? []).every(([p, pty]) => hazir(p, pty) <= y.S + E || cek(p, pty, y.S, derinlik + 1))) return true;
      yeni.clear();
      for (const [k, v] of once) yeni.set(k, v);
    }
    if (olmaz === undefined || (bas >= olmaz.bas && sonHazir >= olmaz.sonHazir)) cekilemeyen.set(anahtar, { bas, sonHazir });
    return false;
  };

  // 5324 a: taşınan emrin yeni yerlerine çarpan başka işler arkaya kayar. Tezgâhtaki sıra korunur: kayan iş ardındakinin önüne geçemez, onu da
  // iter; aradaki boşluk kaymayı durdurur. Kayan işin emrindeki sonraki adım öncülünden önce başlayamaz, o da kendi tezgâhında aynı kuralla
  // kayar. Yerler yalnız ileri gider. Dönen: kayan işler (fason süresi motorundur, sayılmaz) ya da taşımanın yapılmama nedeni.
  const kaydir = (): string[] | TasimaSonucu => {
    const oynar = (i: TasimaIsi): boolean => i.job !== x.job && !i.sabit && i.kilitli !== true && !i.fas;
    const sira = new Map<string, TasimaIsi[]>(), engeller = new Map<string, TasimaYeri[]>();
    for (const i of [...g.isler.values()].sort((a, b) => a.S - b.S || a.C - b.C || (a.id < b.id ? -1 : 1))) {
      if (i.fas) continue;
      const k = tekIsKaynagi(yeri(i.id).m);
      if (oynar(i)) sira.set(k, [...(sira.get(k) ?? []), i]);
      else engeller.set(k, [...(engeller.get(k) ?? []), yeri(i.id)]);
    }
    const carpar = (a: TasimaYeri, b: TasimaYeri): boolean => a.S < b.C - E && a.C > b.S + E;
    const yerBul = (i: TasimaIsi): TasimaYeri | 'uygunsuz' | 'ufuk' => {
      const l = sira.get(tekIsKaynagi(i.m))!, once = l[l.indexOf(i) - 1], s = sinir(i.id);
      let t = Math.max(yeri(i.id).S, s.bas, once !== undefined && yeni.has(once.id) ? yeri(once.id).C : Number.NEGATIVE_INFINITY);
      for (let n = 0; n < 2000; n++) {
        const y = g.yer(i.id, i.m, t, true);
        if (y === null) return 'uygunsuz';
        if (y.C > g.ufuk + E) return 'ufuk';
        const bit = s.bit + (y.son ?? 0);
        if (y.C < bit - E) { t = Math.max(t + ADIM, y.S + (bit - y.C)); continue; }
        const c = (engeller.get(tekIsKaynagi(i.m)) ?? []).find((e) => carpar(e, y));
        if (c === undefined) return y;
        t = Math.max(c.C, t + E);
      }
      return 'ufuk';
    };
    const kuyruk = [...yeni].flatMap(([id, y]) => (g.isler.get(id)!.fas ? [] : (sira.get(tekIsKaynagi(y.m)) ?? []).filter((i) => carpar(yeri(i.id), y))));
    const kayan = new Set<string>();
    for (let n = 0; kuyruk.length > 0; n++) {
      const i = kuyruk.shift()!;
      const y = n < 20_000 ? yerBul(i) : 'ufuk';
      if (typeof y === 'string') return red(`Taşıma yapılmadı: arkaya kayacak başka siparişin işi (${baskaOp(i.id)}) ${y === 'uygunsuz' ? 'tezgâhına yerleşemiyor' : `sığmıyor; plan en geç ${g.saatMetni(g.ufuk)} tarihine kadar uzanıyor`}.`);
      if (y.S <= yeri(i.id).S + E && y.C <= yeri(i.id).C + E) continue;
      yeni.set(i.id, { ...y, m: i.m, tur: 'kayan' });
      kayan.add(i.id);
      const l = sira.get(tekIsKaynagi(i.m))!, sonraki = l[l.indexOf(i) + 1];
      if (sonraki !== undefined && yeri(sonraki.id).S < y.C - E) kuyruk.push(sonraki);
      const bakilacak = [...(ardillar.get(i.id) ?? [])];
      for (let a = bakilacak.shift(); a !== undefined; a = bakilacak.shift()) {
        const ai = g.isler.get(a)!, s = sinir(a), ya = yeri(a);
        const son = ai.fas || !Number.isFinite(s.bit) ? 0 : g.yer(a, ai.m, ya.S, true)?.son ?? 0;
        if (ya.S >= s.bas - E && ya.C >= s.bit + son - E) continue;
        if (duran(a)) return red(`Taşıma yapılmadı: arkaya kayacak başka siparişin sonraki adımı (${baskaOp(a)}) ${ai.sabit ? 'başlamış ya da dondurulmuş' : 'elle kilitli'}; yeri değişmez. İşi daha geç bir saate bırakın${ai.sabit ? '' : ' ya da o adımın kilidini kaldırın'}.`);
        if (!ai.fas) { kuyruk.push(ai); continue; }
        const S = Math.max(ya.S, s.bas);
        yeni.set(a, { S, C: ya.C + (S - ya.S), lot1: ya.lot1 + (S - ya.S), m: ai.m, tur: 'kayan' });
        bakilacak.push(...(ardillar.get(a) ?? []));
      }
    }
    return [...kayan];
  };

  if (x.sabit) return red(`${op(isId)} başlamış ya da donuk bölgede; taşınamaz.`);
  if (S0 < g.simdi - E) return red('İş geçmiş bir saate taşınamaz.');
  const yx = g.yer(isId, m0, S0);
  if (yx === null) return bosRed(isId, m0, 'uygunsuz');
  if (yx.C > g.ufuk + E) return bosRed(isId, m0, 'ufuk');
  yeni.set(isId, { ...yx, m: m0, tur: 'tasinan' });
  const notlar: string[] = [];
  // Öncülü taşınan işten sonra hazır olan: geri çekilir; çekilemezse en erken yerinde kalır ve taşınan iş onun arkasına kayar.
  for (const [p, ty] of g.onculler.get(isId) ?? []) {
    if (hazir(p, ty) <= yx.S + E) continue;
    if (cek(p, ty, yx.S, 0)) continue;
    const pi = g.isler.get(p)!;
    const engel = pi.sabit ? 'başlamış' : g.donuk > g.simdi + E ? 'donuk bölge' : 'şimdi';
    if (!pi.sabit && !pi.fas) {
      const s = sinir(p);
      const y = bosYer(p, pi.m, Math.max(alt, s.bas), s.bit);
      if (typeof y === 'string') return bosRed(p, pi.m, y);
      if (y.S < pi.S - E) yeni.set(p, { ...y, m: pi.m, tur: 'cekilen' });
    }
    notlar.push(`${op(p)} en erken ${g.saatMetni(yeri(p).S)} başlayabilir (${engel})`);
  }
  {
    const s = sinir(isId);
    if (yx.S < s.bas - E || yx.C < s.bit - E) {
      const y = g.yer(isId, m0, Math.max(S0, s.bas));
      const y2 = y === null ? null : y.C < s.bit - E ? g.yer(isId, m0, y.S + (s.bit - y.C)) : y;
      if (y2 === null || y2.C > g.ufuk + E) return red(`${op(isId)} sığmıyor: plan en geç ${g.saatMetni(g.ufuk)} tarihine kadar uzanıyor; taşıma yapılmadı.`);
      yeni.set(isId, { ...y2, m: m0, tur: 'tasinan' });
      notlar.push(`${op(isId)} ${g.saatMetni(y2.S)} saatine kaydı`);
    }
  }
  // Aynı emrin işi de tezgâhta yer kaplar (5543): taşınanın öncülleri kaymaz, ardılları her zaman arkaya gider; bağı olmayan adım başka
  // siparişin işi gibidir. Bölünmüş adımın payları birbirini saymaz (3791).
  const zincir = (komsu: (id: string) => readonly string[]): Set<string> => { const l = new Set<string>(); for (const k = [isId]; k.length > 0;) for (const i of komsu(k.pop()!)) if (!l.has(i)) { l.add(i); k.push(i); } return l; };
  const onu = zincir((id) => (g.onculler.get(id) ?? []).map(([p]) => p)), ardi = zincir((id) => ardillar.get(id) ?? []);
  const adimi = (id: string): string => id.split('~')[0]!;
  const ayniAdim = (id: string): boolean => adimi(id) === adimi(isId);
  // Başka siparişin işiyle çakışma (3414-3): taşınan iş öteki işin önüne doğru bırakıldıysa (ondan önce ya da aynı anda başlıyorsa) öteki iş
  // arkaya kayar (aşağıda); içine ya da arkasına doğru bırakıldıysa taşınan iş onun arkasındaki boşluğa oturur. Başlamış, donuk ve elle
  // kilitli iş kaymaz: taşınan iş onun da arkasına oturur.
  {
    const cakisan = (y: TasimaYeri) => dolu(m0, isId).filter((a) => !ayniAdim(a.id) && a.S < y.C - E && a.C > y.S + E);
    let ym: TasimaYeri = yeri(isId), kaydi = false;
    const duranlar = new Set<string>();
    for (let n = 0; n < 500; n++) {
      const engel = cakisan(ym).filter((a) => !ardi.has(a.id) && (onu.has(a.id) || a.S < ym.S - E || duran(a.id)));
      if (engel.length === 0) break;
      const y = g.yer(isId, m0, Math.max(...engel.map((a) => a.C)));
      if (y === null) return bosRed(isId, m0, 'uygunsuz');
      if (y.C > g.ufuk + E) return bosRed(isId, m0, 'ufuk');
      ym = y; kaydi = true;
      for (const a of engel) if (g.isler.get(a.id)!.job === x.job && duran(a.id)) duranlar.add(a.id);
    }
    if (kaydi) {
      for (const id of duranlar) notlar.push(`${op(id)} ${duranNedeni(id)}, yerinde kaldı`);
      yeni.set(isId, { ...ym, m: m0, tur: 'tasinan' });
      notlar.push(`${op(isId)} dolu yerin arkasındaki boşluğa, ${g.saatMetni(ym.S)} saatine yerleşti`);
    }
  }
  // İleri itme: yeri değişen her işin ardılı, öncüllerinin izin verdiği yerden önceyse tezgâhındaki en yakın boş yere itilir.
  const itilen: string[] = [];
  const fasonlar: string[] = [];
  const kuyruk = [...yeni.keys()];
  // Taşınanın yerini aldığı aynı emrin işleri, bağları olmasa da tezgâhlarındaki en yakın boş yere, aralarındaki sırayla itilir.
  const yeriAlinanlar = (): TasimaIsi[] => dolu(m0, isId)
    .filter((a) => g.isler.get(a.id)!.job === x.job && !ayniAdim(a.id) && !onu.has(a.id) && a.S < yeri(isId).C - E && a.C > yeri(isId).S + E)
    .sort((a, b) => a.S - b.S || a.C - b.C || (a.id < b.id ? -1 : 1)).map((a) => g.isler.get(a.id)!);
  for (let n = 0; n < 10_000; n++) {
    if (kuyruk.length === 0) {
      const l = yeriAlinanlar(), kalan = new Set(l.map((i) => i.id));
      if (l.length === 0) break;
      let t = yeri(isId).C;
      for (const i of l) {
        if (i.sabit) return red(`Taşıma yapılmadı: aynı emrin bu tezgâhtaki işinin yeri değişmez. ${sabitNedeni(i.id)}`);
        const s = sinir(i.id), y = bosYer(i.id, i.m, Math.max(t, s.bas), s.bit, kalan);
        if (typeof y === 'string') return bosRed(i.id, i.m, y);
        kalan.delete(i.id);
        yeni.set(i.id, { ...y, m: i.m, tur: 'itilen' });
        if (!itilen.includes(i.id)) itilen.push(i.id);
        kuyruk.push(i.id);
        t = y.C;
      }
    }
    const id = kuyruk.shift()!;
    for (const a of ardillar.get(id) ?? []) {
      const ai = g.isler.get(a)!;
      const s = sinir(a), y0 = yeri(a);
      if (y0.S >= s.bas - E && y0.C >= s.bit - E) continue;
      if (ai.sabit) return red(ai.neden === undefined ? `${op(a)} başlamış ya da donuk bölgede; taşıma onu sıraya aykırı bırakır, yapılmadı.` : `Taşıma yapılmadı: sonraki adım rota sırasının dışında kalırdı. ${sabitNedeni(a)}`);
      // Fason adım tezgâhta durmaz ve kilitlenmez; süresini motor plan uygulanınca kurar. Arkasındakiler bekleyecek diye aynı süreyle
      // kaydırılmış sayılır, kendisi sonuca girmez.
      if (ai.fas) {
        const S = Math.max(y0.S, s.bas);
        yeni.set(a, { S, C: y0.C + (S - y0.S), lot1: y0.lot1 + (S - y0.S), m: ai.m, tur: 'itilen' });
        if (!fasonlar.includes(a)) fasonlar.push(a);
        kuyruk.push(a);
        continue;
      }
      const y = bosYer(a, ai.m, s.bas, s.bit);
      if (typeof y === 'string') return bosRed(a, ai.m, y);
      yeni.set(a, { ...y, m: ai.m, tur: yeni.get(a)?.tur === 'cekilen' ? 'cekilen' : 'itilen' });
      if (!itilen.includes(a)) itilen.push(a);
      kuyruk.push(a);
    }
  }
  const kayan = kaydir();
  if (!Array.isArray(kayan)) return kayan;
  if (kayan.length > 0) notlar.push(`başka siparişlerin ${String(kayan.length)} işi arkaya kaydı`);
  if (itilen.length > 0) notlar.push(`${itilen.map(op).join(', ')} ileri itildi`);
  if (fasonlar.length > 0) notlar.push(`${fasonlar.map(op).join(', ')} fason; süresi plan uygulanınca yeniden hesaplanır`);
  // Taşınan iş donuk bölgede başka işin yerine girerse operatörün yakın listesi değişir (Atölye N1).
  const xs = yeri(isId);
  if (xs.S < g.donuk - E && (kayan.some((id) => g.isler.get(id)!.S < g.donuk - E) || dolu(m0, isId).some((a) => a.S < g.donuk - E && a.S < xs.C - E && a.C > xs.S + E))) {
    notlar.push(`${g.tezgahAdi(m0)} tezgâhında sıradaki iş değişir; operatör listesi güncellenir`);
  }
  const isler = [...yeni].map(([id, y]) => {
    const i = g.isler.get(id)!;
    return { isId: id, tezgah: y.m, S: y.S, C: y.C, eskiTezgah: i.m, eskiS: i.S, tur: y.tur };
  }).filter((r) => !g.isler.get(r.isId)!.fas && (r.tur === 'tasinan' || Math.abs(r.S - r.eskiS) > E || r.tezgah !== r.eskiTezgah));
  const yerler = [...yeni].map(([id, y]) => ({ isId: id, tezgah: y.m, S: y.S, C: y.C, lot1: y.lot1 }));
  return { gecerli: true, ileti: notlar.length > 0 ? `${notlar.join('; ')}.` : null, isler, yerler };
}
