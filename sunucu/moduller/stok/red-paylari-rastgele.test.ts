import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { redPaylari, type RedHareketi, type RedUcu } from './red-paylari-kurallar.ts';

// 5383 T21: lottaki her parçanın gerçekte nereden geldiğini bilen küçük bir model ile yalnız hareketleri gören hesap (redPaylari) rastgele sırada
// aynı sonucu verir. Hangi parçanın gittiği bilinmeyen çıkışta hesap, bırakılabilecek adedi eksik söylemez; fazlalığı "belirsiz" kadardır.
const LOT = 1, YERLER = [10, 11], EMIRLER = [100, 200], ACIK = ['A', 'B'], HURDA = 'H';
const KARARLAR = { ilk_parca: 'Kalite kararı: ret · emir ORN-1', olcum: 'Sınır dışı ölçüm: kalite reddetti', lot_reddi: 'Lot reddi IK-1', numune: 'Numune reddi · teslim T-1', diger: null } as const;
// Kırmızı olmayan parçanın sahibi ve nedeni yoktur; hal onun kalitesi, kırmızının uygunsuzluktan önceki hâlidir.
interface Parca { yer: number; hal: KaliteDurumu; kirmizi: boolean; sahip: string | null; emir: number | null; neden: string | null }
type Satir = Partial<Omit<RedHareketi, 'id' | 'islem' | 'miktar'>> & { miktar: number };

