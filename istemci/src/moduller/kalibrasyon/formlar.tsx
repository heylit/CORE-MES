import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type {
  AletAyrintiCevabi, AletGuncelleGovdesi, AletOlusturGovdesi, KalibrasyonGovdesi, Kayit, KayitIptalGovdesi, KullanimDisiGovdesi, Sonuc, Tur, TurGuncelleGovdesi,
  TurListesiCevabi,
} from '#paylasilan/sozlesme/kalibrasyon.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, Dugme, Girdi, IsaretKutusu, KayitHatasi, Pencere, Secim } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useKomut } from './komut.ts';
import { SONUC_METNI, SONUC_SECIN, gunOncesi, kalibrasyonUyarilari, type KalibrasyonDegeri } from './gosterim.ts';

const SONUC_SECENEKLERI = (['uygun', 'uygunsuz'] as const).map((s) => ({ deger: s, baslik: SONUC_METNI[s] }));

// Sonuç seçili gelmez: yanlışlıkla basılan Kaydet aleti bir periyot boyunca geçerli göstermesin (4977).
const BOS_KALIBRASYON: KalibrasyonDegeri = { sonuc: '', tarih: '', sertifikaNo: '', aciklama: '' };

// Boş tarih "bugün" demektir; sunucu yazar.
const kalibrasyonGovdesi = (d: KalibrasyonDegeri & { sonuc: Sonuc }): KalibrasyonGovdesi => ({
  sonuc: d.sonuc,
  ...(d.tarih === '' ? {} : { tarih: d.tarih }),
  sertifikaNo: d.sertifikaNo,
  aciklama: d.aciklama,
});

const sonucSecili = (d: KalibrasyonDegeri): d is KalibrasyonDegeri & { sonuc: Sonuc } => d.sonuc !== '';

// Çift dokunuş uyarıyı okunmadan geçmesin: ikinci basış bu süreden sonra sayılır.
const CIFT_DOKUNUS_MS = 600;
// Uzun formda ileti en alttadır; çıkınca kadraja kaydırılır. Sabit işlev olduğundan yalnız ileti ilk çizilince koşar.
const kadrajaAl = (e: HTMLElement | null) => { e?.scrollIntoView({ block: 'nearest' }); };

// Uyarı kaydı durdurmaz: ilk basışta gösterilir, ikincisi yazar. Alan değişince uyarı yeniden hesaplanır ve yeniden gösterilir.
function useKalibrasyonUyarisi(deger: KalibrasyonDegeri, kayitlar: readonly Kayit[]) {
  const [gosterilen, gosterilenYaz] = useState<KalibrasyonDegeri | null>(null);
  const gosterilme = useRef(0);
  const uyarilar = kalibrasyonUyarilari(deger, kayitlar, tesisGunu(Date.now()));
  const acik = gosterilen === deger && uyarilar.length > 0;
  // Kaydetmeden önce sorar: true dönerse kayıt bu basışta gitmez.
  const sor = (): boolean => {
    if (uyarilar.length === 0) return false;
    if (acik) return Date.now() - gosterilme.current < CIFT_DOKUNUS_MS;
    gosterilme.current = Date.now();
    gosterilenYaz(deger);
    return true;
  };
  return { uyarilar: acik ? uyarilar : [], sor };
}

function Uyarilar({ uyarilar }: { uyarilar: readonly string[] }) {
  return uyarilar.length === 0 ? null : (
    <div ref={kadrajaAl} className="tc-form-tam tc-kal-uyari" role="alert">{uyarilar.map((u) => <p key={u}>{u}</p>)}</div>
  );
}

// Sunucunun sınırıyla aynı (sunucu/moduller/kalibrasyon/kurallar.ts); asıl denetim sunucudadır, bu yalnız tarih seçiciyi daraltır.
const ESKI_TARIH_SINIRI_GUN = 3650;

