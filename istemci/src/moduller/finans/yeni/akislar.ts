import type { SimgeAdi } from '../../../ortak/tasarim/simgeler.ts';
import { firmaEtiketi, KAT_KOD, kategoriKalemi, sayi, tlKuru, yuvarla, type Hesap, type HazirVeri, type SunucuCeki } from './donustur.ts';
import { kdvDahildenNet } from '#paylasilan/finans-motor/kdv.ts';
import { addDays, CATS, type FinansMotoru } from './motor.ts';
import { dagit, firmaninAcikBelgeleri, odemeHatalari, odemePlani } from './odeme-plani.ts';
import { avansCapraz, kisaHatalar, mahsupCapraz } from './kisa-olaylar.ts';
import { kurHatasi, tutarHatasi, tutarSayisi } from './sayi-alani.ts';

// "Kayıt gir": olay seçici ve her olayın komutu (prototipte EVENTS, akisGonder, ekFormGonder). Burası saftır: form
// değerleri ve sunucu verisinden gönderilecek komutu kurar; göndermez. Kural sunucudadır, burada yalnız ön denetim var.

export type OlayTuru =
  | 'satis' | 'tahsilat' | 'cekal' | 'iadesat'
  | 'alis' | 'odeme' | 'sabit' | 'cekver' | 'iadealis'
  | 'cekdurum' | 'banka'
  | 'virman' | 'mahsup' | 'avans';

export interface Olay { tur: OlayTuru; baslik: string; aciklama: string; simge: SimgeAdi }
export interface OlayGrubu { baslik: string; olaylar: Olay[] }

// Sıra prototiptekidir; iade olayları kendi gruplarının sonunda (260 a), aktarım ve mahsup en sonda.
// Ekranda çağrılmayan dört komut (virman, mahsup ve dağıtım iptali, KDV oranı kapatma) burada da yoktur (210.2).
export const OLAY_GRUPLARI: readonly OlayGrubu[] = [
  { baslik: 'Satış ve tahsilat', olaylar: [
    { tur: 'satis', baslik: 'Satış yaptım', aciklama: 'Fatura kestim. Para sonra gelecek, peşin geldi ya da çek aldım.', simge: 'tag' },
    { tur: 'tahsilat', baslik: 'Müşteriden para geldi', aciklama: 'Havale, EFT, nakit veya kart ile tahsilat. Hangi faturayı kapattığını seçersiniz.', simge: 'download' },
    { tur: 'cekal', baslik: 'Müşteriden çek / senet aldım', aciklama: 'Hangi faturalara karşılık aldığınızı seçin; çek portföye eklenir.', simge: 'layers' },
    { tur: 'iadesat', baslik: 'Müşteri iade etti', aciklama: 'Satış faturasının iadesi; tutarı siz girersiniz, KDV ve kur asıl faturadan gelir.', simge: 'rotate' },
  ] },
  { baslik: 'Alış ve ödeme', olaylar: [
    { tur: 'alis', baslik: 'Alış yaptım / fatura geldi', aciklama: 'Mal, hammadde, kira, enerji, kargo, reklam gibi tedarikçi faturaları.', simge: 'cart' },
    { tur: 'odeme', baslik: 'Tedarikçiye ödeme yaptım', aciklama: 'Gelen faturaları kapatın; kısmi ödeme de olur.', simge: 'upload' },
    { tur: 'sabit', baslik: 'Maaş, SGK, vergi, kredi ödedim', aciklama: 'Faturasız ödemeler ve bu ayın düzenli ödemeleri tek tıkla.', simge: 'users' },
    { tur: 'cekver', baslik: 'Tedarikçiye çek / senet verdim', aciklama: 'Verilen çek, vadesinde nakit çıkışı olarak planlanır.', simge: 'file' },
    { tur: 'iadealis', baslik: 'Tedarikçiye iade ettim', aciklama: 'Alış faturasının iadesi; tutarı siz girersiniz, KDV ve kur asıl faturadan gelir.', simge: 'rotate' },
  ] },
  { baslik: 'Çek ve banka', olaylar: [
    { tur: 'cekdurum', baslik: 'Çekin durumu değişti', aciklama: 'Bankaya verdim, tahsil edildi, ciro ettim, karşılıksız çıktı.', simge: 'clipboard-check' },
    { tur: 'banka', baslik: 'Banka / kasa bakiyemi eşitle', aciklama: 'Sistemdeki nakit gerçek bakiyeden farklıysa eşitleyin.', simge: 'building' },
  ] },
  { baslik: 'Aktarım ve mahsup', olaylar: [
    { tur: 'virman', baslik: 'Hesaplar arası para aktardım', aciklama: 'Kasadan bankaya, bankadan kredi kartı borcuna; kâr/zararı etkilemez.', simge: 'route' },
    { tur: 'mahsup', baslik: 'Alacak ve borcu mahsup ettim', aciklama: 'Aynı firmanın satış ve alış faturası parasız birbirini kapatır.', simge: 'sort' },
    { tur: 'avans', baslik: 'Avansı faturaya mahsup et', aciklama: 'Faturaya dağıtılmamış tahsilat ya da ödemeyi sonradan bir faturaya düşer.', simge: 'check' },
  ] },
];
export const OLAYLAR: Record<OlayTuru, Olay> = Object.fromEntries(OLAY_GRUPLARI.flatMap((g) => g.olaylar.map((o) => [o.tur, o]))) as Record<OlayTuru, Olay>;
export const olayTarafi = (tur: OlayTuru): 'gelir' | 'gider' => (['satis', 'tahsilat', 'cekal', 'iadesat'].includes(tur) ? 'gelir' : 'gider');

