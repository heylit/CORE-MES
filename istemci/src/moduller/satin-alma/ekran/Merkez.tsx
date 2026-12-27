import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useBildirim } from '../../../ortak/arayuz/Bildirim.tsx';
import { useOturum } from '../../../ortak/veri/oturum.ts';
import { FIYAT_GOREN_ISLEMLER, biriVarMi } from '../fiyat-yetkisi.ts';
import { MerkezEkrani } from './MerkezEkrani.tsx';
import { BelgeEpostasiPenceresi, useBelgeEpostasiAcik, type BelgeEpostasiIstegi } from './BelgeEpostasiPenceresi.tsx';
import { MerkezPencereSorusu } from './MerkezPencereSorusu.tsx';
import { KopruBelgePenceresi } from './KopruBelgePenceresi.tsx';
import type { BelgePenceresiAcilisi } from '../merkez/belge-epostasi-kopru.ts';
import { KayitsizFirmaPenceresi } from './KayitsizFirmaPenceresi.tsx';
import { kayitsizFirmaKur, type KayitsizFirmaAcilisi } from '../merkez/kayitsiz-firma-kopru.ts';
import { acilisOku, merkezAdresi, merkeziBagla, type GomuluTalep, type MerkezSayfasi } from '../merkez/bagla.ts';
import type { Role } from '../merkez/roles.ts';

// Her ikinci menü maddesi Satın Alma Merkezi'nin bir ekranını açar; arayüz prototipin kendisidir, menüyü kabuk çizer.
// 4681: `gomulu` talebin sayfasıdır (talep/TalepSayfasi.tsx): merkez ekran çizmez, talebin satın alma verisini, işlemlerini ve pencerelerini
// o sayfaya verir; adres sayfanındır.
export function Merkez({ rol, sayfa, yol, gomulu }: { rol: Role; sayfa: MerkezSayfasi; yol: string; gomulu?: GomuluTalep }) {
  const kok = useRef<HTMLDivElement>(null);
  const gomuluId = gomulu?.talepId;
  const bittiRef = useRef(gomulu?.bitti);
  useEffect(() => { bittiRef.current = gomulu?.bitti; });
  const git = useNavigate();
  const [adres] = useSearchParams();
  const { data: kullanici } = useOturum();
  const onaylayabilir = kullanici?.islemler.includes('satin-alma.onayla') ?? false;
  const basamakYazar = kullanici?.islemler.includes('ayarlar.yaz') ?? false;
  const yazar = kullanici?.islemler.includes('satin-alma.yaz') ?? false;
  // 3401-1 a: yalnız satin-alma.oku (planlama) tam görür ama fiyatsız; merkez tutar yerine kilit çizer.
  const fiyatGorur = kullanici === undefined || kullanici === null ? true : biriVarMi(kullanici.islemler, FIYAT_GOREN_ISLEMLER);
  // Merkezin bildirimi ve geri al'ı kabuğun ortak bildirimidir.
  const { bildir, kaldir } = useBildirim();
  // Ortak parçalarla çizilen ekranlar (2412-2) merkezin iskeletindeki #sa-ekran'a taşınır; iskelet her bağlamada yeniden kurulur.
  const [ekranYeri, ekranYeriYaz] = useState<HTMLElement | null>(null);
  // 4441 madde 8 ve D9 (kullanıcı 17:31Z madde 7): merkezin ve React pencerelerinin E-posta düğmesi yazana her zaman bu pencereyi
  // açar (doğrudan gönderim, ekli PDF); özellik ya da hesap eksikse pencere nedenini ve düzeltileceği yeri yazar, taslağa düşmez.
  const epostaGorunur = useBelgeEpostasiAcik();
  const [eposta, epostaYaz] = useState<BelgeEpostasiIstegi | null>(null);
  // 4441: merkezin ekranları belge penceresini (Teklif Talep Formu, Sipariş Emri) köprüyle açar.
  const [belge, belgeYaz] = useState<BelgePenceresiAcilisi | null>(null);
  // 4661 a: kayıtlı olmayan firmaya sipariş verilmez; merkezin karar ve sipariş düğmeleri firmaya bağlama penceresini köprüyle açar.
  const [kayitsiz, kayitsizYaz] = useState<KayitsizFirmaAcilisi | null>(null);
  useEffect(() => { if (!yazar) return undefined; kayitsizFirmaKur(kayitsizYaz); return () => { kayitsizFirmaKur(null); }; }, [yazar]);
  useEffect(() => {
    const k = kok.current;
    if (!k) return undefined;
    const coz = merkeziBagla(k, {
      rol, sayfa, yol, onaylayabilir, yazar, basamakYazar, fiyatGorur, git: (y, yerine) => { void git(y, { replace: yerine === true }); }, bildirim: { bildir, kaldir },
      ...(epostaGorunur ? { belgeEpostasi: epostaYaz } : {}), belgePenceresi: belgeYaz,
      ...(gomuluId === undefined ? {} : { gomulu: { talepId: gomuluId, bitti: () => { bittiRef.current?.(); } } }),
    });
    ekranYeriYaz(k.querySelector<HTMLElement>('#sa-ekran'));
    return () => { ekranYeriYaz(null); coz(); };
  }, [rol, sayfa, yol, onaylayabilir, yazar, basamakYazar, fiyatGorur, git, bildir, kaldir, epostaGorunur, gomuluId]);
  // Adresteki talep (Ctrl K 1237, geri ve ileri tuşu; 2412) ayrıntıyı açar; adreste talep kalmayınca ayrıntı kapanır.
  useEffect(() => { if (gomuluId === undefined) merkezAdresi(acilisOku(adres)); }, [adres, gomuluId]);
  return (
    <>
      <div ref={kok} className="sa-kok" hidden={gomuluId !== undefined} />{ekranYeri && gomuluId === undefined && createPortal(<MerkezEkrani />, ekranYeri)}
      <MerkezPencereSorusu />
      <KopruBelgePenceresi istek={belge} kapat={() => { belgeYaz(null); }} eposta={epostaGorunur ? epostaYaz : undefined} />
      <BelgeEpostasiPenceresi istek={eposta} kapat={() => { epostaYaz(null); }} />
      {yazar && <KayitsizFirmaPenceresi acilis={kayitsiz} kapat={() => { kayitsizYaz(null); }} />}
    </>
  );
}
