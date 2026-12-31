import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { IkHesapRolleriCevabi, IkIseAlCevabi, IkIseAlGovdesi } from '#paylasilan/sozlesme/ik.ts';
import { useNavigate } from 'react-router-dom';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme, FormBolmesi, FormKarti, FormPenceresi, Girdi, Pencere, Secim, type FormOzetSatiri } from '../../../../ortak/arayuz/index.ts';
import { ApiHatasi, api } from '../../../../ortak/veri/api.ts';
import { useForm } from '../../../../ortak/veri/form.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { tarih } from '../bicim.ts';
import { ikSabitleri, type IkMotoru } from '../motor.ts';
import type { Personel } from '../tipler.ts';
import { CEVAPSIZ_ILETISI, ikAnahtarlari, useYeniKayitYaz, yeniKimlik, type IkDeposu } from '../veri.ts';
import { bolumAlanlari, YENI_PERSONEL_BOLUMLERI, type FormAlani } from './alanlar.ts';
import {
  adSoyadMetni, aktifMi, bugun, personelDogrula, personelKayitOncesi, pozisyonTanimOnerileri, sayi, siraliDepartman, siraliPersonel,
} from './kurallar.ts';
import { ayar } from './motor-yuzu.ts';
import { AlanGirdisi, Not, PozisyonGirdisi, Tanimlar, type AlanBaglami } from './parcalar.tsx';

// Rol ve giriş kartı kişinin alanı değildir; formla birlikte sayılsın (kirli, eksik) diye aynı yerde durur, gövdeye ayrı yazılır.
interface Degerler extends Record<string, unknown> { rolId: number | null; kartNo: string }

interface Ozellikler {
  acik: boolean;
  depo: IkDeposu;
  motor: IkMotoru | null;
  onDolu: Partial<Personel>;
  kapat: () => void;
  // `baskaSayfa`: kişi kayıttan sonra kendi seçtiği sayfaya gidiyor (Yetkinlik ekle); açan ekran onu başka yere götürmez.
  kaydedildi?: ((p: Personel, baskaSayfa: boolean) => void) | undefined;
}

const ALANLAR = bolumAlanlari(YENI_PERSONEL_BOLUMLERI);
// Kaydı açmaya yeten alanlar üsttedir; kalanlar bugünkü bölüm adıyla kapalı durur.
const TEMEL: readonly string[] = ['ad', 'soyad', 'tckn', 'isMerkeziId', 'departmanId', 'pozisyon', 'iseGiris', 'sicilNo'];
const TEMEL_ALANLAR = TEMEL.flatMap((k) => ALANLAR.filter((f) => f.k === k));
const YARIM: ReadonlySet<string> = new Set(['ad', 'soyad', 'iseGiris', 'sicilNo', 'cinsiyet', 'medeniDurum', 'cocukSayisi', 'kanGrubu', 'il', 'ilce']);
function ilkDegerler(onDolu: Partial<Personel>, depo: IkDeposu): Degerler {
  const ims = depo.ben.secenekler.isMerkezleri;
  return {
    ...Object.fromEntries(ALANLAR.map((f) => [f.k, f.varsayilan ?? ''])), ...(ims.length === 1 && ims[0] ? { isMerkeziId: ims[0].id } : {}),
    ...onDolu, rolId: null, kartNo: '',
  };
}
const bosMu = (v: unknown): boolean => v === '' || v === undefined || v === null || v === false || (typeof v === 'object' && Object.keys(v).length === 0);
const kisaAd = (f: FormAlani): string => f.l.replace(/ \(.*\)$/, '');
const yazildiMi = (f: FormAlani, v: unknown): boolean => f.salt !== true && !bosMu(v) && v !== f.varsayilan;
// Bölmenin başlığı yalnız alan adını yazar: ücret, IBAN ve kimlik numarası kapalı bölmede görünmez.
const GOSTERILEN = 3;
function bolmeOzeti(alanlar: readonly FormAlani[], d: Degerler): { ozet: string; dolu: boolean } {
  const dolu = alanlar.filter((f) => yazildiMi(f, d[f.k])).map(kisaAd);
  if (dolu.length === 0) return { ozet: 'isteğe bağlı', dolu: false };
  return { ozet: `${dolu.slice(0, GOSTERILEN).join(', ')}${dolu.length > GOSTERILEN ? ` ve ${String(dolu.length - GOSTERILEN)} alan daha` : ''}`, dolu: true };
}