function KalibrasyonAlanlari({ deger, degistir }: { deger: KalibrasyonDegeri; degistir: (d: KalibrasyonDegeri) => void }) {
  const bugun = tesisGunu(Date.now());
  return (
    <>
      <Secim
        etiket="Sonuç" required bosSecenek="Seçiniz" value={deger.sonuc} secenekler={SONUC_SECENEKLERI}
        onChange={(e) => degistir({ ...deger, sonuc: e.target.value as Sonuc | '' })}
        ipucu={deger.sonuc === 'uygunsuz' ? 'Uygunsuz sonuç aleti kullanım dışı bırakır.' : undefined}
      />
      <Girdi
        etiket="Tarih" type="date" value={deger.tarih} min={gunOncesi(bugun, ESKI_TARIH_SINIRI_GUN)} max={bugun}
        ipucu="Boşsa bugün yazılır; ileri tarih ve 10 yıldan eski tarih girilmez."
        onChange={(e) => degistir({ ...deger, tarih: e.target.value })}
      />
      <Girdi etiket="Sertifika no" value={deger.sertifikaNo} maxLength={80} onChange={(e) => degistir({ ...deger, sertifikaNo: e.target.value })} />
      <div className="tc-form-tam">
        <CokSatir etiket="Açıklama" value={deger.aciklama} maxLength={500} onChange={(e) => degistir({ ...deger, aciklama: e.target.value })} />
      </div>
    </>
  );
}

interface FormKabugu {
  baslik: string;
  kapat: () => void;
  gonder: () => void;
  yukleniyor: boolean;
  hata: string | null;
  // Kaydı bu arada başkası değiştirdiyse "Kaydı yenile"nin işi.
  yenile?: (() => void) | undefined;
  onayMetni: string;
  children: ReactNode;
}

function FormKabugu({ baslik, kapat, gonder, yukleniyor, hata, yenile, onayMetni, children }: FormKabugu) {
  const kimlik = useId();
  const ilet = (o: FormEvent) => { o.preventDefault(); gonder(); };
  return (
    <Pencere
      acik
      kapat={kapat}
      baslik={baslik}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={yukleniyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" type="submit" form={kimlik} yukleniyor={yukleniyor}>{onayMetni}</Dugme>
        </>
      )}
    >
      <form id={kimlik} className="tc-form" onSubmit={ilet} noValidate>
        {children}
        {hata !== null && <div className="tc-form-tam"><KayitHatasi ileti={hata} yenile={yenile} /></div>}
      </form>
    </Pencere>
  );
}

export function KalibrasyonFormu({ aletId, aletNo, kayitlar, kapat }: { aletId: number; aletNo: string; kayitlar: readonly Kayit[]; kapat: () => void }) {
  const [deger, degerYaz] = useState(BOS_KALIBRASYON);
  // Kimlik form açılınca bir kez üretilir: aynı formdan giden her gönderim tek kayıttır.
  const [istekKimligi] = useState(yeniIstekKimligi);
  const komut = useKomut<AletAyrintiCevabi>(`/olcu-aletleri/${aletId}/kalibrasyon-kaydet`, kapat, 'Kayıt eklenemedi', istekKimligi);
  const uyari = useKalibrasyonUyarisi(deger, kayitlar);
  const [eksik, eksikYaz] = useState<string | null>(null);
  const gonder = () => {
    if (!sonucSecili(deger)) { eksikYaz(SONUC_SECIN); return; }
    eksikYaz(null);
    if (!uyari.sor()) komut.gonder(kalibrasyonGovdesi(deger));
  };
  return (
    <FormKabugu baslik={`Kalibrasyon kaydet: ${aletNo}`} kapat={kapat} gonder={gonder} yukleniyor={komut.yukleniyor} hata={eksik ?? komut.hata} onayMetni={uyari.uyarilar.length > 0 ? 'Yine de kaydet' : 'Kaydet'}>
      <KalibrasyonAlanlari deger={deger} degistir={degerYaz} />
      <Uyarilar uyarilar={uyari.uyarilar} />
    </FormKabugu>
  );
}

