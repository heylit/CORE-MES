import { useRef, useState } from 'react';
import type { AletAyrintiCevabi, AletGuncelleGovdesi, AletOlusturGovdesi, KalibrasyonGovdesi, Kayit, Sonuc, Tur } from '#paylasilan/sozlesme/kalibrasyon.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { CokSatir, eksikNotu, FormKarti, Girdi, IsaretKutusu, KayitHatasi, OzetliForm, Pencere, Secim, type FormOzetSatiri } from '../../ortak/arayuz/index.ts';
import { useAcilisFormu } from '../../ortak/veri/acilis-kaydi.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import {
  ESKI_TARIH_SINIRI_GUN, aletHatalari, aletSatirlari, kalibrasyonHatalari, kalibrasyonSatirlari, kayitIletisi, type KalibrasyonHatalari,
} from './alet-formu-ozeti.ts';
import { SONUC_METNI, gunOncesi, kalibrasyonUyarilari, type KalibrasyonDegeri } from './gosterim.ts';
import { useKomut } from './komut.ts';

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
  return { uyarilar: acik ? uyarilar : [], sor, unut: () => { gosterilenYaz(null); } };
}

function Uyarilar({ uyarilar }: { uyarilar: readonly string[] }) {
  return uyarilar.length === 0 ? null : (
    <div ref={kadrajaAl} data-tam="" className="tc-kal-uyari" role="alert">{uyarilar.map((u) => <p key={u}>{u}</p>)}</div>
  );
}

function KalibrasyonAlanlari({ deger, degistir, hatalar }: { deger: KalibrasyonDegeri; degistir: (d: KalibrasyonDegeri) => void; hatalar: KalibrasyonHatalari }) {
  const bugun = tesisGunu(Date.now());
  return (
    <>
      <div data-yarim="" data-git="sonuc">
        <Secim
          etiket="Sonuç" required bosSecenek="Seçiniz" value={deger.sonuc} secenekler={SONUC_SECENEKLERI} hata={hatalar.sonuc}
          onChange={(e) => degistir({ ...deger, sonuc: e.target.value as Sonuc | '' })}
          ipucu={deger.sonuc === 'uygunsuz' ? 'Uygunsuz sonuç aleti kullanım dışı bırakır.' : undefined}
        />
      </div>
      <div data-yarim="" data-git="tarih">
        <Girdi
          etiket="Tarih" type="date" value={deger.tarih} min={gunOncesi(bugun, ESKI_TARIH_SINIRI_GUN)} max={bugun} ipucu="Boşsa bugün yazılır." hata={hatalar.tarih}
          onChange={(e) => degistir({ ...deger, tarih: e.target.value })}
        />
      </div>
      <div data-git="sertifika"><Girdi etiket="Sertifika no" autoComplete="off" value={deger.sertifikaNo} maxLength={80} onChange={(e) => degistir({ ...deger, sertifikaNo: e.target.value })} /></div>
      <div data-git="aciklama"><CokSatir etiket="Açıklama" rows={1} value={deger.aciklama} maxLength={500} onChange={(e) => degistir({ ...deger, aciklama: e.target.value })} /></div>
    </>
  );
}

