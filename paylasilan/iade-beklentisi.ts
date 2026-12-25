// 4829: kalite kararıyla tedarikçiye iade edilen parçanın siparişteki karşılığı. Kararı yazan sunucu ile soruyu gösteren ekranlar aynı
// hesabı okur; kişi ekranda gördüğü adedi onaylar.
export interface IadeLotu {
  // Sipariş birimindedir: siparişin miktarı, bütün teslimlerin neti ve bu lotun teslimi.
  siparisMiktari: string; siparisNeti: string; lotNeti: string;
  // Lotun stok birimindeki teslimi; hatalı miktar bu birimdedir.
  lotStogu: string; birim: string;
  // Siparişin yenisini bekleyemeyeceği neden; bekleyebiliyorsa null.
  engel: string | null;
}
// sorulur: `beklenen` adet için "yenisi beklenir mi" sorulur. fazla: iade edilen zaten siparişten fazlaydı. kucuk: sipariş biriminde sıfıra
// yuvarlanır. engel: sipariş kapanmış. Miktarlar sipariş birimindedir.
export interface IadeSonucu { hal: 'sorulur' | 'fazla' | 'kucuk' | 'engel'; iade: string; beklenen: string }

const BASAMAK = 4;
const tam = (x: string): bigint => {
  const [t = '0', k = ''] = x.replace('-', '').split('.');
  const n = BigInt(t + k.slice(0, BASAMAK).padEnd(BASAMAK, '0'));
  return x.startsWith('-') ? -n : n;
};
const metin = (n: bigint): string => {
  const m = (n < 0n ? -n : n).toString().padStart(BASAMAK + 1, '0');
  const s = `${m.slice(0, -BASAMAK)}.${m.slice(-BASAMAK)}`.replace(/0+$/, '').replace(/\.$/, '');
  return n < 0n ? `-${s}` : s;
};
const oranla = (x: bigint, pay: bigint, payda: bigint): bigint => (x * pay * 2n + payda) / (payda * 2n);
const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);

export function iadeSonucu(l: IadeLotu, hatali: string): IadeSonucu {
  const lot = tam(l.lotNeti), stok = tam(l.lotStogu), h = tam(hatali);
  // Lotun tamamı iade edilince net tam sıfırlanır; oranla hesap yuvarlama artığı bırakırdı.
  const iade = h >= stok ? lot : oranla(h, lot, stok);
  if (iade <= 0n) return { hal: 'kucuk', iade: '0', beklenen: '0' };
  if (l.engel !== null) return { hal: 'engel', iade: metin(iade), beklenen: '0' };
  const acik = tam(l.siparisMiktari) - (tam(l.siparisNeti) - iade);
  // Birim çevrilen teslimde bir stok biriminin yüzde birinden küçük açık yuvarlamadandır, yeni mal beklenmez.
  const pay = l.lotNeti === l.lotStogu ? 0n : (lot * 100n) / stok;
  const beklenen = acik > pay ? enAz(acik, iade) : 0n;
  return { hal: beklenen > 0n ? 'sorulur' : 'fazla', iade: metin(iade), beklenen: metin(beklenen) };
}

// Teslimden düşülecek miktar. Yenisi beklenmiyorsa yalnız siparişi aşan kısım düşer: sipariş tamam kalır, sonra gelen fazla sayılır.
export function iadeDusumu(l: IadeLotu, hatali: string, yenisiBeklenir: boolean): { miktar: string; stokMiktar: string } | null {
  const s = iadeSonucu(l, hatali);
  if (s.hal === 'kucuk' || s.hal === 'engel') return null;
  const iade = tam(s.iade), dusen = yenisiBeklenir ? iade : iade - tam(s.beklenen);
  if (dusen <= 0n) return null;
  const lot = tam(l.lotNeti), stok = tam(l.lotStogu);
  const stokMiktar = dusen === lot ? stok : dusen === iade ? tam(hatali) : oranla(dusen, stok, lot);
  return stokMiktar <= 0n ? null : { miktar: metin(dusen), stokMiktar: metin(stokMiktar) };
}

const sayi = (m: string): string => Number(m).toLocaleString('tr-TR', { maximumFractionDigits: 4 });
export const iadeMiktarMetni = (miktar: string, birim: string): string => `${sayi(miktar)} ${birim}`;
// Soru sorulmayan iadede kişiye yazılan neden.
export function iadeNedeni(l: IadeLotu, s: IadeSonucu): string | null {
  if (s.hal === 'fazla') return 'Fazla gelen iade ediliyor; yenisi beklenmez.';
  if (s.hal === 'kucuk') return `Miktar sipariş biriminde (${l.birim}) sıfıra yuvarlanıyor; siparişteki teslim değişmez.`;
  return s.hal === 'engel' ? l.engel : null;
}