// Gönderilecek komut: uç (sözleşmedeki yol), yol parametresi, gövde. `tekrar` tekrar korumalı uçtur (istek kimliğiyle gider).
export interface Komut {
  uc: string;
  parametre?: { id: number };
  govde: unknown;
  tekrar: boolean;
  basari: string;
  // Kredi taksitinin iki belgesi ayrı yazılır; biri düşerse öteki ikinci kez gitmesin diye formdaki alanıyla ayrılır.
  parca?: 'principal' | 'interest';
  // Düzenli ödemenin faturası sorulurken kişinin neyi, hangi hesaptan ödediğini görmesi için; sunucuya gitmez.
  odenen?: OdenenDuzenli;
}
export interface OdenenDuzenli { ad: string; firma: string | null; hesap: string; tutar: number; paraBirimi: string; kdvli: boolean }
// `alan` verilirse ileti o alanın altında çıkar ve form oraya kayar; verilmezse formun genel iletisidir.
export type KomutSonucu = { komutlar: Komut[] } | { hata: string; alan?: keyof AkisDegerleri };

export const NAKIT_YONTEMI: Record<Hesap['tur'], 'nakit' | 'banka' | 'kredi_karti'> = { kasa: 'nakit', banka: 'banka', kredi_karti: 'kredi_karti' };
export type OdemeSekli = 'vadeli' | 'pesin' | 'cek' | 'banka' | 'senet';

// Formun bütün alanları metindir (girdi değeri); komut kurulurken sayıya çevrilir.
export interface AkisDegerleri {
  party: string;
  cat: string;
  date: string;
  desc: string;
  fno: string;
  amount: string;
  kdv: string;
  incl: boolean;
  method: OdemeSekli;
  due: string;
  cbank: string;
  cno: string;
  cdue: string;
  ckind: 'Çek' | 'Senet';
  pb: string;
  pbKur: string;
  tevk: string;
  hesap: string;
  siparis: string;
  sevk: string;
  capraz: string;
  secili: string[];
  principal: string;
  interest: string;
  gercek: string;
  kaynak: string;
  hedef: string;
  aciklama: string;
  satis: string;
  alis: string;
  satisTutari: string;
  alisTutari: string;
  odeme: string;
  belge: string;
  asil: string;
  // Giderin birimi (departman numarası) ve bütçe kalemi; boşsa yazılmaz.
  birim: string;
  kalem: string;
  // Logo'dan okunan alış faturasından açılan form: numara değişmez, vade ve gerekiyorsa KDV oranı kişiden istenir, toplam Logo'nunkiyle karşılaştırılır.
  logo?: { toplam: string };
}

