import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { Istemci } from './istemci.ts';
import type { Hesap } from '../../hesaplar.ts';
import { gkkBekleyenleri } from '../ortak-adimlar.ts';
import { PLANLAMA_KAYDI, alan, bosPlanlamaCalismasi, gunEkle, kartGovdesi, liste, rotaAdimi, sayi, siparisGovdesi, yetkinlikBirlesimi } from '../senaryolar/uretim.ts';
import type { KartTuru } from '../senaryolar/uretim.ts';

// Dizilerin başladığı fabrika: ortak tezgâhlarda aynı üründen üç emir, iki hammadde lotu, iki fasoncu. Bir kez kurulur, her dizi kopyasında koşar.
// Emirler bilerek ortaktır: aynı ürün, aynı istasyon ve aynı lot olmadan "başkasının parçası kullanıldı" hatası ortaya çıkamaz.
const PLANLAMA: Hesap = 'ornek.planlama';
const MUDUR: Hesap = 'ornek.mudur';
const YONETICI: Hesap = 'ornek.yonetici';
const KALITE: Hesap = 'ornek.kalite';
const DEPO: Hesap = 'ornek.depo';
const OPERATORLER: readonly Hesap[] = ['ornek.operator1', 'ornek.operator2'];

export const ISTASYONLAR = ['torna', 'freze', 'taslama'] as const;
export const ADETLER = [10, 8, 6] as const;
const TEZGAH_SAYISI = 3;
// Parça başına hammadde 1 değildir: adet ile stok miktarı karışırsa fark görünür.
export const PARCA_BASI = 2.5;
const LOT_ADETLERI = [14, 30] as const;

type Kayit = Record<string, unknown>;
type Cagir = (h: Hesap, yontem: 'GET' | 'POST', yol: string, govde?: unknown) => Promise<unknown>;

export const cagirici = (i: Istemci): Cagir => async (h, yontem, yol, govde) => {
  const c = await i.istek(h, yontem, yol, govde);
  if (c.durum !== 200) throw new Error(`Fabrika isteği kabul edilmedi: ${h} ${yontem} ${yol} ${String(c.durum)} ${JSON.stringify(c.govde).slice(0, 600)}`);
  return c.govde;
};

// Rota taslağı adım numaralarını karttan alır; fasona ayrılan orta adım son adım olmasın diye üç operasyon var.
const govde = (tur: KartTuru, ...g: [string, string, string, string, number | null]): Kayit => {
  const k = kartGovdesi(tur, ...g);
  return tur === 'hammadde' ? k : { ...k, kayit: { ...(k['kayit'] as Kayit), ops: [{ no: 10, kod: 'TRN', ad: 'Torna (CNC)' }, { no: 20, kod: 'FRZ', ad: 'Freze (CNC)' }, { no: 30, kod: 'FRZ', ad: 'Freze (CNC)' }] } };
};