export function KalibrasyonFormu({ aletId, aletNo, kayitlar, kapat }: { aletId: number; aletNo: string; kayitlar: readonly Kayit[]; kapat: () => void }) {
  const [deger, degerYaz] = useState(BOS_KALIBRASYON);
  const [hataNo, hataNoYaz] = useState(0);
  // Kimlik form açılınca bir kez üretilir: aynı formdan giden her gönderim tek kayıttır.
  const [istekKimligi] = useState(yeniIstekKimligi);
  const komut = useKomut<AletAyrintiCevabi>(`/olcu-aletleri/${aletId}/kalibrasyon-kaydet`, kapat, 'Kayıt eklenemedi', istekKimligi);
  const uyari = useKalibrasyonUyarisi(deger, kayitlar);
  const hatalar = kalibrasyonHatalari(deger, tesisGunu(Date.now()));
  const gonder = () => {
    if (!sonucSecili(deger) || Object.keys(hatalar).length > 0) { hataNoYaz((n) => n + 1); return; }
    if (!uyari.sor()) komut.gonder(kalibrasyonGovdesi(deger));
  };
  const satirlar = kalibrasyonSatirlari(deger, hatalar);
  return (
    <Pencere acik kapat={kapat} baslik={`Kalibrasyon kaydet: ${aletNo}`} formlu simge="check">
      <OzetliForm
        ozet={{ baslik: 'Kalibrasyon kaydı', sonuc: deger.sonuc === '' ? 'Sonuç seçilmedi' : SONUC_METNI[deger.sonuc], ...(deger.sonuc === 'uygunsuz' ? { not: 'Alet kullanım dışı kalır.' } : eksikNotu(satirlar, hataNo > 0)), satirlar }}
        gonder={gonder} vazgec={kapat} suruyor={komut.yukleniyor} hataNo={hataNo} kaydetAdi={uyari.uyarilar.length > 0 ? 'Yine de kaydet' : 'Kaydet'}
      >
        <KayitHatasi ileti={kayitIletisi(komut.hata, komut.cevapsiz, komut.sonHataCevapsiz, 'Aletin kayıtlarına')} />
        <FormKarti simge="check" baslik="Kalibrasyon">
          <div className="tc-ozf-alanlar">
            <KalibrasyonAlanlari deger={deger} degistir={degerYaz} hatalar={hataNo > 0 ? hatalar : hatalar.tarih === undefined ? {} : { tarih: hatalar.tarih }} />
            <Uyarilar uyarilar={uyari.uyarilar} />
          </div>
        </FormKarti>
      </OzetliForm>
    </Pencere>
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
  const [d, dYaz] = useState(() => ({
    no: alet?.no ?? '', turId: alet === null ? '' : String(alet.turId), ad: alet?.ad ?? '', aralik: alet?.olcmeAraligi ?? '', yer: alet?.yer ?? '', periyot: String(alet?.periyotGun ?? 365),
  }));
  const yaz = (yeni: Partial<typeof d>) => { dYaz((x) => ({ ...x, ...yeni })); };
  const [ilkVar, ilkVarYaz] = useState(false);
  const [ilk, ilkYaz] = useState(BOS_KALIBRASYON);
  const [hataNo, hataNoYaz] = useState(0);
  const uyari = useKalibrasyonUyarisi(ilk, []);
  const komut = useKomut<AletAyrintiCevabi>(
    alet === null ? '/olcu-aletleri' : `/olcu-aletleri/${alet.id}/guncelle`, kapat, 'Alet kaydedilemedi',
  );

  // Pasif tür yalnız aletin kendi türüyse listede kalır: yeni seçim yapılamaz, mevcut atama bozulmaz.
  const secenekler = turler.filter((t) => t.aktif || t.id === alet?.turId).map((t) => ({ deger: String(t.id), baslik: t.ad }));
  const hatalar = aletHatalari(d, secenekler);
  const ilkHatalar = ilkVar ? kalibrasyonHatalari(ilk, tesisGunu(Date.now())) : {};
  const h = hataNo > 0 ? hatalar : {};

  const gonder = () => {
    if (Object.keys(hatalar).length + Object.keys(ilkHatalar).length > 0) { hataNoYaz((n) => n + 1); return; }
    if (ilkVar && uyari.sor()) return;
    const alanlar = { no: d.no, turId: Number(d.turId), ad: d.ad, olcmeAraligi: d.aralik, yer: d.yer, periyotGun: Number(d.periyot) };
    if (alet !== null) {
      komut.gonder({ ...alanlar, surum: alet.surum } satisfies AletGuncelleGovdesi);
      return;
    }
    komut.gonder({ ...alanlar, ...(ilkVar && sonucSecili(ilk) ? { ilkKalibrasyon: kalibrasyonGovdesi(ilk) } : {}) } satisfies AletOlusturGovdesi);
  };
  const satirlar: FormOzetSatiri[] = [
    ...aletSatirlari(d, hatalar, secenekler, alet === null),
    ...(ilkVar ? kalibrasyonSatirlari(ilk, ilkHatalar) : []),
  ];
  const baslik = alet === null ? 'Alet ekle' : `Aleti düzenle: ${alet.no}`;
  return (
    <Pencere acik kapat={kapat} baslik={baslik} formlu simge={alet === null ? 'plus' : 'edit'}>
      <OzetliForm
        ozet={{ baslik: alet === null ? 'Yeni alet' : 'Alet', sonuc: d.no.trim() === '' ? 'No yok' : d.no.trim(), ...eksikNotu(satirlar, hataNo > 0), satirlar }}
        gonder={gonder} vazgec={kapat} suruyor={komut.yukleniyor} hataNo={hataNo} kaydetAdi={ilkVar && uyari.uyarilar.length > 0 ? 'Yine de kaydet' : 'Kaydet'}
      >
        <KayitHatasi ileti={kayitIletisi(komut.hata, komut.cevapsiz, komut.sonHataCevapsiz, 'Aletler listesine')} yenile={yenile} />
        <FormKarti simge="flag" baslik="Alet">
          <div className="tc-ozf-alanlar">
            <div data-yarim="" data-git="no"><Girdi etiket="Alet no" required autoComplete="off" value={d.no} maxLength={60} hata={h.no} onChange={(e) => yaz({ no: e.target.value })} /></div>
            <div data-yarim="" data-git="turId"><Secim etiket="Tür" required bosSecenek="Seçiniz" value={secenekler.some((t) => t.deger === d.turId) ? d.turId : ''} secenekler={secenekler} hata={h.turId} onChange={(e) => yaz({ turId: e.target.value })} /></div>
            <div data-git="ad"><Girdi etiket="Ad" value={d.ad} maxLength={120} onChange={(e) => yaz({ ad: e.target.value })} /></div>
            <div data-git="aralik"><Girdi etiket="Ölçme aralığı / çözünürlük" value={d.aralik} maxLength={120} onChange={(e) => yaz({ aralik: e.target.value })} /></div>
            <div data-git="yer"><Girdi etiket="Yer / zimmet" value={d.yer} maxLength={120} onChange={(e) => yaz({ yer: e.target.value })} /></div>
            <div data-git="periyot"><Girdi etiket="Kalibrasyon periyodu (gün)" required inputMode="numeric" autoComplete="off" value={d.periyot} hata={h.periyot} onChange={(e) => yaz({ periyot: e.target.value })} /></div>
            {alet === null && <div data-tam="" data-git="ilk"><IsaretKutusu etiket="İlk kalibrasyon kaydını da ekle" checked={ilkVar} onChange={(e) => { ilkVarYaz(e.target.checked); uyari.unut(); }} /></div>}
          </div>
        </FormKarti>
        {ilkVar && (
          <FormKarti simge="check" baslik="İlk kalibrasyon">
            <div className="tc-ozf-alanlar">
              <KalibrasyonAlanlari deger={ilk} degistir={ilkYaz} hatalar={hataNo > 0 ? ilkHatalar : ilkHatalar.tarih === undefined ? {} : { tarih: ilkHatalar.tarih }} />
              <Uyarilar uyarilar={uyari.uyarilar} />
            </div>
          </FormKarti>
        )}
      </OzetliForm>
    </Pencere>
  );
}
