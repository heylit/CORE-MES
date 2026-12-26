import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { kolBaglami, senaryo } from '../senaryo.ts';
import { gunEkle } from './finans.ts';
import type { SenaryoBaglami } from '../senaryo.ts';
import type { Hesap } from '../../hesaplar.ts';

// Üretim dışındaki modüllerin temel işi baştan sona: araç görevi, bakım talebi, zimmet, ziyaretçi, takım çıkışı, izin ve toplantı.
// Her işin sonunda kayıt başka bir ekranın okumasıyla karşılaştırılır; ikinci basış ve aynı kaydı iki kişinin alması reddedilmelidir.
// İdari işler ve kapı görevlisinin örnek hesabı yoktur; o adımları yönetici atar.
const YONETICI: Hesap = 'ornek.yonetici';
const MUDUR: Hesap = 'ornek.mudur';
const OPERATOR: Hesap = 'ornek.operator1';
const PLANLAMA: Hesap = 'ornek.planlama';
const DEPO: Hesap = 'ornek.depo';
const API = '/api';

export const SON_ADIM = 'ofis günü: bütün işler kapandı';

type Kayit = Record<string, unknown>;
type Deger = string | number | boolean | null;
export const kayit = (d: unknown): Kayit => (typeof d === 'object' && d !== null && !Array.isArray(d) ? (d as Kayit) : {});
export const dizi = (d: unknown, alan: string): Kayit[] => { const v = kayit(d)[alan]; return Array.isArray(v) ? v.map(kayit) : []; };

// yazildi: düşen adım kendi satırını yazdı, iş ayrıca yazılmaz.
export class Yarim extends Error {
  readonly yazildi: boolean;
  constructor(ileti: string, yazildi = false) { super(ileti); this.yazildi = yazildi; }
}

export function sayi(d: unknown, alan: string): number {
  const v = kayit(d)[alan];
  if (typeof v !== 'number') throw new Yarim(`cevapta ${alan} yok`);
  return v;
}

const bul = (liste: readonly Kayit[], id: number, ne: string): Kayit => {
  const k = liste.find((x) => x['id'] === id);
  if (k === undefined) throw new Yarim(`${ne} ${String(id)} listede yok`);
  return k;
};

// Beklenen alanların gelen kayıttaki farkı; fark yoksa null.
export function farklar(beklenen: Readonly<Record<string, Deger>>, gelen: unknown): string | null {
  const g = kayit(gelen);
  const fark = Object.entries(beklenen).filter(([k, v]) => g[k] !== v).map(([k, v]) => `${k}: ${JSON.stringify(g[k])}, beklenen ${JSON.stringify(v)}`);
  return fark.length === 0 ? null : fark.join('; ');
}

