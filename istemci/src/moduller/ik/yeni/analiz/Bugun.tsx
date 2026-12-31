import { useMemo, useState } from 'react';
import {
  AcilirBolum, DurumKutusu, Dugme, FiltreCipleri, Kart, Menu, OzetSeridi, Rozet, SayfaBasligi, SayiKarti, type MenuOgesi,
} from '../../../../ortak/arayuz/index.ts';
import { useSayfaKomutlari } from '../../../../ortak/rota/sayfa-komutlari.ts';
import { tarih } from '../bicim.ts';
import { DonemPenceresi } from '../bordro/DonemPencereleri.tsx';
import { donemTarihte } from '../bordro/motor-yuzu.ts';
import type { IkEkranOzellikleri, IkGorunum } from '../gorunumler.ts';
import { durumDegistir } from '../isealim/kurallar.ts';
import { IzinFormu } from '../izin-devam/index.tsx';
import { ikSabitleri, MOTOR_HAZIRLANIYOR } from '../motor.ts';
import { useIzinKarari } from '../ortak/izin-karari.ts';
import { KisiHucresi } from '../ortak/KisiHucresi.tsx';
import { belgeIsaretle, cikisAdimi } from '../personel/kurallar.ts';
import { PersonelFormPenceresi } from '../personel/PersonelFormu.tsx';
import type { Devam, Kayit, Personel, Pozisyon } from '../tipler.ts';
import { useIkKomutu } from '../veri.ts';
import { analizMotoru, analizVerisi, bugunGece } from './baglam.ts';
import {
  acikGorevler, bugunOzeti, gorevDurumuDegistir, gorevler, goreliGun, gunEkle, gunMetni, sonGunMetni, tarihOku, uzunTarih,
  type Gorev, type GorevDugmesi, type GorevGrubu,
} from './kurallar.ts';
import { useYazma } from './yaz.ts';
import './analiz.css';

const OLAY_SINIRI = 8;
type Suzgec = 'hepsi' | GorevGrubu | 'park';
type PencereAdi = 'izin' | 'personel' | 'donem';

const tonu = (x: Gorev) => (x.kova === 'late' || x.ton === 'bad' ? 'hata' : x.kova === 'today' || x.ton === 'warn' ? 'uyari' : 'pasif');
const sirali = (l: readonly Gorev[]) => [...l].sort((a, b) => (a.son ?? '9').localeCompare(b.son ?? '9'));