export const OLAY_KATEGORILERI: Record<'satis' | 'alis' | 'sabit', readonly (readonly [string, string])[]> = {
  satis: [['Ürün satışı', 'Ürün'], ['Hizmet geliri', 'Hizmet'], ['Diğer gelir', 'Diğer'], ['Kur farkı geliri', 'Kur farkı']],
  alis: [['Mal / hammadde alımı', 'Mal / hammadde'], ['Kira', 'Kira'], ['Enerji & faturalar', 'Elektrik, su, gaz, telefon'], ['Lojistik', 'Kargo / nakliye'],
    ['Pazarlama', 'Reklam / pazarlama'], ['Diğer gider', 'Diğer'], ['Kur farkı gideri', 'Kur farkı']],
  // Tam kipte "Diğer gider" bu listeden çıkar: faturasız ödeme kategorileri sunucuda sınırlıdır.
  sabit: [['Personel (net maaş)', 'Maaş'], ['SGK & stopaj', 'SGK / stopaj'], ['KDV / vergi ödemesi', 'KDV / vergi'], ['kredi', 'Kredi taksiti']],
};

export function bosDegerler(tur: OlayTuru, bugun: string): AkisDegerleri {
  const kat = tur === 'satis' ? OLAY_KATEGORILERI.satis : tur === 'alis' ? OLAY_KATEGORILERI.alis : tur === 'sabit' ? OLAY_KATEGORILERI.sabit : null;
  return {
    party: '', cat: kat?.[0]?.[0] ?? '', date: bugun, desc: '', fno: '', amount: '', kdv: '20', incl: false,
    method: tur === 'satis' || tur === 'alis' ? 'vadeli' : tur === 'cekal' || tur === 'cekver' ? 'cek' : 'banka',
    due: addDays(bugun, 30), cbank: '', cno: '', cdue: addDays(bugun, 30), ckind: 'Çek', pb: 'TRY', pbKur: '', tevk: '', hesap: '', siparis: '', sevk: '',
    capraz: '', secili: [], principal: '', interest: '', gercek: '', kaynak: '', hedef: '', aciklama: '', satis: '', alis: '', satisTutari: '', alisTutari: '',
    odeme: '', belge: '', asil: '', birim: '', kalem: '',
  };
}

// 2132-3 teyit: fatura formunda vade varsayılanı firmanın varsayılan vade günüdür (fatura tarihi + gün, ödeme şekli vadeli); firmanın
// vadesi yoksa ödeme şekli peşin gelir. Kullanıcı ikisini de değiştirebilir; değiştirdikten sonra varsayılan bir daha yazılmaz.
export function vadeVarsayilani(vadeGunu: number | null, faturaTarihi: string): Pick<AkisDegerleri, 'method'> & Partial<Pick<AkisDegerleri, 'due'>> {
  return vadeGunu === null ? { method: 'pesin' } : { method: 'vadeli', due: addDays(faturaTarihi, vadeGunu) };
}

/* ---------- Seçim yardımcıları ---------- */
export const aktifHesaplar = (V: HazirVeri, turler?: readonly Hesap['tur'][] | null): Hesap[] =>
  V.hesaplar.filter((h) => h.aktif && (!turler || turler.includes(h.tur)));
export const paraBirimleri = (V: HazirVeri): string[] => [...new Set(['TRY', 'EUR', 'USD', ...V.hesaplar.map((h) => h.paraBirimi), ...Object.keys(V.kurlar)])];
export const gecerliKdvOranlari = (V: HazirVeri, tarih: string): number[] =>
  [...new Set(V.kdvOranlari.filter((o) => o.gecerlilikBaslangic <= tarih && (!o.gecerlilikBitis || tarih < o.gecerlilikBitis)).map((o) => sayi(o.oran)))].sort((a, b) => b - a);
