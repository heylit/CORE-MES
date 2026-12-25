import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { AksiyonDurumu, Toplanti, ToplantiAksiyonu, ToplantiListesiCevabi, ToplantiNotu } from '#paylasilan/sozlesme/toplantilar.ts';
import { AKSIYON_DURUM_ADLARI, GIRDI_OKUMA_ISLEMLERI, ILGILI_KAYIT_TUR_ADLARI, KONU_TUR_ADLARI, SABLON_TANIMLARI, TOPLANTI_DURUM_ADLARI, TOPLANTI_TUR_ADLARI } from '#paylasilan/sozlesme/toplanti-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import {
  CokSatir, Dugme, DurumKutusu, Girdi, Kart, KisiSecici, OnayPenceresi, Pencere, Rozet, SayfaBasligi, type MenuOgesi, type SeciliKayit,
} from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { anahtarlar } from './anahtarlar.ts';
import { useToplantiKomutu } from './komut.ts';
import { GirdilerPaneli, KatilimIsareti, NotPenceresi, TutanakKarti } from './Tutanak.tsx';
import { AKSIYON_TONU, DURUM_TONU, gunMetni, konuYolu, zamanMetni } from './gosterim.ts';
import { CizimEklePenceresi, ToplantiCizimleri, useToplantiCizimleri } from './Cizimler.tsx';
import { RfqMaddesi } from './RfqMaddesi.tsx';
import { GecmisTarihUyarisi } from './GecmisTarihUyarisi.tsx';
import { ToplantiFormu } from './ToplantiFormu.tsx';
import './toplantilar.css';

// Karar, aksiyon ve not şablonlu toplantıda gündem maddesine bağlanır; sira null "Genel"dir.
type Acik = { tur: 'duzenle' | 'iptal' | 'kapat' | 'cizim' } | { tur: 'karar' | 'aksiyon' | 'not'; sira: number | null; metin?: string } | { tur: 'not-degistir'; not: ToplantiNotu } | null;

