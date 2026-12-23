import { alan, liste, sayi } from '../senaryolar/uretim.ts';
import { SayiHatasi } from './ekran.ts';
import { PARCA_BASI_KG } from './hazirlik.ts';
import type { Istemci } from './istemci.ts';
import type { EmirSayfasi } from './emir-sayfasi.ts';
import type { Parca, Tesis } from './hazirlik.ts';

// Ekrandaki sayının sunucudaki karşılığı. Stok, kartın kendi bakiyelerinden okunur: parça OP 10'dan sonra da hammadde kartında ve
// kilogramla durur (2,5 kg bir parça), emrin son çıkışında mamul kartına adetle geçer.
export interface Bakiye { konumId: number; konumKod: string; statuId: number | null; kaliteDurumu: string; miktar: number }

export async function bakiyeler(i: Istemci, malzemeId: number): Promise<Bakiye[]> {
  return liste(await i.oku('ornek.depo', `/stok/malzemeler/${String(malzemeId)}`), 'bakiyeler').map((b) => ({
    konumId: sayi(b, 'konumId'), konumKod: String(alan(b, 'konumKod')), statuId: (alan(b, 'statuId') ?? null) as number | null,
    kaliteDurumu: String(alan(b, 'kaliteDurumu')), miktar: Number(alan(b, 'miktar')),
  }));
}

export const istasyonKodu = (istasyonId: number): string => `IST-${String(istasyonId)}`;

// İstasyondaki satırlar toplanmadan döner: +10 ile -10 yan yana durunca toplam doğru görünür (Z5).
export const yerdekiler = async (i: Istemci, malzemeId: number, konumKod: string): Promise<number[]> =>
  (await bakiyeler(i, malzemeId)).filter((b) => b.konumKod === konumKod && b.miktar !== 0).map((b) => b.miktar).sort((x, y) => x - y);

export async function sayimlar(i: Istemci, emirId: number): Promise<Record<number, number>> {
  const e = await i.oku('ornek.planlama', `/adimli-emirler/${String(emirId)}`);
  return Object.fromEntries(liste(e, 'emir', 'isEmirleri').map((x) => [sayi(x, 'opNo'), Number(alan(x, 'sayim', 'saglam') ?? 0)]));
}

// Kalite kararının açtığı kol emirlerinden iptal olmayanlar (hurda kolu kapanır, rework kolu yaşar).
export async function acikKollar(i: Istemci, emirId: number): Promise<number[]> {
  const kollar = alan(await i.oku('ornek.planlama', `/adimli-emirler/${String(emirId)}`), 'emir', 'parti', 'altEmirIdleri') as number[];
  const durumlar = await Promise.all(kollar.map(async (id) => alan(await i.oku('ornek.planlama', `/adimli-emirler/${String(id)}`), 'emir', 'durum')));
  return kollar.filter((_, n) => durumlar[n] !== 'iptal');
}

export async function baslamaSaatleri(i: Istemci, emirId: number): Promise<Record<number, string | null>> {
  const e = await i.oku('ornek.planlama', `/adimli-emirler/${String(emirId)}`);
  return Object.fromEntries(liste(e, 'emir', 'isEmirleri').map((x) => [sayi(x, 'opNo'), (alan(x, 'baslama') ?? null) as string | null]));
}

export async function eksiYok(i: Istemci, p: Parca): Promise<void> {
  for (const [ad, no] of [['hammadde', p.hammaddeNo], ['mamul', p.mamulNo]] as const) {
    const eksi = (await bakiyeler(i, no)).filter((b) => b.miktar < 0);
    if (eksi.length > 0) throw new SayiHatasi(`Eksi stok yok (${ad})`, '0 satır', eksi.map((b) => `${b.konumKod} ${String(b.miktar)}`).join(', '));
  }
}

export const kg = (adet: number): number => adet * PARCA_BASI_KG;

// "Her senaryonun sonunda bakılan beş şey" 1-3. Dördüncüsü (başka emrin parçası) ayrı kart ve ayrı istasyonla kurulduğu için burada
// değil koşu sonunda denetçidedir; beşincisi Sahne.hataYok.
export async function sonDenetim(i: Istemci, a: { parca: Parca; tesis: Tesis; bitenler: readonly (keyof Tesis)[]; emirler: readonly { sayfa: EmirSayfasi; saglam: Readonly<Record<number, number>> }[] }, esit: <T>(ne: string, beklenen: T, oku: () => Promise<T>) => Promise<void>): Promise<void> {
  for (const { sayfa, saglam } of a.emirler) {
    await sayfa.ac();
    for (const [op, beklenen] of Object.entries(saglam)) {
      await esit(`Sunucuda OP ${op} sağlam`, beklenen, async () => (await sayimlar(i, sayfa.emirId))[Number(op)] ?? 0);
      await esit(`Emir sayfasında OP ${op} sağlam`, beklenen, async () => await sayfa.adet(Number(op), 'Sağlam') ?? 0);
    }
  }
  for (const ad of a.bitenler) {
    for (const no of [a.parca.hammaddeNo, a.parca.mamulNo]) {
      await esit(`Biten istasyonda (${ad}) parça`, [], () => yerdekiler(i, no, istasyonKodu(a.tesis[ad].id)));
    }
  }
  await eksiYok(i, a.parca);
}