export const firmaEtiketleri = (V: HazirVeri, yon?: 'gelir' | 'gider'): string[] =>
  V.firmalar.filter((f) => f.aktif && (!yon || f.tur === 'ikisi' || f.tur === (yon === 'gelir' ? 'musteri' : 'tedarikci')))
    .map((f) => V.etiket.get(f.id)!).sort((a, b) => a.localeCompare(b, 'tr'));

export function firmaCoz(V: HazirVeri, etiket: string, yon?: 'gelir' | 'gider'): { id: number } | { hata: string } {
  const id = V.etiketten.get((etiket || '').trim());
  if (!id) return { hata: "Firmayı listeden seçin. Listede yoksa önce Firmalar'dan açın." };
  const f = V.firmaById.get(id)!;
  if (!f.aktif) return { hata: 'Bu firma pasif: yeni kayıt açılamaz.' };
  if (yon && f.tur !== 'ikisi' && f.tur !== (yon === 'gelir' ? 'musteri' : 'tedarikci')) return { hata: yon === 'gelir' ? 'Bu firma müşteri değil.' : 'Bu firma tedarikçi değil.' };
  return { id };
}

const kurDegeri = (d: AkisDegerleri): { pb: string; kur: number } => ({ pb: d.pb || 'TRY', kur: (d.pb || 'TRY') === 'TRY' ? 1 : tutarSayisi(d.pbKur) });
const tek = (k: Komut): KomutSonucu => ({ komutlar: [k] });
const hata = (m: string): KomutSonucu => ({ hata: m });
const fmtPb = (v: number, pb: string): string =>
  (pb === 'TRY' ? `${Math.round(v).toLocaleString('tr-TR')} ₺` : `${v.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} ${pb}`);

// Sevk seçiminde değer iş numarasıdır; firmanın depodan aldığı ürünün işi yoktur, değeri önekli kalem numarasıdır.
const FIRMA_SEVKI = 'k';
export const firmaSevkiDegeri = (kalemId: number): string => FIRMA_SEVKI + String(kalemId);

// Kişi önce birim seçip sonra kategoriyi bütçe dışına çevirebilir: gizlenen alanın değeri gitmez.
export const butceGovdesi = (kategori: string, d: { birim: string; kalem: string }) => (
  kategoriKalemi(kategori) === null ? { butceBirimNo: null, butceKalemi: null } : { butceBirimNo: d.birim ? Number(d.birim) : null, butceKalemi: d.kalem || null });

export type AkisHatalari = Partial<Record<keyof AkisDegerleri, string>>;
const KURUSA_UYMAZ = 'Bu KDV dahil toplam tek oranla kuruşa uymuyor; KDV hariç tutarı girin.';

// Satış ve alış formunun bütün eksikleri. Gizli alan (peşin değilken hesap, TL'de kur) sorulmaz.
function faturaHatalari(tur: 'satis' | 'alis', d: AkisDegerleri, V: HazirVeri): AkisHatalari {
  const fr = firmaCoz(V, d.party, olayTarafi(tur)), kur = (d.pb || 'TRY') === 'TRY' ? null : kurHatasi(d.pbKur);
  const tutar = tutarHatasi(d.amount) ?? (d.incl && d.kdv !== '' && kdvDahildenNet(tutarSayisi(d.amount).toFixed(2), d.kdv) === null ? KURUSA_UYMAZ : null);
  return {
    ...('hata' in fr ? { party: fr.hata } : {}),
    ...(d.date ? {} : { date: 'Fatura tarihini yazın.' }),
    ...(tutar === null ? {} : { amount: tutar }),
    ...(d.kdv === '' ? { kdv: 'KDV oranını seçin.' } : {}),
    ...(kur === null ? {} : { pbKur: kur }),
    ...(d.logo && d.method === 'vadeli' && !d.due ? { due: 'Vade tarihini yazın.' } : {}),
    ...(d.method === 'pesin' && !V.hesapById.has(Number(d.hesap)) ? { hesap: 'Hesap seçin.' } : {}),
  };
}
function iadeHatalari(d: AkisDegerleri, V: HazirVeri): AkisHatalari {
  const tutar = tutarHatasi(d.amount);
  return {
    ...(V.belgeById.has(Number(d.asil)) ? {} : { asil: 'İade edilen faturayı seçin.' }),
    ...(tutar === null ? {} : { amount: tutar }),
    ...(d.date ? {} : { date: 'Tarihi yazın.' }),
  };
}
/** Formun bütün eksikleri birlikte; komut da bu denetimden geçer. Çekin durumu form değildir, kendi düğmeleriyle çalışır. */
export function akisHatalari(tur: OlayTuru, d: AkisDegerleri, V: HazirVeri, motor: FinansMotoru): AkisHatalari {
  switch (tur) {
    case 'satis': case 'alis': return faturaHatalari(tur, d, V);
    case 'iadesat': case 'iadealis': return iadeHatalari(d, V);
    case 'tahsilat': case 'odeme': case 'cekal': case 'cekver': {
      const yon = olayTarafi(tur), fr = firmaCoz(V, d.party, yon);
      return { ...('hata' in fr ? { party: fr.hata } : {}), ...odemeHatalari(odemePlani(yon, d, V, motor), d, V) };
    }
    case 'cekdurum': return {};
    case 'sabit': case 'banka': case 'virman': case 'mahsup': case 'avans': return kisaHatalar(tur, d, V);
  }
}
export const tevkifatPayi = (d: Pick<AkisDegerleri, 'tevk'>): [number, number] | [null, null] => {
  const [pay, payda] = (d.tevk || '').split('/').map(Number);
  return pay && payda ? [pay, payda] : [null, null];
};