interface Sonuc {
  p: Personel;
  // null: hesap açılmadı ya da cevabı kayboldu.
  hesap: IkIseAlCevabi['hesap'];
  kart: IkIseAlCevabi['kart'];
  // Kartla kendiliğinden açılan kişi (1878 a); elle seçilen kişi buraya girmez.
  acilanKisi: number | null;
  // Cevabı kaybolan ilk basış kişiyi yazmış. `degisti`: kişi formu ondan sonra değiştirmiş, o değişiklik yazılmadı.
  onceden: { degisti: boolean } | null;
}
const DEGISIKLIK_YAZILMADI = 'Sonradan değiştirdikleriniz yazılmadı; kişi kartından düzeltin.';

// Her açılış yeni formdur: kimlik, rol, kart ve açık bölmeler önceki kişiden kalmaz. Açan ekran kapanışta bu bileşeni
// kaldırabildiğinden geçici PIN görülmeden kapanış bildirilmez.
export function YeniPersonel({ acik, kapat, kaydedildi, ...z }: Ozellikler) {
  const { bildir } = useBildirim();
  const yetki = useYetki();
  const git = useNavigate();
  // 1925 a: hesap açma işlemi olan İK kullanıcısı yeni personeli tek adımda işe alır: hesap her zaman açılır, kullanıcı adı ve
  // geçici PIN sunucudan gelir; rol yalnız sunucunun verdiği (yetki dağıtmayan) rollerden, giriş kartı isteğe bağlı.
  const hesapAcar = yetki.var('ik.hesap-ac');
  const [sonuc, sonucYaz] = useState<Sonuc | null>(null);
  const bitir = (p: Personel, baskaSayfa = false) => { sonucYaz(null); kapat(); kaydedildi?.(p, baskaSayfa); };
  const yazildi = (s: Sonuc) => {
    if (s.hesap !== null || (hesapAcar && s.onceden !== null)) { sonucYaz(s); return; }
    const kisiId = s.acilanKisi;
    if (s.onceden?.degisti === true) bildir('bilgi', `Kişi ilk Kaydet\'te kaydedilmiş. ${DEGISIKLIK_YAZILMADI}`);
    else if (hesapAcar || kisiId === null) bildir('tamam', 'Kaydedildi.');
    // 1878 a: kişi kartla açıldı; giriş hesabı ve rol Kişiler'in kendi penceresinde, yalnız rol yönetene.
    else if (yetki.var('kisiler.rol-yonet')) {
      bildir('tamam', 'Kaydedildi. Kişi Personel\'de açıldı.', { eylem: { etiket: 'Giriş hesabı aç', yap: () => { void git(`/personel?kisi=${kisiId}&hesap=1`); } } });
    } else bildir('tamam', 'Kaydedildi. Kişi Personel\'de açıldı; giriş hesabını Personel yöneticisi açar.');
    bitir(s.p);
  };
  if (sonuc !== null) return <HesapSonucu sonuc={sonuc} bitir={(baskaSayfa) => { bitir(sonuc.p, baskaSayfa); }} />;
  return acik ? <YeniPersonelFormu {...z} hesapAcar={hesapAcar} kapat={kapat} yazildi={yazildi} /> : null;
}

function HesapSonucu({ sonuc: { p, hesap, kart, onceden }, bitir }: { sonuc: Sonuc; bitir: (baskaSayfa: boolean) => void }) {
  const yetki = useYetki();
  const git = useNavigate();
  const gitsin = (yol: string) => { bitir(true); void git(yol); };
  return (
    <Pencere
      acik kapat={() => { bitir(false); }} baslik={hesap === null ? 'Kişi kaydedilmiş' : 'Giriş hesabı açıldı'}
      alt={<Dugme tur="birincil" onClick={() => { bitir(false); }}>Tamam</Dugme>}
    >
      {hesap === null ? (
        <>
          <p>{adSoyadMetni(p)} ilk Kaydet&apos;te kaydedilmiş; cevabı gelmediği için geçici PIN gösterilemedi.</p>
          {onceden?.degisti === true && <p>{DEGISIKLIK_YAZILMADI}</p>}
          {yetki.var('kisiler.parola-degistir')
            ? (
              <>
                <p>Çalışanın girebilmesi için Personel listesinde bu kişiye yeni PIN verin.</p>
                <Dugme simge="users" onClick={() => { gitsin(`/personel?ara=${encodeURIComponent(adSoyadMetni(p))}`); }}>Personel listesinde göster</Dugme>
              </>
            )
            : <p>Çalışanın girebilmesi için Sistem Yöneticisi&apos;nden yeni PIN isteyin.</p>}
        </>
      ) : (
        <>
          <Tanimlar satirlar={[
            { etiket: 'Kullanıcı adı', deger: hesap.kullaniciAdi },
            { etiket: 'Geçici PIN', deger: hesap.pin },
            { etiket: 'Giriş kartı', deger: kart ? `••••${kart.kartSon4}` : 'Verilmedi' },
          ]} />
          <Not>PIN yalnız şimdi gösterilir; çalışana iletin. Çalışan ilk girişte kendi PIN&apos;ini belirler.</Not>
          <Not>İstasyon ve makine ataması için önce yetkinlik verilmelidir.</Not>
          {yetki.var('istasyonlar.yetkinlik-yaz')
            ? <Dugme simge="plus" onClick={() => { gitsin(`/istasyonlar/personel?kisi=${hesap.kisiId}`); }}>Yetkinlik ekle</Dugme>
            : <Not>Yetkinliği Personel yöneticisi verir.</Not>}
        </>
      )}
    </Pencere>
  );
}

