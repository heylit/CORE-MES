import type {
  DuzeltmeSatiri, IleriListesi, MatrisKopyalaGovdesi, MatrisTopluGovdesi, TakvimCevabi, Vardiya, VardiyaGunleriGovdesi,
} from '#paylasilan/sozlesme/vardiya.ts';
import type { Komut } from './komut.ts';
import { GUNLER, haftaGunuAdi, tarihEkle, tarihMetni } from './gosterim.ts';

// 4931: başka bir günün düzeni yazılırken ekranın kendi komutları sunucuya gitmez; seçilen günün düzenine taslak olarak uygulanır. Kaydedilecek satırlar
// o günün düzeni ile taslağın farkıdır: geri çevrilen değişiklik satır bırakmaz.
type Hucre = TakvimCevabi['matris'][number];
const HAFTA = [1, 2, 3, 4, 5, 6, 7];

const matrisDegistir = (t: TakvimCevabi, degisir: (m: Hucre) => boolean, yeni: readonly Hucre[]): TakvimCevabi =>
  ({ ...t, matris: [...t.matris.filter((m) => !degisir(m)), ...yeni] });

const haftayiKopyala = (t: TakvimCevabi, kaynak: number, hedefler: readonly number[]): TakvimCevabi => matrisDegistir(t, (m) => hedefler.includes(m.isMerkeziId),
  hedefler.flatMap((isMerkeziId) => t.matris.filter((m) => m.isMerkeziId === kaynak).map((m) => ({ ...m, isMerkeziId }))));

export function taslagaUygula(t: TakvimCevabi, { yol, govde }: Komut): TakvimCevabi {
  const [, kaynak = '', a = '', b = ''] = yol.split('/');
  const vardiyaId = () => (govde as { vardiyaId: number | null }).vardiyaId;
  switch (`${kaynak}/${b === '' ? a : b}`) {
    case 'vardiyalar/guncelle': return { ...t, vardiyalar: t.vardiyalar.map((v) => (v.id === Number(a) ? { ...v, ...(govde as Vardiya) } : v)) };
    case 'vardiya-matrisi/degistir': {
      const { acik, ...g } = govde as Hucre & { acik: boolean };
      return matrisDegistir(t, (m) => m.isMerkeziId === g.isMerkeziId && m.gun === g.gun && m.vardiyaId === g.vardiyaId, acik ? [g] : []);
    }
    case 'vardiya-matrisi/hafta-uygula': {
      const { kaynakIsMerkeziId: k } = govde as { kaynakIsMerkeziId: number };
      return haftayiKopyala(t, k, t.isMerkezleri.filter((m) => m.aktif && m.id !== k).map((m) => m.id));
    }
    case 'vardiya-matrisi/kopyala': {
      const g = govde as MatrisKopyalaGovdesi;
      return haftayiKopyala(t, g.kaynakIsMerkeziId, g.hedefIsMerkeziIdleri);
    }
    case 'vardiya-matrisi/toplu-yaz': {
      const g = govde as MatrisTopluGovdesi;
      return matrisDegistir(t, (m) => g.isMerkeziIdleri.includes(m.isMerkeziId) && g.gunler.includes(m.gun) && (g.kip === 'ayarla' || g.vardiyaIdleri.includes(m.vardiyaId)),
        g.kip === 'kaldir' ? [] : g.isMerkeziIdleri.flatMap((isMerkeziId) => g.gunler.flatMap((gun) => g.vardiyaIdleri.map((v) => ({ isMerkeziId, gun, vardiyaId: v })))));
    }
    case 'vardiya-gunleri/degistir': {
      const g = govde as VardiyaGunleriGovdesi;
      return { ...t, vardiyaGunleri: [...(t.vardiyaGunleri ?? []).filter((x) => x.vardiyaId !== g.vardiyaId), ...g.gunler.map((gun) => ({ vardiyaId: g.vardiyaId, gun }))] };
    }
    case 'kisi-vardiyalari/belirle': {
      const v = vardiyaId();
      return { ...t, kisiVardiyalari: [...t.kisiVardiyalari.filter((k) => k.kisiId !== Number(a)), ...(v === null ? [] : [{ kisiId: Number(a), vardiyaId: v }])] };
    }
    case 'departman-vardiyalari/belirle': {
      const v = vardiyaId();
      return { ...t, departmanVardiyalari: [...(t.departmanVardiyalari ?? []).filter((d) => d.departmanNo !== Number(a)), ...(v === null ? [] : [{ departmanNo: Number(a), vardiyaId: v }])] };
    }
    case 'vardiya-varsayilani/belirle': return { ...t, varsayilanVardiyaId: vardiyaId() };
    default: throw new Error(`Taslakta karşılığı olmayan komut: ${yol}`);
  }
}