// Olayın komutu. Firma, hesap ve tutar ön denetimi prototiptekidir; asıl kural uçtadır.
export function akisKomutu(tur: OlayTuru, d: AkisDegerleri, V: HazirVeri, motor: FinansMotoru): KomutSonucu {
  const date = d.date || motor.bugun;
  const side = olayTarafi(tur);
  const [ilkHata] = Object.entries(akisHatalari(tur, d, V, motor)) as [keyof AkisDegerleri, string][];
  if (ilkHata !== undefined) return { hata: ilkHata[1], alan: ilkHata[0] };
  if (tur === 'satis' || tur === 'alis') {
    const fr = firmaCoz(V, d.party, side);
    if ('hata' in fr) return hata(fr.hata);
    const k = sayi(d.kdv), a = tutarSayisi(d.amount);
    const { pb, kur } = kurDegeri(d);
    const [tp, tpd] = tevkifatPayi(d);
    const dahilNet = d.incl ? kdvDahildenNet(a.toFixed(2), String(k)) : null;
    const tutar = dahilNet === null ? yuvarla(a) : Number(dahilNet);
    const govde: Record<string, unknown> = {
      yon: side, tur: 'fatura', kategori: KAT_KOD[d.cat], firmaId: fr.id, belgeNo: d.fno.trim() || null, aciklama: d.desc.trim() || null, belgeTarihi: date,
      vade: d.method === 'vadeli' ? (d.due || date) : date, paraBirimi: pb, kur, tutar, kdvOrani: k, ...(tp ? { tevkifatPay: tp, tevkifatPayda: tpd } : {}),
    };
    if (tur === 'alis') Object.assign(govde, butceGovdesi(KAT_KOD[d.cat] ?? '', d));
    if (tur === 'satis' && d.siparis) govde['siparisId'] = Number(d.siparis);
    if (tur === 'satis' && d.siparis && d.sevk) {
      if (d.sevk.startsWith(FIRMA_SEVKI)) govde['sevkKalemiId'] = Number(d.sevk.slice(FIRMA_SEVKI.length));
      else govde['sevkiyatIsiId'] = Number(d.sevk);
    }
    if (d.method === 'pesin') {
      const h = V.hesapById.get(Number(d.hesap));
      if (!h) return hata('Hesap seçin.');
      govde['pesin'] = { yontem: NAKIT_YONTEMI[h.tur], hesapId: h.id, tarih: date };
    }
    if (d.method === 'cek') govde['cek'] = { tur: d.ckind === 'Senet' ? 'senet' : 'cek', banka: d.cbank || null, seriNo: d.cno || null, vade: d.cdue || addDays(date, 30) };
    return tek({ uc: 'POST /finans/belgeler/ekle', govde, tekrar: true, basari: `${side === 'gelir' ? 'Satış' : 'Alış'} kaydedildi.` });
  }
  if (tur === 'tahsilat' || tur === 'odeme' || tur === 'cekal' || tur === 'cekver') {
    const fr = firmaCoz(V, d.party, side);
    if ('hata' in fr) return hata(fr.hata);
    const plan = odemePlani(side, d, V, motor), { pb: paraBirimi, tutar } = plan, kur = plan.kur ?? 0;
    if (plan.cekli) {
      const senet = d.method === 'senet';
      const govde = {
        yon: side === 'gelir' ? 'alinan' : 'verilen', tur: senet ? 'senet' : 'cek', firmaId: fr.id, banka: d.cbank || null, seriNo: d.cno || null,
        duzenlemeTarihi: date, vade: d.cdue || addDays(date, 30), paraBirimi, kur, tutar, dagitimlar: plan.satirlar,
      };
      return tek({ uc: 'POST /finans/cekler/ekle', govde, tekrar: true, basari: `${senet ? 'Senet' : 'Çek'} kaydedildi.` });
    }
    const h = V.hesapById.get(Number(d.hesap))!;
    const govde = { yon: side, firmaId: fr.id, tarih: date, yontem: NAKIT_YONTEMI[h.tur], hesapId: h.id, paraBirimi, kur, tutar, dagitimlar: plan.satirlar };
    return tek({ uc: 'POST /finans/odemeler/ekle', govde, tekrar: true, basari: `${fmtPb(tutar, paraBirimi)} kaydedildi.` });
  }
  if (tur === 'sabit') {
    const h = V.hesapById.get(Number(d.hesap))!, pesin = { yontem: NAKIT_YONTEMI[h.tur], hesapId: h.id, tarih: date };
    const belge = (kategori: string, tutar: number, ac: string, basari: string): Komut => ({
      uc: 'POST /finans/belgeler/ekle', tekrar: true, basari,
      govde: { yon: 'gider', tur: 'faturasiz', kategori, firmaId: null, aciklama: ac, belgeTarihi: date, vade: date, paraBirimi: h.paraBirimi, kur: tlKuru(V, h.paraBirimi) ?? 1, tutar: yuvarla(tutar), kdvOrani: 0, ...butceGovdesi(kategori, d), pesin },
    });
    if (d.cat === 'kredi') {
      const pr = tutarSayisi(d.principal), ir = tutarSayisi(d.interest);
      return { komutlar: [
        ...(pr > 0 ? [{ ...belge('kredi_anapara', pr, d.desc || 'Kredi taksiti (anapara)', 'Kredi taksiti kaydedildi.'), parca: 'principal' as const }] : []),
        ...(ir > 0 ? [{ ...belge('faiz', ir, d.desc || 'Kredi taksiti (faiz)', 'Kredi taksiti kaydedildi.'), parca: 'interest' as const }] : []),
      ] };
    }
    return tek(belge(KAT_KOD[d.cat] ?? '', tutarSayisi(d.amount), d.desc.trim() || d.cat, 'Ödeme kaydedildi.'));
  }
  if (tur === 'banka') {
    return tek({ uc: 'POST /finans/hesaplar/:id/esitle', parametre: { id: Number(d.hesap) }, govde: { tarih: motor.bugun, gercekBakiye: tutarSayisi(d.gercek), neden: d.aciklama.trim() }, tekrar: true, basari: 'Bakiye eşitlendi.' });
  }
  if (tur === 'virman') {
    return tek({
      uc: 'POST /finans/virmanlar/ekle', tekrar: true, basari: 'Aktarım kaydedildi.',
      govde: { kaynakHesapId: Number(d.kaynak), hedefHesapId: Number(d.hedef), tarih: date, tutar: yuvarla(tutarSayisi(d.amount)), aciklama: d.aciklama || null },
    });
  }
  if (tur === 'mahsup') {
    return tek({
      uc: 'POST /finans/mahsuplar/ekle', tekrar: true, basari: 'Mahsup kaydedildi.',
      govde: { firmaId: V.belgeById.get(Number(d.satis))!.firmaId, satisBelgeId: Number(d.satis), alisBelgeId: Number(d.alis), satisTutari: yuvarla(tutarSayisi(d.satisTutari)), ...(mahsupCapraz(d, V) ? { alisTutari: yuvarla(tutarSayisi(d.alisTutari)) } : {}), tarih: date },
    });
  }
  if (tur === 'avans') {
    return tek({
      uc: 'POST /finans/odemeler/:id/dagit', parametre: { id: Number(d.odeme) }, tekrar: true, basari: 'Avans faturaya düşüldü.',
      govde: { tarih: date, dagitimlar: [{ belgeId: Number(d.belge), belgeTutari: yuvarla(tutarSayisi(d.amount)), ...(avansCapraz(d, V) ? { caprazKur: tutarSayisi(d.capraz) } : {}) }] },
    });
  }
  if (tur === 'iadesat' || tur === 'iadealis') {
    const a = V.belgeById.get(Number(d.asil));
    if (!a) return hata('İade edilen faturayı seçin.');
    return tek({
      uc: 'POST /finans/belgeler/ekle', tekrar: true, basari: 'İade kaydedildi.',
      govde: {
        yon: a.yon === 'gelir' ? 'gider' : 'gelir', tur: 'iade', kategori: a.yon === 'gelir' ? 'satis_iadesi' : 'alis_iadesi', firmaId: a.firmaId, iadeBelgeId: a.id,
        belgeNo: d.fno.trim() || null, aciklama: d.aciklama.trim() || null, belgeTarihi: date, vade: date, paraBirimi: a.paraBirimi, kur: sayi(a.kur), tutar: yuvarla(tutarSayisi(d.amount)), kdvOrani: sayi(a.kdvOrani),
        ...(a.tevkifatPay ? { tevkifatPay: a.tevkifatPay, tevkifatPayda: a.tevkifatPayda } : {}),
      },
    });
  }
  // cekdurum ayrı düğmelerle çalışır (cekDurumKomutu).
  return hata('Bu olay form ile kaydedilmez.');
}