// İK'nın açılışı (4879 a): Pano ile Yapılacaklar'ın yerine geçer. İşin düğmesi işi burada bitirir ya da kaydın doğru yerini açar.
export function Bugun(o: IkEkranOzellikleri) {
  const { depo, yetki, motor, git } = o;
  const komut = useIkKomutu();
  const yaz = useYazma();
  const { karar, calisiyor: kararYaziliyor } = useIzinKarari();
  const mesgul = komut.calisiyor || kararYaziliyor;
  const bugun = useMemo(bugunGece, []);
  const T = gunMetni(bugun);
  const sabit = ikSabitleri();
  const m = useMemo(() => (motor && sabit ? analizMotoru(motor, sabit, bugun) : null), [motor, sabit, bugun]);
  const v = useMemo(() => analizVerisi(depo), [depo]);
  const tum = useMemo(() => (m ? gorevler(v, m, bugun) : null), [v, m, bugun]);
  const ozet = useMemo(() => (m ? bugunOzeti(v, m, bugun) : null), [v, m, bugun]);
  const [suzgec, suzgecYaz] = useState<Suzgec>('hepsi');
  const [pencere, pencereYaz] = useState<PencereAdi | null>(null);
  const kapat = () => { pencereYaz(null); };

  useSayfaKomutlari('ik-bugun', [
    ...(yetki.izinYaz ? [{ anahtar: 'izin', baslik: 'İzin gir', simge: 'plus' as const, aciklama: null, sozcukler: ['izin', 'talep', 'rapor'], calistir: () => { pencereYaz('izin'); } }] : []),
    ...(yetki.personelYaz ? [{ anahtar: 'personel', baslik: 'Personel ekle', simge: 'user-plus' as const, aciklama: null, sozcukler: ['yeni', 'çalışan', 'personel'], calistir: () => { pencereYaz('personel'); } }] : []),
    { anahtar: 'park', baslik: 'Ertelenen ve gizlenen işler', simge: 'clock', aciklama: null, sozcukler: ['ertele', 'gizle', 'geri al'], calistir: () => { suzgecYaz('park'); } },
  ]);

  // Her dönüşte aynı yerde çizilir: ilk personel yazılınca ekran değişir, form ve geçici PIN penceresi kalır.
  const personelFormu = yetki.personelYaz && (
    <PersonelFormPenceresi
      acik={pencere === 'personel'} depo={depo} motor={motor} kayit={null} bolum={null} kapat={kapat}
      kaydedildi={(p) => { kapat(); git('calisan', p.id); }}
    />
  );

  if (!depo.tur('emp').length) {
    return (
      <>{personelFormu}<div className="tc-ikr">
        <SayfaBasligi baslik="Bugün" simge="bell" />
        <Kart>
          <div className="tc-ikr-karsilama">
            <h3>Personel dosyalarınız burada toplanacak</h3>
            <p>İlk personeli ekleyince onaylar, bildirim süreleri ve eksik belgeler bu ekranda birikir.</p>
            {yetki.personelYaz && (
              <div className="tc-ikr-dugmeler">
                <Dugme tur="birincil" simge="user-plus" onClick={() => { pencereYaz('personel'); }}>Personel ekle</Dugme>
                <Dugme simge="upload" onClick={() => { git('personel'); }}>Excel’den aktar</Dugme>
              </div>
            )}
          </div>
        </Kart>
      </div></>
    );
  }
  if (!tum || !ozet) return <>{personelFormu}<div className="tc-ikr"><SayfaBasligi baslik="Bugün" simge="bell" /><DurumKutusu durum="yukleniyor" mesaj={MOTOR_HAZIRLANIYOR} /></div></>;

  const acik = acikGorevler(tum);
  const park = tum.filter((x) => x.gizli || x.ertelendi);
  const grup = (g: GorevGrubu) => sirali(acik.filter((x) => x.grup === g));
  const onay = grup('onay');
  const sureli = grup('sureli');
  const izle = grup('izle');
  const eksik = grup('eksik');
  // Eksik belgeler kişi başına değil tek satırdır; sayıları kendi çipinde yazar.
  const isSayisi = onay.length + sureli.length + izle.length + (eksik.length ? 1 : 0);

  const durumYaz = (x: Gorev, islem: 'ertele' | 'gizle' | 'geri') => {
    const ileti = islem === 'ertele' ? 'Bir hafta ertelendi.' : islem === 'gizle' ? 'İş gizlendi. Ertelenenler bölümünden geri alabilirsiniz.' : 'İş listeye geri alındı.';
    void yaz(() => komut.ayarKaydet({ ...depo.ayarlar, gorevler: gorevDurumuDegistir(v.gorevDurumu, x.anahtar, islem, bugunGece()) }, depo.ayarSurumu), ileti);
  };
  const kaydet = (kayit: Kayit | null, yeni: (k: Kayit) => Kayit, ileti: string) => { if (kayit) void yaz(() => komut.kaydet(yeni(kayit)), ileti); };
  const calistir = ({ eylem: e }: GorevDugmesi) => {
    switch (e.tur) {
      case 'izin-karar': void karar(e.izin, depo.al(depo.al(e.izin)?.['empId'] as string | undefined) as Personel | null, e.durum); break;
      case 'mesai-onay': kaydet(depo.al(e.devam), (k) => ({ ...k as Devam, onay: 'Onaylandı' }), 'Mesai onaylandı.'); break;
      case 'kadro-onay': kaydet(depo.al(e.pozisyon), (k) => durumDegistir(k as Pozisyon, 'Açık', T), 'Kadro talebi onaylandı.'); break;
      case 'belge': kaydet(depo.al(e.personel), (k) => belgeIsaretle(k as Personel, e.belge, true, T), `${e.belge} işaretlendi.`); break;
      case 'cikis-sgk': kaydet(depo.al(e.personel), (k) => cikisAdimi(k as Personel, 'sgk', true, T), 'Ayrılış bildirgesi işaretlendi.'); break;
      case 'gorusme-degerlendir': { const aday = depo.al(e.gorusme)?.['candId']; if (typeof aday === 'string') git('aday', aday); break; }
      case 'yeni-donem': if (yetki.ayarYaz && motor) pencereYaz('donem'); else git('ayarlar', 'ucret'); break;
      case 'git': git(e.gorunum as IkGorunum, e.kimlik, e.bolum); break;
    }
  };
  // Düğme yalnız işi yapabilene görünür; denetim uçtadır.
  const gorunur = ({ eylem: e }: GorevDugmesi): boolean => {
    switch (e.tur) {
      case 'izin-karar': return yetki.izinOnay;
      case 'mesai-onay': return yetki.devamOnay;
      case 'kadro-onay': return yetki.pozisyonOnay;
      case 'belge': case 'cikis-sgk': return yetki.personelYaz;
      case 'gorusme-degerlendir': case 'yeni-donem': case 'git': return true;
    }
  };
  const menusu = (x: Gorev): MenuOgesi[] => (yetki.ayarYaz ? [
    { anahtar: 'ertele', baslik: '1 hafta ertele', simge: 'clock', pasif: mesgul, sec: () => { durumYaz(x, 'ertele'); } },
    { anahtar: 'gizle', baslik: 'Gizle', simge: 'minus', pasif: mesgul, sec: () => { durumYaz(x, 'gizle'); } },
  ] : []);
  const dugme = (d: GorevDugmesi) => (
    <Dugme key={d.etiket} tur={d.birincil ? 'birincil' : 'ikincil'} disabled={mesgul} onClick={() => { calistir(d); }}>{d.etiket}</Dugme>
  );

  const satir = (x: Gorev) => (
    <li key={x.anahtar} className="tc-ikr-is">
      <span className="tc-ikr-is-tur"><Rozet ton={tonu(x)}>{x.kategori}</Rozet></span>
      <span className="tc-ikr-is-ana"><b>{x.baslik}</b><small>{x.aciklama}</small>
        {suzgec === 'park' && <small>{x.ertelendi && x.erteleme ? `${tarih(x.erteleme)} tarihine ertelendi` : 'Gizlendi'}</small>}
      </span>
      {x.son && <span className={`tc-ikr-is-son tc-ikr-is-son-${x.kova}`} title={tarih(x.son)}>{sonGunMetni(x.son, bugun)}</span>}
      <span className="tc-ikr-is-eylem">
        {suzgec === 'park'
          ? yetki.ayarYaz && <Dugme disabled={mesgul} onClick={() => { durumYaz(x, 'geri'); }}>Listeye geri al</Dugme>
          : <>{x.dugmeler.filter(gorunur).map(dugme)}<Menu etiket={`${x.baslik}: diğer işlemler`} ogeler={menusu(x)} /></>}
      </span>
    </li>
  );
  const liste = (l: readonly Gorev[]) => <ul className="tc-ikr-isler">{l.map(satir)}</ul>;
  const goster = (g: GorevGrubu) => suzgec === 'hepsi' || suzgec === g;

  const eksikSatiri = (x: Gorev) => {
    const git_ = x.dugmeler.filter((d) => d.eylem.tur === 'git');
    const belgeler = x.dugmeler.filter((d) => d.eylem.tur === 'belge');
    return (
      <li key={x.anahtar} className="tc-ikr-is tc-ikr-is-eksik">
        <span className="tc-ikr-is-ana"><b>{x.kisi ?? x.baslik}</b>{!yetki.personelYaz && <small>{belgeler.map((d) => d.etiket).join(', ')}</small>}</span>
        <span className="tc-ikr-is-belgeler">
          {belgeler.filter(gorunur).map((d) => (
            <Dugme key={d.etiket} simge="check" disabled={mesgul} title={`${d.etiket}: geldi olarak işaretle`} onClick={() => { calistir(d); }}>{d.etiket}</Dugme>
          ))}
        </span>
        <span className="tc-ikr-is-eylem">{git_.map(dugme)}<Menu etiket={`${x.baslik}: diğer işlemler`} ogeler={menusu(x)} /></span>
      </li>
    );
  };

  return (
    <>{personelFormu}<div className="tc-ikr">
      <SayfaBasligi
        baslik="Bugün" simge="bell" alt={`${uzunTarih(T)}. ${isSayisi ? `${isSayisi} iş bekliyor.` : 'Bekleyen iş yok.'}`}
        birincil={yetki.izinYaz ? { etiket: 'İzin gir', simge: 'plus', yap: () => { pencereYaz('izin'); } } : undefined}
        eylemler={yetki.personelYaz ? [{ anahtar: 'personel', baslik: 'Personel ekle', simge: 'user-plus', sec: () => { pencereYaz('personel'); } }] : []}
      />
      <FiltreCipleri<Suzgec>
        etiket="İşler" secili={suzgec} sec={suzgecYaz}
        secenekler={[
          { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'onay', baslik: `Onay (${onay.length})` }, { deger: 'sureli', baslik: `Süreli (${sureli.length})` },
          { deger: 'izle', baslik: `İzlenen (${izle.length})` }, { deger: 'eksik', baslik: `Eksik belge (${eksik.length} kişi)` },
          ...(park.length || suzgec === 'park' ? [{ deger: 'park' as const, baslik: `Ertelenen (${park.length})` }] : []),
        ]}
      />
      <div className="tc-ikr-bugun">
        <div className="tc-ikr-yigin">
          {suzgec === 'park' && <Kart baslik="Ertelenen ve gizlenen işler" simge="clock">{park.length ? liste(sirali(park)) : <p className="tc-ikr-not">Ertelenen ya da gizlenen iş yok.</p>}</Kart>}
          {goster('onay') && <Kart baslik="Onay bekleyenler" simge="check">{onay.length ? liste(onay) : <p className="tc-ikr-not">Bekleyen onay yok.</p>}</Kart>}
          {goster('sureli') && <Kart baslik="Süresi olanlar" simge="clock">{sureli.length ? liste(sureli) : <p className="tc-ikr-not">Süresi yaklaşan iş yok.</p>}</Kart>}
          {(suzgec === 'izle' || (suzgec === 'hepsi' && izle.length > 0)) && <Kart baslik="İzlenenler" simge="eye">{izle.length ? liste(izle) : <p className="tc-ikr-not">İzlenen iş yok.</p>}</Kart>}
          {goster('eksik') && (eksik.length > 0
            ? (
              <AcilirBolum key={suzgec} baslik="Eksik özlük belgeleri" sayi={eksik.length} simge="file" ilkAcik={suzgec === 'eksik'}>
                {yetki.personelYaz && <p className="tc-ikr-not">Gelen belgeye dokununca bugünün tarihiyle işaretlenir; yanlışsa kişinin Özlük belgeleri bölümünden kaldırılır.</p>}
                <ul className="tc-ikr-isler">{eksik.map(eksikSatiri)}</ul>
              </AcilirBolum>
            )
            : suzgec === 'eksik' && <Kart baslik="Eksik özlük belgeleri" simge="file"><p className="tc-ikr-not">Eksik belge yok.</p></Kart>)}
        </div>
        <div className="tc-ikr-yigin">
          <OzetSeridi etiket="Durum">
            <SayiKarti baslik="Aktif çalışan" simge="users" sayi={ozet.aktif} />
            <SayiKarti baslik="Bugün izinde" simge="flag" sayi={ozet.bugunIzinde.length} />
          </OzetSeridi>
          {ozet.bugunIzinde.length > 0 && (
            <Kart baslik="Bugün izinde olanlar" simge="flag">
              <ul className="tc-ikr-liste">
                {ozet.bugunIzinde.map((l) => {
                  const bitis = tarihOku(l.bitis);
                  return (
                    <li key={l.id}>
                      <button type="button" className="tc-ikr-bag tc-ikr-kisi-bag" onClick={() => { if (l.empId) git('calisan', l.empId); }}>
                        <KisiHucresi personel={depo.al(l.empId) as Personel | null} alt={`${l.tur ?? ''}, dönüş ${bitis ? uzunTarih(gunMetni(gunEkle(bitis, 1))) : '—'}`} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Kart>
          )}
          <Kart baslik="Önümüzdeki 30 gün" simge="clock">
            {ozet.olaylar.length ? (
              <>
                <ul className="tc-ikr-liste">
                  {ozet.olaylar.slice(0, OLAY_SINIRI).map((x, i) => (
                    <li key={`${x.tur}-${i}`}>
                      <span className="tc-ikr-ne-zaman"><b>{tarih(gunMetni(x.tarih)).slice(0, 5)}</b>{goreliGun(x.tarih, bugun)}</span>
                      <span className="tc-ikr-buyu">
                        {x.hedef?.ad !== undefined && <button type="button" className="tc-ikr-bag" onClick={() => { git(x.hedef!.gorunum as IkGorunum, x.hedef!.kimlik); }}>{x.hedef.ad}</button>}
                        <small>{x.tur}: {x.aciklama}</small>
                      </span>
                    </li>
                  ))}
                </ul>
                {ozet.olaylar.length > OLAY_SINIRI && <p className="tc-ikr-not">ve {ozet.olaylar.length - OLAY_SINIRI} olay daha</p>}
              </>
            ) : <p className="tc-ikr-not">Yaklaşan olay yok.</p>}
          </Kart>
        </div>
      </div>
      {yetki.izinYaz && <IzinFormu o={o} acik={pencere === 'izin'} kayit={null} onDolu={{}} kapat={kapat} />}
      {pencere === 'donem' && motor && (
        <DonemPenceresi o={o} m={motor} secili={donemTarihte(motor, T)} kapat={kapat} olustu={(id) => { git('ayarlar', id); }} />
      )}
    </div></>
  );
}