function yurut(tohum: number): void {
  let x = tohum * 7919;
  const zar = (n: number): number => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 2147483648) * n); };
  const sec = <T>(l: readonly T[]): T => l[zar(l.length)]!;
  let parcalar: Parca[] = [];
  const hareketler: RedHareketi[] = [];
  const yapilan: string[] = [];
  const uc = (kalite: KaliteDurumu, konumId: number): RedUcu => ({ partiId: LOT, konumId, statuId: null, kalite });
  const yaz = (ad: string, satirlar: readonly Satir[]): void => {
    yapilan.push(ad);
    for (const { miktar, ...h } of satirlar) {
      if (miktar > 0) {
        hareketler.push({
          tur: 'transfer', kaynak: null, hedef: null, uretimEmriId: null, aciklama: null, uretimGirisi: false, geriCevirme: false, geriAlinanId: null, donenCikisId: null, sahip: null, ...h,
          id: hareketler.length + 1, islem: `x${yapilan.length}`, miktar: BigInt(miktar),
        });
      }
    }
  };
  // Aynı yerdeki, hesabın ayırabildiği bir takım parça: hepsi ya da bir bölümü.
  const takim = (uyar: (p: Parca) => boolean, hepsi = false): Parca[] => {
    const l = parcalar.filter(uyar);
    if (l.length === 0) return [];
    const ornek = sec(l), ayni = l.filter((p) => p.yer === ornek.yer && p.hal === ornek.hal && p.sahip === ornek.sahip && p.emir === ornek.emir && p.neden === ornek.neden);
    return hepsi ? ayni : ayni.slice(0, 1 + zar(ayni.length));
  };
  const al = (l: readonly Parca[], o: Partial<Parca>): void => { for (const p of l) Object.assign(p, o); };
  const cikar = (l: readonly Parca[]): void => { parcalar = parcalar.filter((p) => !l.includes(p)); };
  const uygunsuzlukta = (p: Parca): boolean => p.kirmizi && p.sahip !== null;

  // Uygun parçası olmayan olay false döner, yerine başkası seçilir.
  const olaylar: Record<string, () => boolean> = {
    gir: () => {
      const yeni = { yer: sec(YERLER), hal: sec(['serbest', 'sartli', 'karar_bekliyor', 'karar_bekliyor'] as const), kirmizi: false, sahip: null, emir: null, neden: null };
      for (let n = 1 + zar(5); n > 0; n -= 1) parcalar.push({ ...yeni });
      return true;
    },
    ac: () => {
      const l = takim((p) => !p.kirmizi), sahip = sec([...ACIK, HURDA]), emir = sec([null, ...EMIRLER]);
      if (l.length === 0) return false;
      yaz(`aç ${sahip} ${l.length}`, [{ miktar: l.length, sahip, uretimEmriId: emir, kaynak: uc(l[0]!.hal, l[0]!.yer), hedef: uc('red', l[0]!.yer), aciklama: 'Uygunsuzluk karantinası' }]);
      al(l, { kirmizi: true, sahip, emir });
      return true;
    },
    baskaKarar: () => {
      const l = takim((p) => !p.kirmizi), neden = sec(Object.keys(KARARLAR) as (keyof typeof KARARLAR)[]);
      if (l.length === 0) return false;
      yaz(`${neden} ${l.length}`, [{ miktar: l.length, uretimEmriId: EMIRLER[0]!, kaynak: uc(l[0]!.hal, l[0]!.yer), hedef: uc('red', l[0]!.yer), aciklama: KARARLAR[neden] }]);
      al(l, { kirmizi: true, neden, hal: 'red', emir: null });
      return true;
    },
    // Uygunsuzluk sürerken karar: parça çekilir, karar işlenir, serbest kalan aynı uygunsuzluğa döner.
    karar: () => {
      const l = takim((p) => uygunsuzlukta(p) && p.hal === 'karar_bekliyor'), hal = sec(['serbest', 'sartli', 'red'] as const);
      if (l.length === 0) return false;
      const { yer, sahip, emir } = l[0]!, miktar = l.length;
      yaz(`karar ${sahip} ${hal} ${miktar}`, [
        { miktar, sahip, uretimEmriId: emir, kaynak: uc('red', yer), hedef: uc('karar_bekliyor', yer), aciklama: 'Kalite kararı için uygunsuzluktan alındı' },
        { miktar, uretimEmriId: EMIRLER[0]!, kaynak: uc('karar_bekliyor', yer), hedef: uc(hal, yer), aciklama: hal === 'red' ? KARARLAR.ilk_parca : 'Kalite kararı: onay' },
        { miktar: hal === 'red' ? 0 : miktar, sahip, uretimEmriId: emir, kaynak: uc(hal, yer), hedef: uc('red', yer), aciklama: 'Kalite kararı: onay · uygunsuzluk sürüyor' },
      ]);
      al(l, hal === 'red' ? { hal, sahip: null, emir: null, neden: 'ilk_parca' } : { hal });
      return true;
    },
    kapat: () => {
      const l = takim((p) => uygunsuzlukta(p) && p.sahip !== HURDA);
      if (l.length === 0) return false;
      const { yer, sahip, emir, hal } = l[0]!;
      yaz(`kapat ${sahip} ${hal} ${l.length}`, [{ miktar: l.length, sahip, uretimEmriId: emir, kaynak: uc('red', yer), hedef: uc(hal, yer), aciklama: 'Uygunsuzluk MRB kararı: Tamir' }]);
      al(l, { kirmizi: false, sahip: null, emir: null });
      return true;
    },
    // Uygunsuzluğun bir yerdeki bütün parçası onun hareketiyle, ya da bir yerin bütün kırmızısı kimsenin hareketiyle taşınır.
    tasi: () => {
      const ornek = takim((p) => p.kirmizi)[0];
      if (ornek === undefined) return false;
      const sahip = zar(2) === 0 ? ornek.sahip : null, hedef = YERLER.find((y) => y !== ornek.yer)!;
      const l = parcalar.filter((p) => p.kirmizi && p.yer === ornek.yer && (sahip === null || p.sahip === sahip));
      yaz(`taşı ${sahip ?? 'hepsi'} ${l.length}`, [{ miktar: l.length, sahip, kaynak: uc('red', ornek.yer), hedef: uc('red', hedef) }]);
      al(l, { yer: hedef });
      return true;
    },
    sayimdaBulunan: () => {
      const yer = sec(YERLER), miktar = 1 + zar(2);
      yaz(`sayımda ${miktar}`, [{ miktar, tur: 'sayim_fazla', hedef: uc('red', yer) }]);
      for (let n = miktar; n > 0; n -= 1) parcalar.push({ yer, hal: 'red', kirmizi: true, sahip: null, emir: null, neden: null });
      return true;
    },
    lotReddiKalkti: () => {
      const l = takim((p) => p.neden === 'lot_reddi', true);
      if (l.length === 0) return false;
      yaz(`lot reddi kalktı ${l.length}`, [{ miktar: l.length, kaynak: uc('red', l[0]!.yer), hedef: uc('serbest', l[0]!.yer), aciklama: 'Lot reddi kalktı' }]);
      al(l, { kirmizi: false, hal: 'serbest', neden: null });
      return true;
    },
    // İşin sayımı azalır: girişi bütün olarak geri alınır, kalanı yeniden yazılır. Eksilen, işin ya da işsiz açılmış uygunsuzluğun parçasıdır.
    duzelt: () => {
      const emir = sec(EMIRLER), yer = sec(YERLER), adaylar = parcalar.filter((p) => uygunsuzlukta(p) && p.yer === yer && (p.emir === null || p.emir === emir));
      if (adaylar.length === 0 || adaylar.some((p) => p.hal !== adaylar[0]!.hal || p.sahip !== adaylar[0]!.sahip || p.emir !== adaylar[0]!.emir)) return false;
      const l = adaylar.slice(0, 1 + zar(adaylar.length)), eski = l.length + zar(4), ortak = { uretimEmriId: emir };
      yaz(`düzelt ${emir} -${l.length}`, [
        { ...ortak, miktar: eski - l.length, tur: 'giris', uretimGirisi: true, hedef: uc('red', yer) }, { ...ortak, miktar: eski, tur: 'geri_alma', geriAlinanId: 9999, kaynak: uc('red', yer) },
      ]);
      cikar(l);
      return true;
    },
    fireGeriAl: () => {
      const ornek = takim((p) => p.kirmizi)[0];
      if (ornek === undefined) return false;
      const miktar = 1 + zar(parcalar.filter((p) => p.kirmizi && p.yer === ornek.yer).length);
      yaz(`fire ${miktar}`, [{ miktar, tur: 'cikis', kaynak: uc('red', ornek.yer) }]);
      yaz('fire geri alındı', [{ miktar, tur: 'geri_alma', geriAlinanId: hareketler.length, hedef: uc('red', ornek.yer) }]);
      return true;
    },
  };

  const oku = () => {
    const bakiyeler = YERLER.map((konumId) => ({ konumId, statuId: null, miktar: BigInt(parcalar.filter((p) => p.kirmizi && p.yer === konumId).length) })).filter((b) => b.miktar > 0n);
    const sonuc = redPaylari(LOT, hareketler, bakiyeler, new Set([HURDA]));
    for (const b of bakiyeler) assert.equal(sonuc.paylar.filter((p) => p.konumId === b.konumId).reduce((t, p) => t + p.miktar, 0n), b.miktar, 'payların toplamı bakiyedir');
    return sonuc;
  };
  const SECENEKLER = ['gir', 'gir', 'ac', 'ac', 'ac', 'ac', 'karar', 'karar', 'karar', 'kapat', 'kapat', 'duzelt', 'duzelt', 'baskaKarar', 'lotReddiKalkti', 'sayimdaBulunan', 'tasi', 'fireGeriAl'];
  const birakilabilir = (sahip: string | null, baskaKarar: boolean): boolean => !baskaKarar && sahip !== HURDA;
  try {
    for (let kalan = 5 + zar(11); kalan > 0; kalan -= 1) {
      while (!olaylar[sec(SECENEKLER)]!());
      const beklenen = new Map<string, number>(), cikan = new Map<string, number>();
      const ekle = (m: Map<string, number>, k: string, n: number): void => { m.set(k, (m.get(k) ?? 0) + n); };
      for (const p of parcalar) if (p.kirmizi) ekle(beklenen, `${p.yer} ${p.sahip === null ? p.neden ?? 'sayim' : `${p.sahip} ${p.hal} ${String(p.emir)}`}`, 1);
      for (const p of oku().paylar) ekle(cikan, `${p.konumId} ${p.tur === 'uygunsuzluk' ? `${p.sahip} ${p.onceki} ${String(p.uretimEmriId)}` : p.neden ?? p.tur}`, Number(p.miktar));
      assert.deepEqual([...cikan].sort(), [...beklenen].sort());
    }
    // Son olay: bir yerden hangi parçalar olduğu bilinmeden çıkış.
    const yer = sec(YERLER), kirmizilar = parcalar.filter((p) => p.kirmizi && p.yer === yer);
    const giden = kirmizilar.sort(() => zar(3) - 1).slice(0, 1 + zar(Math.max(1, kirmizilar.length)));
    yaz(`fire ${giden.length}`, [{ miktar: giden.length, tur: 'cikis', kaynak: uc('red', yer) }]);
    cikar(giden);
    const { paylar, belirsiz } = oku();
    const gercek = parcalar.filter((p) => p.kirmizi && birakilabilir(p.sahip, p.neden !== null)).length;
    const hesap = Number(paylar.filter((p) => birakilabilir(p.sahip, p.tur === 'baska')).reduce((t, p) => t + p.miktar, 0n));
    assert.ok(hesap >= gercek, `bırakılabilecek ${gercek} parçanın ${hesap} tanesi söylendi`);
    assert.ok(hesap - Number(belirsiz) <= gercek, `hazır yazan ${hesap - Number(belirsiz)}, sağlam parça ${gercek}`);
  } catch (h) {
    throw new Error(`tohum ${tohum}: ${yapilan.join(', ')}: ${h instanceof Error ? h.message : String(h)}`, { cause: h });
  }
}

test('T21 kırmızı parçanın payları: 2000 rastgele dizide parçaların gerçek kaynağıyla aynı', () => { for (let tohum = 1; tohum <= 2000; tohum += 1) yurut(tohum); });