async function kartAc(c: Cagir, tur: KartTuru): Promise<number> {
  const kimlik = `bnz-zorla-${tur}`;
  const ad = `BNZ-ZORLA-${tur.toUpperCase()}`;
  const yol = `/api/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
  const taslak = await c(PLANLAMA, 'POST', yol, govde(tur, kimlik, tur === 'mamul' ? 'MM-BNZ-00001' : 'HM-BNZ-00001', ad, 'taslak', null));
  const stokKodu = String(alan(taslak, 'stok_kodu'));
  const onayda = await c(PLANLAMA, 'POST', yol, govde(tur, kimlik, stokKodu, ad, 'onayda', sayi(taslak, 'surum')));
  await c(KALITE, 'POST', yol, govde(tur, kimlik, stokKodu, ad, 'aktif', sayi(onayda, 'surum')));
  const arama = await c(PLANLAMA, 'GET', `/api/malzemeler/secim-ara?q=${encodeURIComponent(stokKodu)}`);
  return sayi(liste(arama, 'sonuclar').find((s) => alan(s, 'kod') === stokKodu), 'id');
}

async function tezgahlar(c: Cagir): Promise<{ makineler: number[][]; istasyonIdleri: number[] }> {
  const im = await c(MUDUR, 'POST', '/api/is-merkezleri', { kod: 'BNZ-Z-IM', ad: 'BNZ zorlama merkezi', aciklama: null });
  const istasyonIdleri: number[] = [];
  const makineler: number[][] = [];
  for (const ad of ISTASYONLAR) {
    const ist = await c(MUDUR, 'POST', '/api/istasyonlar', { kod: `BNZ-Z-${ad.toUpperCase()}`, ad: `BNZ ${ad}`, isMerkeziId: sayi(im, 'id'), tip: 'talasli', uretimAlani: true });
    istasyonIdleri.push(sayi(ist, 'id'));
    const m: number[] = [];
    for (let k = 1; k <= TEZGAH_SAYISI; k += 1) {
      m.push(sayi(await c(MUDUR, 'POST', '/api/makineler', { kod: `BNZ-Z-${ad.toUpperCase()}-${String(k)}`, ad: `BNZ ${ad} ${String(k)}`, istasyonId: sayi(ist, 'id') }), 'id'));
    }
    makineler.push(m);
  }
  const vardiya = await c(MUDUR, 'POST', '/api/vardiyalar', { ad: 'BNZ zorlama vardiyası', baslangic: '08:00', bitis: '18:00', molalar: [], aktif: true });
  const vardiyaId = sayi(liste(vardiya, 'vardiyalar').find((v) => alan(v, 'ad') === 'BNZ zorlama vardiyası'), 'id');
  for (let gun = 1; gun <= 7; gun += 1) await c(MUDUR, 'POST', '/api/vardiya-matrisi/degistir', { isMerkeziId: sayi(im, 'id'), gun, vardiyaId, acik: true });
  for (const o of OPERATORLER) {
    const kisiId = sayi(await c(o, 'GET', '/api/oturum'), 'kullanici', 'id');
    const yetkinlik = await c(MUDUR, 'GET', '/api/kisi-yetkinlikleri');
    await c(MUDUR, 'POST', `/api/kisi-yetkinlikleri/${String(kisiId)}/belirle`, { istasyonIdleri: yetkinlikBirlesimi(yetkinlik, kisiId, istasyonIdleri) });
  }
  return { makineler, istasyonIdleri };
}

async function rotaKur(c: Cagir, mamulNo: number, hammaddeNo: number, makineler: number[][]): Promise<number> {
  const secenek = await c(PLANLAMA, 'GET', '/api/rota/secenekler');
  const tip = (k: string): number => sayi(liste(secenek, 'operasyonTipleri').find((x) => alan(x, 'kod') === k), 'id');
  const revId = sayi(await c(PLANLAMA, 'POST', `/api/rota/urunler/${String(mamulNo)}/taslak-ac`, { kaynak: { tur: 'kart' } }), 'id');
  const oku = await c(PLANLAMA, 'GET', `/api/rota/revizyonlar/${String(revId)}`);
  const kayit = await c(PLANLAMA, 'POST', `/api/rota/revizyonlar/${String(revId)}/kaydet`, {
    surum: sayi(oku, 'revizyon', 'surum'), aciklama: 'BNZ zorlama rotası',
    adimlar: [rotaAdimi(10, tip('TRN'), 'Tornalama', makineler[0]?.[0] ?? 0, hammaddeNo, PARCA_BASI),
      rotaAdimi(20, tip('FRZ'), 'Frezeleme', makineler[1]?.[0] ?? 0, null), rotaAdimi(30, tip('FRZ'), 'Taşlama', makineler[2]?.[0] ?? 0, null)],
  });
  const gonder = await c(PLANLAMA, 'POST', `/api/rota/revizyonlar/${String(revId)}/onaya-gonder`, { surum: sayi(kayit, 'surum') });
  await c(MUDUR, 'POST', `/api/rota/revizyonlar/${String(revId)}/onayla`, { surum: sayi(gonder, 'surum'), yururlugeAl: true });
  return revId;
}

// Aynı ürünün emirleri ayrı sipariş satırına bağlıdır: sevk ve kalan sipariş sayısı da dizilerde değişir.
async function emirleriAc(c: Cagir, mamulNo: number, revId: number, bugun: string): Promise<{ emirler: number[]; firmaId: number }> {
  const firmaId = sayi(await c(PLANLAMA, 'POST', '/api/musteri-tedarikci/firmalar/ekle', { ad: 'BNZ zorlama müşterisi', tur: 'musteri' }), 'firma', 'id');
  const emirler: number[] = [];
  for (const [i, adet] of ADETLER.entries()) {
    const no = `BNZ-Z-MS-${String(i + 1)}`;
    const termin = gunEkle(bugun, 20 + i);
    const sip = await c(PLANLAMA, 'POST', '/api/siparisler/ekle', siparisGovdesi(firmaId, no, bugun, termin, mamulNo, adet, null));
    const id = sayi(sip, 'id');
    const gu = await c(MUDUR, 'POST', `/api/siparisler/${String(id)}/guncelle`, { ...siparisGovdesi(firmaId, no, bugun, termin, mamulNo, adet, '100'), surum: sayi(sip, 'surum') });
    await c(MUDUR, 'POST', `/api/siparisler/${String(id)}/onayla`, { surum: sayi(gu, 'surum') });
    const satir = sayi(await c(PLANLAMA, 'GET', `/api/siparisler/${String(id)}`), 'satirlar', 0, 'id');
    const proje = await c(PLANLAMA, 'POST', `/api/projeler/siparisten/${String(id)}/ac`, { kod: `BNZ.Z.${String(i + 1)}`, ad: `BNZ zorlama ${String(i + 1)}`, baslangic: bugun, bitis: termin, aciklama: null });
    emirler.push(sayi(await c(PLANLAMA, 'POST', `/api/rota/revizyonlar/${String(revId)}/emre-kopyala`, { adet, teslim: termin, projeId: sayi(proje, 'id'), siparisSatiriId: satir, stoktanRezerve: false }), 'uretimEmriId'));
  }
  return { emirler, firmaId };
}

// Lot numarası sıradan gelir; sonraki fabrika kendi lotlarını `ilk`ten başlatır.
export async function hammaddeAl(c: Cagir, hammaddeNo: number, adetler: readonly number[] = LOT_ADETLERI, ilk = 1): Promise<void> {
  for (const [i, adet] of adetler.entries()) {
    const kabul = await c(DEPO, 'POST', '/api/stok/mal-kabul', {
      tur: 'diger', irsaliyeNo: `BNZ-Z-IRS-${String(i + ilk)}`,
      satirlar: [{ malzemeId: hammaddeNo, miktar: String(adet * PARCA_BASI), parti: { tedarikciPartiNo: `BNZ-Z-TP-${String(i + ilk)}`, dokumNo: null, sertifikaNo: null } }],
    });
    const bekleyen = await c(KALITE, 'GET', '/api/kalite-merkezi/giris/bekleyenler');
    for (const s of gkkBekleyenleri(bekleyen, String(alan(kabul, 'belge', 'no')))) {
      await c(KALITE, 'POST', `/api/kalite-merkezi/giris/${String(s.satirId)}/gkk`, { kabul: s.miktar, hatali: '0' });
    }
  }
}

// Plansız işleri taslağa yazıp canlıya alır; hiç iş seçilmezse plana dokunmaz.
async function isleriYerlestir(c: Cagir, makine: (is: unknown) => number | undefined): Promise<number> {
  const canli = await c(PLANLAMA, 'GET', '/api/plan');
  const kuyruk = new Map<number, Kayit[]>();
  for (const y of liste(canli, 'yerlesmemis')) {
    const m = makine(y);
    if (m !== undefined) kuyruk.set(m, [...(kuyruk.get(m) ?? []), { emirNo: alan(y, 'emirNo'), opNo: alan(y, 'opNo'), dondurulmus: false }]);
  }
  if (kuyruk.size === 0) return 0;
  const baslangic = new Date(Date.now() + 3_600_000).toISOString();
  const taslakId = sayi(await c(PLANLAMA, 'POST', '/api/plan/kuyruklari-yaz', {
    kuyruklar: [...kuyruk].map(([id, isler]) => ({ kaynak: { tur: 'makine', id }, baslangic, isler })), planSurumu: alan(canli, 'surum'),
  }), 'taslak');
  const plan = await c(PLANLAMA, 'GET', `/api/plan?taslak=${String(taslakId)}`);
  const yol = `/api/plan/senaryolar/${String(taslakId)}`;
  const onayda = await c(PLANLAMA, 'POST', `${yol}/onaya-gonder`, { surum: alan(plan, 'taslak', 'surum') });
  await c(PLANLAMA, 'POST', `${yol}/canliya-al`, {
    surum: sayi(liste(onayda, 'senaryolar').find((x) => alan(x, 'id') === taslakId), 'surum'), cakismalariKabul: true,
    // Dört saat kuralı koşunun saatine bakar; gerekçe yazılmazsa aynı tohum kimi saatte kurulamaz.
    dortSaatGerekcesi: 'ORN zorlama koşusu',
  });
  return [...kuyruk.values()].flat().length;
}

async function planiKur(c: Cagir, emirler: readonly number[], makineler: number[][]): Promise<void> {
  await c(PLANLAMA, 'POST', '/api/plan/planlama-kayitlari/yaz', { anahtar: PLANLAMA_KAYDI, bicim: 'json', beklenenSurum: null, deger: bosPlanlamaCalismasi(tesisGunu(Date.now())) });
  await isleriYerlestir(c, (y) => {
    const sira = emirler.indexOf(sayi(y, 'uretimEmriId'));
    if (sira < 0) return undefined;
    // Her emir istasyonun kendi tezgâhındadır; yoksa ikinci emir "makine dolu" retinde kalır.
    const m = makineler[sayi(y, 'opNo') / 10 - 1]?.[sira];
    if (m === undefined) throw new Error('Planlanacak işin tezgâhı yok');
    return m;
  });
}

// Bölünen emrin yeni işi plansızdır ve terminale yayınlanamaz; planlamacı onu yerleştirir.
export async function yeniIsleriPlanla(i: Istemci, isler: readonly { emirId: number; opNo: number }[], tezgahlari: readonly (readonly number[])[]): Promise<number> {
  return await isleriYerlestir(cagirici(i), (y) => {
    const opNo = sayi(y, 'opNo');
    const m = tezgahlari[opNo / 10 - 1] ?? [];
    return isler.some((x) => x.emirId === sayi(y, 'uretimEmriId') && x.opNo === opNo) ? m[sayi(y, 'uretimEmriId') % m.length] : undefined;
  });
}

// Her iki lotun yarısı torna istasyonuna teslim edilir; kalan depoda kalır ve onu dizi kendisi getirir. İlk iki emrin refakat kartı açıktır.
// Üretim lotu akışı açıkken malzeme emre verilir: iş ancak kendisine verilen malzemeyle kendi lotunu açar, refakat kartı kullanılmaz.
async function terminaleHazirla(c: Cagir, emirler: readonly number[], hammaddeNo: number, tornaId: number, acikAkis: boolean): Promise<void> {
  const bakiyeler = liste(await c(DEPO, 'GET', `/api/stok/malzemeler/${String(hammaddeNo)}`), 'bakiyeler').filter((b) => Number(alan(b, 'miktar')) > 0);
  for (const [i, b] of bakiyeler.entries()) {
    const uretimEmriId = emirler[i];
    const miktar = String((Number(alan(b, 'miktar')) / PARCA_BASI / 2) * PARCA_BASI);
    const t = await c(DEPO, 'POST', '/api/stok/teslimler/gonder', {
      malzemeId: hammaddeNo, miktar, partiId: sayi(b, 'partiId'), statuId: null, kaynak: { konumId: sayi(b, 'konumId') }, hedef: { istasyonId: tornaId }, uretimEmriId: acikAkis ? uretimEmriId ?? null : null,
      kartOnayi: true, not: null, kaynakKimligi: `bnz-zorla-hazirlik-${String(i)}`,
    });
    await c(MUDUR, 'POST', `/api/stok/teslimler/${String(sayi(t, 'teslim', 'id'))}/teslim-al`, { surum: sayi(t, 'teslim', 'surum'), alinan: miktar });
    if (uretimEmriId !== undefined && !acikAkis) await c(DEPO, 'POST', '/api/stok/refakat-partileri/ac', { uretimEmriId, partiId: sayi(b, 'partiId') });
  }
}

async function paketleriYayinla(c: Cagir, emirler: readonly number[]): Promise<void> {
  const belgeler = liste(await c(PLANLAMA, 'GET', '/api/arkon/belgeler/pkgs'), 'belgeler');
  for (const emirId of emirler) {
    for (const ie of liste(await c(PLANLAMA, 'GET', `/api/adimli-emirler/${String(emirId)}`), 'emir', 'isEmirleri')) {
      const kimlik = `tmi-ie-${String(sayi(ie, 'id'))}`;
      const paket = alan(belgeler.find((b) => alan(b, 'kimlik') === kimlik), 'govde');
      if (typeof paket !== 'object' || paket === null) throw new Error(`${kimlik} Hazırlık'ta yok`);
      await c(PLANLAMA, 'POST', `/api/arkon/belgeler/pkgs/${kimlik}/yaz`, { taban: null, govde: { ...paket, status: 'published', steps: [{ id: 's1' }] }, kaynak: 'y1' });
    }
  }
}

