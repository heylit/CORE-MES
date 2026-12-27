import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import type { IkIstasyonUyumsuzluklariCevabi } from '#paylasilan/sozlesme/ik.ts';
import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { Dugme } from '../../../../ortak/arayuz/Dugme.tsx';
import { DurumKutusu } from '../../../../ortak/arayuz/DurumKutusu.tsx';
import type { MenuOgesi } from '../../../../ortak/arayuz/Menu.tsx';
import { OnayPenceresi } from '../../../../ortak/arayuz/OnayPenceresi.tsx';
import { Rozet } from '../../../../ortak/arayuz/Rozet.tsx';
import { SayfaBasligi } from '../../../../ortak/arayuz/SayfaBasligi.tsx';
import { Sekmeler, type Sekme } from '../../../../ortak/arayuz/Sekmeler.tsx';
import { useSayfaKomutlari } from '../../../../ortak/rota/sayfa-komutlari.ts';
import { api } from '../../../../ortak/veri/api.ts';
import type { IkEkranOzellikleri } from '../gorunumler.ts';
import { DurumCipi } from '../ortak/DurumCipi.tsx';
import type { Kayit, Personel } from '../tipler.ts';
import { ayniKayitlar, SILERKEN_DEGISTI, useIkKomutu } from '../veri.ts';
import type { PersonelBolumu } from './alanlar.ts';
import { IzinFormu } from './baska-parcalar.tsx';
import { BelgeMenusu } from './BelgeMenusu.tsx';
import { adSoyadMetni, aktifMi, bugun, DURUM_TONU, personelDurumu } from './kurallar.ts';
import { PersonelFormPenceresi } from './PersonelFormu.tsx';
import {
  AyrilisSekmesi, BelgeSekmesi, BolumSekmesi, CizelgeSekmesi, DevamSekmesi, GelisimSekmesi, IzinSekmesi, NotSekmesi, OzetSekmesi, UcretSekmesi,
  type SekmeOzellikleri,
} from './sekmeler.tsx';
import './personel.css';

export type CalisanSekmesi = 'ozet' | 'kimlik' | 'iletisim' | 'is' | 'ucret' | 'izin' | 'devam' | 'belge' | 'gelisim' | 'ayrilis' | 'gecmis' | 'not';

// Zimmet bölümü yoktur: zimmetin sahibi İdari İşler'dir (karar 244 a).
const BOLUM_ADLARI: Record<CalisanSekmesi, string> = {
  ozet: 'Özet', kimlik: 'Kimlik', iletisim: 'İletişim', is: 'İş bilgileri', ucret: 'Ücret', izin: 'İzinler', devam: 'Devam ve mesai',
  belge: 'Özlük belgeleri', gelisim: 'Performans ve eğitim', ayrilis: 'Ayrılış', gecmis: 'Zaman çizelgesi', not: 'Notlar',
};
type CalisanAlani = 'ozet' | 'bilgiler' | 'zaman' | 'gelisim' | 'gecmis';
// 4879: on iki bölüm beş alanda; bölümler alanın içinde alt alta durur, adresteki `bolum` yine bölümün adıdır (eski bağlantılar çalışır).
const ALANLAR: readonly (Sekme<CalisanAlani> & { bolumler: readonly [CalisanSekmesi, ...CalisanSekmesi[]] })[] = [
  { anahtar: 'ozet', baslik: 'Özet', bolumler: ['ozet'] },
  { anahtar: 'bilgiler', baslik: 'Bilgiler', bolumler: ['kimlik', 'iletisim', 'is', 'ucret'] },
  { anahtar: 'zaman', baslik: 'İzin ve mesai', bolumler: ['izin', 'devam'] },
  { anahtar: 'gelisim', baslik: 'Belge ve gelişim', bolumler: ['belge', 'gelisim'] },
  { anahtar: 'gecmis', baslik: 'Geçmiş ve ayrılış', bolumler: ['gecmis', 'not', 'ayrilis'] },
];
const BOLUMLER = ALANLAR.flatMap((a) => a.bolumler);