/* ---------- Çekin durumu (çek satırındaki düğmeler) ---------- */
export type CekDurumu = 'tahsilde' | 'tahsil' | 'ciro' | 'karsiliksiz' | 'odendi';
// Takipteki çekler: portföyde ya da tahsilde alınan, bekleyen verilen; vadeye göre.
export const takiptekiCekler = (V: HazirVeri): SunucuCeki[] =>
  V.cekler.filter((c) => (c.yon === 'alinan' && ['portfoy', 'tahsilde'].includes(c.durum)) || (c.yon === 'verilen' && c.durum === 'bekliyor'))
    .sort((a, b) => (a.vade < b.vade ? -1 : 1));
// Karşılıksız kaydı faturaları yeniden açar; uç finans.cek-yonet ister, yalnız yazan düğmeyi görmez.
export function cekDugmeleri(c: SunucuCeki, yonet: boolean): { durum: CekDurumu; baslik: string; tehlike?: true }[] {
  if (c.yon === 'verilen') return [{ durum: 'odendi', baslik: 'Ödendi' }];
  return [
    ...(c.durum === 'portfoy' ? [{ durum: 'tahsilde' as const, baslik: 'Bankaya tahsile verdim' }] : []),
    { durum: 'tahsil', baslik: 'Tahsil edildi' },
    { durum: 'ciro', baslik: 'Ciro ettim' },
    ...(yonet ? [{ durum: 'karsiliksiz' as const, baslik: 'Karşılıksız çıktı', tehlike: true as const }] : []),
  ];
}
// Tahsil ve ödendi hesap, ciro tedarikçi ister (ek alan); öteki ikisi doğrudan gider.
export const cekEkAlanIster = (durum: CekDurumu): 'hesap' | 'firma' | null => (durum === 'tahsil' || durum === 'odendi' ? 'hesap' : durum === 'ciro' ? 'firma' : null);