function YeniPersonelFormu({ depo, motor, onDolu, hesapAcar, kapat, yazildi }: Omit<Ozellikler, 'acik' | 'kaydedildi'> & { hesapAcar: boolean; yazildi: (s: Sonuc) => void }) {
  const { bildir } = useBildirim();
  const sorgu = useQueryClient();
  const { yaz, gonder } = useYeniKayitYaz();
  const [ilk] = useState(() => ilkDegerler(onDolu, depo));
  // Pencere boyunca tek kimlik: cevabı kaybolan kayıttan sonraki basış ikinci kişi açamaz, sunucu bu kimliği tanır.
  const [kimlik] = useState(() => yeniKimlik('emp'));
  // Cevabı gelmeyen ilk basışta giden değerler.
  const cevapsiz = useRef<Degerler | null>(null);
  const [acikBolmeler, acikBolmelerYaz] = useState<readonly string[]>([]);
  const personeller = depo.tur('emp');
  const gun = bugun();
  const sabitler = ikSabitleri();
  const roller = useQuery({ queryKey: ['ik', 'yeni', 'hesap-rolleri'], queryFn: () => api.get<IkHesapRolleriCevabi>('/ik/hesap-rolleri'), enabled: hesapAcar });
  const rolListesi = roller.data?.roller ?? [];
  const varsayilanRol = rolListesi.find((r) => r.kod === 'operator')?.id ?? rolListesi[0]?.id ?? null;
  const rolu = (d: Degerler): number | null => d.rolId ?? varsayilanRol;
  const kisi = ({ rolId: _rol, kartNo: _kart, ...d }: Degerler): Personel => ({ id: kimlik, kind: 'emp', ...d }) as Personel;

  const hatalari = (d: Degerler): Record<string, string> => {
    const h: Record<string, string> = personelDogrula(kisi(d), ALANLAR.map((f) => ({ k: f.k, zorunlu: f.zorunlu, tur: f.tur === 'eposta' ? 'email' : f.tur })), personeller);
    if (hesapAcar && rolu(d) === null) {
      h['rolId'] = roller.isError ? 'Roller okunamadı. "Rolleri yeniden oku"ya basın.' : roller.isPending ? 'Roller okunuyor; birazdan yeniden kaydedin.' : 'Verebileceğiniz rol yok; Sistem Yöneticisi\'ne başvurun.';
    }
    return h;
  };

  const form = useForm<Degerler, Sonuc>({
    ilk,
    dogrula: hatalari,
    alanEsle: (alan) => alan.replace(/^govde\./, ''),
    kaydet: async (d) => {
      const yeni = personelKayitOncesi(null, kisi(d), {
        gun, personeller, denemeAy: sayi(motor ? ayar(motor, 'denemeAy') : depo.ayarlar['denemeAy']) || 2, bolum: null,
        departmanAdi: (id) => depo.tur('dept').find((x) => x.id === id)?.ad ?? '—',
        personelAdi: (id) => adSoyadMetni(personeller.find((x) => x.id === id)),
        yakaTahmini: sabitler?.inferCollar, kademeTahmini: sabitler?.inferLevel,
      });
      const duranSonuc = (duran: Personel): Sonuc => ({
        p: duran, hesap: null, kart: null, acilanKisi: null, onceden: { degisti: JSON.stringify(cevapsiz.current) !== JSON.stringify(d) },
      });
      try {
        const rolId = rolu(d);
        if (hesapAcar && rolId !== null) {
          const govde: IkIseAlGovdesi = { govde: yeni, rolId, ...(d.kartNo.trim() === '' ? {} : { kartNo: d.kartNo }) };
          let ret: unknown = null;
          const c = await gonder([kimlik], () => api.post<IkIseAlCevabi>(`/ik/personel/${encodeURIComponent(kimlik)}/ise-al`, govde),
            (h) => { ret = h; return cevapsiz.current !== null && h instanceof ApiHatasi && h.govde.kod === 'CAKISMA'; });
          if ('duran' in c) {
            const duran = c.duran[0] as Personel | null;
            if (duran !== null) return duranSonuc(duran);
            // Kişi listede yok: ilk basış hiç yazmamış, ret başka nedendendir (kart ya da sicil başkasında).
            cevapsiz.current = null;
            throw ret;
          }
          await sorgu.invalidateQueries({ queryKey: ikAnahtarlari.veri });
          if (c.cevap.uyari !== undefined) bildir('bilgi', c.cevap.uyari);
          return { p: yeni, hesap: c.cevap.hesap, kart: c.cevap.kart, acilanKisi: null, onceden: null };
        }
        // Sunucunun uyarısını (IK-74) komut kendisi gösterir.
        const duran = await yaz([yeni]);
        if (duran !== null) {
          if (!duran[0]) throw new ApiHatasi(409, { kod: 'CAKISMA', mesaj: 'Kişi kaydedildikten sonra silinmiş. Pencereyi kapatıp yeniden açın.' });
          return duranSonuc(duran[0] as Personel);
        }
        const kisiId = sorgu.getQueryData<IkDeposu>(ikAnahtarlari.veri)?.al(kimlik)?.['kisiId'];
        return { p: yeni, hesap: null, kart: null, acilanKisi: !yeni.kisiId && typeof kisiId === 'number' ? kisiId : null, onceden: null };
      } catch (h) {
        if (h instanceof ApiHatasi && h.sunucuIletisi === CEVAPSIZ_ILETISI) cevapsiz.current ??= d;
        throw h;
      }
    },
    basarili: yazildi,
    hataIletisi: 'Personel kaydedilemedi.',
  });
  const d = form.degerler, h = hatalari(d);

  const baglam: AlanBaglami = {
    sabitler, motor, personeller: siraliPersonel(personeller, gun), departmanlar: siraliDepartman(depo.tur('dept')),
    secenekler: depo.ben.secenekler, kayitKimligi: kimlik, kayit: kisi(d), aktifMi: (p) => aktifMi(p, gun),
  };
  const metin = (k: string): string => (typeof d[k] === 'string' ? d[k].trim() : '');
  // Pozisyon tanımları (2177-3 a): seçilen departmanınkiler ve departmansızlar önerilir; listede olmayan ad da yazılır.
  const oneriler = pozisyonTanimOnerileri(depo.tur('title'), metin('departmanId'));
  // Pozisyon girilince boş yaka ve kademe tanımdan, tanım yoksa addan tahmin edilir.
  const degistir = (k: string, v: unknown) => {
    const yama: Partial<Degerler> = { [k]: v };
    if (k === 'pozisyon' && typeof v === 'string') {
      const tanim = depo.tur('title').find((t) => t.ad === v);
      const yaka = tanim?.yakaTipi ?? sabitler?.inferCollar(v), kademe = tanim?.kademe ?? sabitler?.inferLevel(v);
      if (!d['yakaTipi'] && yaka) yama['yakaTipi'] = yaka;
      if (!d['kademe'] && kademe) yama['kademe'] = kademe;
    }
    form.degistir(yama);
  };
  const alanlar = (liste: readonly FormAlani[]) => (
    <div className="tc-ozf-alanlar">
      {liste.map((f) => (
        <div key={f.k} data-git={f.k} {...(f.genis === true || f.tur === 'cok' ? { 'data-tam': '' } : YARIM.has(f.k) ? { 'data-yarim': '' } : {})} className={f.tur === 'tarih' ? 'tc-ik-gun' : undefined}>
          {f.k === 'pozisyon'
            ? <PozisyonGirdisi etiket={f.l} zorunlu={f.zorunlu} deger={d[f.k]} oneriler={oneriler} hata={form.hata(f.k)} degistir={(v) => { degistir(f.k, v); }} />
            : <AlanGirdisi f={f} deger={d[f.k]} degistir={(v) => { degistir(f.k, v); }} hata={form.hata(f.k)} b={baglam} />}
        </div>
      ))}
    </div>
  );

  const ad = `${metin('ad')} ${metin('soyad')}`.trim(), rol = rolListesi.find((r) => r.id === rolu(d));
  const merkez = depo.ben.secenekler.isMerkezleri.find((m) => m.id === d['isMerkeziId']);
  const satirlar: FormOzetSatiri[] = [
    { ad: 'Ad soyad', git: metin('ad') === '' ? 'ad' : 'soyad', zorunlu: true, deger: metin('ad') !== '' && metin('soyad') !== '' ? ad : null },
    { ad: 'İş merkezi', git: 'isMerkeziId', zorunlu: true, deger: h['isMerkeziId'] === undefined ? merkez?.ad ?? 'seçildi' : null, varsayilan: d['isMerkeziId'] === ilk['isMerkeziId'] },
    { ad: 'Departman', git: 'departmanId', deger: depo.tur('dept').find((x) => x.id === d['departmanId'])?.ad ?? (metin('departmanId') === '' ? null : 'listede yok') },
    { ad: 'Pozisyon', git: 'pozisyon', zorunlu: true, deger: metin('pozisyon') || null },
    { ad: 'İşe giriş', git: 'iseGiris', zorunlu: true, deger: metin('iseGiris') === '' ? null : tarih(d['iseGiris']) },
    ...(hesapAcar ? [{ ad: 'Rol', git: 'rolId', zorunlu: true, deger: rol?.ad ?? null, varsayilan: d.rolId === null }] : []),
  ];
  // Kaydı durduran alan özette yoksa satırı eklenir; yalnız adı yazar.
  const satirda = new Set(['ad', 'soyad', ...satirlar.map((s) => s.git)]);
  satirlar.push(...[...ALANLAR.map((f) => ({ ad: kisaAd(f), git: f.k })), { ad: 'Giriş kartı', git: 'kartNo' }]
    .filter((x) => !satirda.has(x.git) && form.hata(x.git) !== undefined).map((x) => ({ ...x, zorunlu: true, deger: null })));

  return (
    <FormPenceresi
      acik kapat={kapat} form={form} baslik="Yeni personel" kirli={JSON.stringify(d) !== JSON.stringify(ilk)}
      ozetli={{ simge: 'user-plus', yanda: true, sonuc: ad === '' ? 'Ad yazılmadı' : ad, satirlar }}
    >
      <FormKarti simge="user" baslik="Temel bilgiler">{alanlar(TEMEL_ALANLAR)}</FormKarti>
      {hesapAcar && (
        <FormKarti simge="lock" baslik="Giriş hesabı">
          <div className="tc-ozf-alanlar">
            <div data-git="rolId">
              <Secim
                etiket="Rol" required value={rol === undefined ? '' : String(rol.id)} hata={form.hata('rolId')}
                bosSecenek={roller.isError ? 'Okunamadı' : roller.isPending ? 'Yükleniyor' : 'Seçiniz'} secenekler={rolListesi.map((r) => ({ deger: String(r.id), baslik: r.ad }))}
                onChange={(o) => { form.degistir({ rolId: o.target.value === '' ? null : Number(o.target.value) }); }}
                ipucu="Hesap kayıtla açılır; kullanıcı adı ve geçici PIN'i sistem verir. Yetki dağıtan roller burada yoktur. Sistem Yöneticisi rolü Kişiler > Personel > Roller'den, yalnız Sistem Yöneticisi tarafından verilir."
              />
              {roller.isError && <Dugme simge="rotate" yukleniyor={roller.isFetching} onClick={() => { void roller.refetch(); }}>Rolleri yeniden oku</Dugme>}
            </div>
            <div data-git="kartNo">
              <Girdi
                etiket="Giriş kartı" maxLength={64} autoComplete="off" name="kartNo" value={d.kartNo} hata={form.hata('kartNo')} onChange={(o) => { form.degistir({ kartNo: o.target.value }); }}
                // Okuyucu klavye gibi yazıp Enter'a basar: Enter formu göndermesin, kart alanda kalsın.
                onKeyDown={(o) => { if (o.key === 'Enter') o.preventDefault(); }}
                ipucu="İsteğe bağlı: alana tıklayıp kartı okutun. Kişi istasyonda bu kartla girer."
              />
            </div>
          </div>
        </FormKarti>
      )}
      {YENI_PERSONEL_BOLUMLERI.map((b) => {
        const liste = ALANLAR.filter((f) => f.bolum === b && !TEMEL.includes(f.k));
        return (
          <FormBolmesi
            key={b} baslik={b} {...bolmeOzeti(liste, d)} acik={acikBolmeler.includes(b)}
            acikYaz={(x) => { acikBolmelerYaz((o) => (x ? [...o.filter((y) => y !== b), b] : o.filter((y) => y !== b))); }}
          >{alanlar(liste)}</FormBolmesi>
        );
      })}
    </FormPenceresi>
  );
}