export function KullanimDisiFormu({ aletId, aletNo, kapat }: { aletId: number; aletNo: string; kapat: () => void }) {
  const [neden, nedenYaz] = useState('');
  const komut = useKomut<AletAyrintiCevabi>(`/olcu-aletleri/${aletId}/kullanim-disi`, kapat, 'Alet kullanım dışı bırakılamadı');
  return (
    <FormKabugu baslik={`Kullanım dışı bırak: ${aletNo}`} kapat={kapat} gonder={() => { komut.gonder({ neden } satisfies KullanimDisiGovdesi); }} yukleniyor={komut.yukleniyor} hata={komut.hata} onayMetni="Kullanım dışı bırak">
      <div className="tc-form-tam">
        <CokSatir
          etiket="Neden" required value={neden} maxLength={300}
          ipucu="Alet yalnız yeni bir uygun kalibrasyon kaydıyla kullanıma döner."
          onChange={(e) => nedenYaz(e.target.value)}
        />
      </div>
    </FormKabugu>
  );
}

export function KayitIptalFormu({ aletId, kayitId, baslik, kapat }: { aletId: number; kayitId: number; baslik: string; kapat: () => void }) {
  const [neden, nedenYaz] = useState('');
  const komut = useKomut<AletAyrintiCevabi>(`/olcu-aletleri/${aletId}/kayitlar/${kayitId}/iptal`, kapat, 'Kayıt iptal edilemedi');
  return (
    <FormKabugu baslik={`Kaydı iptal et: ${baslik}`} kapat={kapat} gonder={() => { komut.gonder({ neden } satisfies KayitIptalGovdesi); }} yukleniyor={komut.yukleniyor} hata={komut.hata} onayMetni="İptal et">
      <div className="tc-form-tam">
        <CokSatir
          etiket="İptal nedeni" required value={neden} maxLength={300}
          ipucu='Kayıt silinmez, iptal edildi diye işaretlenir ve vade hesabından çıkar. Alet kendiliğinden açılmaz: geçerli uygun kaydı varsa "Aleti yeniden kullanıma al" düğmesi çıkar, yoksa doğru kaydı girin.'
          onChange={(e) => nedenYaz(e.target.value)}
        />
      </div>
    </FormKabugu>
  );
}

export interface AletDuzenlemesi {
  id: number;
  no: string;
  turId: number;
  ad: string | null;
  olcmeAraligi: string | null;
  yer: string | null;
  periyotGun: number;
  surum: number;
}

interface AletFormuOzellikleri { alet: AletDuzenlemesi | null; turler: readonly Tur[]; kapat: () => void }

export function AletFormu({ alet, ...z }: AletFormuOzellikleri) {
  const { kayit, anahtar, yenile } = useAcilisFormu(alet);
  return <AletAlanlari key={anahtar} alet={kayit} yenile={yenile} {...z} />;
}