export function cekDurumKomutu(V: HazirVeri, motor: FinansMotoru, c: SunucuCeki, durum: CekDurumu, ek: { hesap?: string; party?: string; tarih?: string } = {}): KomutSonucu {
  const tarih = ek.tarih || motor.bugun;
  const uc = `POST /finans/cekler/:id/${durum === 'tahsilde' ? 'tahsile-ver' : durum}`;
  if (durum === 'tahsilde') return tek({ uc, parametre: { id: c.id }, govde: { surum: c.surum }, tekrar: false, basari: 'Çek tahsile verildi.' });
  if (durum === 'karsiliksiz') return tek({ uc, parametre: { id: c.id }, govde: { surum: c.surum, tarih: motor.bugun }, tekrar: false, basari: 'Çek karşılıksız; kapattığı faturalar yeniden açıldı.' });
  if (durum === 'tahsil' || durum === 'odendi') {
    const h = V.hesapById.get(Number(ek.hesap));
    if (!h) return hata('Hesap seçin.');
    return tek({ uc, parametre: { id: c.id }, govde: { surum: c.surum, hesapId: h.id, tarih }, tekrar: false, basari: durum === 'tahsil' ? 'Çek tahsil edildi; tutar hesaba girdi.' : 'Verilen çek ödendi.' });
  }
  const fr = firmaCoz(V, ek.party ?? '', 'gider');
  if ('hata' in fr) return hata(fr.hata);
  const plan = dagit(firmaninAcikBelgeleri(V, 'gider', (ek.party ?? '').trim()), sayi(c.tutar), c.paraBirimi, 0);
  return tek({ uc, parametre: { id: c.id }, govde: { surum: c.surum, firmaId: fr.id, tarih, dagitimlar: plan.kurlu.length > 0 ? [] : plan.satirlar }, tekrar: true, basari: 'Ciro kaydedildi.' });
}