// Adımı düşen iş burada durur: arkasındaki adımlar olmayan kaydı arayıp boş yere düşmez.
const kolKur = (b: SenaryoBaglami) => {
  const iste = async (rol: Hesap, ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<unknown> => {
    const c = await b.bekle(rol, ad, yontem, `${API}${yol}`, 200, govde);
    if (c === null) throw new Yarim(ad, true);
    return c;
  };
  return {
    b, iste,
    oku: (rol: Hesap, yol: string): Promise<unknown> => iste(rol, `oku ${yol.replace(/\d+/g, ':id')}`, 'GET', yol),
    // Kurala aykırı istek sunucuda durur ve nedenini söyler; "geçti" ancak beklenen iletiyle.
    red: async (rol: Hesap, ad: string, yol: string, govde: unknown, ileti: RegExp): Promise<void> => {
      const tamam = await b.adim(rol, ad, async () => {
        const c = await b.rol(rol).istek('POST', `${API}${yol}`, govde);
        const gelen = JSON.stringify(c.govde);
        const dogru = c.durum >= 400 && c.durum < 500 && ileti.test(gelen);
        return { yontem: 'POST', yol: `${API}${yol}`, beklenen: `ret: ${ileti.source}`, gelen: `${String(c.durum)} ${gelen.slice(0, 200)}`, ...(dogru ? {} : { sonuc: 'dustu' as const }) };
      });
      if (!tamam) throw new Yarim(ad, true);
    },
    denk: async (rol: Hesap, ad: string, beklenen: Readonly<Record<string, Deger>>, gelen: unknown): Promise<void> => {
      const tamam = await b.adim(rol, ad, () => {
        const fark = farklar(beklenen, gelen);
        return Promise.resolve({ beklenen: JSON.stringify(beklenen), gelen: fark ?? 'aynı', ...(fark === null ? {} : { sonuc: 'dustu' as const }) });
      });
      if (!tamam) throw new Yarim(ad, true);
    },
  };
};
type Kol = ReturnType<typeof kolKur>;

async function kisiNo(k: Kol, rol: Hesap): Promise<number> {
  return sayi(kayit(await k.oku(rol, '/oturum'))['kullanici'], 'id');
}

async function aracGorevi(k: Kol, bugun: string): Promise<void> {
  const r = k.b.rastgele;
  const km = r.aralik(1000, 90_000);
  const yol = r.aralik(10, 400);
  const plaka = `${String(r.aralik(1, 81)).padStart(2, '0')} BNZ ${String(r.aralik(1000, 9999))}`;
  const arac = kayit(await k.iste(YONETICI, 'araç kartı aç', 'POST', '/idari-isler/araclar/ekle', { plaka, tur: 'kamyonet', sahiplik: 'sirket', km }))['arac'];
  const aracId = sayi(arac, 'id');
  const talep = async (rol: Hesap): Promise<Kayit> => kayit(kayit(await k.iste(rol, 'araç iste', 'POST', '/idari-isler/arac-gorevleri/ac',
    { amac: r.kod('gorev'), varis: 'BNZ-VARIS', tarih: bugun, donusTarihi: bugun }))['gorev']);
  const ilk = await talep(PLANLAMA);
  const ikinci = await talep(DEPO);
  const id = sayi(ilk, 'id');
  const onayli = kayit(await k.iste(YONETICI, 'aracı ver', 'POST', `/idari-isler/arac-gorevleri/${String(id)}/onayla`, { surum: sayi(ilk, 'surum'), aracId }))['gorev'];
  await k.red(YONETICI, 'aynı aracı aynı güne ikinci kez vermeyi dene', `/idari-isler/arac-gorevleri/${String(sayi(ikinci, 'id'))}/onayla`, { surum: sayi(ikinci, 'surum'), aracId }, /başka bir görevde/);
  await k.red(YONETICI, 'çıkış km\'sini aracınkinden küçük yazmayı dene', `/idari-isler/arac-gorevleri/${String(id)}/cikis`, { surum: sayi(onayli, 'surum'), km: km - 1 }, /kayıtlı km'sinden küçük/);
  const yolda = kayit(await k.iste(YONETICI, 'aracı çıkar', 'POST', `/idari-isler/arac-gorevleri/${String(id)}/cikis`, { surum: sayi(onayli, 'surum'), km }))['gorev'];
  const filo = async (): Promise<Kayit> => bul(dizi(await k.oku(MUDUR, '/idari-isler/araclar'), 'araclar'), aracId, 'araç');
  await k.denk(MUDUR, 'filoda araç görevde görünür', { durum: 'gorevde', km }, await filo());
  await k.iste(YONETICI, 'aracı geri al', 'POST', `/idari-isler/arac-gorevleri/${String(id)}/donus`, { surum: sayi(yolda, 'surum'), km: km + yol });
  await k.denk(MUDUR, 'filoda araç müsait, km dönüşünki', { durum: 'musait', km: km + yol }, await filo());
  await k.denk(PLANLAMA, 'isteyen kendi görevini tamamlanmış görür', { durum: 'tamamlandi', cikisKm: km, donusKm: km + yol },
    bul(dizi(await k.oku(PLANLAMA, '/idari-isler/arac-taleplerim'), 'gorevler'), id, 'görev'));
  await k.iste(DEPO, 'araçsız kalan isteği geri çek', 'POST', `/idari-isler/arac-gorevleri/${String(sayi(ikinci, 'id'))}/geri-cek`, { surum: sayi(ikinci, 'surum') });
}

async function bakimTalebi(k: Kol): Promise<void> {
  const govde = { kategori: 'elektrik', yer: k.b.rastgele.kod('yer'), aciliyet: 'acil' };
  const t = kayit(await k.iste(OPERATOR, 'bakım talebi aç', 'POST', '/idari-isler/talepler/ac', govde))['talep'];
  const id = sayi(t, 'id');
  const u = kayit(await k.iste(YONETICI, 'talebi üstlen', 'POST', `/idari-isler/talepler/${String(id)}/ustlen`, { surum: sayi(t, 'surum') }))['talep'];
  await k.red(OPERATOR, 'üstlenilmiş talebi geri çekmeyi dene', `/idari-isler/talepler/${String(id)}/geri-cek`, { surum: sayi(u, 'surum') }, /Yapılan talep geri çekilemez/);
  await k.iste(YONETICI, 'talebi kapat', 'POST', `/idari-isler/talepler/${String(id)}/kapat`, { surum: sayi(u, 'surum'), sonucNotu: 'BNZ-SONUC' });
  await k.denk(OPERATOR, 'açan talebini kapanmış ve sonucuyla görür', { durum: 'kapandi', sonucNotu: 'BNZ-SONUC' },
    bul(dizi(await k.oku(OPERATOR, '/idari-isler/taleplerim'), 'satirlar'), id, 'talep'));
}

async function zimmet(k: Kol, bugun: string): Promise<void> {
  const seriNo = k.b.rastgele.kod('seri');
  const d = kayit(await k.iste(YONETICI, 'demirbaş kaydet', 'POST', '/idari-isler/demirbaslar/ekle', { tur: 'dizustu', seriNo }))['demirbas'];
  const id = sayi(d, 'id');
  const kisiler = [await kisiNo(k, PLANLAMA), await kisiNo(k, DEPO)];
  // Aynı kayda aynı anda iki zimmet: biri yazılır, öteki durur.
  let alan = -1;
  await k.b.adim(YONETICI, 'aynı demirbaşı aynı anda iki kişiye ver: biri geçer', async () => {
    const c = await Promise.all(kisiler.map((kisiId) => k.b.rol(YONETICI).istek('POST', `${API}/idari-isler/demirbaslar/${String(id)}/zimmetle`, { surum: sayi(d, 'surum'), kisiId, verilis: bugun })));
    const gecen = c.flatMap((x, i) => (x.durum === 200 ? [i] : []));
    const oteki = c.find((x) => x.durum !== 200);
    alan = gecen[0] ?? -1;
    const ret = JSON.stringify(oteki?.govde ?? null);
    const dogru = gecen.length === 1 && oteki !== undefined && oteki.durum < 500 && /Yalnız boşta olan demirbaş/.test(ret);
    return { beklenen: 'bir 200, bir ret (boşta değil)', gelen: `${c.map((x) => String(x.durum)).join(', ')} ${ret.slice(0, 200)}`, ...(dogru ? {} : { sonuc: 'dustu' as const }) };
  });
  const sahip = [PLANLAMA, DEPO][alan];
  const bos = [DEPO, PLANLAMA][alan];
  if (sahip === undefined || bos === undefined) throw new Yarim('zimmet yazılmadı', true);
  const ustunde = async (rol: Hesap): Promise<Kayit> => ({ adet: dizi(await k.oku(rol, '/idari-isler/zimmetlerim'), 'zimmetler').filter((z) => z['seriNo'] === seriNo).length });
  await k.denk(sahip, 'alan kişi zimmeti kendi üzerinde bir kez görür', { adet: 1 }, await ustunde(sahip));
  await k.denk(bos, 'alamayan kişide zimmet yok', { adet: 0 }, await ustunde(bos));
  const demirbas = async (): Promise<Kayit> => bul(dizi(await k.oku(MUDUR, '/idari-isler/demirbaslar'), 'demirbaslar'), id, 'demirbaş');
  const z = kayit((await demirbas())['acikZimmet']);
  await k.iste(YONETICI, 'demirbaşı hasarlı iade al', 'POST', `/idari-isler/zimmetler/${String(sayi(z, 'id'))}/iade`, { surum: sayi(z, 'surum'), iade: bugun, iadeDurumu: 'hasarli' });
  await k.denk(MUDUR, 'hasarlı iade bakıma düşer, açık zimmet kalmaz', { durum: 'bakimda', acikZimmet: null }, await demirbas());
  await k.denk(sahip, 'iade edenin üzerinde zimmet kalmaz', { adet: 0 }, await ustunde(sahip));
}

async function ziyaretci(k: Kol): Promise<void> {
  const r = k.b.rastgele;
  const kart = kayit(await k.iste(YONETICI, 'ziyaretçi kartı tanımla', 'POST', '/nizamiye/kartlar', { kartNo: `B${String(k.b.gun)}-${String(k.b.kopya)}-${String(r.aralik(1000, 9999))}`, tur: 'ziyaretci', izinliBolge: null }));
  const kartId = sayi(kart, 'id');
  const gelecek = async (): Promise<Kayit> => kayit(await k.iste(PLANLAMA, 'ziyaretçi bildir', 'POST', '/ziyaretcilerim/on-kayit',
    { ad: r.kod('ziyaretci'), firmaAdi: null, telefon: null, neden: 'toplanti', aciklama: null, beklenenZaman: new Date().toISOString() }));
  const ilk = await gelecek();
  const ikinci = await gelecek();
  const id = sayi(ilk, 'id');
  const giris = { kartId, kimlikGoruldu: true, kimlikTuru: 'tc_kimlik', kimlikSon4: null, kvkkOnayi: true };
  const iceri = kayit(await k.iste(YONETICI, 'ziyaretçiyi içeri al', 'POST', `/nizamiye/ziyaretler/${String(id)}/giris`, { surum: sayi(ilk, 'surum'), ...giris }));
  await k.red(YONETICI, 'aynı kartı ikinci ziyaretçiye vermeyi dene', `/nizamiye/ziyaretler/${String(sayi(ikinci, 'id'))}/giris`, { surum: sayi(ikinci, 'surum'), ...giris }, /içerideki başka bir ziyaretçide/);
  const kapida = async (): Promise<Kayit> => {
    const kapi = await k.oku(MUDUR, '/nizamiye/kapi');
    return {
      iceride: dizi(kapi, 'iceride').some((z) => z['id'] === id), beklenen: dizi(kapi, 'beklenen').some((z) => z['id'] === id),
      kartBos: dizi(kapi, 'bosKartlar').some((x) => x['id'] === kartId),
    };
  };
  await k.denk(MUDUR, 'kapı listesinde içeride, kartı dolu', { iceride: true, beklenen: false, kartBos: false }, await kapida());
  await k.iste(YONETICI, 'ziyaretçiyi çıkar', 'POST', `/nizamiye/ziyaretler/${String(id)}/cikis`, { surum: sayi(iceri, 'surum'), kartTeslim: true });
  await k.denk(MUDUR, 'çıkınca içeride değil, kartı boşta', { iceride: false, beklenen: false, kartBos: true }, await kapida());
  await k.iste(PLANLAMA, 'gelmeyen ziyareti iptal et', 'POST', `/ziyaretcilerim/${String(sayi(ikinci, 'id'))}/iptal`, { surum: sayi(ikinci, 'surum') });
}

async function takimhane(k: Kol): Promise<void> {
  const r = k.b.rastgele;
  const basla = new Date(Date.now() - 60_000).toISOString();
  // Kart ve raf girişi kopyanın kendisinindir: aynı anda koşan başka iş bu takımın adedini değiştirmez.
  const kart = await k.iste(YONETICI, 'takım kartı aç', 'POST', '/takimhane/kutuphane/kart-ac',
    { kimlik: r.kod('takim').replace(/[^A-Za-z0-9_.-]/g, '-'), ad: r.kod('takim'), takimTuru: 'BNZ freze', isoKodu: r.kod('iso'), capMm: r.aralik(3, 40) });
  const kartKimlik = sayi(kart, 'kartKimlik');
  const kaydi = dizi(await k.oku(YONETICI, `/malzeme-katalogu-kartlari?sayfa=1&sayfaBoyu=500&sonra=${encodeURIComponent(basla)}`), 'satirlar').find((x) => x['no'] === kartKimlik);
  if (kaydi === undefined) throw new Yarim('açılan takım kartı katalogda yok');
  await k.iste(YONETICI, 'takım kartını onayla', 'POST', `/malzeme-katalogu-kartlari/${String(kaydi['kimlik'])}/kaydet`, {
    kayit: { ...kayit(kaydi['kayit']), onay: { ...kayit(kayit(kaydi['kayit'])['onay']), durum: 'aktif' } },
    ozet: { onay_durumu: 'aktif', benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: sayi(kaydi, 'surum'),
  });
  const bos = dizi(await k.oku(DEPO, `/takimhane/raf-gozleri?kart=${String(kartKimlik)}`), 'gozler').find((g) => g['dolu'] === false);
  await k.iste(DEPO, 'takımı rafa ilk kez gir', 'POST', '/takimhane/giris', { kartKimlik, konumKimligi: sayi(bos, 'konumKimligi'), adet: 5, istekKimligi: r.kod('acilis') });
  const dagilim = async (): Promise<Kayit> => {
    const t = bul(dizi(await k.oku(DEPO, '/takimhane/takimlar'), 'takimlar').map((x) => ({ ...x, id: x['kartKimlik'] })), kartKimlik, 'takım');
    const konumlar = kayit(t['konumlar']);
    return { raf: konumlar['raf'], kisi: konumlar['kisi'], toplam: t['toplam'], verilebilir: t['kullanilabilir'] };
  };
  const kisiId = await kisiNo(k, OPERATOR);
  const govde = { kartKimlik, adet: 2, kisiId, istasyonId: null, uretimEmriId: null, istekKimligi: r.kod('cikis') };
  const teslim = kayit(await k.iste(DEPO, 'takımı operatöre ver', 'POST', '/takimhane/cikis', govde))['teslim'];
  await k.iste(DEPO, 'aynı çıkışa ikinci kez bas', 'POST', '/takimhane/cikis', govde);
  await k.iste(OPERATOR, 'operatör takımı alır', 'POST', `/stok/teslimler/${String(sayi(teslim, 'id'))}/teslim-al`, { surum: sayi(teslim, 'surum'), alinan: '2' });
  await k.denk(DEPO, 'iki basış bir çıkış: rafta 3, kişide 2', { raf: 3, kisi: 2, toplam: 5, verilebilir: 3 }, await dagilim());
  await k.red(DEPO, 'raftakinden fazlasını vermeyi dene', '/takimhane/cikis', { ...govde, adet: 4, istekKimligi: r.kod('fazla') }, /fazlası gönderilemez/);
  const elde = dizi(await k.oku(DEPO, '/takimhane/teslimdekiler'), 'teslimler').find((x) => x['kartKimlik'] === kartKimlik);
  await k.iste(DEPO, 'takımı geri al', 'POST', '/takimhane/iade',
    { kartKimlik, konumKimligi: sayi(elde, 'konumKimligi'), adet: 2, durum: 'saglam', istekKimligi: r.kod('iade') });
  await k.denk(DEPO, 'iadeden sonra beşi de rafta', { raf: 5, kisi: null, toplam: 5, verilebilir: 5 }, await dagilim());
}

async function izin(k: Kol, bugun: string): Promise<void> {
  const personel = kayit(await k.oku(OPERATOR, '/ik/ben'))['personelKimlik'];
  if (typeof personel !== 'string') throw new Yarim('operatörün personel kartı yok');
  // Aynı veritabanında önceki gün ya da koşu izin yazmış olabilir: sekiz hafta sonrasından başlayıp izinsiz ilk hafta alınır.
  const alinan = dizi(await k.oku(OPERATOR, '/ik/veri'), 'kayitlar').filter((x) => x['tur'] === 'leave').map((x) => kayit(x['govde']));
  const uzak = gunEkle(bugun, 56);
  let pazartesi = gunEkle(uzak, 1 - (new Date(`${uzak}T00:00:00Z`).getUTCDay() || 7));
  while (alinan.some((x) => String(x['baslangic']) <= gunEkle(pazartesi, 6) && String(x['bitis']) >= pazartesi)) pazartesi = gunEkle(pazartesi, 7);
  // Resmi tatile izin istenmez; haftanın ilk iş günü sunucudan sorulur.
  let gun = pazartesi;
  while (gun < gunEkle(pazartesi, 6) && sayi(await k.oku(OPERATOR, `/ik/izin-gunu?personel=${personel}&baslangic=${gun}&bitis=${gun}`), 'isGunu') === 0) gun = gunEkle(gun, 1);
  const kimlik = `bnz_leave_${String(k.b.gun)}_${String(k.b.kopya)}_${String(k.b.rastgele.aralik(1000, 9999))}`;
  const kaydi = (id: string): Kayit => ({ id, kind: 'leave', empId: personel, tur: 'Mazeret izni', baslangic: gun, bitis: gun, gun: 1, durum: 'Beklemede', aciklama: 'BNZ-IZIN' });
  const t = kayit(await k.iste(OPERATOR, 'izin iste', 'POST', `/ik/izinler/${kimlik}/talep`, { govde: kaydi(kimlik), surum: null }))['kayit'];
  await k.red(OPERATOR, 'aynı güne ikinci izin istemeyi dene', `/ik/izinler/${kimlik}b/talep`, { govde: kaydi(`${kimlik}b`), surum: null }, /çakışan/);
  const onay = kayit(await k.iste(MUDUR, 'izni birim sorumlusu olarak onayla', 'POST', `/ik/izinler/${kimlik}/karar`, { durum: 'Onaylandı', surum: sayi(t, 'surum'), basamak: 1 }))['kayit'];
  await k.red(MUDUR, 'aynı onaya ikinci kez bas', `/ik/izinler/${kimlik}/karar`, { durum: 'Onaylandı', surum: sayi(onay, 'surum'), basamak: 1 }, /değiştirildi/);
  const veri = await k.oku(OPERATOR, '/ik/veri');
  const son = dizi(veri, 'kayitlar').find((x) => x['kimlik'] === kimlik);
  await k.denk(OPERATOR, 'tek onayla izin kesinleşmez, ikinci onayı bekler', { durum: 'Beklemede', sirada: 2 },
    { durum: kayit(son?.['govde'])['durum'], sirada: dizi(veri, 'izinOnaylari').find((x) => x['izin'] === kimlik)?.['sirada'] });
}

async function toplanti(k: Kol, bugun: string): Promise<void> {
  const r = k.b.rastgele;
  const depocu = await kisiNo(k, DEPO);
  const simdi = Date.now();
  const an = (dk: number): string => new Date(simdi + dk * 60_000).toISOString();
  // Toplantı tek günlüktür: gece yarısına denk gelirse iki uç da aynı güne çekilir.
  const [bas, son] = tesisGunu(simdi - 60_000) === tesisGunu(simdi + 60_000) ? [an(-1), an(1)] : [an(-3), an(-2)];
  const t = await k.iste(PLANLAMA, 'toplantı aç', 'POST', '/toplantilar',
    { baslik: r.kod('toplanti'), tur: 'diger', baslangic: bas, bitis: son, yer: null, konu: { tur: 'serbest' }, katilimcilar: [{ kisiId: depocu, zorunlu: true }], gundem: ['BNZ-GUNDEM'], epostaGonder: false });
  const id = sayi(t, 'id');
  await k.iste(PLANLAMA, 'karar yaz', 'POST', `/toplantilar/${String(id)}/kararlar`, { metin: 'BNZ-KARAR', gundemSira: 1 });
  await k.iste(PLANLAMA, 'depocuya iş ver', 'POST', `/toplantilar/${String(id)}/aksiyonlar`, { metin: 'BNZ-AKSIYON', sorumluKisiId: depocu, sonTarih: gunEkle(bugun, 3) });
  const oku = async (): Promise<Kayit> => kayit(await k.oku(DEPO, `/toplantilar/${String(id)}`));
  await k.iste(PLANLAMA, 'toplantıyı yapıldı işaretle', 'POST', `/toplantilar/${String(id)}/yapildi`, { surum: sayi(await k.oku(PLANLAMA, `/toplantilar/${String(id)}`), 'surum') });
  const aksiyon = dizi(await oku(), 'aksiyonlar')[0];
  await k.iste(DEPO, 'verilen işi bitir', 'POST', `/toplantilar/${String(id)}/aksiyonlar/${String(sayi(aksiyon, 'id'))}/durum`, { durum: 'bitti', surum: sayi(aksiyon, 'surum') });
  const kapanis = await oku();
  await k.denk(DEPO, 'tutanakta karar ve biten iş görünür', { durum: 'yapildi', karar: 'BNZ-KARAR', aksiyon: 'bitti' },
    { durum: kapanis['durum'], karar: dizi(kapanis, 'kararlar')[0]?.['metin'], aksiyon: dizi(kapanis, 'aksiyonlar')[0]?.['durum'] });
}

export default senaryo({
  ad: 'ofis-gunu',
  roller: [YONETICI, MUDUR, OPERATOR, PLANLAMA, DEPO],
  sonAdim: () => SON_ADIM,
  async kos(b) {
    const bugun = tesisGunu(Date.now());
    const kollar: [string, (k: Kol) => Promise<void>][] = [
      ['arac', (k) => aracGorevi(k, bugun)], ['talep', bakimTalebi], ['zimmet', (k) => zimmet(k, bugun)], ['ziyaretci', ziyaretci],
      ['takim', takimhane], ['izin', (k) => izin(k, bugun)], ['toplanti', (k) => toplanti(k, bugun)],
    ];
    const biten = await Promise.all(kollar.map(async ([ad, is]) => {
      try {
        await is(kolKur(kolBaglami(b, ad)));
        return true;
      } catch (h) {
        if (!(h instanceof Yarim)) throw h;
        if (!h.yazildi) await b.adim(YONETICI, `${ad}: iş yarım kaldı`, () => Promise.resolve({ sonuc: 'dustu' as const, ileti: h.message }));
        return false;
      }
    }));
    if (biten.every(Boolean)) await b.adim(YONETICI, SON_ADIM, () => Promise.resolve({ beklenen: String(kollar.length), gelen: String(biten.length) }));
  },
});