// Bugünkü düzene giden komutun değiştirdiği kayıtlar. Yeni vardiya ve kapalı gün düzen satırı değildir.
export const komutunSatirlari = (t: TakvimCevabi, k: Komut): DuzeltmeSatiri[] =>
  (k.yol === '/vardiyalar' || k.yol.startsWith('/takvim-gunleri') ? [] : duzeltmeSatirlari(t, taslagaUygula(t, k)));

const saatleri = (v: Vardiya) => ({ baslangic: v.baslangic, bitis: v.bitis, aktif: v.aktif, molalar: v.molalar.map((m) => ({ baslangic: m.baslangic, bitis: m.bitis })) });
const ayni = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const hucreVardiyalari = (t: TakvimCevabi, isMerkeziId: number, gun: number): number[] =>
  t.matris.filter((m) => m.isMerkeziId === isMerkeziId && m.gun === gun).map((m) => m.vardiyaId).sort((a, b) => a - b);

export function duzeltmeSatirlari(once: TakvimCevabi, sonra: TakvimCevabi): DuzeltmeSatiri[] {
  const atamalar = (o: readonly (readonly [number, number])[], s: readonly (readonly [number, number])[]): [number, number | null][] => {
    const [eski, yeni] = [new Map(o), new Map(s)];
    return [...new Set([...eski.keys(), ...yeni.keys()])].filter((k) => eski.get(k) !== yeni.get(k)).map((k) => [k, yeni.get(k) ?? null]);
  };
  const gunAcik = (t: TakvimCevabi, vardiyaId: number, gun: number) => (t.vardiyaGunleri ?? []).some((g) => g.vardiyaId === vardiyaId && g.gun === gun);
  const departmanlar = (t: TakvimCevabi) => (t.departmanVardiyalari ?? []).map((d) => [d.departmanNo, d.vardiyaId] as const);
  const kisiler = (t: TakvimCevabi) => t.kisiVardiyalari.map((k) => [k.kisiId, k.vardiyaId] as const);
  return [
    ...sonra.vardiyalar.flatMap((v): DuzeltmeSatiri[] => {
      const eski = once.vardiyalar.find((x) => x.id === v.id);
      return eski && !ayni(saatleri(eski), saatleri(v)) ? [{ tur: 'vardiya', hedefId: v.id, deger: saatleri(v) }] : [];
    }),
    ...sonra.isMerkezleri.flatMap((m) => HAFTA.flatMap((gun): DuzeltmeSatiri[] => {
      const deger = hucreVardiyalari(sonra, m.id, gun);
      return ayni(hucreVardiyalari(once, m.id, gun), deger) ? [] : [{ tur: 'matris', hedefId: m.id, gun, deger }];
    })),
    ...sonra.vardiyalar.flatMap((v) => HAFTA.flatMap((gun): DuzeltmeSatiri[] => {
      const deger = gunAcik(sonra, v.id, gun);
      return gunAcik(once, v.id, gun) === deger ? [] : [{ tur: 'vardiya-gunu', hedefId: v.id, gun, deger }];
    })),
    ...atamalar(kisiler(once), kisiler(sonra)).map(([hedefId, deger]): DuzeltmeSatiri => ({ tur: 'kisi', hedefId, deger })),
    ...atamalar(departmanlar(once), departmanlar(sonra)).map(([hedefId, deger]): DuzeltmeSatiri => ({ tur: 'departman', hedefId, deger })),
    ...((once.varsayilanVardiyaId ?? null) === (sonra.varsayilanVardiyaId ?? null) ? [] : [{ tur: 'varsayilan' as const, deger: sonra.varsayilanVardiyaId ?? null }]),
  ];
}