// Kişi sayfası (özlük dosyası): başlık, işlemler ve beş alan. Yazma düğmeleri yetkiye göre gizlenir; denetim uçtadır.
export function Calisan(o: IkEkranOzellikleri) {
  const { depo, yetki, kimlik, git } = o;
  const komut = useIkKomutu();
  const { bildir } = useBildirim();
  // Bölüm adrestedir: Bugün'deki iş kişinin doğru bölümünü açar, yenilenen sayfa yerinde kalır; başka kişinin adresi Özet'ten başlar.
  const [sorgu, sorguYaz] = useSearchParams();
  const sekme = BOLUMLER.find((b) => b === sorgu.get('bolum')) ?? 'ozet';
  const alan = ALANLAR.find((a) => a.bolumler.includes(sekme))!;
  const sekmeYaz = (s: CalisanSekmesi) => {
    sorguYaz((q) => { const y = new URLSearchParams(q); if (s === 'ozet') y.delete('bolum'); else y.set('bolum', s); return y; }, { replace: true });
  };
  // Alanın ilk bölümü zaten üsttedir; ötekine kaydırılır. Motor gelince üstteki bölümler uzar, yer yeniden bulunur.
  const sayfa = useRef<HTMLDivElement>(null);
  const kaydir = (b: CalisanSekmesi) => { sayfa.current?.querySelector(`[data-bolum="${b}"]`)?.scrollIntoView?.({ block: 'start' }); };
  const ilkBolum = alan.bolumler[0];
  const motorHazir = o.motor !== null;
  useEffect(() => { if (sekme !== ilkBolum) kaydir(sekme); }, [sekme, ilkBolum, motorHazir]);
  const [bolum, bolumYaz] = useState<PersonelBolumu | null>(null);
  const [izinAcik, izinAcikYaz] = useState(false);
  const [belgeAcik, belgeAcikYaz] = useState(false);
  const [silinecek, silinecekYaz] = useState<readonly Kayit[] | null>(null);
  const gun = bugun();
  // 1928 a: asıl istasyonu İK kaydının iş merkezinde değilse kart uyarır; düzeltme İş bölümünde ya da İstasyonlar'dadır.
  const uyumsuzluk = useQuery({
    queryKey: ['ik', 'yeni', 'istasyon-uyumsuzluklari'], queryFn: () => api.get<IkIstasyonUyumsuzluklariCevabi>('/ik/istasyon-uyumsuzluklari'),
  }).data?.uyumsuzluklar.find((u) => u.personel === kimlik);

  const kayit = depo.al(kimlik);
  const p = kayit && kayit.kind === 'emp' ? kayit as Personel : null;
  useSayfaKomutlari('ik-calisan', p ? BOLUMLER.map((b) => ({
    anahtar: `sekme-${b}`, baslik: `${adSoyadMetni(p)}: ${BOLUM_ADLARI[b]}`, simge: 'user' as const, aciklama: null, sozcukler: [BOLUM_ADLARI[b]], calistir: () => { sekmeYaz(b); },
  })) : null);

  const geri = <Dugme simge="chev-left" onClick={() => { git('personel'); }}>Personel listesi</Dugme>;
  if (!p) return <div className="tc-ikp">{geri}<DurumKutusu durum="bos" mesaj="Kayıt bulunamadı. Bu personel silinmiş olabilir." /></div>;

  const departman = p.departmanId ? depo.tur('dept').find((d) => d.id === p.departmanId)?.ad : undefined;
  const bagli = () => [...depo.tur('leave'), ...depo.tur('att'), ...depo.tur('perf')].filter((r) => r.empId === p.id);

  // Personel ve bağlı izin, mesai ve performans kayıtları iptal edilir (sunucuda silme yok, IK-18); "Geri al" hepsini geri yazar.
  const sil = async () => {
    const kayitlar = silinecek ?? [];
    silinecekYaz(null);
    if (!ayniKayitlar(kayitlar, [...bagli(), p])) { bildir('hata', SILERKEN_DEGISTI); return; }
    try {
      for (const r of kayitlar) await komut.iptal(r.id, r);
    } catch {
      bildir('hata', 'Personel silinemedi; silinen bağlı kayıtlar için sayfayı yenileyip kontrol edin.');
      return;
    }
    git('personel');
    bildir('tamam', `${adSoyadMetni(p)} silindi.`, {
      eylem: { etiket: 'Geri al', yap: () => { void komut.topluKaydet(kayitlar).then(() => { bildir('tamam', 'Personel ve bağlı kayıtları geri getirildi.'); }, () => { bildir('hata', 'Kayıtlar geri getirilemedi.'); }); } },
    });
  };

  // Bugünkü ekranda salt okunur kullanıcı bu işlemleri görmez.
  const eylemler: MenuOgesi[] = [
    ...(yetki.herhangiYazma ? [{ anahtar: 'belge', baslik: 'Belge oluştur', simge: 'file' as const, sec: () => { belgeAcikYaz(true); } }] : []),
    ...(yetki.personelYaz && aktifMi(p, gun) && !p.cikisTarihi ? [{ anahtar: 'cikis', baslik: 'İşten çıkış', simge: 'logout' as const, sec: () => { bolumYaz('Ayrılış'); } }] : []),
    ...(yetki.personelYaz ? [{ anahtar: 'sil', baslik: 'Sil', simge: 'trash' as const, ton: 'tehlike' as const, sec: () => { silinecekYaz([...bagli(), p]); } }] : []),
  ];

  const so: SekmeOzellikleri = { ...o, p, duzenle: (b) => { bolumYaz(b); }, sekmeAc: sekmeYaz };
  const icerik: Record<CalisanSekmesi, ReactNode> = {
    ozet: <OzetSekmesi {...so} />,
    kimlik: <BolumSekmesi {...so} bolum="Kimlik" baslik="Kimlik ve kişisel bilgiler" />,
    iletisim: <BolumSekmesi {...so} bolum="İletişim" baslik="İletişim ve acil durum" />,
    is: <BolumSekmesi {...so} bolum="İş" baslik="İş ve sözleşme bilgileri" />,
    ucret: <UcretSekmesi {...so} />,
    izin: <IzinSekmesi {...so} />,
    devam: <DevamSekmesi {...so} />,
    belge: <BelgeSekmesi {...so} />,
    gelisim: <GelisimSekmesi {...so} />,
    gecmis: <CizelgeSekmesi {...so} />,
    not: <NotSekmesi {...so} />,
    ayrilis: <AyrilisSekmesi {...so} />,
  };
  return (
    <div className="tc-ikp">
      {geri}
      <SayfaBasligi
        baslik={adSoyadMetni(p)} simge="id-card" eylemler={eylemler}
        alt={(
          <span className="tc-ikp-kimlik">
            <span>{p.pozisyon || 'Pozisyon girilmedi'}</span>
            {departman && <Rozet ton="pasif">{departman}</Rozet>}
            <span className="tc-ikp-sicil">{`Sicil ${p.sicilNo || '—'}`}</span>
            <DurumCipi metin={personelDurumu(p, depo.tur('leave'), gun)} ton={DURUM_TONU[personelDurumu(p, depo.tur('leave'), gun)]} />
            {uyumsuzluk && (
              <span title={`Asıl istasyonu ${uyumsuzluk.istasyon}${uyumsuzluk.istasyonIsMerkezi ? `, ${uyumsuzluk.istasyonIsMerkezi} iş merkezinde` : ''}; kartın iş merkezi farklı. İş bölümünden ya da İstasyonlar'dan düzeltin.`}>
                <Rozet ton="uyari">İstasyon iş merkezi farklı</Rozet>
              </span>
            )}
          </span>
        )}
        birincil={yetki.izinYaz || yetki.izinTalep ? { etiket: 'İzin talebi', simge: 'flag', yap: () => { izinAcikYaz(true); } } : undefined}
      />
      <Sekmeler etiket="Özlük dosyası bölümleri" sekmeler={ALANLAR} secili={alan.anahtar} sec={(a) => { sekmeYaz(ALANLAR.find((x) => x.anahtar === a)!.bolumler[0]); }} />
      <div className="tc-ikp-sayfa" role="tabpanel" aria-label={alan.baslik} ref={sayfa}>
        {alan.bolumler.length > 1 && (
          <nav className="tc-ikp-cipler" aria-label={`${alan.baslik}: bu sayfadaki bölümler`}>
            {alan.bolumler.map((b) => <Dugme key={b} onClick={() => { sekmeYaz(b); kaydir(b); }}>{BOLUM_ADLARI[b]}</Dugme>)}
          </nav>
        )}
        {alan.bolumler.map((b) => <div key={b} className="tc-ikp-bolumler" data-bolum={b}>{icerik[b]}</div>)}
      </div>
      {yetki.personelYaz && (
        <PersonelFormPenceresi
          acik={bolum !== null} depo={depo} motor={o.motor} kayit={p} bolum={bolum} kapat={() => { bolumYaz(null); }}
          kaydedildi={() => { if (bolum === 'Ayrılış') sekmeYaz('ayrilis'); }}
        />
      )}
      {(yetki.izinYaz || yetki.izinTalep) && <IzinFormu o={o} acik={izinAcik} kayit={null} onDolu={{ empId: p.id }} kapat={() => { izinAcikYaz(false); }} />}
      <BelgeMenusu acik={belgeAcik} kapat={() => { belgeAcikYaz(false); }} p={p} o={o} />
      <OnayPenceresi
        acik={silinecek !== null} baslik={`${adSoyadMetni(p)} silinsin mi?`} onayMetni="Personeli sil" tehlikeli yukleniyor={komut.calisiyor}
        onayla={() => { void sil(); }} vazgec={() => { silinecekYaz(null); }}
      >
        <p>{`Personel kartı ile birlikte ${bagli().length} bağlı kayıt (izin, mesai, performans) silinir. İşten ayrılan çalışanlar için silmek yerine Ayrılış bölümüne çıkış tarihi girmeniz önerilir.`}</p>
      </OnayPenceresi>
    </div>
  );
}