export async function dunyaKur(i: Istemci, a: { acikAkis?: true } = {}): Promise<{ emirler: number[] }> {
  const c = cagirici(i);
  if (a.acikAkis) await c(YONETICI, 'POST', '/api/ayarlar/stok.uretim-lotu-akisi/degistir', { deger: true });
  const bugun = tesisGunu(Date.now());
  for (const n of [1, 2]) await c(PLANLAMA, 'POST', '/api/musteri-tedarikci/firmalar/ekle', { ad: `BNZ zorlama fasoncusu ${String(n)}`, tur: 'tedarikci', fason: true });
  const mamulNo = await kartAc(c, 'mamul');
  const hammaddeNo = await kartAc(c, 'hammadde');
  const { makineler, istasyonIdleri } = await tezgahlar(c);
  const revId = await rotaKur(c, mamulNo, hammaddeNo, makineler);
  const { emirler, firmaId } = await emirleriAc(c, mamulNo, revId, bugun);
  await hammaddeAl(c, hammaddeNo);
  await planiKur(c, emirler, makineler);
  await terminaleHazirla(c, emirler, hammaddeNo, istasyonIdleri[0] ?? 0, a.acikAkis === true);
  await paketleriYayinla(c, emirler);
  // Teslim noktası olmadan sevkiyat işi açılamaz.
  await c(DEPO, 'POST', '/api/sevkiyat/noktalar/ekle', { ad: 'BNZ zorlama noktası', tur: 'musteri', enlem: 39.95, boylam: 32.85, adres: null, durakSuresiDakika: 15, firmaId });
  return { emirler };
}