export function satirMetni(s: DuzeltmeSatiri, hedefAd: string | null, vardiyalar: readonly { id: number; ad: string }[]): string {
  const ad = hedefAd ?? 'Silinmiş kayıt';
  const vardiya = (id: number | null, bos: string) => (id === null ? bos : vardiyalar.find((v) => v.id === id)?.ad ?? 'silinmiş vardiya');
  switch (s.tur) {
    case 'vardiya': return `${ad}: ${s.deger.baslangic}–${s.deger.bitis}${s.deger.molalar.map((m) => `, mola ${m.baslangic}–${m.bitis}`).join('')}${s.deger.aktif ? '' : ', kullanım dışı'}`;
    case 'matris': return `${ad}, ${GUNLER[s.gun - 1] ?? ''}: ${s.deger.map((v) => vardiya(v, '')).join(', ') || 'vardiya yok'}`;
    case 'vardiya-gunu': return `${ad}, ${GUNLER[s.gun - 1] ?? ''}: ofis günü ${s.deger ? 'açık' : 'kapalı'}`;
    case 'kisi': return `${ad}: ${vardiya(s.deger, 'vardiya seçilmedi')}`;
    case 'departman': return `${ad} departmanı: ${vardiya(s.deger, 'tesis varsayılanı')}`;
    case 'varsayilan': return `Tesis varsayılanı: ${vardiya(s.deger, 'yok, İK ayarı')}`;
  }
}

export const aralikMetni = (ilkGun: string, sonGun: string): string => (ilkGun === sonGun ? tarihMetni(ilkGun) : `${tarihMetni(ilkGun)} – ${tarihMetni(sonGun)}`);
const AYLAR = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const ayMetni = (ay: string): string => `${AYLAR[Number(ay.slice(5)) - 1] ?? ''} ${ay.slice(0, 4)}`;

// Son gün boşsa "ve bundan sonra"dır. Aynı kural sunucuda da denetlenir; burada düğmeye basmadan söylenir.
export function aralikHatasi(ilkGun: string, sonGun: string | null, bugun: string): string | null {
  if (ilkGun >= bugun) return 'İlk gün en geç dün olabilir.';
  if (sonGun === null) return null;
  if (sonGun >= bugun) return 'Son gün en geç dün olabilir. Bugün de değişecekse "Bundan sonra da geçerli"yi işaretle.';
  return sonGun < ilkGun ? 'Son gün ilk günden önce olamaz.' : null;
}

const AZAMI_ILERI_GUN = 366;
export function ileriHatasi(ilkGun: string, bugun: string): string | null {
  if (ilkGun <= bugun) return 'İlk gün en erken yarın olabilir.';
  return ilkGun > tarihEkle(bugun, AZAMI_ILERI_GUN) ? 'İlk gün en çok bir yıl sonrası olabilir.' : null;
}

export const gunYaz = (tarih: string): string => `${tarihMetni(tarih)} ${haftaGunuAdi(tarih)}`;
export const gunleriYaz = (l: readonly string[]): string => l.map(gunYaz).join(', ');
// Değişiklikler çoğunlukla hafta başında başlar.
export function sonrakiPazartesi(bugun: string): string {
  const gun = GUNLER.findIndex((g) => g === haftaGunuAdi(bugun));
  return tarihEkle(bugun, 7 - gun);
}

const hedef = (s: DuzeltmeSatiri): string => [s.tur, 'hedefId' in s ? s.hedefId : '', 'gun' in s ? s.gun : ''].join(':');
// Verilen günden başlayarak yazılan satırlarla aynı kayda ait bekleyen değişiklikler: aynı günden başlayanın yerine geçilir, sonraki kendi
// gününde bu değerin yerini alır.
export function bekleyenleriBul(l: IleriListesi | undefined, satirlar: readonly DuzeltmeSatiri[], ilkGun: string): { yerine: number; sonraki: string[] } {
  const hedefler = new Set(satirlar.map(hedef));
  const gunler = (l?.degisiklikler ?? []).filter((d) => d.durum === 'bekliyor' && d.ilkGun >= ilkGun)
    .flatMap((d) => d.satirlar.filter((x) => x.uygulanir && x.satir !== null && hedefler.has(hedef(x.satir))).map(() => d.ilkGun));
  return { yerine: gunler.filter((g) => g === ilkGun).length, sonraki: [...new Set(gunler.filter((g) => g > ilkGun))].sort() };
}