function IptalPenceresi({ t, kapat }: { t: Toplanti; kapat: () => void }) {
  const komut = useToplantiKomutu(t.id);
  const [neden, nedenYaz] = useState('');
  return (
    <OnayPenceresi
      acik baslik="Toplantıyı iptal et" tehlikeli onayMetni="İptal et" yukleniyor={komut.yukleniyor} vazgec={kapat}
      onayla={() => { if (neden.trim() !== '') komut.gonder('/iptal', { neden, surum: t.surum }, undefined, kapat); }}
    >
      <CokSatir etiket="İptal nedeni" required maxLength={300} value={neden} onChange={(e) => nedenYaz(e.target.value)} />
      <p className="tc-top-ipucu">Katılımcılara iptal bildirimi gider. Toplantı silinmez, "İptal" olarak kalır.</p>
      {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
    </OnayPenceresi>
  );
}

function KararPenceresi({ t, sira, ilkMetin = '', kapat }: { t: Toplanti; sira: number | null; ilkMetin?: string; kapat: () => void }) {
  const komut = useToplantiKomutu(t.id);
  const [metin, metinYaz] = useState(ilkMetin);
  const [kimlik] = useState(yeniIstekKimligi);
  return (
    <Pencere
      acik kapat={kapat} baslik={sira === null ? 'Karar ekle' : `Karar ekle · ${String(sira)}. ${t.gundem[sira - 1] ?? ''}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.yukleniyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={komut.yukleniyor} disabled={metin.trim() === ''} onClick={() => komut.gonder('/kararlar', { metin, gundemSira: sira }, kimlik, kapat)}>Ekle</Dugme>
        </>
      )}
    >
      <CokSatir etiket="Karar" required maxLength={1000} value={metin} onChange={(e) => metinYaz(e.target.value)} />
      <p className="tc-top-ipucu">Karar yalnız eklenir; yanlış karar yeni kararla düzeltilir.</p>
      {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
    </Pencere>
  );
}

function AksiyonPenceresi({ t, sira, ilkMetin = '', kapat }: { t: Toplanti; sira: number | null; ilkMetin?: string; kapat: () => void }) {
  const komut = useToplantiKomutu(t.id);
  // Aksiyon metni 200 karakterle sınırlı; işaret notu daha uzunsa kesilir, kullanıcı düzeltir.
  const [metin, metinYaz] = useState(ilkMetin.slice(0, 200));
  const [sorumlu, sorumluYaz] = useState<SeciliKayit | null>(null);
  const [sonTarih, sonTarihYaz] = useState(tesisGunu(Date.now()));
  const [kimlik] = useState(yeniIstekKimligi);
  const tamam = metin.trim() !== '' && sorumlu !== null && sonTarih !== '';
  return (
    <Pencere
      acik kapat={kapat} baslik={sira === null ? 'Aksiyon ekle' : `Aksiyon ekle · ${String(sira)}. ${t.gundem[sira - 1] ?? ''}`}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={komut.yukleniyor}>Vazgeç</Dugme>
          <Dugme
            tur="birincil" yukleniyor={komut.yukleniyor} disabled={!tamam}
            onClick={() => { if (sorumlu !== null) komut.gonder('/aksiyonlar', { metin, sorumluKisiId: sorumlu.id, sonTarih, gundemSira: sira }, kimlik, kapat); }}
          >Ekle</Dugme>
        </>
      )}
    >
      <Girdi etiket="Aksiyon" required maxLength={200} value={metin} onChange={(e) => metinYaz(e.target.value)} />
      <KisiSecici etiket="Sorumlu" deger={sorumlu} sec={(k) => sorumluYaz(k === null ? null : { id: k.id, kod: k.kod, ad: k.ad })} yerTutucu="Kişi ara" />
      <Girdi etiket="Son tarih" type="date" required value={sonTarih} onChange={(e) => sonTarihYaz(e.target.value)} />
      <GecmisTarihUyarisi tarih={sonTarih} />
      {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
    </Pencere>
  );
}

function AksiyonSatiri({ t, a }: { t: Toplanti; a: ToplantiAksiyonu }) {
  const komut = useToplantiKomutu(t.id);
  const yaz = t.izinler.yaz && t.durum !== 'iptal';
  const durumYaz = (durum: AksiyonDurumu) => komut.gonder(`/aksiyonlar/${String(a.id)}/durum`, { durum, surum: a.surum });
  return (
    <li className="tc-top-aksiyon">
      <div className="tc-top-aksiyon-ust">
        <span className="tc-top-ad">{a.metin}</span>
        <Rozet ton={AKSIYON_TONU[a.durum]}>{AKSIYON_DURUM_ADLARI[a.durum]}</Rozet>
      </div>
      <div className="tc-top-aksiyon-alt">
        <span>{a.sorumlu.ad}</span>
        <span className="mono">{gunMetni(a.sonTarih)}</span>
        {a.gorev !== null && <Rozet ton="tamam">Görev açıldı</Rozet>}
      </div>
      {a.durum === 'acik' && (yaz || a.bitirebilir) && (
        <div className="tc-top-grup">
          {yaz && a.gorev === null && t.izinler.gorevAc && (
            <Dugme simge="clipboard-check" yukleniyor={komut.yukleniyor} onClick={() => komut.gonder(`/aksiyonlar/${String(a.id)}/gorev`, { surum: a.surum })}>Göreve çevir</Dugme>
          )}
          {a.bitirebilir && <Dugme simge="check" disabled={komut.yukleniyor} onClick={() => durumYaz('bitti')}>Bitti</Dugme>}
          {yaz && <Dugme simge="x" disabled={komut.yukleniyor} onClick={() => durumYaz('iptal')}>İptal</Dugme>}
        </div>
      )}
      {yaz && a.durum !== 'acik' && (a.gorev === null || a.gorev.toplantidanAcilir) && (
        <div className="tc-top-grup">
          <Dugme simge="rotate" yukleniyor={komut.yukleniyor} onClick={() => durumYaz('acik')}>Yeniden aç</Dugme>
        </div>
      )}
      {komut.hata !== null && <p className="tc-top-hata" role="alert">{komut.hata}</p>}
    </li>
  );
}

export function ToplantiGorunumu({ t, eposta }: { t: Toplanti; eposta: boolean }) {
  const [acik, acikYaz] = useState<Acik>(null);
  const yapildi = useToplantiKomutu(t.id);
  const planli = t.durum === 'planlandi';
  const basladi = Date.now() >= Date.parse(t.baslangic);
  const yaz = t.izinler.yaz;
  const sablonlu = t.sablon !== null;
  // Girdiler işlem ister (sayfa, toplantı ya da kaynak işlemi); işlemsiz katılımcı paneli görmez, 403 isteği atılmaz.
  const girdiGorur = useYetki().herhangi(...GIRDI_OKUMA_ISLEMLERI);
  const kapatMetni = sablonlu ? 'Tutanağı kapat' : 'Yapıldı işaretle';
  // 4129-2: çizim eklemek ayrıca Çizim Merkezi okuma işlemi ister (sunucunun izni). Dar ekranda başlık düğmesi gizlenir, menüde kalır.
  const cizimEkler = useToplantiCizimleri(t.id).data?.izinler.ekle === true;
  const eylemler: MenuOgesi[] = [
    ...(cizimEkler ? [{ anahtar: 'cizim', baslik: 'Çizim ekle', simge: 'plus' as const, sec: () => acikYaz({ tur: 'cizim' }) }] : []),
    ...(yaz && planli ? [{ anahtar: 'iptal', baslik: 'Toplantıyı iptal et', simge: 'x' as const, ton: 'tehlike' as const, sec: () => acikYaz({ tur: 'iptal' }) }] : []),
  ];
  const kapat = () => { acikYaz(null); };
  const tutanakYaz = yaz && t.durum !== 'iptal';

  return (
    <div className="tc-top-sayfa">
      <SayfaBasligi
        baslik={t.baslik} simge="calendar"
        alt={(
          <span className="tc-top-alt">
            <Rozet ton={DURUM_TONU[t.durum]}>{TOPLANTI_DURUM_ADLARI[t.durum]}</Rozet>
            {t.sablon !== null && <Rozet ton="bilgi">{SABLON_TANIMLARI[t.sablon].kisaAd}</Rozet>}
            <span className="mono">{zamanMetni(t.baslangic, t.bitis)}</span>
          </span>
        )}
        eylemler={eylemler}
        ek={(cizimEkler || (yaz && planli)) && (
          <>
            {cizimEkler && <Dugme simge="plus" className="tc-top-genis" onClick={() => acikYaz({ tur: 'cizim' })}>Çizim ekle</Dugme>}
            {yaz && planli && <Dugme simge="edit" onClick={() => acikYaz({ tur: 'duzenle' })}>Değiştir</Dugme>}
          </>
        )}
        {...(yaz && planli && basladi ? { birincil: { etiket: kapatMetni, simge: 'check' as const, yukleniyor: yapildi.yukleniyor, yap: () => { if (sablonlu) acikYaz({ tur: 'kapat' }); else yapildi.gonder('/yapildi', { surum: t.surum }); } } } : {})}
      />
      {yapildi.hata !== null && <p className="tc-top-hata" role="alert">{yapildi.hata}</p>}
      {t.durum === 'iptal' && t.iptalNedeni !== null && <p className="tc-top-iptal">İptal nedeni: {t.iptalNedeni}</p>}
      {yaz && planli && !basladi && <p className="tc-top-ipucu">"{kapatMetni}" başlama saatinden sonra çıkar.</p>}
      {yaz && planli && basladi && sablonlu && <p className="tc-top-ipucu">Kapanınca girdiler o anki haliyle saklanır, katılımcılara tutanak özeti gider; notlar değişmez.</p>}

      <ToplantiCizimleri t={t} tutanakYaz={tutanakYaz} tutanakEylemi={(tur, sira, metin) => acikYaz({ tur, sira, metin })} />

      <div className={sablonlu ? 'tc-top-iki tc-top-sablonlu' : 'tc-top-iki'}>
        <div className="tc-top-sutun">
          <div className="tc-top-a-bilgi">
          <Kart baslik="Bilgiler" simge="calendar">
            <dl className="tc-top-bilgi">
              <dt>Zaman</dt><dd className="mono">{zamanMetni(t.baslangic, t.bitis)}</dd>
              <dt>Yer</dt><dd>{t.yer ?? 'Yazılmadı'}</dd>
              <dt>Tür</dt><dd>{TOPLANTI_TUR_ADLARI[t.tur]}</dd>
              <dt>Düzenleyen</dt><dd>{t.duzenleyen.ad}</dd>
            </dl>
          </Kart>
          </div>
          <div className="tc-top-a-konu">
          <Kart baslik={`Konu: ${KONU_TUR_ADLARI[t.konuTuru]}`} simge="pin">
            {t.konu === null
              ? <p className="tc-top-ipucu">{t.konuTuru === 'serbest' ? 'Bağlı kayıt yok; konu başlıktır.' : ['rfq', 'siparis', 'malzeme'].includes(t.konuTuru) ? 'Kaydı görme yetkin yok ya da kayıt artık bulunamıyor.' : 'Bağlı kayıt artık bulunamıyor.'}</p>
              : (
                <dl className="tc-top-bilgi">
                  <dt>Kayıt</dt>
                  <dd><Link to={konuYolu(t.konu.tur, t.konu.id)} className="mono tc-top-konu-bag">{t.konu.no ?? t.konu.ad}</Link>{t.konu.ad !== null && t.konu.no !== null ? ` · ${t.konu.ad}` : ''}</dd>
                  {t.konu.durum !== null && (<><dt>Durum</dt><dd><Rozet ton="bilgi">{t.konu.durum}</Rozet></dd></>)}
                  {t.konu.tarih !== null && (<><dt>Teslim</dt><dd className="mono">{gunMetni(t.konu.tarih)}</dd></>)}
                </dl>
              )}
            {t.ilgililer.some((i) => !i.ana) && (
              <>
                <h3 className="tc-top-madde-baslik">Diğer ilgili kayıtlar</h3>
                <ul className="tc-top-satirlar">
                  {t.ilgililer.filter((i) => !i.ana).map((i, n) => (
                    <li key={`${i.tur}:${String(i.id ?? `gizli-${String(n)}`)}`}>
                      <span className="tc-top-ad">
                        <Rozet ton="bilgi">{ILGILI_KAYIT_TUR_ADLARI[i.tur]}</Rozet>{' '}
                        {i.id === null ? <span className="tc-top-ipucu">Kayıt gizli</span> : (
                          <><Link to={konuYolu(i.tur, i.id)} className="mono tc-top-konu-bag">{i.no ?? i.ad}</Link>{i.ad !== null && i.no !== null ? ` · ${i.ad}` : ''}</>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Kart>
          </div>
          <div className="tc-top-a-katilim">
          <Kart baslik={`Katılımcılar (${String(1 + t.katilimcilar.filter((k) => k.kisiId !== t.duzenleyen.id).length)})`} simge="users">
            <ul className="tc-top-satirlar">
              <li><span className="tc-top-ad">{t.duzenleyen.ad}</span><Rozet ton="bilgi">Düzenleyen</Rozet></li>
              {t.katilimcilar.filter((k) => k.kisiId !== t.duzenleyen.id).map((k) => (
                <li key={k.kisiId}>
                  <span className="tc-top-ad">{k.ad}</span><Rozet ton={k.zorunlu ? 'uyari' : 'pasif'}>{k.zorunlu ? 'Zorunlu' : 'Bilgi için'}</Rozet>
                  {sablonlu && <KatilimIsareti t={t} kisiId={k.kisiId} ad={k.ad} katilim={k.katilim} yaz={tutanakYaz} />}
                </li>
              ))}
            </ul>
          </Kart>
          </div>
          {sablonlu && girdiGorur && <div className="tc-top-a-girdiler"><GirdilerPaneli t={t} /></div>}
        </div>
        {sablonlu ? (
          <div className="tc-top-sutun tc-top-a-tutanak">
            <TutanakKarti
              t={t} yaz={tutanakYaz} ekle={(tur, sira) => acikYaz({ tur, sira })} notDegistir={(not) => acikYaz({ tur: 'not-degistir', not })}
              aksiyonCiz={(a) => <AksiyonSatiri key={a.id} t={t} a={a} />}
            />
          </div>
        ) : (
          <div className="tc-top-sutun">
            <Kart baslik="Gündem" simge="list">
              {t.gundem.length === 0 ? <p className="tc-top-ipucu">Gündem yazılmadı.</p> : <ol className="tc-top-gundem">{t.gundemMaddeleri.map((g) => <li key={g.sira}>{g.metin}<RfqMaddesi t={t} m={g} /></li>)}</ol>}
            </Kart>
            <Kart baslik="Kararlar" simge="check" sag={tutanakYaz && <Dugme simge="plus" onClick={() => acikYaz({ tur: 'karar', sira: null })}>Karar ekle</Dugme>}>
              {t.kararlar.length === 0 ? <p className="tc-top-ipucu">Henüz karar yok.</p> : (
                <ol className="tc-top-gundem">{t.kararlar.map((k) => <li key={k.id}>{k.metin} <span className="tc-top-soluk">({k.yazan.ad})</span></li>)}</ol>
              )}
            </Kart>
            <Kart
              baslik={`Aksiyonlar (${String(t.aksiyonlar.length)})`} simge="clipboard-check"
              sag={tutanakYaz && <Dugme simge="plus" onClick={() => acikYaz({ tur: 'aksiyon', sira: null })}>Aksiyon ekle</Dugme>}
            >
              {t.aksiyonlar.length === 0 ? <p className="tc-top-ipucu">Henüz aksiyon yok.</p> : (
                <ul className="tc-top-aksiyonlar">{t.aksiyonlar.map((a) => <AksiyonSatiri key={a.id} t={t} a={a} />)}</ul>
              )}
              <p className="tc-top-ipucu">{t.konuTuru === 'proje' && t.konu !== null ? `Göreve çevrilen aksiyon ${t.konu.no ?? 'proje'} altında Görevler'de görünür.` : 'Göreve çevrilen aksiyon sorumlunun Görevlerim listesinde "Toplantı görevi" olarak görünür.'}</p>
            </Kart>
          </div>
        )}
      </div>

      {acik?.tur === 'duzenle' && <ToplantiFormu toplanti={t} eposta={eposta} kapat={kapat} kaydedildi={kapat} />}
      {acik?.tur === 'iptal' && <IptalPenceresi t={t} kapat={kapat} />}
      {acik?.tur === 'cizim' && <CizimEklePenceresi t={t} kapat={kapat} />}
      {acik?.tur === 'kapat' && (
        <OnayPenceresi
          acik baslik="Tutanağı kapat" onayMetni="Tutanağı kapat" yukleniyor={yapildi.yukleniyor} vazgec={kapat}
          onayla={() => yapildi.gonder('/yapildi', { surum: t.surum }, undefined, kapat)}
        >
          <p>Kapanınca sistemden girdiler o anki haliyle saklanır, notlar değiştirilemez ve katılımcılara tutanak özeti gider.</p>
          <p className="tc-top-ipucu">{`${String(t.kararlar.length)} karar, ${String(t.aksiyonlar.length)} aksiyon, ${String(t.notlar.length)} not.`} Karar ve aksiyon kapandıktan sonra da yazılır.</p>
          {yapildi.hata !== null && <p className="tc-top-hata" role="alert">{yapildi.hata}</p>}
        </OnayPenceresi>
      )}
      {acik?.tur === 'karar' && <KararPenceresi t={t} sira={acik.sira} {...(acik.metin !== undefined ? { ilkMetin: acik.metin } : {})} kapat={kapat} />}
      {acik?.tur === 'aksiyon' && <AksiyonPenceresi t={t} sira={acik.sira} {...(acik.metin !== undefined ? { ilkMetin: acik.metin } : {})} kapat={kapat} />}
      {acik?.tur === 'not' && <NotPenceresi t={t} sira={acik.sira} not={null} kapat={kapat} />}
      {acik?.tur === 'not-degistir' && <NotPenceresi t={t} sira={acik.not.gundemSira} not={acik.not} kapat={kapat} />}
    </div>
  );
}