function AletAlanlari({ alet, turler, kapat, yenile }: AletFormuOzellikleri & { yenile: (() => void) | undefined }) {
  const [no, noYaz] = useState(alet?.no ?? '');
  const [turId, turYaz] = useState(alet === null ? '' : String(alet.turId));
  const [ad, adYaz] = useState(alet?.ad ?? '');
  const [aralik, aralikYaz] = useState(alet?.olcmeAraligi ?? '');
  const [yer, yerYaz] = useState(alet?.yer ?? '');
  const [periyot, periyotYaz] = useState(String(alet?.periyotGun ?? 365));
  const [ilkVar, ilkVarYaz] = useState(false);
  const [ilk, ilkYaz] = useState(BOS_KALIBRASYON);
  const uyari = useKalibrasyonUyarisi(ilk, []);
  const komut = useKomut<AletAyrintiCevabi>(
    alet === null ? '/olcu-aletleri' : `/olcu-aletleri/${alet.id}/guncelle`, kapat, 'Alet kaydedilemedi',
  );

  // Pasif tür yalnız aletin kendi türüyse listede kalır: yeni seçim yapılamaz, mevcut atama bozulmaz.
  const secenekler = turler.filter((t) => t.aktif || t.id === alet?.turId).map((t) => ({ deger: String(t.id), baslik: t.ad }));

  // Boş alan sayıya çevrilince 0 olur; kullanıcı "en az 1 gün" değil "zorunlu" iletisini görsün.
  const [eksik, eksikYaz] = useState<string | null>(null);

  const gonder = () => {
    if (periyot.trim() === '') {
      eksikYaz('Kalibrasyon periyodu zorunlu.');
      return;
    }
    if (alet === null && ilkVar && !sonucSecili(ilk)) { eksikYaz(SONUC_SECIN); return; }
    eksikYaz(null);
    if (alet === null && ilkVar && uyari.sor()) return;
    const alanlar = { no, turId: Number(turId), ad, olcmeAraligi: aralik, yer, periyotGun: Number(periyot) };
    if (alet !== null) {
      komut.gonder({ ...alanlar, surum: alet.surum } satisfies AletGuncelleGovdesi);
      return;
    }
    komut.gonder({ ...alanlar, ...(ilkVar && sonucSecili(ilk) ? { ilkKalibrasyon: kalibrasyonGovdesi(ilk) } : {}) } satisfies AletOlusturGovdesi);
  };

  return (
    <FormKabugu baslik={alet === null ? 'Alet ekle' : `Aleti düzenle: ${alet.no}`} kapat={kapat} gonder={gonder} yukleniyor={komut.yukleniyor} hata={eksik ?? komut.hata} yenile={yenile} onayMetni={ilkVar && uyari.uyarilar.length > 0 ? 'Yine de kaydet' : 'Kaydet'}>
      <Girdi etiket="Alet no" required value={no} maxLength={60} onChange={(e) => noYaz(e.target.value)} />
      <Secim etiket="Tür" required bosSecenek="Seçiniz" value={turId} secenekler={secenekler} onChange={(e) => turYaz(e.target.value)} />
      <Girdi etiket="Ad" value={ad} maxLength={120} onChange={(e) => adYaz(e.target.value)} />
      <Girdi etiket="Ölçme aralığı / çözünürlük" value={aralik} maxLength={120} onChange={(e) => aralikYaz(e.target.value)} />
      <Girdi etiket="Yer / zimmet" value={yer} maxLength={120} onChange={(e) => yerYaz(e.target.value)} />
      <Girdi etiket="Kalibrasyon periyodu (gün)" required type="number" inputMode="numeric" min={1} value={periyot} onChange={(e) => periyotYaz(e.target.value)} />
      {alet === null && (
        <div className="tc-form-tam">
          <IsaretKutusu etiket="İlk kalibrasyon kaydını da ekle" checked={ilkVar} onChange={(e) => ilkVarYaz(e.target.checked)} />
        </div>
      )}
      {alet === null && ilkVar && <><KalibrasyonAlanlari deger={ilk} degistir={ilkYaz} /><Uyarilar uyarilar={uyari.uyarilar} /></>}
    </FormKabugu>
  );
}

export function TurFormu({ tur, kapat }: { tur: Tur | null; kapat: () => void }) {
  const [ad, adYaz] = useState(tur?.ad ?? '');
  const [aktif, aktifYaz] = useState(tur?.aktif ?? true);
  const komut = useKomut<TurListesiCevabi>(tur === null ? '/olcu-aleti-turleri' : `/olcu-aleti-turleri/${tur.id}/guncelle`, kapat, 'Tür kaydedilemedi');
  const gonder = () => { komut.gonder(tur === null ? { ad } : ({ ad, aktif, surum: tur.surum } satisfies TurGuncelleGovdesi)); };
  return (
    <FormKabugu baslik={tur === null ? 'Tür ekle' : 'Türü düzenle'} kapat={kapat} gonder={gonder} yukleniyor={komut.yukleniyor} hata={komut.hata} onayMetni="Kaydet">
      <div className="tc-form-tam">
        <Girdi etiket="Tür adı" required value={ad} maxLength={80} onChange={(e) => adYaz(e.target.value)} />
      </div>
      {tur !== null && (
        <div className="tc-form-tam">
          <IsaretKutusu etiket="Yeni aletlerde seçilebilir" checked={aktif} onChange={(e) => aktifYaz(e.target.checked)} />
        </div>
      )}
    </FormKabugu>
  );
}