/* ---------- Düzenli ödeme "Ödendi" ---------- */
// `gun`: basılan kalemin günü; verilmezse gecikmiş dönem, o da yoksa bu ay.
export function duzenliOdendiKomutu(V: HazirVeri, motor: FinansMotoru, duzenliId: number, gun?: string): KomutSonucu {
  const dz = V.duzenliById.get(duzenliId);
  if (!dz) return hata('Düzenli ödeme bulunamadı.');
  const h = (dz.hesapId ? V.hesapById.get(dz.hesapId) : undefined) ?? aktifHesaplar(V, ['banka', 'kasa']).find((x) => x.paraBirimi === dz.paraBirimi);
  if (!h) return hata("Önce Ayarlar > Hesaplar'dan bir hesap açın.");
  const r = motor.durum.recurring.find((x) => x._duzenliId === duzenliId), gecikme = r ? motor.duzenliGecikmesi(r) : null;
  // Belge bugünün tarihini taşır; yalnız başka bir dönem ödeniyorsa o dönemin gününü.
  const donemGunu = gun === undefined ? gecikme : gun < motor.bugun || gun.slice(0, 7) !== motor.bugun.slice(0, 7) || gecikme !== null ? gun : null;
  return tek({
    uc: 'POST /finans/duzenli-odemeler/:id/odendi', parametre: { id: dz.id }, tekrar: true, basari: `${dz.ad} bu dönem için ödendi yazıldı.`,
    govde: { tarih: motor.bugun, ...(donemGunu === null ? {} : { donemGunu }), hesapId: h.id, yontem: NAKIT_YONTEMI[h.tur] },
    // Tanımın tutarı KDV dahildir (ödenen tutar).
    odenen: { ad: dz.ad, firma: firmaEtiketi(V, dz.firmaId), hesap: h.ad, tutar: sayi(dz.tutar), paraBirimi: dz.paraBirimi, kdvli: sayi(dz.kdvOrani) > 0 },
  });
}

// Formda gösterilen kategori listesinin motor kategorileriyle aynı kaldığı testte sınanır.
export const MOTOR_KATEGORILERI = [...CATS.gelir, ...CATS.gider].map((c) => c.k);