const kimlikMi = (d: string | undefined): number | null => (d !== undefined && /^[1-9]\d{0,9}$/.test(d) ? Number(d) : null);

// /toplantilar/:id (yönetim) ve /profil/toplantilarim/:id (katılımcı) aynı ekrandır; düğmeleri sunucunun izinleri belirler.
export function ToplantiSayfasi({ kok = '/toplantilar' }: { kok?: string }) {
  const id = kimlikMi(useParams().id);
  const git = useNavigate();
  const sorgu = useQuery({
    queryKey: anahtarlar.ayrinti(id ?? 0),
    queryFn: () => api.get<Toplanti>(`/toplantilar/${String(id)}`),
    enabled: id !== null,
  });
  // E-posta seçeneği listenin izninden gelir (yalnız yazan için okunur).
  const liste = useQuery({
    queryKey: anahtarlar.liste('yaklasan'),
    queryFn: () => api.get<ToplantiListesiCevabi>('/toplantilar'),
    enabled: sorgu.data?.izinler.yaz === true,
  });
  if (id === null) return <DurumKutusu durum="bos" mesaj="Toplantı bulunamadı" />;
  return (
    <>
      <Dugme simge="back" onClick={() => { void git(kok); }}>Toplantılar</Dugme>
      {sorgu.isPending && <DurumKutusu durum="yukleniyor" />}
      {sorgu.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Toplantı alınamadı')} yenile={() => { void sorgu.refetch(); }} />}
      {sorgu.data && <ToplantiGorunumu t={sorgu.data} eposta={liste.data?.izinler.eposta === true} />}
    </>
  );
}

export const ToplantimSayfasi = () => <ToplantiSayfasi kok="/profil/toplantilarim" />;
